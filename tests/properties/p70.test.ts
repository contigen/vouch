// Feature: vouch, Property 70: The Bot Simulator scores exactly the requested wallets, with a bounded count, and never from a fixed or random score
// **Validates: Requirements 18.1, 18.3, 18.6**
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

/** Deterministic score derived from the wallet, so a fixed or random score is detectable. */
function scoreOf(wallet: string): number {
  let h = 0
  for (const c of wallet) h = (h * 31 + c.charCodeAt(0)) % 101
  return h
}

const walletArb = fc
  .uint8Array({ minLength: 32, maxLength: 32 })
  .map(bytes => bs58.encode(bytes))

function req(body: unknown): never {
  return new Request('http://localhost/api/simulate', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  }) as never
}

beforeEach(() => {
  verifyWallet.mockReset()
  verifyWallet.mockImplementation(async ({ wallet }: { wallet: string }) => ({
    status: 'ok',
    reused: false,
    proof: {
      id: `proof-${wallet}`,
      score: scoreOf(wallet),
      verdict: 'HUMAN',
      plainStatus: 'ok',
      calls: [{}, {}],
    },
  }))
})

describe('Property 70: simulator wallet selection', () => {
  test('scores exactly the supplied wallets, each from its own verification', async () => {
    await fc.assert(
      fc.asyncProperty(fc.uniqueArray(walletArb, { minLength: 1, maxLength: 5 }), async wallets => {
        verifyWallet.mockClear()
        const res = await POST(req({ wallets }))
        expect(res.status).toBe(200)
        const body = await res.json()
        expect(body.generated).toBe(false)
        expect(body.rows.map((r: { wallet: string }) => r.wallet)).toEqual(wallets)
        expect(verifyWallet).toHaveBeenCalledTimes(wallets.length)
        expect(verifyWallet.mock.calls.map(c => c[0].wallet)).toEqual(wallets)
        for (const row of body.rows) {
          expect(row.label).toBe('Simulated test wallet')
          expect(row.score).toBe(scoreOf(row.wallet))
        }
      }),
      { numRuns: 100 },
    )
  })

  test('with no wallets it generates exactly five distinct valid wallets and scores each', async () => {
    await fc.assert(
      fc.asyncProperty(fc.constant(null), async () => {
        verifyWallet.mockClear()
        const res = await POST(req({}))
        const body = await res.json()
        const rows = body.rows as { wallet: string; score: number }[]
        expect(body.generated).toBe(true)
        expect(rows).toHaveLength(5)
        expect(new Set(rows.map(r => r.wallet)).size).toBe(5)
        expect(verifyWallet).toHaveBeenCalledTimes(5)
        for (const r of rows) {
          expect(bs58.decode(r.wallet)).toHaveLength(32)
          expect(r.score).toBe(scoreOf(r.wallet))
        }
      }),
      { numRuns: 100 },
    )
  })

  test('more than five wallets is rejected before any scoring', async () => {
    await fc.assert(
      fc.asyncProperty(fc.uniqueArray(walletArb, { minLength: 6, maxLength: 12 }), async wallets => {
        verifyWallet.mockClear()
        const res = await POST(req({ wallets }))
        expect(res.status).toBe(400)
        expect(verifyWallet).not.toHaveBeenCalled()
      }),
      { numRuns: 100 },
    )
  })
})
