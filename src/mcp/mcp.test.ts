import { beforeEach, describe, expect, it, vi } from 'vitest'
import { randomBytes } from 'node:crypto'
import {
  createMCPClient,
  experimental_createMCPEventWebhook,
  mcpAppClientCapabilities,
  readMCPAppResource,
  splitMCPAppTools,
  type Experimental_MCPEventStore,
  type Experimental_MCPEventSubscription,
} from '@ai-sdk/mcp'
import { WebStandardStreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js'

vi.mock('server-only', () => ({}))
vi.mock('@/lib/log', () => ({
  log: { info: () => {}, warn: () => {}, error: () => {}, alert: () => {} },
  truncateWallet: (w: string) => `${w.slice(0, 4)}…${w.slice(-4)}`,
}))

interface StoredSub {
  id: string
  dedupeKey: string
  eventName: string
  arguments: unknown
  deliveryUrl: string
  secretCiphertext: Buffer
  secretIv: Buffer
  secretTag: Buffer
  cursor: string
  expiresAt: Date
}

const state = vi.hoisted(() => ({
  subs: new Map<string, StoredSub>(),
  drops: [
    {
      slug: 'demo-drop',
      title: 'Demo Drop',
      type: 'EVENT_PASS' as const,
      basePriceLamports: 100_000_000n,
      maxSupply: 100,
      onchainAddress: null,
      lastChainState: { claimed: 12, humans: 10, bots: 2 },
      lastChainReadAt: new Date('2026-12-08T00:00:00.000Z'),
    },
  ],
  verifyResult: {
    status: 'ok' as const,
    reused: false,
    proof: {
      id: 'proof_test_1',
      walletAddress: '11111111111111111111111111111111',
      source: 'WIDGET' as const,
      scorerVersion: '1',
      score: 84,
      verdict: 'VERIFIED_HUMAN' as const,
      plainStatus: 'Verified human',
      referenceTime: 1796700000,
      requestedAt: '2026-12-08T00:00:00.000Z',
      completedAt: '2026-12-08T00:00:01.000Z',
      calls: [
        {
          seq: 1,
          endpointTemplate: '/onchain/wallets/{address}/balances',
          path: '/onchain/wallets/11111111111111111111111111111111/balances',
          query: {},
          requestedAt: '2026-12-08T00:00:00.000Z',
          httpStatus: 200,
          durationMs: 120,
          sha256: 'abcdef0123456789abcdef0123456789abcdef0123456789abcdef0123456789',
          bytes: 512,
        },
      ],
      auditTrail: {
        pillars: {
          p1: { raw: 30, applied: 30, range: [0, 35] as [number, number] },
          p2: { raw: 28, applied: 28, range: [0, 35] as [number, number] },
          p3: { raw: 26, applied: 26, range: [0, 30] as [number, number] },
        },
      },
      notAvailable: [],
    },
  },
}))

vi.mock('@/lib/prisma', () => ({
  prisma: {
    drop: {
      findMany: async () => state.drops,
      findUnique: async () => ({ title: 'Demo Drop', slug: 'demo-drop' }),
    },
    mcpEventSubscription: {
      findUnique: async ({ where }: { where: { dedupeKey: string } }) =>
        state.subs.get(where.dedupeKey) ?? null,
      upsert: async ({
        where,
        create,
        update,
      }: {
        where: { dedupeKey: string }
        create: StoredSub
        update: Partial<StoredSub>
      }) => {
        const existing = state.subs.get(where.dedupeKey)
        const next: StoredSub = existing ? { ...existing, ...update } : create
        state.subs.set(where.dedupeKey, next)
        return next
      },
      deleteMany: async ({
        where,
      }: {
        where: { dedupeKey?: string; id?: string }
      }) => {
        let count = 0
        for (const [k, v] of state.subs.entries()) {
          if (
            (where.dedupeKey && k === where.dedupeKey) ||
            (where.id && v.id === where.id)
          ) {
            state.subs.delete(k)
            count++
          }
        }
        return { count }
      },
      findMany: async ({
        where,
      }: {
        where: { eventName: string; expiresAt: { gt: Date } }
      }) =>
        Array.from(state.subs.values()).filter(
          s => s.eventName === where.eventName && s.expiresAt > where.expiresAt.gt,
        ),
      update: async ({
        where,
        data,
      }: {
        where: { id: string }
        data: { cursor: string }
      }) => {
        for (const v of state.subs.values()) {
          if (v.id === where.id) {
            v.cursor = data.cursor
            return v
          }
        }
        throw new Error('not found')
      },
    },
  },
}))

vi.mock('@/lib/verify', async orig => ({
  ...(await orig<typeof import('@/lib/verify')>()),
  verifyWallet: async () => state.verifyResult,
}))

vi.mock('@/lib/solana-server', () => ({
  getConnection: () => ({}),
}))

import {
  decodeWebhookSecret,
  publishMcpEvent,
  validateWebhookUrl,
} from '@/lib/mcp-events'
import { createVouchMcpServer, VOUCH_APP_RESOURCE_URI } from '@/mcp/server'

function createInMemoryEventStore(): Experimental_MCPEventStore {
  const map = new Map<string, Experimental_MCPEventSubscription>()
  return {
    async get(key) {
      return map.get(key)
    },
    async getById(id) {
      for (const s of map.values()) if (s.id === id) return s
      return undefined
    },
    async set(sub) {
      map.set(sub.key, sub)
    },
    async update(key, patch) {
      const existing = map.get(key)
      if (existing) map.set(key, { ...existing, ...patch })
    },
    async delete(key) {
      map.delete(key)
    },
  }
}

/** Creates an in-memory HTTP client fetch bridging `@ai-sdk/mcp` directly to `createVouchMcpServer`. */
function createServerFetch(webhookFetch?: typeof fetch): typeof fetch {
  return (async (input: RequestInfo | URL, init?: RequestInit) => {
    const req = input instanceof Request ? input : new Request(input, init)
    const server = createVouchMcpServer({
      origin: 'https://vouch.example',
      ipHash: 'test-ip-hash',
      requestId: 'req-mcp-test',
      eventDeps: {
        fetchImpl: webhookFetch,
        allowInsecureLocalhost: true,
      },
    })
    const transport = new WebStandardStreamableHTTPServerTransport({
      sessionIdGenerator: undefined,
      enableJsonResponse: true,
    })
    await server.connect(transport)
    return transport.handleRequest(req)
  }) as typeof fetch
}

describe('Vouch MCP Apps & MCP Events server', () => {
  beforeEach(() => {
    state.subs.clear()
    process.env.GATED_SECRET_KEY = randomBytes(32).toString('base64')
  })

  it('exposes MCP App tools, ui://vouch/card.html resource, and structured wallet/drop results to @ai-sdk/mcp', async () => {
    const client = await createMCPClient({
      transport: {
        type: 'http',
        url: 'https://vouch.example/api/mcp',
        fetch: createServerFetch(),
      },
      capabilities: mcpAppClientCapabilities,
    })

    try {
      const defs = await client.listTools()
      const { modelVisible, appVisible } = splitMCPAppTools(defs)
      const names = modelVisible.tools.map(t => t.name).sort()
      expect(names).toEqual([
        'check_wallet_reputation',
        'inspect_vouch_pass',
        'list_live_drops',
      ])
      expect(appVisible.tools.map(t => t.name).sort()).toEqual(names)

      for (const tool of modelVisible.tools) {
        const ui = (tool._meta as { ui?: { resourceUri?: string } } | undefined)?.ui
        expect(ui?.resourceUri).toBe(VOUCH_APP_RESOURCE_URI)
      }

      // Read bundled MCP App HTML resource
      const appResource = await readMCPAppResource({
        client,
        uri: VOUCH_APP_RESOURCE_URI,
      })
      expect(appResource.mimeType).toBe('text/html;profile=mcp-app')
      expect(appResource.html).toContain('<!doctype html>')
      expect(appResource.html).toContain('ui/initialize')
      expect(appResource.html).not.toContain('https://esm.sh')

      // Execute check_wallet_reputation
      const tools = await client.tools()
      const checkRes = (await tools.check_wallet_reputation.execute(
        { wallet: '11111111111111111111111111111111' },
        { toolCallId: 'tc-1', messages: [], context: {} },
      )) as { structuredContent?: Record<string, unknown>; isError?: boolean }

      expect(checkRes.isError).toBeFalsy()
      expect(checkRes.structuredContent).toMatchObject({
        kind: 'wallet_check',
        score: 84,
        verdict: 'VERIFIED_HUMAN',
        plainStatus: 'Verified human',
        pillars: { holdings: 30, activity: 28, trading: 26 },
      })

      // Execute list_live_drops
      const dropsRes = (await tools.list_live_drops.execute(
        {},
        { toolCallId: 'tc-2', messages: [], context: {} },
      )) as {
        structuredContent?: {
          kind: string
          drops: Array<{
            slug: string
            dropUrl: string
            actionUrl: string
            blinkUrl: string
          }>
        }
      }

      expect(dropsRes.structuredContent?.kind).toBe('drops_feed')
      expect(dropsRes.structuredContent?.drops[0]).toMatchObject({
        slug: 'demo-drop',
        dropUrl: 'https://vouch.example/drop/demo-drop',
        actionUrl: 'https://vouch.example/api/actions/drop/demo-drop',
      })
      expect(dropsRes.structuredContent?.drops[0]?.blinkUrl).toContain(
        'https://spool-action.vercel.app/?action=solana-action:',
      )
    } finally {
      await client.close()
    }
  })

  it('completes full MCP Events lifecycle (list -> signed challenge subscribe -> signed webhook delivery -> unsubscribe) with @ai-sdk/mcp', async () => {
    const store = createInMemoryEventStore()
    const received: Array<{ name: string; data: Record<string, unknown> }> = []

    const webhookHandler = experimental_createMCPEventWebhook({
      store,
      async onEvent({ event }) {
        received.push({ name: event.name, data: event.data })
      },
    })

    // Bridge outbound server webhook fetches directly into @ai-sdk/mcp's webhook handler.
    const webhookFetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const req = input instanceof Request ? input : new Request(input, init)
      return webhookHandler(req)
    }) as typeof fetch

    const client = await createMCPClient({
      transport: {
        type: 'http',
        url: 'https://vouch.example/api/mcp',
        fetch: createServerFetch(webhookFetch),
      },
      experimental_events: { store },
    })

    try {
      // 1. Discover event catalog
      const catalog = await client.experimental_events.list()
      expect(catalog.events.map(e => e.name)).toEqual([
        'drop.claimed',
        'bot.surged',
        'drop.published',
      ])

      // 2. Subscribe (executes Standard Webhooks v1 signed verification challenge!)
      const sub = await client.experimental_events.subscribe({
        name: 'drop.claimed',
        arguments: { dropSlug: 'demo-drop' },
        delivery: {
          mode: 'webhook',
          url: 'https://hooks.partner.example/vouch',
        },
        ttlMs: 3600_000,
      })
      expect(sub.id).toMatch(/^sub_/)
      expect(sub.refreshBefore).toBeTruthy()
      expect(state.subs.size).toBe(1)

      // 3. Publish matching event -> verified by @ai-sdk/mcp webhook signature validator
      const delivery = await publishMcpEvent(
        'drop.claimed',
        {
          dropSlug: 'demo-drop',
          title: 'Demo Drop',
          wallet: '11111111111111111111111111111111',
          verdict: 'VERIFIED_HUMAN',
          priceClass: 'FACE',
          isSurge: false,
          paidLamports: '100000000',
          receiptAddress: 'Receipt11111111111111111111111111111111111',
          txSignature: 'Sig11111111111111111111111111111111111111111',
          claimedAt: '2026-12-08T07:00:00.000Z',
        },
        { fetchImpl: webhookFetch },
      )
      expect(delivery).toEqual({ delivered: 1, attempted: 1 })
      expect(received).toHaveLength(1)
      expect(received[0]?.data.dropSlug).toBe('demo-drop')

      // 4. Non-matching dropSlug is filtered out
      const skipped = await publishMcpEvent(
        'drop.claimed',
        { dropSlug: 'other-drop', title: 'Other' },
        { fetchImpl: webhookFetch },
      )
      expect(skipped).toEqual({ delivered: 0, attempted: 0 })
      expect(received).toHaveLength(1)

      // 5. Unsubscribe removes the subscription
      await client.experimental_events.unsubscribe({ id: sub.id })
      expect(state.subs.size).toBe(0)
    } finally {
      await client.close()
    }
  })

  it('rejects SSRF private webhook URLs and malformed whsec_ secrets', () => {
    expect(() =>
      validateWebhookUrl('https://169.254.169.254/latest/meta-data', {
        allowInsecureLocalhost: false,
      }),
    ).toThrow(/not allowed/i)
    expect(() =>
      validateWebhookUrl('https://10.0.0.1/hook', {
        allowInsecureLocalhost: false,
      }),
    ).toThrow(/not allowed/i)
    expect(() =>
      validateWebhookUrl('http://example.com/hook', {
        allowInsecureLocalhost: false,
      }),
    ).toThrow(/HTTPS/i)
    expect(() =>
      validateWebhookUrl('https://user:pass@example.com/hook'),
    ).toThrow(/credentials/i)
    expect(() => decodeWebhookSecret('bad_secret')).toThrow(/whsec_/i)
    expect(() => decodeWebhookSecret('whsec_c2hvcnQ=')).toThrow(/24-64 bytes/i)
  })
})
