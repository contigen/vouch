// Feature: vouch, Property 15: Nullable or unvalued holdings are never counted as liquid
// **Validates: Requirements 2.13**
import { describe, it, expect } from 'vitest'
import fc from 'fast-check'
import {
  scoreWallet,
  NATIVE_SOL_ADDRESS,
  WRAPPED_SOL_ADDRESS,
  type Holding,
  type ScorerInput,
} from '@/lib/entropy-scorer'
import { arbHolding, arbScorerInput } from '../arbitraries'

const isSol = (a: string) =>
  a === NATIVE_SOL_ADDRESS || a === WRAPPED_SOL_ADDRESS

/** Which field to null out: the value, the reserve, or both. */
const arbNullMode = fc.constantFrom('value', 'reserve', 'both') as fc.Arbitrary<
  'value' | 'reserve' | 'both'
>

function nullOut(h: Holding, mode: 'value' | 'reserve' | 'both'): Holding {
  return {
    ...h,
    valueUsd: mode === 'reserve' ? h.valueUsd : null,
    totalReserveUsd: mode === 'value' ? h.totalReserveUsd : null,
  }
}

/** Non-SOL, distinct-address holdings, each one liquid before nulling. */
const arbLiquidList = fc
  .array(arbHolding({ liquid: true }), { minLength: 1, maxLength: 6 })
  .map((hs) => {
    const seen = new Set<string>()
    return hs.filter((h) => {
      if (isSol(h.address) || seen.has(h.address)) return false
      seen.add(h.address)
      return true
    })
  })
  .filter((hs) => hs.length > 0)

function score(input: ScorerInput) {
  const r = scoreWallet(input)
  if (!r.ok) throw new Error(`unexpected scorer error: ${r.error.code}`)
  return r.value.audit
}

describe('Property 15: nullable or unvalued holdings are never counted as liquid', () => {
  it('a holding with a null value or reserve is listed as unvalued and never liquid', () => {
    fc.assert(
      fc.property(
        arbScorerInput(),
        arbLiquidList,
        arbNullMode,
        (base, hs, mode) => {
          const nulled = hs.map((h) => nullOut(h, mode))
          const audit = score({ ...base, holdings: nulled })
          for (const h of nulled) {
            expect(audit.inputs.holdings.unvalued).toContain(h.address)
            expect(audit.inputs.holdings.liquid).not.toContain(h.address)
          }
          expect(audit.inputs.holdings.count).toBe(0)
          expect(audit.pillars.p1.raw).toBe(0)
        },
      ),
      { numRuns: 100 },
    )
  })

  it('adding unvalued holdings changes neither the liquid set, Pillar 1, nor the score', () => {
    fc.assert(
      fc.property(
        arbScorerInput(),
        arbLiquidList,
        arbNullMode,
        (base, extra, mode) => {
          const existing = new Set(base.holdings.map((h) => h.address))
          const unvalued = extra
            .filter((h) => !existing.has(h.address))
            .map((h) => nullOut(h, mode))
          const without = score(base)
          const withExtra = score({
            ...base,
            holdings: [...base.holdings, ...unvalued],
          })
          expect(withExtra.inputs.holdings.liquid).toEqual(
            without.inputs.holdings.liquid,
          )
          expect(withExtra.pillars.p1.applied).toBe(without.pillars.p1.applied)
          expect(withExtra.score).toBe(without.score)
          for (const h of unvalued) {
            expect(withExtra.inputs.holdings.unvalued).toContain(h.address)
          }
        },
      ),
      { numRuns: 100 },
    )
  })
})
