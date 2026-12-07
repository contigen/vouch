// Feature: vouch, Property 64: A pending Drop older than its expiry is always purged with its secret
// **Validates: Requirements 14.9**
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import fc from 'fast-check'

type Row = {
  id: string
  status: 'PENDING' | 'PUBLISHED' | 'CLOSED'
  pendingExpiresAt: Date | null
  secretCiphertext: Uint8Array | null
}

// In-memory store standing in for the Drop table.
const store = vi.hoisted(() => ({ rows: [] as Row[] }))

vi.mock('server-only', () => ({}))
vi.mock('next/server', () => ({ connection: async () => undefined }))
vi.mock('@/lib/log', () => ({
  log: { info: () => undefined, warn: () => undefined, error: () => undefined, alert: () => undefined },
}))
vi.mock('@/lib/prisma', () => {
  const empty = { deleteMany: async () => ({ count: 0 }), updateMany: async () => ({ count: 0 }) }
  return {
    prisma: {
      drop: {
        deleteMany: async ({
          where,
        }: {
          where: { status: string; pendingExpiresAt: { lte: Date } }
        }) => {
          const before = store.rows.length
          store.rows = store.rows.filter(
            (r) =>
              !(
                r.status === where.status &&
                r.pendingExpiresAt !== null &&
                r.pendingExpiresAt.getTime() <= where.pendingExpiresAt.lte.getTime()
              ),
          )
          return { count: before - store.rows.length }
        },
      },
      verificationProof: empty,
      proofCall: empty,
      rateLimitBucket: empty,
      authNonce: empty,
    },
  }
})

import { GET } from '@/app/api/cron/purge/route'
import { isPendingExpired, pendingExpiry } from '@/lib/drops'

const NOW = new Date('2030-01-01T00:00:00.000Z')
const HOUR = 3_600_000

beforeAll(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(NOW)
  process.env.CRON_SECRET = 'cron-secret-p64'
})
afterAll(() => {
  vi.useRealTimers()
})
beforeEach(() => {
  store.rows = []
})

const call = () =>
  GET(new Request('https://x.test/api/cron/purge', { headers: { authorization: 'Bearer cron-secret-p64' } }))

// Age in ms since creation. Spans well before, exactly at, and after the 24-hour expiry.
const arbAge = fc.oneof(
  fc.integer({ min: 0, max: 48 * HOUR }),
  fc.constantFrom(24 * HOUR - 1, 24 * HOUR, 24 * HOUR + 1),
)
const arbRow = fc.record({
  status: fc.constantFrom<Row['status']>('PENDING', 'PUBLISHED', 'CLOSED'),
  age: arbAge,
  hasSecret: fc.boolean(),
  noExpiry: fc.boolean(),
})

describe('Property 64: pending Drop purge', () => {
  it('purges every expired PENDING Drop (and its secret) and nothing else', async () => {
    await fc.assert(
      fc.asyncProperty(fc.array(arbRow, { maxLength: 20 }), async (specs) => {
        store.rows = specs.map((s, i) => ({
          id: `d${i}`,
          status: s.status,
          pendingExpiresAt: s.noExpiry ? null : pendingExpiry(new Date(NOW.getTime() - s.age)),
          secretCiphertext: s.hasSecret ? new Uint8Array([1, 2, 3]) : null,
        }))
        const before = [...store.rows]
        const res = await call()
        expect(res.status).toBe(200)

        const expired = before.filter((r) => isPendingExpired(r, NOW))
        const kept = before.filter((r) => !isPendingExpired(r, NOW))
        expect(store.rows.map((r) => r.id)).toEqual(kept.map((r) => r.id))
        // No expired pending row, and so no secret ciphertext, survives.
        expect(store.rows.some((r) => isPendingExpired(r, NOW))).toBe(false)
        expect(((await res.json()) as { counts: { pendingDrops: number } }).counts.pendingDrops).toBe(
          expired.length,
        )
      }),
      { numRuns: 100 },
    )
  })

  it('rejects an unauthorized caller without purging', async () => {
    store.rows = [
      { id: 'a', status: 'PENDING', pendingExpiresAt: new Date(NOW.getTime() - HOUR), secretCiphertext: null },
    ]
    const res = await GET(new Request('https://x.test/api/cron/purge'))
    expect(res.status).toBe(401)
    expect(store.rows).toHaveLength(1)
  })
})
