import { createHash } from 'node:crypto'
import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('server-only', () => ({}))
vi.mock('./env', () => ({ env: () => ({ COINGECKO_API_KEY: 'SECRET-KEY-123' }) }))
vi.mock('./prisma', () => ({ prisma: { $queryRaw: vi.fn(async () => [{ count: 1 }]) } }))

const reserve = vi.fn()
vi.mock('./budget', () => ({ reserve: (...a: unknown[]) => reserve(...a) }))

import { backoffMs, cgGet, CgError, creditsLow, extractCgCode, parseRetryAfterMs } from './coingecko'

const res = (status: number, body: string, headers: Record<string, string> = {}) =>
  new Response(body, { status, headers })

beforeEach(() => {
  reserve.mockReset()
  reserve.mockResolvedValue({ ok: true, used: 1, limit: 300 })
  vi.restoreAllMocks()
  vi.spyOn(console, 'error').mockImplementation(() => {})
})

describe('helpers', () => {
  it('extracts error codes from any envelope', () => {
    expect(extractCgCode('{"status":{"error_code":10005}}')).toBe(10005)
    expect(extractCgCode('{"error_code": 429}')).toBe(429)
    expect(extractCgCode('nope')).toBeUndefined()
  })
  it('caps Retry-After at 3 s and otherwise backs off exponentially', () => {
    expect(parseRetryAfterMs('10')).toBe(10000)
    expect(backoffMs(0, 10000)).toBe(3000)
    expect(backoffMs(1, undefined, () => 0)).toBe(800)
    expect(backoffMs(1, undefined, () => 0.999)).toBeLessThanOrEqual(1000)
  })
  it('flags credits under 20 percent', () => {
    expect(creditsLow({ monthly_call_credit: 100, current_remaining_monthly_calls: 19 })).toBe(true)
    expect(creditsLow({ monthly_call_credit: 100, current_remaining_monthly_calls: 20 })).toBe(false)
  })
})

describe('cgGet', () => {
  it('hashes raw bytes, sends the key only as a header and keeps it out of the call', async () => {
    const body = '{"ok":true}'
    const fetchMock = vi.fn(async () => res(200, body))
    vi.stubGlobal('fetch', fetchMock)
    const { call, json } = await cgGet('/x/{a}', '/x/abc', { q: '1' })
    expect(json).toEqual({ ok: true })
    expect(call.sha256).toBe(createHash('sha256').update(body).digest('hex'))
    expect(JSON.stringify({ ...call, body: undefined })).not.toContain('SECRET-KEY-123')
    const [url, init] = fetchMock.mock.calls[0] as unknown as [URL, RequestInit]
    expect(String(url)).toBe('https://pro-api.coingecko.com/api/v3/x/abc?q=1')
    expect(String(url)).not.toContain('SECRET')
    expect((init.headers as Record<string, string>)['x-cg-pro-api-key']).toBe('SECRET-KEY-123')
  })

  it('reserves budget on every attempt including retries, then reports rate_limited', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => res(429, '{}', { 'retry-after': '0' })))
    const err = await cgGet('/x', '/x', {}).catch((e) => e)
    expect(err).toBeInstanceOf(CgError)
    expect(err.kind).toBe('rate_limited')
    expect(reserve).toHaveBeenCalledTimes(3)
  })

  it('maps auth codes without retrying', async () => {
    const fetchMock = vi.fn(async () => res(400, '{"error":{"error_code":10010}}'))
    vi.stubGlobal('fetch', fetchMock)
    const err = await cgGet('/x', '/x', {}).catch((e) => e)
    expect(err.kind).toBe('auth')
    expect(err.cgCode).toBe(10010)
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('returns budget error with no fetch when the budget is exhausted', async () => {
    reserve.mockResolvedValue({ ok: false, retryAfterSeconds: 12 })
    const fetchMock = vi.fn()
    vi.stubGlobal('fetch', fetchMock)
    const err = await cgGet('/x', '/x', {}).catch((e) => e)
    expect(err.kind).toBe('budget')
    expect(err.retryAfterSeconds).toBe(12)
    expect(fetchMock).not.toHaveBeenCalled()
  })
})
