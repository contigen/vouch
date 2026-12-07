// Feature: vouch, Property 24: Adding a Liquid_Token never lowers the score
import fc from 'fast-check'
import { describe, expect, test } from 'vitest'
import {
  computePillar1,
  scoreWallet,
  type Holding,
  type ScorerInput,
} from '@/lib/entropy-scorer'
import { arbHolding, arbScorerInput, NATIVE_SOL, WRAPPED_SOL } from '../arbitraries'

/** An input paired with one extra liquid holding at a fresh, distinct address. */
const arbInputWithExtraLiquid: fc.Arbitrary<{
  input: ScorerInput
  extra: Holding
}> = arbScorerInput().chain((input) =>
  arbHolding({ liquid: true })
    .filter(
      (h) =>
        h.address !== NATIVE_SOL &&
        h.address !== WRAPPED_SOL &&
        !input.holdings.some((x) => x.address === h.address),
    )
    .map((extra) => ({ input, extra })),
)

describe('Property 24: adding a Liquid_Token never lowers the score', () => {
  test('score with an extra distinct Liquid_Token >= original score', () => {
    // **Validates: Requirements 3.14**
    fc.assert(
      fc.property(arbInputWithExtraLiquid, ({ input, extra }) => {
        const before = scoreWallet(input)
        const augmented: ScorerInput = {
          ...input,
          holdings: [...input.holdings, extra],
        }
        const after = scoreWallet(augmented)
        expect(before.ok).toBe(true)
        expect(after.ok).toBe(true)
        if (!before.ok || !after.ok) return

        // The extra holding really is a new distinct Liquid_Token.
        const p1Before = computePillar1(input.holdings)
        const p1After = computePillar1(augmented.holdings)
        expect(p1After.count).toBe(p1Before.count + 1)

        expect(after.value.score).toBeGreaterThanOrEqual(before.value.score)
      }),
      { numRuns: 100 },
    )
  })
})
