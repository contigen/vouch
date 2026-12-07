// Feature: vouch, Property 57: Every Action response, regardless of outcome, carries the full required header set
// **Validates: Requirements 13.10, 13.11**
import { describe, expect, it, vi } from 'vitest'
import fc from 'fast-check'
import bs58 from 'bs58'
import { arbSolanaAddress } from '../arbitraries'

const h = vi.hoisted(() => ({
  drop: null as unknown,
  dbThrows: false,
  rate: { allowed: true, retryAfterSeconds: 5 } as { allowed: boolean; retryAfterSeconds: number },
  pipeline: { status: 'ok' } as Record<string, unknown>,
  pipelineThrows: false,
}))

vi.mock('server-only', () => ({}))
vi.mock('@/lib/request', () => ({ newRequestId: async () => 'req-p57' }))
vi.mock('@/lib/verify', () => ({
  isValidWallet: (s: string) => {
    try {
      return bs58.decode(s).length === 32
    } catch {
      return false
    }
  },
}))
vi.mock('@/lib/rate-limit', () => ({ consumeRateLimit: async () => h.rate }))
vi.mock('@/lib/claim-pipeline', () => ({
  runClaimPipeline: async () => {
    if (h.pipelineThrows) throw new Error('boom')
    return h.pipeline
  },
}))
vi.mock('@/lib/prisma', () => ({
  prisma: {
    drop: {
      findUnique: async () => {
        if (h.dbThrows) throw new Error('db down')
        return h.drop
      },
    },
  },
}))

import { ACTIONS_HEADERS, ACTION_VERSION, DEVNET_CAIP2 } from '@/lib/actions-headers'
import { GET, OPTIONS, POST } from '@/app/api/actions/drop/[slug]/route'

const REASONS = [
  'invalid_wallet',
  'drop_not_found',
  'closed',
  'sold_out',
  'already_claimed',
  'insufficient_funds',
  'unsupported_offer',
  'busy',
  'rate_limited',
  'unavailable',
] as const

function assertHeaders(res: Response) {
  expect(res.headers.get('access-control-allow-origin')).toBe('*')
  expect(res.headers.get('access-control-allow-methods')).toBe(ACTIONS_HEADERS['Access-Control-Allow-Methods'])
  expect(res.headers.get('access-control-allow-headers')).toBe(ACTIONS_HEADERS['Access-Control-Allow-Headers'])
  const expose = res.headers.get('access-control-expose-headers') ?? ''
  expect(expose).toContain('X-Action-Version')
  expect(expose).toContain('X-Blockchain-Ids')
  expect(res.headers.get('x-action-version')).toBe(ACTION_VERSION)
  expect(res.headers.get('x-blockchain-ids')).toBe(DEVNET_CAIP2)
  expect(DEVNET_CAIP2).toMatch(/^solana:/)
}

const ctx = (slug: string) => ({ params: Promise.resolve({ slug }) })
const req = (body: string, ip: string, contentLength?: number) => {
  const headers: Record<string, string> = { 'x-forwarded-for': ip, 'content-type': 'application/json' }
  if (contentLength !== undefined) headers['content-length'] = String(contentLength)
  return new Request('http://localhost/api/actions/drop/x', { method: 'POST', body, headers }) as never
}
const getReq = () => {
  const r = new Request('http://localhost/api/actions/drop/x') as Request & { nextUrl: URL }
  r.nextUrl = new URL(r.url)
  return r as never
}

const arbSlug = fc.oneof(fc.stringMatching(/^[a-z0-9][a-z0-9-]{2,20}$/), fc.string({ maxLength: 12 }))
const arbIp = fc.ipV4()

const arbScenario = fc.oneof(
  fc.record({ kind: fc.constant('options' as const) }),
  fc.record({
    kind: fc.constant('get' as const),
    slug: arbSlug,
    found: fc.boolean(),
    dbThrows: fc.boolean(),
    title: fc.string({ minLength: 1, maxLength: 40 }),
    description: fc.string({ maxLength: 120 }),
    price: fc.bigInt({ min: 0n, max: 10_000_000_000n }),
  }),
  fc.record({
    kind: fc.constant('post' as const),
    slug: arbSlug,
    ip: arbIp,
    body: fc.oneof(
      arbSolanaAddress.map((a) => JSON.stringify({ account: a })),
      fc.string({ maxLength: 40 }),
      fc.constant(JSON.stringify({ account: 'not-a-wallet' })),
      fc.constant('x'.repeat(5000)),
    ),
    declared: fc.option(fc.integer({ min: 0, max: 10_000 }), { nil: undefined }),
    rateAllowed: fc.boolean(),
    reason: fc.constantFrom(...REASONS),
    retry: fc.option(fc.integer({ min: 1, max: 600 }), { nil: undefined }),
    ok: fc.boolean(),
    throws: fc.boolean(),
  }),
)

describe('Property 57: Action responses always carry the full header set', () => {
  it('holds for OPTIONS, GET and POST across success, refusal and failure outcomes', async () => {
    await fc.assert(
      fc.asyncProperty(arbScenario, async (s) => {
        if (s.kind === 'options') {
          const res = await OPTIONS()
          expect(res.status).toBe(204)
          assertHeaders(res)
          return
        }
        if (s.kind === 'get') {
          h.dbThrows = s.dbThrows
          h.drop = s.found
            ? {
                title: s.title,
                description: s.description,
                type: 'FREE',
                status: 'ACTIVE',
                basePriceLamports: s.price,
                deletedAt: null,
              }
            : null
          assertHeaders(await GET(getReq(), ctx(s.slug)))
          return
        }
        h.rate = { allowed: s.rateAllowed, retryAfterSeconds: 7 }
        h.pipelineThrows = s.throws
        h.pipeline = s.ok
          ? { status: 'ok', transactionBase64: 'AAAA', message: 'ok' }
          : { status: 'refused', reason: s.reason, message: 'no', retryAfterSeconds: s.retry }
        assertHeaders(await POST(req(s.body, s.ip, s.declared), ctx(s.slug)))
      }),
      { numRuns: 100 },
    )
  })
})
