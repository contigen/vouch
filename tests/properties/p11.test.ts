// Feature: vouch, Property 11: The history window is well-formed and within the 30-day limit
// **Validates: Requirements 2.8**
import { describe, it, expect, vi } from 'vitest'
import fc from 'fast-check'

// Stub modules that only matter for I/O. historyWindow is pure.
vi.mock('server-only', () => ({}))
vi.mock('@/lib/env', () => ({ env: () => ({}) }))
vi.mock('@/lib/budget', () => ({ reserve: async () => ({ ok: true }) }))
vi.mock('@/lib/prisma', () => ({ prisma: {} }))

import { historyWindow } from '@/lib/coingecko'
import { POLICY } from '@/lib/policy'

const THIRTY_DAYS = 30 * 86400
const FORMAT = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/

/** Parses `YYYY-MM-DDTHH:MM` as UTC and returns Unix seconds. */
const parse = (s: string) => Date.parse(`${s}:00Z`) / 1000

describe('Property 11: history window', () => {
  it('has from and to, spans HISTORY_WINDOW_SECONDS, and stays under 30 days', () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 0, max: 4_102_444_800 }), // 1970 to 2100
        (ref) => {
          const { from, to } = historyWindow(ref)
          expect(from).toMatch(FORMAT)
          expect(to).toMatch(FORMAT)
          expect(parse(to) - parse(from)).toBe(POLICY.HISTORY_WINDOW_SECONDS)
          expect(parse(to)).toBe(Math.floor(ref / 60) * 60)
        },
      ),
      { numRuns: 100 },
    )
  })

  it('HISTORY_WINDOW_SECONDS is positive and below 30 days', () => {
    expect(POLICY.HISTORY_WINDOW_SECONDS).toBeGreaterThan(0)
    expect(POLICY.HISTORY_WINDOW_SECONDS).toBeLessThan(THIRTY_DAYS)
  })
})
