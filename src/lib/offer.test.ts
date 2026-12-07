import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { decideOffer, PRICE_CLASS_CODE, type DropType } from './offer'
import { isValidSlug } from './slug'
import type { Verdict } from './policy'

const fixture = JSON.parse(readFileSync('tests/fixtures/offer-table.json', 'utf8'))

describe('decideOffer matches the shared fixture', () => {
  for (const c of fixture.cases) {
    it(`${c.verdict} ${c.dropType} base=${c.baseLamports} ref=${c.referralValid}`, () => {
      const o = decideOffer(c.verdict as Verdict, c.dropType as DropType, BigInt(c.baseLamports), c.referralValid)
      expect(o.priceClass).toBe(c.priceClass)
      expect(o.requiredLamports).toBe(BigInt(c.requiredLamports))
      expect(o.bondLamports).toBe(BigInt(c.bondLamports))
      expect(o.priceLamports).toBe(BigInt(c.priceLamports))
      expect(o.instructions).toEqual(c.instructions)
    })
  }
  it('class codes match the fixture', () => {
    expect(PRICE_CLASS_CODE).toEqual(fixture.priceClassCodes)
  })
})

describe('isValidSlug', () => {
  it('accepts and rejects', () => {
    expect(isValidSlug('a')).toBe(true)
    expect(isValidSlug('a-1'.repeat(10) + 'ab')).toBe(true)
    expect(isValidSlug('a'.repeat(32))).toBe(true)
    expect(isValidSlug('a'.repeat(33))).toBe(false)
    expect(isValidSlug('')).toBe(false)
    expect(isValidSlug('Abc')).toBe(false)
    expect(isValidSlug('a_b')).toBe(false)
    expect(isValidSlug('a\n')).toBe(false)
    expect(isValidSlug('é')).toBe(false)
  })
})
