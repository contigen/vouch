// Feature: vouch, Property 22: The final score is the clamped, rounded sum of the three pillars
import fc from 'fast-check'
import { describe, expect, test } from 'vitest'
import { finalScore, scoreWallet } from '@/lib/entropy-scorer'
import { arbScorerInput } from '../arbitraries'

const roundHalfUp = (x: number) => Math.floor(x + 0.5)
const clamp = (x: number) => Math.max(0, Math.min(100, x))

describe('Property 22: final score is the clamped, rounded pillar sum', () => {
  test('score = clamp(round_half_up(P1 + P2 + P3), 0, 100) and clamped flag matches', () => {
    // **Validates: Requirements 3.9**
    fc.assert(
      fc.property(arbScorerInput(), (input) => {
        const result = scoreWallet(input)
        expect(result.ok).toBe(true)
        if (!result.ok) return
        const { score, audit } = result.value
        const { p1, p2, p3 } = audit.pillars
        const sum = p1.applied + p2.applied + p3.applied
        expect(audit.total).toBe(sum)
        expect(score).toBe(clamp(roundHalfUp(sum)))
        expect(audit.clamped).toBe(sum < 0 || sum > 100)
      }),
      { numRuns: 100 },
    )
  })

  test('finalScore rounds half up, clamps, and flags clamping over arbitrary totals', () => {
    // **Validates: Requirements 3.9**
    fc.assert(
      fc.property(
        fc.double({ min: -200, max: 300, noNaN: true }),
        (total) => {
          const { score, clamped } = finalScore(total)
          const rounded = roundHalfUp(total)
          expect(score).toBe(clamp(rounded))
          expect(Number.isInteger(score)).toBe(true)
          expect(clamped).toBe(rounded < 0 || rounded > 100)
        },
      ),
      { numRuns: 100 },
    )
  })

  test('half values round up and edges clamp', () => {
    expect(finalScore(59.5)).toEqual({ score: 60, clamped: false })
    expect(finalScore(59.49)).toEqual({ score: 59, clamped: false })
    expect(finalScore(-15)).toEqual({ score: 0, clamped: true })
    expect(finalScore(0)).toEqual({ score: 0, clamped: false })
    expect(finalScore(100)).toEqual({ score: 100, clamped: false })
    expect(finalScore(104)).toEqual({ score: 100, clamped: true })
  })
})
