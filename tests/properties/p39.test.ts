// Feature: vouch, Property 39: Proof reuse is exactly the freshness-window predicate
// **Validates: Requirements 6.7**
import { describe, expect, it, vi } from 'vitest'
import fc from 'fast-check'

vi.mock('server-only', () => ({}))
vi.mock('@/lib/prisma', () => ({ prisma: {} }))

import type { CgCall } from '@/lib/coingecko'
import {
  verifyWallet,
  type NewProof,
  type ProofSummary,
  type VerifyArgs,
  type VerifyDeps,
  type VerifyStore,
} from '@/lib/verify'

const WALLET = '11111111111111111111111111111112'
const NOW = 1_800_000_000_000

const args: VerifyArgs = {
  wallet: WALLET,
  source: 'WEB',
  requestId: 'req-p39',
  ipHash: 'iphash',
}

function call(seq: number): CgCall {
  return {
    seq,
    endpointTemplate: '/t',
    path: '/p',
    query: {},
    requestedAt: '2026-12-01T00:00:00.000Z',
    httpStatus: 200,
    durationMs: 5,
    sha256: 'ab'.repeat(32),
    bytes: 2,
    body: new TextEncoder().encode('{}'),
  }
}

const emptyFetch = async () => ({
  balances: [],
  transfers: [],
  trades: [],
  pnl: [],
  calls: [call(0), call(1), call(2), call(3)],
  truncation: { holdings: false, transfers: false, trades: false, pnl: false },
})

function setup(ageMs: number, freshnessSeconds: number) {
  const completedAt = NOW - ageMs
  const stored: ProofSummary = {
    id: 'stored',
    walletAddress: WALLET,
    source: 'WEB',
    scorerVersion: 'v',
    score: 42,
    verdict: 'VERIFIED_HUMAN',
    plainStatus: 'x',
    referenceTime: Math.floor(completedAt / 1000),
    requestedAt: new Date(completedAt - 3000).toISOString(),
    completedAt: new Date(completedAt).toISOString(),
    calls: [],
    auditTrail: {} as ProofSummary['auditTrail'],
    notAvailable: [],
  }
  let lease = false
  const store: VerifyStore = {
    // Models the database predicate: completedAt >= notBefore.
    findFreshProof: vi.fn(async (_w: string, notBefore: Date) =>
      completedAt >= notBefore.getTime() ? stored : null,
    ),
    acquireLease: vi.fn(async () => {
      if (lease) return false
      lease = true
      return true
    }),
    releaseLease: vi.fn(async () => {
      lease = false
    }),
    saveProof: vi.fn(async (p: NewProof): Promise<ProofSummary> => ({
      ...stored,
      id: 'new',
      score: p.score,
      verdict: p.verdict,
      requestedAt: p.requestedAt.toISOString(),
      completedAt: p.completedAt.toISOString(),
      auditTrail: p.auditTrail,
      notAvailable: p.auditTrail.notAvailable,
    })),
    purgeExpiredSnapshots: vi.fn(async () => undefined),
    recordEvent: vi.fn(async () => undefined),
  }
  const deps: VerifyDeps = {
    store,
    consumeRateLimit: vi.fn(async () => ({ allowed: true as const })),
    verifyFetch: vi.fn(emptyFetch),
    now: () => NOW,
    sleep: async () => undefined,
    freshnessSeconds: () => freshnessSeconds,
    storeSnapshots: () => false,
    newHolderId: () => 'holder',
  }
  return { stored, deps }
}

describe('Property 39: proof reuse is exactly the freshness-window predicate', () => {
  it('reuses a stored proof iff its age is within the freshness window', async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.integer({ min: 1, max: 3600 }),
        fc.integer({ min: 0, max: 7_300_000 }),
        fc.option(fc.constantFrom(-1, 0, 1), { nil: undefined }),
        async (freshnessSeconds, rawAge, boundaryOffset) => {
          const ageMs =
            boundaryOffset === undefined
              ? rawAge
              : freshnessSeconds * 1000 + boundaryOffset
          const { stored, deps } = setup(ageMs, freshnessSeconds)
          const r = await verifyWallet(args, deps)
          expect(r.status).toBe('ok')
          if (r.status !== 'ok') return
          const expectFresh = ageMs <= freshnessSeconds * 1000
          expect(r.reused).toBe(expectFresh)
          expect(vi.mocked(deps.verifyFetch).mock.calls.length).toBe(
            expectFresh ? 0 : 1,
          )
          if (expectFresh) {
            // Original timestamps are preserved (R5.7).
            expect(r.proof.id).toBe(stored.id)
            expect(r.proof.requestedAt).toBe(stored.requestedAt)
            expect(r.proof.completedAt).toBe(stored.completedAt)
          }
        },
      ),
      { numRuns: 100 },
    )
  })

  it('looks up proofs no older than exactly now minus the window', async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.integer({ min: 1, max: 86_400 }),
        async freshnessSeconds => {
          const { deps } = setup(0, freshnessSeconds)
          await verifyWallet(args, deps)
          const [wallet, notBefore, now] = vi.mocked(deps.store.findFreshProof)
            .mock.calls[0]!
          expect(wallet).toBe(WALLET)
          expect(notBefore.getTime()).toBe(NOW - freshnessSeconds * 1000)
          expect(now.getTime()).toBe(NOW)
        },
      ),
      { numRuns: 100 },
    )
  })
})
