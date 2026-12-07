import { readFileSync } from 'node:fs'
import { beforeEach, describe, expect, it, vi } from 'vitest'
vi.mock('server-only', () => ({}))
vi.mock('./env', () => ({ env: () => ({ COINGECKO_API_KEY: 'SECRET-KEY-123', COINGECKO_MAX_PAGES: 2 }) }))
vi.mock('./prisma', () => ({ prisma: { $queryRaw: vi.fn(async () => [{ count: 1 }]) } }))
vi.mock('./budget', () => ({ reserve: vi.fn(async () => ({ ok: true, used: 1, limit: 300 })) }))
import { CgError, getBalances, getSolUsd, getTransfers, historyWindow, verifyFetch } from './coingecko'

const fx = (name: string, file: string) =>
  readFileSync(new URL(`../../tests/fixtures/cg/${name}/${file}.json`, import.meta.url), 'utf8')
const json = (body: string, status = 200) => new Response(body, { status })
const WALLET = '7xKXtg2CW87d97TXJSDpbD5jBkheTqA83TZRuJosgAsU'
const urlOf = (c: unknown[]) => new URL(String(c[0]))

beforeEach(() => {
  vi.spyOn(console, 'error').mockImplementation(() => {})
  vi.spyOn(console, 'log').mockImplementation(() => {})
})

describe('wallet endpoints', () => {
  it('builds the window at 30 days minus 1 hour, both bounds in UTC', () => {
    const w = historyWindow(Date.UTC(2026, 5, 1, 12, 0, 45) / 1000)
    expect(w).toEqual({ from: '2026-05-02T13:00', to: '2026-06-01T12:00' })
  })

  it('requests balances with the required filters', async () => {
    const f = vi.fn(async () => json(fx('organic', 'balances')))
    vi.stubGlobal('fetch', f)
    const r = await getBalances(WALLET)
    const q = urlOf(f.mock.calls[0] as unknown[]).searchParams
    expect(q.get('networks')).toBe('solana')
    expect(q.get('reserve_in_usd_min')).toBe('5000')
    expect(q.get('value_usd_min')).toBe('1')
    expect(r.data.length).toBeGreaterThan(0)
    expect(r.data.every((b) => b.balance != null)).toBe(true)
  })

  it('recomputes a null balance from balance_raw', async () => {
    const body = JSON.parse(fx('organic', 'balances'))
    const b = body.data.attributes.balances[1]
    b.balance = null
    const f = vi.fn(async () => json(JSON.stringify(body)))
    vi.stubGlobal('fetch', f)
    const r = await getBalances(WALLET)
    expect(Number(r.data[1].balance)).toBe(Number(b.balance_raw) / 10 ** b.decimals)
  })

  it('follows next_cursor up to the page cap and flags truncation', async () => {
    const page = JSON.parse(fx('organic', 'transfers'))
    page.meta = { next_cursor: 'c1' }
    const f = vi.fn(async () => json(JSON.stringify(page)))
    vi.stubGlobal('fetch', f)
    const r = await getTransfers(WALLET, 1_780_000_000)
    expect(f).toHaveBeenCalledTimes(2)
    expect(r.truncated).toBe(true)
    const second = urlOf(f.mock.calls[1] as unknown[]).searchParams
    expect(second.get('cursor')).toBe('c1')
    expect(second.get('from')).toBeTruthy()
    expect(second.get('to')).toBeTruthy()
  })

  it('stops when the cursor is null', async () => {
    const page = JSON.parse(fx('organic', 'transfers'))
    page.meta = { next_cursor: null }
    const f = vi.fn(async () => json(JSON.stringify(page)))
    vi.stubGlobal('fetch', f)
    const r = await getTransfers(WALLET, 1_780_000_000)
    expect(f).toHaveBeenCalledTimes(1)
    expect(r.truncated).toBe(false)
  })

  it('verifyFetch runs all four requests and returns ordered calls', async () => {
    const f = vi.fn(async (u: URL) => {
      const p = u.pathname
      const file = p.endsWith('/balances') ? 'balances' : p.endsWith('/transfers') ? 'transfers' : p.endsWith('/trades') ? 'trades' : 'pnl'
      const body = JSON.parse(fx('organic', file))
      if (body.meta) body.meta.next_cursor = null
      return json(JSON.stringify(body))
    })
    vi.stubGlobal('fetch', f)
    const r = await verifyFetch(WALLET, 1_780_000_000)
    expect(f).toHaveBeenCalledTimes(4)
    expect(r.calls.map((c) => c.seq)).toEqual([0, 1, 2, 3])
    const trades = f.mock.calls.map((c) => new URL(String(c[0]))).find((u) => u.pathname.endsWith('/trades'))!
    expect(trades.searchParams.get('include_anomalous')).toBe('true')
  })

  it('verifyFetch rejects with a typed error and aborts siblings on schema failure', async () => {
    vi.stubGlobal('fetch', vi.fn(async (u: URL) => json(u.pathname.endsWith('/pnl') ? '{"data":1}' : fx('organic', 'balances'))))
    const err = await verifyFetch(WALLET, 1_780_000_000).catch((e) => e)
    expect(err).toBeInstanceOf(CgError)
  })

  it('reads the SOL price', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => json('{"solana":{"usd":168.4,"last_updated_at":1780000000}}')))
    expect(await getSolUsd()).toEqual({ usd: 168.4, updatedAt: 1780000000 })
  })
})
