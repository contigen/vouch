import { StoreUnavailableError } from './db'
import { log } from './log'

const WINDOW_SECONDS = 60
const DEFAULT_LIMIT = 300
const KEY = 'cg:budget'

/** Result of a reservation. `retryAfterSeconds` is the time to the next window. */
export type Reservation =
  | { ok: true; used: number; limit: number }
  | { ok: false; retryAfterSeconds: number }

/** Atomic upsert. Returns the new count, or null when the budget would be exceeded. */
export type BudgetStore = (args: {
  key: string
  windowStart: Date
  expiresAt: Date
  amount: number
  limit: number
}) => Promise<number | null>

/** Start of the fixed one-minute window that contains `nowMs`. */
export function windowStartMs(nowMs: number): number {
  return Math.floor(nowMs / (WINDOW_SECONDS * 1000)) * WINDOW_SECONDS * 1000
}

/** `60 - secondsIntoWindow`, always 1 to 60. */
export function retryAfterSeconds(nowMs: number): number {
  const secondsInto = Math.floor((nowMs - windowStartMs(nowMs)) / 1000)
  return WINDOW_SECONDS - secondsInto
}

/** Budget per minute from COINGECKO_BUDGET_RPM (or CG_BUDGET_PER_MINUTE), default 300. */
export function budgetLimit(source: Record<string, string | undefined> = process.env): number {
  const raw = source.COINGECKO_BUDGET_RPM || source.CG_BUDGET_PER_MINUTE
  if (raw && /^\d+$/.test(raw)) {
    const n = Number(raw)
    if (n > 0) return n
  }
  return DEFAULT_LIMIT
}

const postgresStore: BudgetStore = async ({ key, windowStart, expiresAt, amount, limit }) => {
  const { prisma } = await import('./prisma')
  const rows = await prisma.$queryRaw<{ count: number }[]>`
    INSERT INTO "RateLimitBucket" ("key","windowStart","count","expiresAt")
    VALUES (${key}, ${windowStart}, ${amount}, ${expiresAt})
    ON CONFLICT ("key","windowStart")
    DO UPDATE SET "count" = "RateLimitBucket"."count" + ${amount}
    WHERE "RateLimitBucket"."count" + ${amount} <= ${limit}
    RETURNING "count"`
  return rows.length > 0 ? Number(rows[0].count) : null
}

export type ReserveOptions = {
  /** Epoch milliseconds. Defaults to `Date.now()`. */
  nowMs?: number
  limit?: number
  store?: BudgetStore
}

/**
 * Reserve `n` CoinGecko calls in the current one-minute window. Call this
 * before every attempt, including retries. A call that ends in a 4xx or 5xx
 * still counts. Throws `StoreUnavailableError` if the database fails, so the
 * caller fails closed.
 */
export async function reserve(n: number = 1, options: ReserveOptions = {}): Promise<Reservation> {
  if (!Number.isInteger(n) || n < 1) throw new RangeError('reserve amount must be a positive integer')
  const nowMs = options.nowMs ?? Date.now()
  const limit = options.limit ?? budgetLimit()
  const store = options.store ?? postgresStore
  const start = windowStartMs(nowMs)
  // Keep the row a little past its window so the cleanup job can remove it.
  const expiresAt = new Date(start + 2 * WINDOW_SECONDS * 1000)

  if (n > limit) return { ok: false, retryAfterSeconds: retryAfterSeconds(nowMs) }

  let count: number | null
  try {
    count = await store({ key: KEY, windowStart: new Date(start), expiresAt, amount: n, limit })
  } catch (cause) {
    if (cause instanceof StoreUnavailableError) throw cause
    log.error('db_error', { event: 'db_error', op: 'budget.reserve' })
    throw new StoreUnavailableError('budget.reserve', { cause })
  }
  if (count === null) return { ok: false, retryAfterSeconds: retryAfterSeconds(nowMs) }
  return { ok: true, used: count, limit }
}
