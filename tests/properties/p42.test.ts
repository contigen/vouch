// Feature: vouch, Property 42: The monthly-credit check is rate-limited and its warning threshold is exact
// **Validates: Requirements 6.12**
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import fc from 'fast-check'

const state = vi.hoisted(() => ({
  counters: new Map<string, number>(),
  alerts: [] as string[],
}))

vi.mock('server-only', () => ({}))
vi.mock('@/lib/env', () => ({
  env: () => ({ COINGECKO_API_KEY: 'test-key-p42', COINGECKO_MAX_PAGES: 3 }),
}))
vi.mock('@/lib/budget', () => ({
  reserve: async () => ({ ok: true, used: 1, limit: 300 }),
}))
vi.mock('@/lib/log', () => ({
  log: {
    info: () => undefined,
    warn: () => undefined,
    error: () => undefined,
    alert: (message: string) => {
      state.alerts.push(message)
    },
  },
}))
// Emulates the atomic upsert on RateLimitBucket: (strings, key, windowStart, amount, expiresAt, amount).
vi.mock('@/lib/prisma', () => ({
  prisma: {
    $queryRaw: async (
      _s: TemplateStringsArray,
      key: string,
      windowStart: Date,
      amount: number,
    ) => {
      const id = `${key}|${windowStart.getTime()}`
      const next = (state.counters.get(id) ?? 0) + amount
      state.counters.set(id, next)
      return [{ count: next }]
    },
  },
}))

const HOUR = 60 * 60 * 1000
const CREDIT = 1_000_000

type Coingecko = typeof import('@/lib/coingecko')

let usageCalls: number[] = []
let remainingQueue: number[] = []

async function freshInstance(): Promise<Coingecko> {
  vi.resetModules()
  return import('@/lib/coingecko')
}

beforeEach(() => {
  state.counters.clear()
  state.alerts = []
  usageCalls = []
  remainingQueue = []
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: URL | string) => {
      expect(new URL(String(input)).pathname.endsWith('/key')).toBe(true)
      usageCalls.push(usageCalls.length)
      const remaining = remainingQueue.shift() ?? CREDIT
      return new Response(
        JSON.stringify({
          monthly_call_credit: CREDIT,
          current_remaining_monthly_calls: remaining,
        }),
        { status: 200 },
      )
    }),
  )
})

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('Property 42: monthly-credit check', () => {
  it('honored checks are at least an hour apart and warn iff remaining/credit < 0.20', async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.array(
          fc.record({
            at: fc.integer({
              min: 1_700_000_000_000,
              max: 1_700_000_000_000 + 20 * HOUR,
            }),
            remaining: fc.oneof(
              fc.integer({ min: 0, max: CREDIT }),
              fc.constantFrom(
                0,
                CREDIT * 0.2 - 1,
                CREDIT * 0.2,
                CREDIT * 0.2 + 1,
                CREDIT,
              ),
            ),
          }),
          { minLength: 1, maxLength: 25 },
        ),
        async attempts => {
          state.counters.clear()
          state.alerts = []
          usageCalls = []
          const { checkMonthlyCredits } = await freshInstance()

          let expectedAlerts = 0
          let lastHonored: number | undefined
          for (const a of attempts) {
            const before = usageCalls.length
            remainingQueue = [a.remaining]
            await checkMonthlyCredits(a.at)
            const honored = usageCalls.length > before
            if (honored) {
              if (lastHonored !== undefined)
                expect(Math.abs(a.at - lastHonored)).toBeGreaterThanOrEqual(
                  HOUR,
                )
              lastHonored = a.at
              if (a.remaining / CREDIT < 0.2) expectedAlerts++
            }
          }
          expect(
            state.alerts.filter(m => m === 'coingecko_credits_low'),
          ).toHaveLength(expectedAlerts)
        },
      ),
      { numRuns: 100 },
    )
  })

  it('two instances checking within the same hour produce exactly one usage call', async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.integer({ min: 1, max: 400_000 }),
        fc.integer({ min: 0, max: HOUR - 1 }),
        fc.integer({ min: 0, max: HOUR - 1 }),
        async (hourIndex, offA, offB) => {
          state.counters.clear()
          state.alerts = []
          usageCalls = []
          const a = await freshInstance()
          const b = await freshInstance()
          const base = hourIndex * HOUR
          remainingQueue = [0]
          await a.checkMonthlyCredits(base + offA)
          await b.checkMonthlyCredits(base + offB)
          expect(usageCalls).toHaveLength(1)
          expect(state.alerts).toEqual(['coingecko_credits_low'])
        },
      ),
      { numRuns: 100 },
    )
  })
})
