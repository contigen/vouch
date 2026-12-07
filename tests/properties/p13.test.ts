// Feature: vouch, Property 13: An invalid wallet address is rejected before any network call
// **Validates: Requirements 2.11**
import { describe, it, expect, vi } from 'vitest'
import fc from 'fast-check'
import bs58 from 'bs58'

vi.mock('server-only', () => ({}))
vi.mock('@/lib/prisma', () => ({ prisma: {} }))

import {
  verifyWallet,
  type NewEvent,
  type VerifyDeps,
  type VerifyStore,
} from '@/lib/verify'

function isKey(s: string): boolean {
  try {
    return bs58.decode(s).length === 32
  } catch {
    return false
  }
}

const B58 = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz'

// Invalid inputs: arbitrary text, base58 text of any length, and valid base58
// encodings of byte arrays that are not 32 bytes long.
const arbInvalid = fc
  .oneof(
    fc.string({ maxLength: 80 }),
    fc.string({ unit: fc.constantFrom(...B58), maxLength: 80 }),
    fc
      .uint8Array({ minLength: 0, maxLength: 64 })
      .filter(b => b.length !== 32)
      .map(b => bs58.encode(b)),
    fc
      .string({ unit: fc.constantFrom(...B58), minLength: 1, maxLength: 44 })
      .map(s => s + '0OIl'),
  )
  .filter(s => !isKey(s))

function makeDeps() {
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
      throw new Error('verifyFetch must not be called')
    }),
    now: () => 1_800_000_000_000,
    sleep: async () => undefined,
    freshnessSeconds: () => 600,
    storeSnapshots: () => true,
    newHolderId: () => 'holder',
  }
  return { deps, store, events }
}

describe('Property 13: invalid wallet rejected before any network call', () => {
  it('returns invalid_wallet and never calls CoinGecko, the store or the limiter', async () => {
    await fc.assert(
      fc.asyncProperty(arbInvalid, async wallet => {
        const { deps, store } = makeDeps()
        const res = await verifyWallet(
          { wallet, source: 'WEB', requestId: 'req-13', ipHash: 'ip' },
          deps,
        )
        expect(res).toEqual({ status: 'invalid_wallet', requestId: 'req-13' })
        expect(deps.verifyFetch).not.toHaveBeenCalled()
        expect(deps.consumeRateLimit).not.toHaveBeenCalled()
        expect(store.findFreshProof).not.toHaveBeenCalled()
        expect(store.acquireLease).not.toHaveBeenCalled()
        expect(store.saveProof).not.toHaveBeenCalled()
      }),
      { numRuns: 100 },
    )
  })
})
