// Feature: vouch, Property 16: Native SOL and wrapped SOL never double-count as two liquid tokens
// **Validates: Requirements 2.13, 2.14**
import { describe, it, expect } from 'vitest'
import fc from 'fast-check'
import {
  computePillar1,
  scoreWallet,
  NATIVE_SOL_ADDRESS,
  WRAPPED_SOL_ADDRESS,
  type Holding,
} from '@/lib/entropy-scorer'
import { arbHolding, arbScorerInput } from '../arbitraries'

const isSol = (a: string) => a === NATIVE_SOL_ADDRESS || a === WRAPPED_SOL_ADDRESS

const arbSolRow = (address: string, kind: 'native' | 'spl') =>
  arbHolding().map((h): Holding => ({ ...h, address, kind }))

const arbSolRowLiquid = (address: string, kind: 'native' | 'spl') =>
  arbHolding({ liquid: true }).map((h): Holding => ({ ...h, address, kind }))

/** Holdings that contain both SOL rows (liquid or not) among other non-SOL rows. */
const arbWithBothSol = fc
  .record({
    others: fc.array(arbHolding({ liquid: true }), { maxLength: 8 }),
    noise: fc.array(arbHolding(), { maxLength: 6 }),
    native: fc.oneof(arbSolRow(NATIVE_SOL_ADDRESS, 'native'), arbSolRowLiquid(NATIVE_SOL_ADDRESS, 'native')),
    wrapped: fc.oneof(arbSolRow(WRAPPED_SOL_ADDRESS, 'spl'), arbSolRowLiquid(WRAPPED_SOL_ADDRESS, 'spl')),
    nativeFirst: fc.boolean(),
  })
  .map(({ others, noise, native, wrapped, nativeFirst }) => {
    const rest = [...others, ...noise].filter(h => !isSol(h.address))
    const sol = nativeFirst ? [native, wrapped] : [wrapped, native]
    return { rest, all: [...sol, ...rest] }
  })

describe('Property 16: SOL and wrapped SOL never double-count', () => {
  it('the merged SOL holding contributes at most one Liquid_Token', () => {
    fc.assert(
      fc.property(arbWithBothSol, ({ rest, all }) => {
        const withSol = computePillar1(all)
        const without = computePillar1(rest)
        expect(withSol.solMerged).toBe(true)
        expect(withSol.liquid.filter(isSol).length).toBeLessThanOrEqual(1)
        expect(withSol.liquid.filter(a => a === NATIVE_SOL_ADDRESS)).toHaveLength(0)
        expect(new Set(withSol.liquid).size).toBe(withSol.liquid.length)
        expect(withSol.count).toBeGreaterThanOrEqual(without.count)
        expect(withSol.count).toBeLessThanOrEqual(without.count + 1)
      }),
      { numRuns: 100 },
    )
  })

  it('two liquid SOL rows count as exactly one token in the full scorer', () => {
    fc.assert(
      fc.property(
        arbScorerInput(),
        arbSolRowLiquid(NATIVE_SOL_ADDRESS, 'native'),
        arbSolRowLiquid(WRAPPED_SOL_ADDRESS, 'spl'),
        (input, native, wrapped) => {
          const rest = input.holdings.filter(h => !isSol(h.address))
          const r = scoreWallet({ ...input, holdings: [native, wrapped, ...rest] })
          const base = scoreWallet({ ...input, holdings: rest })
          expect(r.ok && base.ok).toBe(true)
          if (!r.ok || !base.ok) return
          const liquidSol = r.value.audit.inputs.holdings.liquid.filter(isSol)
          expect(liquidSol).toHaveLength(1)
          expect(r.value.audit.inputs.holdings.count).toBe(base.value.audit.inputs.holdings.count + 1)
        },
      ),
      { numRuns: 100 },
    )
  })
})
