// Feature: vouch, Property 71: A per-row simulator failure is isolated and does not stop the other rows
// **Validates: Requirements 18.7**
import bs58 from 'bs58'
import fc from 'fast-check'
import { beforeEach, describe, expect, test, vi } from 'vitest'
vi.mock('server-only', () => ({}))
const verifyWallet = vi.hoisted(() => vi.fn())
vi.mock('@/lib/verify', async () => {
  const actual = await vi.importActual<typeof import('@/lib/verify')>('@/lib/verify')
  return { ...actual, verifyWallet }
})
vi.mock('@/lib/rate-limit', () => ({
  consumeRateLimit: vi.fn(async () => ({ allowed: true, retryAfterSeconds: 0 })),
}))
vi.mock('@/lib/request', () => ({
  newRequestId: async () => 'req-test',
  apiError: (requestId: string, code: string, status: number, message: string, headers?: HeadersInit) =>
    Response.json({ requestId, code, message }, { status, headers }),
  errorResponse: (requestId: string, err: unknown) =>
    Response.json({ requestId, code: 'internal', message: String(err) }, { status: 500 }),
}))
import { POST } from '@/app/api/simulate/route'

type Failure = 'throw' | 'reject' | 'unavailable'

function scoreOf(wallet: string): number {
  let h = 0
  for (const c of wallet) h = (h * 31 + c.charCodeAt(0)) % 101
  return h
}

const walletArb = fc.uint8Array({ minLength: 32, maxLength: 32 }).map(bytes => bs58.encode(bytes))

/** 1 to 5 wallets, each paired with either success (undefined) or a failure mode. */
const planArb = fc.uniqueArray(walletArb, { minLength: 1, maxLength: 5 }).chain(wallets =>
  fc
    .array(fc.option(fc.constantFrom<Failure>('throw', 'reject', 'unavailable'), { nil: undefined }), {
      minLength: wallets.length,
      maxLength: wallets.length,
    })
    .map(modes => ({ wallets, modes })),
)

function req(body: unknown): never {
  return new Request('http://localhost/api/simulate', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  }) as never
}

beforeEach(() => {
  verifyWallet.mockReset()
})

describe('Property 71: row isolation', () => {
  test('a failing row is "Lookup unavailable" and every other row is still scored', async () => {
    await fc.assert(
      fc.asyncProperty(planArb, async ({ wallets, modes }) => {
        const modeOf = new Map(wallets.map((w, i) => [w, modes[i]]))
        verifyWallet.mockReset()
        verifyWallet.mockImplementation(async ({ wallet }: { wallet: string }) => {
          const mode = modeOf.get(wallet)
          if (mode === 'throw') throw new Error('boom')
          if (mode === 'reject') return Promise.reject(new Error('rejected'))
          if (mode === 'unavailable') return { status: 'unavailable' }
          return {
            status: 'ok',
            reused: false,
            proof: {
              id: `proof-${wallet}`,
              score: scoreOf(wallet),
              verdict: 'HUMAN',
              plainStatus: 'ok',
              calls: [{}, {}],
            },
          }
        })

        const res = await POST(req({ wallets }))
        expect(res.status).toBe(200)
        const body = await res.json()
        const rows = body.rows as Array<{
          wallet: string
          status: string
          message?: string
          score?: number
          proofId?: string
        }>

        // Every wallet is attempted and yields exactly one row, in order.
        expect(verifyWallet).toHaveBeenCalledTimes(wallets.length)
        expect(rows.map(r => r.wallet)).toEqual(wallets)

        let expectedCalls = 0
        rows.forEach((row, i) => {
          if (modes[i] === undefined) {
            expect(row.status).toBe('ok')
            expect(row.score).toBe(scoreOf(row.wallet))
            expect(row.proofId).toBe(`proof-${row.wallet}`)
            expectedCalls += 2
          } else {
            expect(row.status).toBe('unavailable')
            expect(row.message).toBe('Lookup unavailable')
            expect(row.score).toBeUndefined()
          }
        })
        expect(body.callsUsed).toBe(expectedCalls)
      }),
      { numRuns: 100 },
    )
  })
})
