// Feature: vouch, Property 45: Derived payment and bond amounts match the shared policy table in both languages
// **Validates: Requirements 7.5**
import { describe, it, expect } from 'vitest'
import fc from 'fast-check'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import fixture from '../fixtures/offer-table.json'
import { decideOffer, PRICE_CLASS_CODE, type DropType, type PriceClass } from '@/lib/offer'
import { POLICY, type Verdict } from '@/lib/policy'
import { arbVerdict, arbDropType } from '../arbitraries'

const rs = readFileSync(join(__dirname, '../../programs/vouch/src/constants.rs'), 'utf8')

/** Reads `pub const NAME: type = value;` from constants.rs as a bigint (underscores allowed). */
function rustConst(name: string): bigint {
  const m = rs.match(new RegExp(`pub const ${name}:\\s*[a-z0-9]+\\s*=\\s*([0-9_]+);`))
  if (!m) throw new Error(`constant ${name} not found in constants.rs`)
  return BigInt(m[1].replace(/_/g, ''))
}

describe('Property 45: TypeScript and Rust policy parity', () => {
  it('policy.ts constants equal constants.rs', () => {
    expect(rustConst('VERIFIED_MIN')).toBe(BigInt(POLICY.VERIFIED_MIN))
    expect(rustConst('EXPLORER_MIN')).toBe(BigInt(POLICY.EXPLORER_MIN))
    expect(rustConst('SURGE_MULTIPLIER')).toBe(POLICY.SURGE_MULTIPLIER)
    expect(rustConst('BOND_EXPLORER_LAMPORTS')).toBe(POLICY.BOND_EXPLORER_LAMPORTS)
    expect(rustConst('BOND_BOT_LAMPORTS')).toBe(POLICY.BOND_BOT_LAMPORTS)
    expect(rustConst('BOND_LOCK_SECONDS')).toBe(BigInt(POLICY.BOND_LOCK_SECONDS))
    expect(rustConst('ATTESTATION_TTL_SECONDS')).toBe(BigInt(POLICY.ATTESTATION_TTL_SECONDS))
    expect(rustConst('MIN_EVENT_BASE_LAMPORTS')).toBe(POLICY.MIN_EVENT_BASE_LAMPORTS)
    expect(rustConst('CASHBACK_WINDOW_SECONDS')).toBe(BigInt(POLICY.CASHBACK_WINDOW_SECONDS))
    expect(rustConst('CASHBACK_ZERO_HUMANS_GRACE_SECONDS')).toBe(
      BigInt(POLICY.CASHBACK_ZERO_HUMANS_GRACE_SECONDS),
    )
  })

  it('price class codes equal the Rust CLASS_* constants', () => {
    const rustCodes: Record<PriceClass, bigint> = {
      FACE: rustConst('CLASS_FACE'),
      SURGE: rustConst('CLASS_SURGE'),
      BOND: rustConst('CLASS_BOND'),
      FACE_PLUS_BOND: rustConst('CLASS_FACE_PLUS_BOND'),
      FACE_REFERRED: rustConst('CLASS_FACE_REFERRED'),
    }
    for (const [k, v] of Object.entries(rustCodes)) {
      expect(BigInt(PRICE_CLASS_CODE[k as PriceClass])).toBe(v)
      expect(BigInt(fixture.priceClassCodes[k as keyof typeof fixture.priceClassCodes])).toBe(v)
    }
  })

  it('decideOffer amounts match the fixture rows that the Rust derive_requirements test checks', () => {
    for (const c of fixture.cases) {
      const o = decideOffer(c.verdict as Verdict, c.dropType as DropType, BigInt(c.baseLamports), c.referralValid)
      expect(PRICE_CLASS_CODE[o.priceClass]).toBe(fixture.priceClassCodes[c.priceClass as PriceClass])
      expect([o.priceLamports, o.bondLamports, o.requiredLamports]).toEqual([
        BigInt(c.priceLamports),
        BigInt(c.bondLamports),
        BigInt(c.requiredLamports),
      ])
    }
  })

  it('required amount is price + bond, bonds come from policy.ts, surge is base * multiplier', () => {
    fc.assert(
      fc.property(
        arbVerdict,
        arbDropType,
        fc.bigInt({ min: 0n, max: 1_000_000_000_000n }),
        fc.boolean(),
        (verdict, dropType, base, referral) => {
          const o = decideOffer(verdict, dropType, base, referral)
          expect(o.requiredLamports).toBe(o.priceLamports + o.bondLamports)
          const face = dropType === 'EVENT_PASS' ? base : 0n
          expect(o.priceLamports).toBe(o.priceClass === 'SURGE' ? face * POLICY.SURGE_MULTIPLIER : face)
          expect([0n, POLICY.BOND_EXPLORER_LAMPORTS, POLICY.BOND_BOT_LAMPORTS]).toContain(o.bondLamports)
        },
      ),
      { numRuns: 100 },
    )
  })
})
