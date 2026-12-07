// Feature: vouch, Property 36: Any CoinGecko failure yields "unavailable" with no score, for every failure kind
// **Validates: Requirements 6.1**
import { describe, it, expect, vi } from 'vitest'
import fc from 'fast-check'

vi.mock('server-only', () => ({}))
vi.mock('@/lib/prisma', () => ({ prisma: {} }))

import { CgError, type CgErrorKind } from '@/lib/coingecko'
import {
  verifyWallet,
  type NewEvent,
  type VerifyArgs,
  type VerifyDeps,
  type VerifyStore,
} from '@/lib/verify'

const WALLET = '11111111111111111111111111111112'

const args: VerifyArgs = { wallet: WALLET, source: 'WEB', requestId: 'req-p36', ipHash: 'ip' }

// 'budget' is the local call-budget guard and maps to "busy" by design (not a CoinGecko failure).
const FAILURE_KINDS: CgErrorKind[] = [
  'rate_limited',
  'auth',
  'server',
  'network',
  'timeout',
  'schema',
  'not_found',
]

const arbError = fc.oneof(
  fc.record({
    kind: fc.constantFrom(...FAILURE_KINDS),
    status: fc.option(fc.integer({ min: 400, max: 599 }), { nil: undefined }),
    cgCode: fc.option(fc.integer({ min: 1000, max: 99999 }), { nil: undefined }),
    retryAfterSeconds: fc.option(fc.integer({ min: 0, max: 60 }), { nil: undefined }),
  }).map((i) => new CgError(i.kind, i)),
  fc.constant(new TypeError('fetch failed')),
)

function setup(error: unknown) {
  const events: NewEvent[] = []
  const store: VerifyStore = {
    findFreshProof: vi.fn(async () => null),
    acquireLease: vi.fn(async () => true),
    releaseLease: vi.fn(async () => undefined),
    saveProof: vi.fn(async () => {
      throw new Error('saveProof must not be called')
    }),
    purgeExpiredSnapshots: vi.fn(async () => undefined),
    recordEvent: vi.fn(async (e: NewEvent) => {
      events.push(e)
    }),
  }
  const deps: VerifyDeps = {
    store,
    consumeRateLimit: vi.fn(async () => ({ allowed: true as const })),
    verifyFetch: vi.fn(async () => {
      throw error
    }),
    now: () => 1_800_000_000_000,
    sleep: async () => undefined,
    freshnessSeconds: () => 600,
    storeSnapshots: () => true,
    newHolderId: () => 'holder',
  }
  return { store, deps, events }
}

describe('Property 36: CoinGecko failures yield unavailable with no score', () => {
  it('returns unavailable, no score, nothing persisted, for every failure kind', async () => {
    await fc.assert(
      fc.asyncProperty(arbError, async (error) => {
        const { store, deps, events } = setup(error)
        const r = await verifyWallet(args, deps)

        expect(r.status).toBe('unavailable')
        expect(r).not.toHaveProperty('proof')
        expect(r).not.toHaveProperty('score')
        expect(r).not.toHaveProperty('verdict')
        if (r.status === 'unavailable') {
          expect(r.requestId).toBe(args.requestId)
          expect(['coingecko', 'schema']).toContain(r.reason)
          if (error instanceof CgError && error.kind === 'schema') expect(r.reason).toBe('schema')
          else expect(r.reason).toBe('coingecko')
        }
        expect(store.saveProof).not.toHaveBeenCalled()
        expect(events).toHaveLength(1)
        expect(events[0]).toMatchObject({ outcome: 'unavailable', score: null, verdict: null })
      }),
      { numRuns: 100 },
    )
  })
})
