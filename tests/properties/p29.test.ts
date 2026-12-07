// Feature: vouch, Property 29: The access offer is exactly the policy table, for every verdict and drop type
// **Validates: Requirements 4.1, 4.2, 4.3, 4.4, 4.5, 4.6, 4.7**
import { describe, it, expect } from 'vitest'
import fc from 'fast-check'
import fixture from '../fixtures/offer-table.json'
import { decideOffer, type DropType, type OfferInstruction, type PriceClass } from '@/lib/offer'
import type { Verdict } from '@/lib/policy'
import { arbVerdict, arbDropType } from '../arbitraries'

const BOND_EXPLORER = 20_000_000n // 0.02 SOL
const BOND_BOT = 50_000_000n // 0.05 SOL

interface Expected {
  priceClass: PriceClass
  price: bigint
  bond: bigint
  instructions: OfferInstruction[]
}

/** Independent restatement of the design's policy table. */
function expected(verdict: Verdict, dropType: DropType, base: bigint, referral: boolean): Expected {
  const face = dropType === 'EVENT_PASS' ? base : 0n
  const claim: OfferInstruction[] = ['claim_verified']
  const stake: OfferInstruction[] = ['stake_humanity_bond', 'claim_verified']
  if (verdict === 'VERIFIED_HUMAN') return { priceClass: 'FACE', price: face, bond: 0n, instructions: claim }
  if (verdict === 'NEW_EXPLORER') {
    if (referral) return { priceClass: 'FACE_REFERRED', price: face, bond: 0n, instructions: claim }
    return {
      priceClass: dropType === 'EVENT_PASS' ? 'FACE_PLUS_BOND' : 'BOND',
      price: face,
      bond: BOND_EXPLORER,
      instructions: stake,
    }
  }
  if (dropType === 'EVENT_PASS') return { priceClass: 'SURGE', price: base * 10n, bond: 0n, instructions: claim }
  return { priceClass: 'BOND', price: 0n, bond: BOND_BOT, instructions: stake }
}

describe('Property 29: offer equals the policy table', () => {
  it('matches the table for any verdict, drop type, base price and referral', () => {
    fc.assert(
      fc.property(
        arbVerdict,
        arbDropType,
        fc.bigInt({ min: 0n, max: 1_000_000_000_000n }),
        fc.boolean(),
        (verdict, dropType, base, referral) => {
          const o = decideOffer(verdict, dropType, base, referral)
          const e = expected(verdict, dropType, base, referral)
          expect(o.priceClass).toBe(e.priceClass)
          expect(o.priceLamports).toBe(e.price)
          expect(o.bondLamports).toBe(e.bond)
          expect(o.requiredLamports).toBe(e.price + e.bond)
          expect(o.instructions).toEqual(e.instructions)
          // Surge if and only if SUSPECTED_BOT on an Event pass (R4.7).
          expect(o.priceClass === 'SURGE').toBe(verdict === 'SUSPECTED_BOT' && dropType === 'EVENT_PASS')
        },
      ),
      { numRuns: 100 },
    )
  })

  it('reproduces every row of the shared fixture tests/fixtures/offer-table.json', () => {
    expect(fixture.cases.length).toBeGreaterThan(0)
    for (const c of fixture.cases) {
      const o = decideOffer(c.verdict as Verdict, c.dropType as DropType, BigInt(c.baseLamports), c.referralValid)
      expect(o.priceClass).toBe(c.priceClass)
      expect(o.requiredLamports).toBe(BigInt(c.requiredLamports))
      expect(o.bondLamports).toBe(BigInt(c.bondLamports))
      expect(o.priceLamports).toBe(BigInt(c.priceLamports))
      expect(o.instructions).toEqual(c.instructions)
    }
  })
})
