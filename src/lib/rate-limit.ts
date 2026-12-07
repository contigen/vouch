import 'server-only'
import { createHash } from 'node:crypto'
import { dbTry } from './db'
import { prisma } from './prisma'

/** Counters never outlive this, and neither do the hashed identifiers in their keys (R23.3). */
export const MAX_COUNTER_LIFETIME_MS = 24 * 60 * 60 * 1000
const PURGE_ONE_IN = 50

export type RateLimitInput = {
  /** Namespace such as `siws-nonce`, `verify-ip` or `verify-wallet`. */
  scope: string
  /** Raw IP address or wallet address. Only its SHA-256 is stored. */
  subject: string
  limit: number
  windowSeconds: number
  now?: Date
}

export type RateLimitResult =
  { allowed: true } | { allowed: false; retryAfterSeconds: number }

export function rateLimitKey(scope: string, subject: string): string {
  return `${scope}:${createHash('sha256').update(subject).digest('hex')}`
}

/** Fixed window containing `now`, and the whole seconds left until it ends (at least 1). */
export function windowBounds(
  now: Date,
  windowSeconds: number,
): { windowStart: Date; expiresAt: Date; retryAfterSeconds: number } {
  const windowMs = windowSeconds * 1000
  const startMs = Math.floor(now.getTime() / windowMs) * windowMs
  return {
    windowStart: new Date(startMs),
    expiresAt: new Date(startMs + MAX_COUNTER_LIFETIME_MS),
    retryAfterSeconds: Math.max(
      1,
      Math.ceil((startMs + windowMs - now.getTime()) / 1000),
    ),
  }
}

/**
 * Fixed-window counter in Postgres, atomic across instances.
 * Throws StoreUnavailableError when the database is unreachable, so callers fail closed.
 */
export async function consumeRateLimit(
  input: RateLimitInput,
): Promise<RateLimitResult> {
  const { scope, subject, limit, windowSeconds } = input
  if (!Number.isInteger(limit) || limit < 1)
    throw new RangeError('limit must be a positive integer')
  if (
    !Number.isInteger(windowSeconds) ||
    windowSeconds < 1 ||
    windowSeconds * 1000 > MAX_COUNTER_LIFETIME_MS
  ) {
    throw new RangeError('windowSeconds must be between 1 and 86400')
  }
  const now = input.now ?? new Date()
  const { windowStart, expiresAt, retryAfterSeconds } = windowBounds(
    now,
    windowSeconds,
  )
  const key = rateLimitKey(scope, subject)

  const res = await dbTry(
    'rate_limit_consume',
    () =>
      prisma.$queryRaw<{ count: number }[]>`
      INSERT INTO "RateLimitBucket" ("key","windowStart","count","expiresAt")
      VALUES (${key}, ${windowStart}, 1, ${expiresAt})
      ON CONFLICT ("key","windowStart")
      DO UPDATE SET "count" = "RateLimitBucket"."count" + 1
      WHERE "RateLimitBucket"."count" + 1 <= ${limit}
      RETURNING "count"`,
  )
  if (!res.ok) throw res.error

  if (Math.floor(Math.random() * PURGE_ONE_IN) === 0) {
    // Best-effort purge of expired counters; failures are logged by dbTry and ignored.
    void dbTry('rate_limit_purge', () =>
      prisma.rateLimitBucket.deleteMany({ where: { expiresAt: { lt: now } } }),
    )
  }

  return res.value.length > 0
    ? { allowed: true }
    : { allowed: false, retryAfterSeconds }
}
