// Feature: vouch, Property 37: Retry-After and backoff are honored and bounded to 2 attempts
// **Validates: Requirements 6.2**
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import fc from 'fast-check'

vi.mock('server-only', () => ({}))
vi.mock('@/lib/env', () => ({
  env: () => ({ COINGECKO_API_KEY: 'test-key-p37', COINGECKO_MAX_PAGES: 3 }),
}))
vi.mock('@/lib/budget', () => ({
  reserve: async () => ({ ok: true, used: 1, limit: 300 }),
}))
vi.mock('@/lib/prisma', () => ({
  prisma: { $queryRaw: async () => [{ count: 0 }] },
}))

import { CgError, cgGet } from '@/lib/coingecko'

/** Per-response Retry-After in whole seconds, or undefined for no header. */
const arbRetryAfter = fc.option(fc.integer({ min: 0, max: 10 }), {
  nil: undefined,
})

let fetchTimes: number[] = []

beforeEach(() => {
  vi.useFakeTimers()
  fetchTimes = []
})

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

async function drive(
  retryAfters: (number | undefined)[],
  thenSuccess: boolean,
) {
  fetchTimes = []
  let i = 0
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => {
      fetchTimes.push(Date.now())
      const idx = i++
      if (idx < retryAfters.length) {
        const ra = retryAfters[idx]
        return new Response('{}', {
          status: 429,
          headers: ra === undefined ? {} : { 'retry-after': String(ra) },
        })
      }
      return thenSuccess
        ? new Response('{"ok":true}', { status: 200 })
        : new Response('{}', { status: 429 })
    }),
  )
  const settled = cgGet('/t', '/t', {}).then(
    value => ({ value, error: undefined as unknown }),
    (error: unknown) => ({ value: undefined, error }),
  )
  await vi.advanceTimersByTimeAsync(20_000)
  return settled
}

describe('Property 37: retry and backoff', () => {
  it('waits at least min(Retry-After, 3s) or exponential backoff, retries at most twice, then rate_limited', async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.array(arbRetryAfter, { minLength: 0, maxLength: 3 }),
        fc.boolean(),
        async (retryAfters, thenSuccess) => {
          // Up to 2 429s may be followed by success; 3 429s always exhaust the retries.
          const success = thenSuccess && retryAfters.length <= 2
          const res = await drive(retryAfters, success)

          const failures = retryAfters.length
          const expectedCalls = success ? failures + 1 : 3
          expect(fetchTimes).toHaveLength(expectedCalls)
          expect(fetchTimes.length).toBeLessThanOrEqual(3)

          if (success) {
            expect(res.error).toBeUndefined()
          } else {
            expect(res.error).toBeInstanceOf(CgError)
            expect((res.error as CgError).kind).toBe('rate_limited')
          }

          for (let k = 1; k < fetchTimes.length; k++) {
            const gap = fetchTimes[k] - fetchTimes[k - 1]
            const ra = retryAfters[k - 1]
            if (ra !== undefined) {
              const floor = Math.min(ra * 1000, 3000)
              expect(gap).toBeGreaterThanOrEqual(floor)
              // Timers clamp a 0 ms delay to 1 ms.
              expect(gap).toBeLessThanOrEqual(floor + 1)
            } else {
              const base = 400 * 2 ** (k - 1)
              expect(gap).toBeGreaterThanOrEqual(base)
              expect(gap).toBeLessThanOrEqual(base + 200)
            }
          }
          // Backoff without a header increases between consecutive retries.
          if (
            fetchTimes.length === 3 &&
            retryAfters[0] === undefined &&
            retryAfters[1] === undefined
          ) {
            expect(fetchTimes[2] - fetchTimes[1]).toBeGreaterThan(
              fetchTimes[1] - fetchTimes[0],
            )
          }
        },
      ),
      { numRuns: 100 },
    )
  })
})
