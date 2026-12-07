// Feature: vouch, Property 26: Flagging one more trade as anomalous never raises the score
import fc from 'fast-check'
import { describe, expect, test } from 'vitest'
import { scoreWallet, type ScorerInput } from '@/lib/entropy-scorer'
import { arbScorerInput } from '../arbitraries'

/**
 * **Validates: Requirements 3.16**
 */
describe('Property 26: anomalous-trade monotonicity', () => {
  test('flipping one non-anomalous trade to anomalous never raises the score', () => {
    const arb = arbScorerInput()
      .filter(i => i.trades.some(t => !t.isAnomalous))
      .chain(input => {
        const idxs = input.trades
          .map((t, i) => (t.isAnomalous ? -1 : i))
          .filter(i => i >= 0)
        return fc
          .constantFrom(...idxs)
          .map(idx => ({ input, idx }))
      })

    fc.assert(
      fc.property(arb, ({ input, idx }) => {
        const flipped: ScorerInput = {
          ...input,
          trades: input.trades.map((t, i) =>
            i === idx ? { ...t, isAnomalous: true } : t,
          ),
        }
        const before = scoreWallet(input)
        const after = scoreWallet(flipped)
        expect(before.ok).toBe(true)
        expect(after.ok).toBe(true)
        if (before.ok && after.ok) {
          expect(after.value.score).toBeLessThanOrEqual(before.value.score)
        }
      }),
      { numRuns: 100 },
    )
  })
})
