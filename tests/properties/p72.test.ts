// Feature: vouch, Property 72: The simulator's rate limit is exactly 1 run per minute and 10 runs per hour per IP
// **Validates: Requirements 18.8**
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import fc from 'fast-check'

// In-memory stand-in for consumeRateLimit: same fixed windows, counts only allowed hits,
// keyed by scope + subject, retryAfterSeconds = whole seconds to the end of the window (min 1).
const store = vi.hoisted(() => ({
  counts: new Map<string, number>(),
  calls: [] as { scope: string; subject: string; limit: number; windowSeconds: number }[],
}))

vi.mock('server-only', () => ({}))
vi.mock('@/lib/db', () => ({ StoreUnavailableError: class extends Error {} }))
vi.mock('@/lib/request', async () => {
  const actual = await vi.importActual<typeof import('@/lib/request')>('@/lib/request')
  return { ...actual, newRequestId: async () => 'req-p72' }
})
vi.mock('@/lib/verify', () => ({
  isValidWallet: () => true,
  verifyWallet: async () => ({
    status: 'ok',
    reused: false,
    proof: { id: 'proof', score: 1, verdict: 'v', plainStatus: 'p', calls: [] },
  }),
}))
vi.mock('@/lib/rate-limit', () => ({
  consumeRateLimit: async (input: {
    scope: string
    subject: string
    limit: number
    windowSeconds: number
  }) => {
    store.calls.push(input)
    const now = Date.now()
    const windowMs = input.windowSeconds * 1000
    const start = Math.floor(now / windowMs) * windowMs
    const key = `${input.scope}:${input.subject}:${start}`
    const count = store.counts.get(key) ?? 0
    if (count + 1 > input.limit) {
      return {
        allowed: false,
        retryAfterSeconds: Math.max(1, Math.ceil((start + windowMs - now) / 1000)),
      }
    }
    store.counts.set(key, count + 1)
    return { allowed: true }
  },
}))

import { POST } from '@/app/api/simulate/route'

const MINUTE = 60_000
const HOUR = 3_600_000

async function run(ip: string): Promise<Response> {
  const req = new Request('http://localhost/api/simulate', {
    method: 'POST',
    headers: { 'x-forwarded-for': ip },
  })
  return POST(req as never)
}

beforeEach(() => {
  store.counts.clear()
  store.calls.length = 0
  vi.useFakeTimers({ toFake: ['Date'] })
})
afterEach(() => vi.useRealTimers())

describe('Property 72: simulator rate limit', () => {
  it('allows exactly 1 per minute and 10 per hour per IP, independently for each IP', async () => {
    const step = fc.record({
      ip: fc.constantFrom('1.1.1.1', '2.2.2.2', '3.3.3.3'),
      dt: fc.constantFrom(0, 1_000, 59_000, 60_000, 61_000, 120_000, 300_000, 1_800_000),
    })
    await fc.assert(
      fc.asyncProperty(
        fc.integer({ min: 1_700_000_000_000, max: 1_800_000_000_000 }),
        fc.array(step, { minLength: 1, maxLength: 25 }),
        async (base, steps) => {
          store.counts.clear()
          let t = base
          // Independent model: minute counter is spent first; the hour counter only if the minute passed.
          const minute = new Map<string, number>()
          const hour = new Map<string, number>()
          const allowedAt: { ip: string; t: number }[] = []
          for (const s of steps) {
            t += s.dt
            vi.setSystemTime(t)
            const mk = `${s.ip}:${Math.floor(t / MINUTE)}`
            const hk = `${s.ip}:${Math.floor(t / HOUR)}`
            let expected = false
            if ((minute.get(mk) ?? 0) < 1) {
              minute.set(mk, 1)
              if ((hour.get(hk) ?? 0) < 10) {
                hour.set(hk, (hour.get(hk) ?? 0) + 1)
                expected = true
              }
            }
            const res = await run(s.ip)
            expect(res.status).toBe(expected ? 200 : 429)
            if (expected) allowedAt.push({ ip: s.ip, t })
            else {
              const retry = Number(res.headers.get('Retry-After'))
              expect(Number.isInteger(retry) && retry >= 1 && retry <= 3600).toBe(true)
            }
          }
          // Direct invariant on observed outcomes.
          const perMinute = new Map<string, number>()
          const perHour = new Map<string, number>()
          for (const a of allowedAt) {
            const mk = `${a.ip}:${Math.floor(a.t / MINUTE)}`
            const hk = `${a.ip}:${Math.floor(a.t / HOUR)}`
            perMinute.set(mk, (perMinute.get(mk) ?? 0) + 1)
            perHour.set(hk, (perHour.get(hk) ?? 0) + 1)
          }
          for (const n of perMinute.values()) expect(n).toBeLessThanOrEqual(1)
          for (const n of perHour.values()) expect(n).toBeLessThanOrEqual(10)
        },
      ),
      { numRuns: 30 },
    )
  })

  it('allows the 10th run in an hour and rejects the 11th', async () => {
    vi.setSystemTime(Math.floor(1_750_000_000_000 / HOUR) * HOUR)
    for (let i = 0; i < 10; i++) {
      expect((await run('9.9.9.9')).status).toBe(200)
      vi.setSystemTime(Date.now() + MINUTE)
    }
    const res = await run('9.9.9.9')
    expect(res.status).toBe(429)
    expect(Number(res.headers.get('Retry-After'))).toBeGreaterThanOrEqual(1)
    // A different IP is unaffected.
    expect((await run('8.8.8.8')).status).toBe(200)
  })

  it('uses the 1/60s and 10/3600s limits with a hashed subject, never the raw IP', async () => {
    await run('4.4.4.4')
    const minute = store.calls.find((c) => c.scope === 'simulate-minute')
    const hr = store.calls.find((c) => c.scope === 'simulate-hour')
    expect(minute).toMatchObject({ limit: 1, windowSeconds: 60 })
    expect(hr).toMatchObject({ limit: 10, windowSeconds: 3600 })
    expect(minute!.subject).toMatch(/^[0-9a-f]{64}$/)
    expect(minute!.subject).toBe(hr!.subject)
  })
})
