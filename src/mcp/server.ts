import 'server-only'

import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import {
  registerAppResource,
  registerAppTool,
  RESOURCE_MIME_TYPE,
} from '@modelcontextprotocol/ext-apps/server'
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { McpError, type ServerCapabilities } from '@modelcontextprotocol/sdk/types.js'
import { z } from 'zod'
import { PRICE_CLASS_CODE, VERDICT_CODE } from '@/lib/attestation'
import { dbTry } from '@/lib/db'
import { fallbackFeedDrop, liveFeedDrop, supplyRemaining } from '@/lib/feed'
import { formatSol } from '@/lib/funds'
import { truncateWallet } from '@/lib/log'
import {
  MCP_EVENTS_CATALOG,
  MCP_EVENTS_EXTENSION,
  McpEventError,
  subscribeMcpEvent,
  unsubscribeMcpEvent,
  type McpEventDeps,
} from '@/lib/mcp-events'
import { plainStatus } from '@/lib/plain-status'
import { prisma } from '@/lib/prisma'
import {
  decodeClaimReceipt,
  fetchDropByAddress,
} from '@/lib/program-client'
import { dropShareLinks } from '@/lib/share-links'
import { programId, readAccount, toPublicKey } from '@/lib/solana'
import { getConnection } from '@/lib/solana-server'
import { isValidWallet, verifyWallet } from '@/lib/verify'
import { VOUCH_MCP_APP_HTML } from '@/mcp/generated/vouch-app-html'

export const VOUCH_APP_RESOURCE_URI = 'ui://vouch/card.html'

const LOCAL_FONT_FACES: ReadonlyArray<{
  family: string
  file: string
  weight: string
}> = [
  { family: 'Glaze Sans', file: 'PPNeueMontreal-Regular.otf', weight: '400 500' },
  { family: 'Glaze Sans', file: 'PPNeueMontreal-Semibold.otf', weight: '600 700' },
  { family: 'Glaze Mono', file: 'PPNeueMontrealMono-Book.otf', weight: '400 500' },
  { family: 'Glaze Mono', file: 'PPNeueMontrealMono-Medium.otf', weight: '600 700' },
]

let cachedFontStyle: string | null = null

/**
 * Lazily inlines local gitignored fonts as `data:font/otf` URIs at runtime so the MCP App
 * renders PP Neue Montreal under strict `default-src 'none'` CSP without committing any font
 * files into the generated bundle or repository. Falls back cleanly when files are absent.
 */
function loadLocalFontStyle(): string {
  if (cachedFontStyle !== null) return cachedFontStyle
  const dir = join(process.cwd(), 'public', 'fonts', 'glaze')
  const rules: string[] = []
  for (const face of LOCAL_FONT_FACES) {
    try {
      const b64 = readFileSync(join(dir, face.file)).toString('base64')
      rules.push(
        `@font-face{font-family:"${face.family}";src:url("data:font/otf;base64,${b64}") format("opentype");font-weight:${face.weight};font-style:normal;font-display:block;}`,
      )
    } catch {
      // Optional local font absent (e.g. CI or public clone); browser falls back to host font.
    }
  }
  cachedFontStyle = rules.length > 0 ? `<style>${rules.join('')}</style>` : ''
  return cachedFontStyle
}

function buildAppHtml(): string {
  const fontStyle = loadLocalFontStyle()
  return fontStyle
    ? VOUCH_MCP_APP_HTML.replace('</head>', `${fontStyle}</head>`)
    : VOUCH_MCP_APP_HTML
}

const EventsListRequestSchema = z.object({
  method: z.literal('events/list'),
  params: z
    .object({
      cursor: z.string().optional(),
    })
    .optional(),
})

const EventsSubscribeRequestSchema = z.object({
  method: z.literal('events/subscribe'),
  params: z.record(z.string(), z.unknown()),
})

const EventsUnsubscribeRequestSchema = z.object({
  method: z.literal('events/unsubscribe'),
  params: z.record(z.string(), z.unknown()),
})

const verdictFromCode = (code: number) =>
  code === VERDICT_CODE.BOT
    ? ('SUSPECTED_BOT' as const)
    : code === VERDICT_CODE.EXPLORER
      ? ('NEW_EXPLORER' as const)
      : code === VERDICT_CODE.HUMAN
        ? ('VERIFIED_HUMAN' as const)
        : undefined

const priceClassFromCode = (code: number) =>
  (Object.keys(PRICE_CLASS_CODE) as (keyof typeof PRICE_CLASS_CODE)[]).find(
    k => PRICE_CLASS_CODE[k] === code,
  )

function dropPriceSummary(drop: {
  type: 'EVENT_PASS' | 'WAITLIST'
  basePriceLamports: bigint
}): string {
  if (drop.type === 'WAITLIST' && drop.basePriceLamports === 0n) {
    return 'Free waitlist'
  }
  return `${formatSol(drop.basePriceLamports)} SOL`
}

export interface VouchMcpContext {
  origin: string
  ipHash: string
  requestId: string
  eventDeps?: McpEventDeps
}

/**
 * Constructs a stateless Vouch MCP server exposing:
 * - MCP Apps (SEP-1865): `check_wallet_reputation`, `list_live_drops`, `inspect_vouch_pass`
 *   backed by the bundled `ui://vouch/card.html` interactive view.
 * - MCP Events (SEP-3415): `events/list`, `events/subscribe`, `events/unsubscribe`
 *   with Standard Webhooks v1 signed delivery for `drop.claimed`, `bot.surged`, `drop.published`.
 */
export function createVouchMcpServer(ctx: VouchMcpContext): McpServer {
  const capabilities = {
    tools: {},
    resources: {},
    events: {},
    extensions: {
      [MCP_EVENTS_EXTENSION]: {},
      'io.modelcontextprotocol/ui': {
        mimeTypes: [RESOURCE_MIME_TYPE],
      },
    },
  } as unknown as ServerCapabilities

  const server = new McpServer(
    { name: 'vouch', version: '1.0.0' },
    {
      capabilities,
      instructions:
        'Vouch verifies Solana wallet humanity using CoinGecko onchain data, serves anti-bot drops and verifiable passes, and pushes signed MCP Events on drop activity.',
    },
  )

  // @modelcontextprotocol/ext-apps types against @modelcontextprotocol/server while the
  // runtime SDK exports McpServer from @modelcontextprotocol/sdk; both share the same shape.
  const appToolServer = server as unknown as Parameters<typeof registerAppTool>[0]
  const appResourceServer = server as unknown as Parameters<
    typeof registerAppResource
  >[0]

  // 1. Self-contained interactive MCP App resource (default-src 'none' CSP safe).
  registerAppResource(
    appResourceServer,
    'Vouch Interactive Card',
    VOUCH_APP_RESOURCE_URI,
    {
      description:
        'Interactive Vouch reputation, live drops, and Vouch Pass verification view.',
      _meta: {
        ui: {
          prefersBorder: false,
          csp: {
            connectDomains: [],
            resourceDomains: [],
            frameDomains: [],
            baseUriDomains: [],
          },
        },
      },
    },
    async () => ({
      contents: [
        {
          uri: VOUCH_APP_RESOURCE_URI,
          mimeType: RESOURCE_MIME_TYPE,
          text: buildAppHtml(),
          _meta: {
            ui: {
              prefersBorder: false,
              csp: {
                connectDomains: [],
                resourceDomains: [],
                frameDomains: [],
                baseUriDomains: [],
              },
            },
          },
        },
      ],
    }),
  )

  // 2. Tool: Check a Solana wallet's Human Authenticity Score & verifiable CoinGecko proof.
  registerAppTool(
    appToolServer,
    'check_wallet_reputation',
    {
      title: 'Check Wallet Reputation',
      description:
        'Score a Solana wallet with Vouch using live CoinGecko mainnet data and return its Human Authenticity Tier, pillar breakdown, and SHA-256 verifiable proof.',
      inputSchema: z.object({
        wallet: z
          .string()
          .min(32)
          .max(64)
          .describe('Solana wallet address (base58 public key) to inspect.'),
      }),
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: true,
      },
      _meta: {
        ui: {
          resourceUri: VOUCH_APP_RESOURCE_URI,
          visibility: ['model', 'app'],
        },
      },
    },
    async ({ wallet }) => {
      const trimmed = wallet.trim()
      if (!isValidWallet(trimmed)) {
        return {
          isError: true,
          content: [
            {
              type: 'text',
              text: `"${trimmed}" is not a valid Solana wallet address.`,
            },
          ],
        }
      }

      const result = await verifyWallet({
        wallet: trimmed,
        source: 'WIDGET',
        requestId: ctx.requestId,
        ipHash: ctx.ipHash,
      })

      if (result.status !== 'ok') {
        const message =
          result.status === 'rate_limited'
            ? `Rate limited. Try again in ${result.retryAfterSeconds}s.`
            : result.status === 'busy'
              ? `Verification already in progress. Try again in ${result.retryAfterSeconds}s.`
              : 'Wallet reputation service is temporarily unavailable.'
        return {
          isError: true,
          content: [{ type: 'text', text: message }],
        }
      }

      const { proof, reused } = result
      const walletShort = truncateWallet(proof.walletAddress)
      const structured = {
        kind: 'wallet_check' as const,
        wallet: proof.walletAddress,
        walletShort,
        score: proof.score,
        verdict: proof.verdict,
        plainStatus: proof.plainStatus,
        reused,
        proofId: proof.id,
        completedAt: proof.completedAt,
        pillars: {
          holdings: proof.auditTrail.pillars.p1.applied,
          activity: proof.auditTrail.pillars.p2.applied,
          trading: proof.auditTrail.pillars.p3.applied,
        },
        calls: proof.calls.map(c => ({
          seq: c.seq,
          endpoint: c.endpointTemplate,
          httpStatus: c.httpStatus,
          sha256Short: c.sha256.slice(0, 12),
          durationMs: c.durationMs,
        })),
        links: {
          proofUrl: `${ctx.origin}/api/proofs/${proof.id}`,
          vouchUrl: ctx.origin,
        },
      }

      return {
        content: [
          {
            type: 'text',
            text: `Vouch score for ${walletShort}: ${proof.score}/100 (${proof.plainStatus}, ${proof.verdict}). Holdings ${structured.pillars.holdings} pts, Activity ${structured.pillars.activity} pts, Trading ${structured.pillars.trading} pts. Verified via ${proof.calls.length} CoinGecko calls (proof ${proof.id}).`,
          },
        ],
        structuredContent: structured,
      }
    },
  )

  // 3. Tool: List active Vouch drops with live supply counts, drop links, and Solana Action URLs.
  registerAppTool(
    appToolServer,
    'list_live_drops',
    {
      title: 'List Live Drops',
      description:
        'List active anti-bot drops on Vouch with supply remaining, verified humans vs. bots blocked counts, direct drop links, and Solana Action endpoints.',
      inputSchema: z.object({
        limit: z
          .number()
          .int()
          .min(1)
          .max(12)
          .optional()
          .describe('Maximum number of active drops to return (1-12).'),
      }),
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: true,
      },
      _meta: {
        ui: {
          resourceUri: VOUCH_APP_RESOURCE_URI,
          visibility: ['model', 'app'],
        },
        'com.google.antigravity/ui': {
          entrypoints: [{ type: 'aux_pane', title: 'Vouch Drops' }],
        },
      },
    },
    async args => {
      const limit = args?.limit ?? 6
      const res = await dbTry('mcp.drops.list', () =>
        prisma.drop.findMany({
          where: { status: 'PUBLISHED', deletedAt: null },
          orderBy: { publishedAt: 'desc' },
          take: limit,
          select: {
            slug: true,
            title: true,
            type: true,
            basePriceLamports: true,
            maxSupply: true,
            onchainAddress: true,
            lastChainState: true,
            lastChainReadAt: true,
          },
        }),
      )

      if (!res.ok) {
        return {
          isError: true,
          content: [
            {
              type: 'text',
              text: 'Could not load live drops right now. Please try again shortly.',
            },
          ],
        }
      }

      const now = new Date()
      const connection = getConnection()
      const drops = await Promise.all(
        res.value.map(async row => {
          const base = {
            slug: row.slug,
            title: row.title,
            type: row.type,
            basePriceLamports: row.basePriceLamports.toString(),
            maxSupply: row.maxSupply,
          }
          let feed = fallbackFeedDrop(base, row, false)
          if (row.onchainAddress) {
            try {
              const chain = await fetchDropByAddress(
                row.onchainAddress,
                connection,
              )
              if (chain) feed = liveFeedDrop(base, chain, now)
            } catch {
              feed = fallbackFeedDrop(base, row, true)
            }
          }
          const links = dropShareLinks(ctx.origin, row.slug)
          return {
            slug: row.slug,
            title: row.title,
            type: row.type,
            priceSummary: dropPriceSummary(row),
            maxSupply: row.maxSupply,
            remaining: supplyRemaining(feed),
            humans: feed.counts?.humans ?? null,
            bots: feed.counts?.bots ?? null,
            dropUrl: links.dropUrl,
            actionUrl: links.actionUrl,
            blinkUrl: links.blinkUrl,
          }
        }),
      )

      const structured = {
        kind: 'drops_feed' as const,
        totalActive: drops.length,
        drops,
        vouchUrl: ctx.origin,
      }

      const summary =
        drops.length === 0
          ? 'No active Vouch drops are published right now.'
          : drops
              .map(
                d =>
                  `- ${d.title} (${d.priceSummary}, ${d.remaining ?? '?'}/${d.maxSupply} left): ${d.dropUrl}`,
              )
              .join('\n')

      return {
        content: [{ type: 'text', text: summary }],
        structuredContent: structured,
      }
    },
  )

  // 4. Tool: Inspect a Solana on-chain Vouch Pass receipt.
  registerAppTool(
    appToolServer,
    'inspect_vouch_pass',
    {
      title: 'Inspect Vouch Pass',
      description:
        'Verify an on-chain Solana Vouch Pass receipt address and display the holder wallet, drop title, authenticity tier, and claim timestamp.',
      inputSchema: z.object({
        receipt: z
          .string()
          .min(32)
          .max(64)
          .describe('Solana ClaimReceipt account address (base58).'),
        dropSlug: z
          .string()
          .min(1)
          .max(64)
          .optional()
          .describe('Optional drop slug to assert the pass matches a drop.'),
      }),
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: true,
      },
      _meta: {
        ui: {
          resourceUri: VOUCH_APP_RESOURCE_URI,
          visibility: ['model', 'app'],
        },
      },
    },
    async ({ receipt: receiptRaw, dropSlug }) => {
      const receiptAddress = receiptRaw.trim()
      const checkUrl = `${ctx.origin}/check/${encodeURIComponent(receiptAddress)}`

      let pubkey
      try {
        pubkey = toPublicKey(receiptAddress)
      } catch {
        const structured = {
          kind: 'pass_receipt' as const,
          valid: false,
          receiptAddress,
          reason: 'Not a valid Solana account address.',
          links: { checkUrl },
        }
        return {
          content: [
            {
              type: 'text',
              text: `Receipt ${receiptAddress} is not a valid Solana address.`,
            },
          ],
          structuredContent: structured,
        }
      }

      try {
        const connection = getConnection()
        const account = await readAccount(pubkey, connection)
        if (!account || !account.owner.equals(programId())) {
          const structured = {
            kind: 'pass_receipt' as const,
            valid: false,
            receiptAddress,
            reason: 'No Vouch pass receipt exists at this address.',
            links: { checkUrl },
          }
          return {
            content: [
              {
                type: 'text',
                text: `No valid Vouch pass found at ${receiptAddress}.`,
              },
            ],
            structuredContent: structured,
          }
        }

        const decoded = decodeClaimReceipt(pubkey, account.data)
        const chainDrop = await fetchDropByAddress(decoded.drop, connection)
        if (!chainDrop || (dropSlug && chainDrop.slug !== dropSlug)) {
          const structured = {
            kind: 'pass_receipt' as const,
            valid: false,
            receiptAddress,
            reason: dropSlug
              ? `Receipt does not belong to drop "${dropSlug}".`
              : 'Parent drop account could not be found on chain.',
            links: { checkUrl },
          }
          return {
            content: [
              { type: 'text', text: structured.reason },
            ],
            structuredContent: structured,
          }
        }

        const row = await dbTry('mcp.pass.dropTitle', () =>
          prisma.drop.findUnique({
            where: { onchainAddress: chainDrop.address.toBase58() },
            select: { title: true, slug: true },
          }),
        )

        const title = (row.ok && row.value?.title) || chainDrop.slug
        const slug = (row.ok && row.value?.slug) || chainDrop.slug
        const verdict = verdictFromCode(decoded.verdict)
        const priceClass = priceClassFromCode(decoded.priceClass)
        const wallet = decoded.user.toBase58()
        const claimedAt = new Date(Number(decoded.claimedAt) * 1000).toISOString()

        const structured = {
          kind: 'pass_receipt' as const,
          valid: true,
          receiptAddress,
          dropTitle: title,
          dropSlug: slug,
          wallet,
          walletShort: truncateWallet(wallet),
          verdict,
          plainStatus: verdict ? plainStatus(verdict) : 'Verified pass',
          priceClass,
          claimedAt,
          links: {
            checkUrl,
            dropUrl: `${ctx.origin}/drop/${slug}`,
          },
        }

        return {
          content: [
            {
              type: 'text',
              text: `Valid Vouch Pass for "${title}" held by ${structured.walletShort} (${structured.plainStatus}, claimed ${claimedAt}). Verify at ${checkUrl}`,
            },
          ],
          structuredContent: structured,
        }
      } catch {
        return {
          isError: true,
          content: [
            {
              type: 'text',
              text: 'Could not read the Solana network to verify this pass right now.',
            },
          ],
        }
      }
    },
  )

  // 5. MCP Events (SEP-3415 / @ai-sdk/mcp compatible): discovery & webhook subscriptions.
  server.server.setRequestHandler(EventsListRequestSchema, async () => ({
    events: MCP_EVENTS_CATALOG,
    nextCursor: null,
  }))

  server.server.setRequestHandler(EventsSubscribeRequestSchema, async req => {
    try {
      const result = await subscribeMcpEvent(req.params, ctx.eventDeps)
      return { ...result }
    } catch (err) {
      if (err instanceof McpEventError) {
        throw new McpError(err.code, err.message)
      }
      throw new McpError(-32603, 'Could not register MCP event subscription.')
    }
  })

  server.server.setRequestHandler(EventsUnsubscribeRequestSchema, async req => {
    try {
      return await unsubscribeMcpEvent(req.params)
    } catch (err) {
      if (err instanceof McpEventError) {
        throw new McpError(err.code, err.message)
      }
      throw new McpError(-32603, 'Could not remove MCP event subscription.')
    }
  })

  return server
}
