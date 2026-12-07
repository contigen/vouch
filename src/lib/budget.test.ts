import { describe, expect, it } from 'vitest'
import { StoreUnavailableError } from './db'
import { budgetLimit, reserve, retryAfterSeconds, windowStartMs, type BudgetStore } from './budget'

/** In-memory store with the same semantics as the SQL upsert. */
function memoryStore(): BudgetStore {
  const m = new Map<string, number>()
  return async ({ key, windowStart, amount, limit }) => {
    const k = `${key}|${windowStart.getTime()}`
    const next = (m.get(k) ?? 0) + amount
    if (next > limit) return null
    m.set(k, next)
    return next
  }
}

describe('budget', () => {
  it('computes retryAfterSeconds from the window boundary', () => {
    const base = 1_700_000_040_000 // multiple of 60000
    expect(windowStartMs(base + 5_999)).toBe(base)
    expect(retryAfterSeconds(base)).toBe(60)
    expect(retryAfterSeconds(base + 1_000)).toBe(59)
    expect(retryAfterSeconds(base + 59_999)).toBe(1)
  })

  it('reserves until the limit then refuses, and refills next window', async () => {
    const store = memoryStore()
    const now = 1_700_000_040_000 + 10_000
    expect(await reserve(4, { nowMs: now, limit: 5, store })).toEqual({ ok: true, used: 4, limit: 5 })
    expect(await reserve(2, { nowMs: now, limit: 5, store })).toEqual({ ok: false, retryAfterSeconds: 50 })
    expect(await reserve(1, { nowMs: now, limit: 5, store })).toMatchObject({ ok: true, used: 5 })
    expect(await reserve(1, { nowMs: now + 50_000, limit: 5, store })).toMatchObject({ ok: true, used: 1 })
  })

  it('fails closed when the store throws', async () => {
    const store: BudgetStore = async () => {
      throw new Error('down')
    }
    await expect(reserve(1, { store, limit: 5 })).rejects.toBeInstanceOf(StoreUnavailableError)
  })

  it('reads the limit from env with a default of 300', () => {
    expect(budgetLimit({})).toBe(300)
    expect(budgetLimit({ COINGECKO_BUDGET_RPM: '120' })).toBe(120)
    expect(budgetLimit({ CG_BUDGET_PER_MINUTE: '50' })).toBe(50)
    expect(budgetLimit({ COINGECKO_BUDGET_RPM: 'abc' })).toBe(300)
  })
})
