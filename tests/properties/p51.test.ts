// Feature: vouch, Property 51: The countdown shown to the user is the non-negative time remaining until unlock
// **Validates: Requirements 10.8**
import fc from 'fast-check'
import { describe, expect, test } from 'vitest'
import { formatRemaining, secondsRemaining } from '@/lib/time'

const unixSeconds = fc.integer({ min: 0, max: 4_000_000_000 })

/** Reverse of formatRemaining: "6 days 4 hours" -> seconds. */
function parse(text: string): { total: number; units: string[] } {
  const per: Record<string, number> = { day: 86_400, hour: 3_600, minute: 60, second: 1 }
  const units: string[] = []
  let total = 0
  for (const [, n, word] of text.matchAll(/(\d+) (day|hour|minute|second)s?/g)) {
    units.push(word)
    total += Number(n) * per[word]
  }
  return { total, units }
}

describe('Property 51: countdown is the non-negative time remaining until unlock', () => {
  test('secondsRemaining equals max(0, unlock - now) as a non-negative integer', () => {
    fc.assert(
      fc.property(unixSeconds, unixSeconds, (unlock, now) => {
        const r = secondsRemaining(unlock, now)
        expect(r).toBe(Math.max(0, unlock - now))
        expect(Number.isInteger(r)).toBe(true)
        expect(r).toBeGreaterThanOrEqual(0)
        expect(secondsRemaining(BigInt(unlock), BigInt(now))).toBe(r)
      }),
      { numRuns: 100 },
    )
  })

  test('at or after unlock the countdown is zero and the text is empty', () => {
    fc.assert(
      fc.property(unixSeconds, fc.nat(1_000_000), (unlock, after) => {
        expect(secondsRemaining(unlock, unlock + after)).toBe(0)
        expect(formatRemaining(secondsRemaining(unlock, unlock + after))).toBe('')
      }),
      { numRuns: 100 },
    )
  })

  test('formatted text is non-empty and matches the remaining time, truncated to its two largest units', () => {
    fc.assert(
      fc.property(fc.integer({ min: 1, max: 4_000_000_000 }), (s) => {
        const text = formatRemaining(s)
        expect(text).not.toBe('')
        const { total, units } = parse(text)
        expect(units.length).toBeLessThanOrEqual(2)
        expect(total).toBeLessThanOrEqual(s)
        // Whatever is dropped is smaller than the finest unit shown (hours, minutes: <1h, <1m).
        const finest = units[units.length - 1]
        expect(s - total).toBeLessThan(finest === 'day' || finest === 'hour' ? 3_600 : finest === 'minute' ? 60 : 1)
      }),
      { numRuns: 100 },
    )
  })
})
