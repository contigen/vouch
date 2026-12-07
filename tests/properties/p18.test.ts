// Feature: vouch, Property 18: For any valid ScorerInput, the returned score is an integer between 0 and 100 inclusive, and the returned verdict equals verdictFor(score) using the 60/30 thresholds.
import fc from 'fast-check'
import { describe, expect, test } from 'vitest'
import { scoreWallet } from '@/lib/entropy-scorer'
import { verdictFor } from '@/lib/policy'
import { arbScorerInput } from '../arbitraries'

describe('Property 18: score and verdict in bounds and consistent', () => {
  test('score is an integer in [0, 100] and verdict matches verdictFor', () => {
    // **Validates: Requirements 3.2, 3.10, 3.12**
    fc.assert(
      fc.property(arbScorerInput(), (input) => {
        const result = scoreWallet(input)
        expect(result.ok).toBe(true)
        if (!result.ok) return
        const { score, verdict, audit } = result.value
        expect(Number.isInteger(score)).toBe(true)
        expect(score).toBeGreaterThanOrEqual(0)
        expect(score).toBeLessThanOrEqual(100)
        expect(verdict).toBe(verdictFor(score))
        // Independent restatement of the 60/30 thresholds.
        expect(verdict).toBe(
          score >= 60
            ? 'VERIFIED_HUMAN'
            : score >= 30
              ? 'NEW_EXPLORER'
              : 'SUSPECTED_BOT',
        )
        expect(audit.score).toBe(score)
        expect(audit.verdict).toBe(verdict)
      }),
      { numRuns: 100 },
    )
  })

  test('threshold edges map to the expected verdicts', () => {
    expect(verdictFor(0)).toBe('SUSPECTED_BOT')
    expect(verdictFor(29)).toBe('SUSPECTED_BOT')
    expect(verdictFor(30)).toBe('NEW_EXPLORER')
    expect(verdictFor(59)).toBe('NEW_EXPLORER')
    expect(verdictFor(60)).toBe('VERIFIED_HUMAN')
    expect(verdictFor(100)).toBe('VERIFIED_HUMAN')
  })
})
