// Feature: vouch, Property 40: Concurrent verifications for one wallet collapse into one call set
// **Validates: Requirements 6.8**
import { describe, expect, it, vi } from 'vitest'
import fc from 'fast-check'

vi.mock('server-only', () => ({}))
vi.mock('@/lib/prisma', () => ({ prisma: {} }))

import type { CgCall } from '@/lib/coingecko'
import type {
  NewProof,
  ProofSummary,
  VerifyArgs,
  VerifyDeps,
  VerifyStore,
} from '@/lib/verify'

const WALLET = '11111111111111111111111111111112'
const NOW = 1_800_000_000_000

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

const fetched = {
  balances: [],
  transfers: [],
  trades: [],
  pnl: [],
  calls: [call(0), call(1), call(2), call(3)],
  truncation: { holdings: false, transfers: false, trades: false, pnl: false },
}

/** A store shared by every simulated instance, with a real lease and one proof slot. */
function sharedStore() {
  let lease: string | null = null
  let proof: ProofSummary | null = null
  let saves = 0
  const store: VerifyStore = {
    findFreshProof: async () => proof,
    acquireLease: async (_w, holderId) => {
      if (lease !== null) return false
      lease = holderId
      return true
    },
    releaseLease: async (_w, holderId) => {
      if (lease === holderId) lease = null
    },
    saveProof: async (p: NewProof) => {
      saves++
      proof = {
        id: `proof-${saves}`,
        walletAddress: p.walletAddress,
        source: p.source,
        scorerVersion: p.scorerVersion,
        score: p.score,
        verdict: p.verdict,
        plainStatus: 'x',
        referenceTime: p.referenceTime,
        requestedAt: p.requestedAt.toISOString(),
        completedAt: p.completedAt.toISOString(),
        calls: [],
        auditTrail: p.auditTrail,
        notAvailable: p.auditTrail.notAvailable,
      }
      return proof
    },
    purgeExpiredSnapshots: async () => undefined,
    recordEvent: async () => undefined,
  }
  return { store, saves: () => saves }
}

function makeDeps(
  store: VerifyStore,
  verifyFetch: VerifyDeps['verifyFetch'],
  holder: string,
): VerifyDeps {
  return {
    store,
    consumeRateLimit: vi.fn(async () => ({ allowed: true as const })),
    verifyFetch,
    now: () => NOW,
    sleep: async () => {
      // Yield so the lease holder can finish.
      await new Promise(r => setTimeout(r, 1))
    },
    freshnessSeconds: () => 600,
    storeSnapshots: () => false,
    newHolderId: () => holder,
  }
}

const argsFor = (i: number): VerifyArgs => ({
  wallet: WALLET,
  source: 'WEB',
  requestId: `req-${i}`,
  ipHash: `ip-${i}`,
})

describe('Property 40: concurrent verifications for one wallet collapse into one call set', () => {
  it('N concurrent calls in one instance make one fetch and share one proof', async () => {
    const { verifyWallet } = await import('@/lib/verify')
    await fc.assert(
      fc.asyncProperty(fc.integer({ min: 2, max: 12 }), async n => {
        const { store, saves } = sharedStore()
        let release!: () => void
        const gate = new Promise<void>(r => (release = r))
        const verifyFetch = vi.fn(async () => {
          await gate
          return fetched
        })
        const deps = makeDeps(store, verifyFetch as VerifyDeps['verifyFetch'], 'h')
        const pending = Array.from({ length: n }, (_, i) =>
          verifyWallet(argsFor(i), deps),
        )
        await new Promise(r => setTimeout(r, 5))
        release()
        const results = await Promise.all(pending)

        expect(verifyFetch).toHaveBeenCalledTimes(1)
        expect(saves()).toBe(1)
        const ids = new Set<string>()
        let originals = 0
        for (const r of results) {
          expect(r.status).toBe('ok')
          if (r.status !== 'ok') continue
          ids.add(r.proof.id)
          if (!r.reused) originals++
        }
        expect(ids.size).toBe(1)
        expect(originals).toBe(1)
      }),
      { numRuns: 100 },
    )
  })

  it('concurrent calls across instances collapse via the lease', async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.integer({ min: 2, max: 5 }),
        fc.integer({ min: 1, max: 3 }),
        async (instances, perInstance) => {
          const { store, saves } = sharedStore()
          let release!: () => void
          const gate = new Promise<void>(r => (release = r))
          const verifyFetch = vi.fn(async () => {
            await gate
            return fetched
          })
          const pending: Promise<unknown>[] = []
          const all: { status: string; proofId?: string }[] = []
          for (let i = 0; i < instances; i++) {
            // A fresh module copy has its own in-flight map, like a separate server instance.
            vi.resetModules()
            const mod = await import('@/lib/verify')
            const deps = makeDeps(
              store,
              verifyFetch as VerifyDeps['verifyFetch'],
              `holder-${i}`,
            )
            for (let j = 0; j < perInstance; j++) {
              pending.push(
                mod.verifyWallet(argsFor(i * 10 + j), deps).then(r => {
                  all.push({
                    status: r.status,
                    proofId: r.status === 'ok' ? r.proof.id : undefined,
                  })
                }),
              )
            }
          }
          await new Promise(r => setTimeout(r, 10))
          release()
          await Promise.all(pending)

          expect(verifyFetch).toHaveBeenCalledTimes(1)
          expect(saves()).toBe(1)
          expect(all).toHaveLength(instances * perInstance)
          for (const r of all) {
            expect(r.status).toBe('ok')
            expect(r.proofId).toBe('proof-1')
          }
        },
      ),
      { numRuns: 100 },
    )
  })
})
