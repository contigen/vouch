import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'
vi.mock('server-only', () => ({}))
vi.mock('@/lib/env', () => ({ env: () => ({}) }))
vi.mock('@/lib/prisma', () => ({ prisma: {} }))
vi.mock('@/lib/log', () => ({
  log: { info: () => {}, warn: () => {}, error: () => {}, alert: () => {} },
}))
vi.mock('@/lib/request', async orig => ({
  ...(await orig<typeof import('@/lib/request')>()),
  newRequestId: async () => 'req-q',
}))
vi.mock('@/lib/api-guard', () => ({ guardRate: async () => null }))
const q = vi.hoisted(() => ({
  calls: [] as unknown[][],
  result: null as unknown,
  fail: false,
}))
vi.mock('@/lib/quotes', () => ({
  quoteTicket: async (...a: unknown[]) => {
    q.calls.push(a)
    if (q.fail) throw new Error('cg down')
    return q.result
  },
}))
import { GET } from './route'

const A = 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v'
const get = (qs: string) =>
  GET(new NextRequest(`https://vouch.test/api/quotes?${qs}`))

beforeEach(() => {
  q.calls = []
  q.result = null
  q.fail = false
})

describe('GET /api/quotes', () => {
  it('returns the quote set with no-store', async () => {
    const set = {
      ticketUsd: 100,
      solUsd: 100,
      quotedAt: '2026-01-01T00:00:00.000Z',
      quotes: [{ address: A, status: 'no_depth' }],
    }
    q.result = set
    const res = await get(`ticket=1000000000&tokens=${A}`)
    expect(res.status).toBe(200)
    expect(res.headers.get('cache-control')).toBe('no-store')
    expect(await res.json()).toEqual({ requestId: 'req-q', ...set })
    expect(q.calls[0][0]).toBe(1_000_000_000n)
    expect(q.calls[0][1]).toEqual([A])
  })

  it('answers 502 "Quotes unavailable" when CoinGecko fails', async () => {
    q.fail = true
    const res = await get(`ticket=1000000000&tokens=${A}`)
    expect(res.status).toBe(502)
    expect(JSON.stringify(await res.json())).toContain('Quotes unavailable')
  })

  it('rejects a malformed query without calling CoinGecko', async () => {
    for (const qs of [
      `tokens=${A}`,
      `ticket=abc&tokens=${A}`,
      'ticket=1&tokens=not-a-key',
      `ticket=1&tokens=${A}&extra=1`,
    ]) {
      expect((await get(qs)).status).toBe(400)
    }
    expect(q.calls).toHaveLength(0)
  })
})
