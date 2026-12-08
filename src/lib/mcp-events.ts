import 'server-only'

import { createHmac, randomBytes } from 'node:crypto'
import { after } from 'next/server'
import { z } from 'zod'
import { decrypt, encrypt, sha256Hex } from '@/lib/crypto'
import { log } from '@/lib/log'
import { prisma } from '@/lib/prisma'

export const MCP_EVENTS_EXTENSION = 'io.modelcontextprotocol/events'

const DEFAULT_TTL_MS = 24 * 60 * 60 * 1000
const MIN_TTL_MS = 60 * 1000
const MAX_TTL_MS = 7 * 24 * 60 * 60 * 1000
const DELIVERY_TIMEOUT_MS = 5000

export interface McpEventDefinition {
  name: McpEventName
  description: string
  delivery: ['webhook']
  inputSchema: Record<string, unknown>
  payloadSchema: Record<string, unknown>
}

export type McpEventName = 'drop.claimed' | 'bot.surged' | 'drop.published'

export const MCP_EVENTS_CATALOG: readonly McpEventDefinition[] = [
  {
    name: 'drop.claimed',
    description:
      'Fired when an on-chain Solana claim receipt is confirmed for a Vouch drop.',
    delivery: ['webhook'],
    inputSchema: {
      type: 'object',
      properties: {
        dropSlug: {
          type: 'string',
          description: 'Optional drop slug to filter claim notifications.',
        },
      },
      additionalProperties: false,
    },
    payloadSchema: {
      type: 'object',
      properties: {
        dropSlug: { type: 'string' },
        title: { type: 'string' },
        wallet: { type: 'string' },
        verdict: {
          type: 'string',
          enum: ['VERIFIED_HUMAN', 'NEW_EXPLORER', 'SUSPECTED_BOT'],
        },
        priceClass: { type: 'string' },
        isSurge: { type: 'boolean' },
        paidLamports: { type: 'string' },
        receiptAddress: { type: 'string' },
        txSignature: { type: 'string' },
        claimedAt: { type: 'string', format: 'date-time' },
      },
      required: [
        'dropSlug',
        'title',
        'wallet',
        'verdict',
        'priceClass',
        'isSurge',
        'paidLamports',
        'receiptAddress',
        'txSignature',
        'claimedAt',
      ],
    },
  },
  {
    name: 'bot.surged',
    description:
      'Fired when an automated or low-authenticity wallet triggers surge pricing, funding the Verified Fan Cashback Pool.',
    delivery: ['webhook'],
    inputSchema: {
      type: 'object',
      properties: {
        dropSlug: {
          type: 'string',
          description: 'Optional drop slug to filter surge notifications.',
        },
      },
      additionalProperties: false,
    },
    payloadSchema: {
      type: 'object',
      properties: {
        dropSlug: { type: 'string' },
        title: { type: 'string' },
        wallet: { type: 'string' },
        priceClass: { type: 'string' },
        paidLamports: { type: 'string' },
        receiptAddress: { type: 'string' },
        txSignature: { type: 'string' },
        claimedAt: { type: 'string', format: 'date-time' },
      },
      required: [
        'dropSlug',
        'title',
        'wallet',
        'priceClass',
        'paidLamports',
        'receiptAddress',
        'txSignature',
        'claimedAt',
      ],
    },
  },
  {
    name: 'drop.published',
    description:
      'Fired when a creator confirms and publishes a new anti-bot drop on Solana.',
    delivery: ['webhook'],
    inputSchema: {
      type: 'object',
      properties: {
        creatorWallet: {
          type: 'string',
          description: 'Optional creator wallet address filter.',
        },
      },
      additionalProperties: false,
    },
    payloadSchema: {
      type: 'object',
      properties: {
        dropSlug: { type: 'string' },
        title: { type: 'string' },
        type: { type: 'string', enum: ['WAITLIST', 'EVENT_PASS'] },
        creatorWallet: { type: 'string' },
        maxSupply: { type: 'integer' },
        basePriceLamports: { type: 'string' },
        onchainAddress: { type: 'string' },
        publishedAt: { type: 'string', format: 'date-time' },
      },
      required: [
        'dropSlug',
        'title',
        'type',
        'creatorWallet',
        'maxSupply',
        'basePriceLamports',
        'onchainAddress',
        'publishedAt',
      ],
    },
  },
] as const

const EVENT_NAMES = new Set<string>(MCP_EVENTS_CATALOG.map(e => e.name))

const dropSlugFilterSchema = z
  .object({ dropSlug: z.string().min(1).max(64).optional() })
  .strict()

const creatorWalletFilterSchema = z
  .object({ creatorWallet: z.string().min(32).max(64).optional() })
  .strict()

export class McpEventError extends Error {
  readonly code: number
  constructor(code: number, message: string) {
    super(message)
    this.code = code
  }
}

export function isMcpEventName(name: string): name is McpEventName {
  return EVENT_NAMES.has(name)
}

/** Validates a Standard Webhooks `whsec_` signing secret (24-64 random bytes, base64). */
export function decodeWebhookSecret(secret: string): Buffer {
  if (!secret.startsWith('whsec_')) {
    throw new McpEventError(
      -32602,
      'Webhook signing secret must start with "whsec_".',
    )
  }
  const encoded = secret.slice(6)
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(encoded)) {
    throw new McpEventError(
      -32602,
      'Webhook signing secret must be valid base64 after "whsec_".',
    )
  }
  const bytes = Buffer.from(encoded, 'base64')
  if (bytes.length < 24 || bytes.length > 64) {
    throw new McpEventError(
      -32602,
      'Webhook signing secret must decode to 24-64 bytes.',
    )
  }
  return bytes
}

function isBlockedPrivateHost(hostname: string, allowLoopback: boolean): boolean {
  const host = hostname.toLowerCase().replace(/^\[|\]$/g, '')
  if (host === '127.0.0.1' || host === '::1') return !allowLoopback
  if (host === 'localhost' || host.endsWith('.localhost')) return true
  if (host === '0.0.0.0' || host === '::') return true
  if (/^127\./.test(host)) return !allowLoopback
  if (/^10\./.test(host)) return true
  if (/^169\.254\./.test(host)) return true
  if (/^192\.168\./.test(host)) return true
  if (/^172\.(1[6-9]|2\d|3[01])\./.test(host)) return true
  if (/^(fc|fd|fe80)/i.test(host)) return true
  return false
}

/** Validates webhook delivery URLs against SSRF and insecure schemes. */
export function validateWebhookUrl(
  rawUrl: string,
  options?: { allowInsecureLocalhost?: boolean },
): URL {
  let url: URL
  try {
    url = new URL(rawUrl)
  } catch {
    throw new McpEventError(-32602, 'Invalid webhook URL.')
  }
  if (url.username || url.password || url.hash) {
    throw new McpEventError(
      -32602,
      'Webhook URL must not include credentials or a fragment.',
    )
  }
  const allowLoopback =
    options?.allowInsecureLocalhost ?? process.env.NODE_ENV !== 'production'
  const isLocalHttp =
    allowLoopback &&
    url.protocol === 'http:' &&
    (url.hostname === '127.0.0.1' || url.hostname === '[::1]')

  if (url.protocol !== 'https:' && !isLocalHttp) {
    throw new McpEventError(-32602, 'Webhook URL must use HTTPS.')
  }
  if (isBlockedPrivateHost(url.hostname, allowLoopback)) {
    throw new McpEventError(
      -32602,
      'Webhook URL host is not allowed.',
    )
  }
  return url
}

/** Computes a Standard Webhooks v1 signature (`v1,<base64>`). */
export function signStandardWebhook(args: {
  id: string
  timestamp: string
  body: string
  secret: string
}): string {
  const secretBytes = decodeWebhookSecret(args.secret)
  const mac = createHmac('sha256', secretBytes)
    .update(`${args.id}.${args.timestamp}.${args.body}`, 'utf8')
    .digest('base64')
  return `v1,${mac}`
}

function canonicalFilterArgs(
  name: McpEventName,
  rawArgs: unknown,
): Record<string, string> {
  const input = rawArgs ?? {}
  if (name === 'drop.claimed' || name === 'bot.surged') {
    const parsed = dropSlugFilterSchema.safeParse(input)
    if (!parsed.success) {
      throw new McpEventError(
        -32602,
        'Event arguments only accept optional { dropSlug: string }.',
      )
    }
    return parsed.data.dropSlug ? { dropSlug: parsed.data.dropSlug } : {}
  }
  const parsed = creatorWalletFilterSchema.safeParse(input)
  if (!parsed.success) {
    throw new McpEventError(
      -32602,
      'Event arguments only accept optional { creatorWallet: string }.',
    )
  }
  return parsed.data.creatorWallet
    ? { creatorWallet: parsed.data.creatorWallet }
    : {}
}

function buildDedupeKey(
  name: McpEventName,
  args: Record<string, string>,
  deliveryUrl: string,
): string {
  const sortedArgs = Object.fromEntries(
    Object.entries(args).sort(([a], [b]) => a.localeCompare(b)),
  )
  return sha256Hex(JSON.stringify({ name, arguments: sortedArgs, deliveryUrl }))
}

export const subscribeParamsSchema = z.object({
  name: z.string().min(1),
  arguments: z.record(z.string(), z.unknown()).optional(),
  delivery: z.object({
    mode: z.literal('webhook'),
    url: z.string().min(1),
    secret: z.string().min(1),
  }),
  cursor: z.string().nullable().optional(),
  ttlMs: z.number().int().positive().optional(),
  maxAgeMs: z.number().int().nonnegative().optional(),
})

export const unsubscribeParamsSchema = z.union([
  z.object({
    name: z.string().min(1),
    arguments: z.record(z.string(), z.unknown()).optional(),
    delivery: z.object({
      mode: z.literal('webhook'),
      url: z.string().min(1),
    }),
  }),
  z.object({
    id: z.string().min(1),
  }),
])

export interface SubscribeMcpEventResult {
  id: string
  refreshBefore: string
  cursor: string
  truncated: boolean
}

export interface McpEventDeps {
  fetchImpl?: typeof fetch
  allowInsecureLocalhost?: boolean
}

/**
 * Registers or refreshes an MCP Events webhook subscription (SEP-3415).
 * Runs the Standard Webhooks signed verification challenge before storing.
 */
export async function subscribeMcpEvent(
  rawParams: unknown,
  deps?: McpEventDeps,
): Promise<SubscribeMcpEventResult> {
  const parsed = subscribeParamsSchema.safeParse(rawParams)
  if (!parsed.success) {
    throw new McpEventError(
      -32602,
      'Invalid events/subscribe params: expected { name, delivery: { mode: "webhook", url, secret } }.',
    )
  }
  const { name, delivery, ttlMs } = parsed.data
  if (!isMcpEventName(name)) {
    throw new McpEventError(-32602, `Unknown MCP event: ${name}`)
  }

  const filterArgs = canonicalFilterArgs(name, parsed.data.arguments)
  const url = validateWebhookUrl(delivery.url, {
    allowInsecureLocalhost: deps?.allowInsecureLocalhost,
  })
  decodeWebhookSecret(delivery.secret)

  const dedupeKey = buildDedupeKey(name, filterArgs, url.href)
  const existing = await prisma.mcpEventSubscription.findUnique({
    where: { dedupeKey },
    select: { id: true, cursor: true },
  })
  const subscriptionId =
    existing?.id ?? `sub_${randomBytes(12).toString('hex')}`

  // Challenge-response verification handshake (matches @ai-sdk/mcp createMCPEventWebhook).
  const challenge = randomBytes(16).toString('hex')
  const body = JSON.stringify({ type: 'verification', challenge })
  const msgId = `msg_${randomBytes(12).toString('hex')}`
  const timestamp = String(Math.floor(Date.now() / 1000))
  const signature = signStandardWebhook({
    id: msgId,
    timestamp,
    body,
    secret: delivery.secret,
  })

  const fetchFn = deps?.fetchImpl ?? fetch
  let verifyRes: Response
  try {
    verifyRes = await fetchFn(url.href, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-MCP-Subscription-Id': subscriptionId,
        'webhook-id': msgId,
        'webhook-timestamp': timestamp,
        'webhook-signature': signature,
      },
      body,
      redirect: 'error',
      signal: AbortSignal.timeout(DELIVERY_TIMEOUT_MS),
    })
  } catch {
    throw new McpEventError(
      -32001,
      'Webhook verification challenge failed to reach the callback URL.',
    )
  }

  if (!verifyRes.ok) {
    throw new McpEventError(
      -32001,
      `Webhook verification endpoint rejected challenge with HTTP ${verifyRes.status}.`,
    )
  }

  let verifyJson: unknown
  try {
    verifyJson = await verifyRes.json()
  } catch {
    throw new McpEventError(
      -32001,
      'Webhook verification endpoint did not return valid JSON.',
    )
  }
  if (
    !verifyJson ||
    typeof verifyJson !== 'object' ||
    (verifyJson as { challenge?: unknown }).challenge !== challenge
  ) {
    throw new McpEventError(
      -32001,
      'Webhook verification endpoint did not echo the expected challenge.',
    )
  }

  const clampedTtl = Math.min(
    Math.max(ttlMs ?? DEFAULT_TTL_MS, MIN_TTL_MS),
    MAX_TTL_MS,
  )
  const expiresAt = new Date(Date.now() + clampedTtl)
  const cursor = parsed.data.cursor ?? existing?.cursor ?? '0'
  const encrypted = encrypt(delivery.secret, subscriptionId)

  await prisma.mcpEventSubscription.upsert({
    where: { dedupeKey },
    create: {
      id: subscriptionId,
      dedupeKey,
      eventName: name,
      arguments: filterArgs,
      deliveryUrl: url.href,
      secretCiphertext: encrypted.ciphertext,
      secretIv: encrypted.iv,
      secretTag: encrypted.tag,
      cursor,
      expiresAt,
    },
    update: {
      secretCiphertext: encrypted.ciphertext,
      secretIv: encrypted.iv,
      secretTag: encrypted.tag,
      cursor,
      expiresAt,
    },
  })

  return {
    id: subscriptionId,
    refreshBefore: expiresAt.toISOString(),
    cursor,
    truncated: false,
  }
}

/** Terminates an MCP Events subscription (idempotent). */
export async function unsubscribeMcpEvent(
  rawParams: unknown,
): Promise<Record<string, never>> {
  const parsed = unsubscribeParamsSchema.safeParse(rawParams)
  if (!parsed.success) {
    throw new McpEventError(-32602, 'Invalid events/unsubscribe params.')
  }
  if ('id' in parsed.data) {
    await prisma.mcpEventSubscription.deleteMany({
      where: { id: parsed.data.id },
    })
    return {}
  }
  const { name, delivery } = parsed.data
  if (!isMcpEventName(name)) return {}
  const filterArgs = canonicalFilterArgs(name, parsed.data.arguments)
  const dedupeKey = buildDedupeKey(name, filterArgs, delivery.url)
  await prisma.mcpEventSubscription.deleteMany({
    where: { dedupeKey },
  })
  return {}
}

function subscriptionMatches(
  eventName: McpEventName,
  subArgs: unknown,
  data: Record<string, unknown>,
): boolean {
  if (!subArgs || typeof subArgs !== 'object') return true
  const filter = subArgs as Record<string, unknown>
  if (eventName === 'drop.claimed' || eventName === 'bot.surged') {
    if (typeof filter.dropSlug === 'string' && filter.dropSlug !== data.dropSlug)
      return false
  }
  if (eventName === 'drop.published') {
    if (
      typeof filter.creatorWallet === 'string' &&
      filter.creatorWallet !== data.creatorWallet
    )
      return false
  }
  return true
}

/**
 * Dispatches a Standard Webhooks v1 signed MCP Event to all matching active subscriptions.
 * Never throws; failed deliveries are logged and 410 Gone subscriptions are cleaned up.
 */
export async function publishMcpEvent(
  eventName: McpEventName,
  data: Record<string, unknown>,
  deps?: McpEventDeps,
): Promise<{ delivered: number; attempted: number }> {
  const now = new Date()
  let subs: {
    id: string
    arguments: unknown
    deliveryUrl: string
    secretCiphertext: Uint8Array
    secretIv: Uint8Array
    secretTag: Uint8Array
  }[]
  try {
    subs = await prisma.mcpEventSubscription.findMany({
      where: { eventName, expiresAt: { gt: now } },
      select: {
        id: true,
        arguments: true,
        deliveryUrl: true,
        secretCiphertext: true,
        secretIv: true,
        secretTag: true,
      },
      take: 100,
    })
  } catch (err) {
    log.warn('mcp_event_query_failed', {
      event: 'mcp_event_query_failed',
      eventName,
      error: err instanceof Error ? err.message : String(err),
    })
    return { delivered: 0, attempted: 0 }
  }

  const matching = subs.filter(s =>
    subscriptionMatches(eventName, s.arguments, data),
  )
  if (matching.length === 0) return { delivered: 0, attempted: 0 }

  const fetchFn = deps?.fetchImpl ?? fetch
  const eventId = `evt_${randomBytes(12).toString('hex')}`
  const cursor = String(Date.now())
  const timestampIso = now.toISOString()
  const body = JSON.stringify({
    eventId,
    name: eventName,
    timestamp: timestampIso,
    data,
    cursor,
  })
  const webhookTimestamp = String(Math.floor(now.getTime() / 1000))

  let delivered = 0
  await Promise.all(
    matching.map(async sub => {
      try {
        const secret = decrypt(
          {
            ciphertext: sub.secretCiphertext,
            iv: sub.secretIv,
            tag: sub.secretTag,
          },
          sub.id,
        )
        const signature = signStandardWebhook({
          id: eventId,
          timestamp: webhookTimestamp,
          body,
          secret,
        })
        const res = await fetchFn(sub.deliveryUrl, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-MCP-Subscription-Id': sub.id,
            'webhook-id': eventId,
            'webhook-timestamp': webhookTimestamp,
            'webhook-signature': signature,
          },
          body,
          redirect: 'error',
          signal: AbortSignal.timeout(DELIVERY_TIMEOUT_MS),
        })
        if (res.status === 410) {
          await prisma.mcpEventSubscription
            .deleteMany({ where: { id: sub.id } })
            .catch(() => {})
          return
        }
        if (res.ok) {
          delivered++
          await prisma.mcpEventSubscription
            .update({ where: { id: sub.id }, data: { cursor } })
            .catch(() => {})
        }
      } catch (err) {
        log.warn('mcp_event_delivery_failed', {
          event: 'mcp_event_delivery_failed',
          eventName,
          subscriptionId: sub.id,
          error: err instanceof Error ? err.message : String(err),
        })
      }
    }),
  )

  return { delivered, attempted: matching.length }
}

/**
 * Schedules a non-blocking MCP Event dispatch via Next.js `after()` when inside a request
 * scope, falling back to a detached promise in unit tests.
 */
export function emitMcpEvent(
  eventName: McpEventName,
  data: Record<string, unknown>,
): void {
  const run = () => {
    void publishMcpEvent(eventName, data)
  }
  try {
    after(run)
  } catch {
    run()
  }
}
