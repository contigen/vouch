import { describe, expect, it, vi } from 'vitest'

vi.mock('server-only', () => ({}))
vi.mock('./prisma', () => ({ prisma: {} }))

import { MAX_COUNTER_LIFETIME_MS, rateLimitKey, windowBounds } from './rate-limit'

describe('rate-limit helpers', () => {
  it('hashes the subject into the key', () => {
    const key = rateLimitKey('siws-nonce', '203.0.113.9')
    expect(key).toMatch(/^siws-nonce:[0-9a-f]{64}$/)
    expect(key).not.toContain('203.0.113.9')
  })

  it('computes the window, Retry-After and a 24 hour expiry', () => {
    const now = new Date(Date.UTC(2025, 0, 1, 0, 0, 45, 500))
    const b = windowBounds(now, 60)
    expect(b.windowStart.toISOString()).toBe('2025-01-01T00:00:00.000Z')
    expect(b.retryAfterSeconds).toBe(15)
    expect(b.expiresAt.getTime() - b.windowStart.getTime()).toBe(MAX_COUNTER_LIFETIME_MS)
  })

  it('never returns a Retry-After below 1', () => {
    expect(windowBounds(new Date(59_999), 60).retryAfterSeconds).toBe(1)
  })
})
