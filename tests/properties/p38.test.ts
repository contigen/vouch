// Feature: vouch, Property 38: Every reserved call counts against the budget regardless of outcome
// **Validates: Requirements 6.6**
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import fc from 'fast-check'

const h = vi.hoisted(() => ({
  units: 0,
  limit: Number.MAX_SAFE_INTEGER,
}))

vi.mock('server-only', () => ({}))
vi.mock('@/lib/env', () => ({
  env: () => ({ COINGECKO_API_KEY: 'test-key-p38', COINGECKO_MAX_PAGES: 3 }),
}))
// Count 2 means "not the first claim / below alert thresholds", so monitoring adds no extra calls.
vi.mock('@/lib/prisma', () => ({
  prisma: { $queryRaw: async () => [{ count: 2 }] },
}))
// Real reserve(), backed by an in-memory store that counts units and enforces the limit.
vi.mock('@/lib/budget', async () => {
  const actual = await vi.importActual<typeof import('@/lib/budget')>('@/lib/budget')
  return {
    ...actual,
    reserve: (n: number = 1) =>
      actual.reserve(n, {
        limit: h.limit,
        store: async ({ amount, limit }) => {
          if (h.units + amount > limit) return null
          h.units += amount
          return h.units
        },
      }),
  }
})

import { cgGet, CgError } from '@/lib/coingecko'

const realFetch = globalThis.fetch

beforeEach(() => {
  h.units = 0
  h.limit = Number.MAX_SAFE_INTEGER
  vi.useFakeTimers({ toFake: ['setTimeout'] })
})

afterEach(() => {
  globalThis.fetch = realFetch
  vi.useRealTimers()
})

/** Statuses that cgGet retries (up to 2 retries). */
const RETRYABLE = new Set([429, 502, 503, 504])

const arbStatus = fc.constantFrom(200, 201, 400, 401, 403, 404, 418, 429, 429, 500, 502, 503, 504)

/** Number of attempts cgGet should make for a sequence of response statuses. */
function expectedAttempts(statuses: number[]): number {
  let attempts = 0
  for (let i = 0; i < 3; i++) {
    attempts++
    const s = statuses[i]
    if (!RETRYABLE.has(s)) break
  }
  return attempts
}

async function settle<T>(p: Promise<T>): Promise<{ ok: true; value: T } | { ok: false; error: unknown }> {
  let done: { ok: true; value: T } | { ok: false; error: unknown } | undefined
  void p.then(
    (value) => (done = { ok: true, value }),
    (error) => (done = { ok: false, error }),
  )
  for (let i = 0; i < 200 && !done; i++) await vi.advanceTimersByTimeAsync(500)
  if (!done) throw new Error('cgGet did not settle')
  return done
}

describe('Property 38: budget units reserved equal attempts made', () => {
  it('reserves one unit per attempt for any status sequence, retries included', async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.array(arbStatus, { minLength: 3, maxLength: 3 }),
        async (statuses) => {
          h.units = 0
          let fetched = 0
          globalThis.fetch = (async () => {
            const status = statuses[fetched++]
            return new Response(status < 300 ? '{"ok":true}' : '{}', {
              status,
              headers: status === 429 ? { 'retry-after': '0' } : {},
            })
          }) as typeof fetch

          await settle(cgGet('/t', '/t', {}))

          expect(fetched).toBe(expectedAttempts(statuses))
          expect(h.units).toBe(fetched)
        },
      ),
      { numRuns: 100 },
    )
  })

  it('reserves one unit per attempt when the network fails, and none when budget refuses', async () => {
    await fc.assert(
      fc.asyncProperty(fc.integer({ min: 0, max: 3 }), async (limit) => {
        h.units = 0
        h.limit = limit
        let fetched = 0
        globalThis.fetch = (async () => {
          fetched++
          throw new TypeError('network down')
        }) as typeof fetch

        const r = await settle(cgGet('/t', '/t', {}))

        // Network errors retry twice: 3 attempts, each reserved, capped by the limit.
        const expected = Math.min(limit, 3)
        expect(fetched).toBe(expected)
        expect(h.units).toBe(expected)
        expect(r.ok).toBe(false)
        if (!r.ok) {
          expect(r.error).toBeInstanceOf(CgError)
          expect((r.error as CgError).kind).toBe(limit >= 3 ? 'network' : 'budget')
        }
      }),
      { numRuns: 100 },
    )
  })
})
