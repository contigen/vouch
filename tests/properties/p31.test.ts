// Feature: vouch, Property 31: Referral issuance never exceeds the configured per-drop limit
// **Validates: Requirements 4.10**
import { describe, it, expect, vi } from 'vitest'
import fc from 'fast-check'

vi.mock('server-only', () => ({}))

import { VERDICT_CODE } from '@/lib/attestation'
import {
  issueReferral,
  type IssuedReferral,
  type ReferralDropRow,
  type ReferralStore,
} from '@/lib/referrals'

const DROP_ADDRESS = 'DropAddr1111111111111111111111111111111111'

/** In-memory store. createWithinLimit counts per (drop, issuer) and inserts in one synchronous step, like the serializable transaction. */
function memoryStore(drop: ReferralDropRow, verdicts: Map<string, number>) {
  const issued: { dropId: string; issuerWallet: string; code: string }[] = []
  const store: ReferralStore = {
    loadDrop: async () => drop,
    receiptVerdict: async (_addr, wallet) => verdicts.get(wallet) ?? null,
    createWithinLimit: async input => {
      const count = issued.filter(
        r => r.dropId === input.dropId && r.issuerWallet === input.issuerWallet,
      ).length
      if (count >= input.limit) return null
      issued.push({
        dropId: input.dropId,
        issuerWallet: input.issuerWallet,
        code: input.code,
      })
      return { code: input.code, expiresAt: input.expiresAt } as IssuedReferral
    },
    reserve: async () => false,
    release: async () => {},
    consume: async () => false,
  }
  return { store, issued }
}

const dropRow = (limit: number): ReferralDropRow => ({
  id: 'drop-1',
  onchainAddress: DROP_ADDRESS,
  referralsPerHuman: limit,
  status: 'ACTIVE',
})

describe('Property 31: referral issuance limit', () => {
  it('issues exactly min(k, L) codes to one VERIFIED_HUMAN wallet', async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.integer({ min: 0, max: 10 }),
        fc.integer({ min: 0, max: 25 }),
        async (limit, k) => {
          const { store, issued } = memoryStore(
            dropRow(limit),
            new Map([['humanA', VERDICT_CODE.HUMAN]]),
          )
          let ok = 0
          let limited = 0
          for (let i = 0; i < k; i++) {
            const res = await issueReferral(
              { wallet: 'humanA', dropSlug: 's' },
              store,
            )
            if (res.status === 'ok') ok++
            else {
              expect(res).toEqual({ status: 'limit_reached', limit })
              limited++
            }
          }
          expect(ok).toBe(Math.min(k, limit))
          expect(limited).toBe(Math.max(0, k - limit))
          expect(issued.length).toBe(ok)
          expect(new Set(issued.map(r => r.code)).size).toBe(ok)
        },
      ),
      { numRuns: 100 },
    )
  })

  it('counts the limit per issuer, and concurrent requests cannot exceed it', async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.integer({ min: 0, max: 6 }),
        fc.integer({ min: 0, max: 15 }),
        fc.integer({ min: 0, max: 15 }),
        async (limit, kA, kB) => {
          const { store } = memoryStore(
            dropRow(limit),
            new Map([
              ['humanA', VERDICT_CODE.HUMAN],
              ['humanB', VERDICT_CODE.HUMAN],
            ]),
          )
          const call = (wallet: string) =>
            issueReferral({ wallet, dropSlug: 's' }, store)
          const results = await Promise.all([
            ...Array.from({ length: kA }, () => call('humanA')),
            ...Array.from({ length: kB }, () => call('humanB')),
          ])
          const okA = results
            .slice(0, kA)
            .filter(r => r.status === 'ok').length
          const okB = results.slice(kA).filter(r => r.status === 'ok').length
          expect(okA).toBe(Math.min(kA, limit))
          expect(okB).toBe(Math.min(kB, limit))
        },
      ),
      { numRuns: 100 },
    )
  })
})
