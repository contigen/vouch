// Feature: vouch, Property 41: The busy retry-after figure is always the exact seconds to the next window boundary
// Validates: Requirements 6.11
import fc from 'fast-check'
import { describe, expect, test } from 'vitest'
import { reserve, retryAfterSeconds, windowStartMs, type BudgetStore } from '@/lib/budget'

const arbNowMs = fc.integer({ min: 0, max: 4_102_444_800_000 })

describe('Property 41: busy retry-after is exact seconds to the next window boundary', () => {
  test('retryAfterSeconds equals 60 - secondsIntoWindow, an integer in [1, 60]', () => {
    fc.assert(
      fc.property(arbNowMs, (nowMs) => {
        const secondsInto = Math.floor((nowMs % 60_000) / 1000)
        const r = retryAfterSeconds(nowMs)
        expect(Number.isInteger(r)).toBe(true)
        expect(r).toBeGreaterThanOrEqual(1)
        expect(r).toBeLessThanOrEqual(60)
        expect(r).toBe(60 - secondsInto)
        // Waiting that long reaches (or passes) the next window boundary.
        expect(nowMs + r * 1000).toBeGreaterThanOrEqual(windowStartMs(nowMs) + 60_000)
      }),
      { numRuns: 100 },
    )
  })

  test('an exhausted reserve() returns that figure', async () => {
    await fc.assert(
      fc.asyncProperty(arbNowMs, fc.integer({ min: 1, max: 50 }), async (nowMs, n) => {
        const exhausted: BudgetStore = async () => null
        const res = await reserve(n, { nowMs, limit: 300, store: exhausted })
        expect(res).toEqual({ ok: false, retryAfterSeconds: 60 - Math.floor((nowMs % 60_000) / 1000) })
      }),
      { numRuns: 100 },
    )
  })

  test('a request larger than the limit also returns that figure', async () => {
    await fc.assert(
      fc.asyncProperty(arbNowMs, async (nowMs) => {
        const store: BudgetStore = async () => 1
        const res = await reserve(5, { nowMs, limit: 4, store })
        expect(res).toEqual({ ok: false, retryAfterSeconds: retryAfterSeconds(nowMs) })
      }),
      { numRuns: 100 },
    )
  })
})
