// Feature: vouch, Property 17: The scorer is a pure, deterministic function of its input (same input gives identical output, no input mutation, no clock or randomness).
import fc from 'fast-check'
import { describe, expect, test, vi } from 'vitest'
import { scoreWallet, serializeAudit } from '@/lib/entropy-scorer'
import { arbScorerInput } from '../arbitraries'

describe('Property 17: scorer purity', () => {
  test('identical output for identical input, input untouched', () => {
    // **Validates: Requirements 3.1, 3.13**
    fc.assert(
      fc.property(arbScorerInput(), input => {
        const before = structuredClone(input)
        const a = scoreWallet(input)
        const b = scoreWallet(input)
        const c = scoreWallet(structuredClone(input))
        expect(input).toEqual(before)
        expect(b).toEqual(a)
        expect(c).toEqual(a)
        if (a.ok) {
          expect(serializeAudit(c.ok ? c.value.audit : a.value.audit)).toBe(
            serializeAudit(a.value.audit),
          )
        }
      }),
      { numRuns: 100 },
    )
  })

  test('does not read the clock or randomness', () => {
    // **Validates: Requirements 3.1, 3.13**
    fc.assert(
      fc.property(arbScorerInput(), input => {
        const baseline = scoreWallet(input)
        const now = vi.spyOn(Date, 'now').mockImplementation(() => {
          throw new Error('clock read')
        })
        const rnd = vi.spyOn(Math, 'random').mockImplementation(() => {
          throw new Error('randomness read')
        })
        try {
          expect(scoreWallet(input)).toEqual(baseline)
        } finally {
          now.mockRestore()
          rnd.mockRestore()
        }
      }),
      { numRuns: 100 },
    )
  })
})
