import { beforeEach, describe, expect, it, vi } from 'vitest'
vi.mock('server-only', () => ({}))
vi.mock('./env', () => ({
  env: () => ({ COINGECKO_API_KEY: 'SECRET-KEY-123', COINGECKO_MAX_PAGES: 2 }),
}))
vi.mock('./prisma', () => ({
  prisma: { $queryRaw: vi.fn(async () => [{ count: 1 }]) },
}))
vi.mock('./budget', () => ({
  reserve: vi.fn(async () => ({ ok: true, used: 1, limit: 300 })),
}))
import { getTokenPrices } from './coingecko'
import { buildQuote, isQuoteStale, quoteTicket } from './quotes'

const A = 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v'
const B = 'JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN'
const json = (body: unknown) =>
  new Response(JSON.stringify(body), { status: 200 })
const tokenBody = {
  data: {
    attributes: {
      token_prices: { [A]: '1.0', [B]: '0.5' },
      total_reserve_in_usd: { [A]: '2000', [B]: '1999.99' },
    },
  },
}

beforeEach(() => {
  vi.spyOn(console, 'error').mockImplementation(() => {})
  vi.spyOn(console, 'log').mockImplementation(() => {})
})

describe('getTokenPrices', () => {
  it('requests the plural endpoint with reserves and parses numbers', async () => {
    const f = vi.fn(async () => json(tokenBody))
    vi.stubGlobal('fetch', f)
    const m = await getTokenPrices([A, B, A])
    const url = new URL(String((f.mock.calls[0] as unknown[])[0]))
    expect(url.pathname).toBe(
      `/api/v3/onchain/simple/networks/solana/token_price/${A},${B}`,
    )
    expect(url.searchParams.get('include_total_reserve_in_usd')).toBe('true')
    expect(m.get(A)).toEqual({ priceUsd: 1, totalReserveUsd: 2000 })
  })

  it('rejects more than 100 addresses and skips the call for none', async () => {
    const f = vi.fn()
    vi.stubGlobal('fetch', f)
    await expect(
      getTokenPrices(Array.from({ length: 101 }, (_, i) => `a${i}`)),
    ).rejects.toThrow(RangeError)
    expect((await getTokenPrices([])).size).toBe(0)
    expect(f).not.toHaveBeenCalled()
  })
})

describe('quotes', () => {
  it('offers a token at exactly 20x and refuses just below', () => {
    expect(
      buildQuote(A, 100, { priceUsd: 2, totalReserveUsd: 2000 }),
    ).toMatchObject({
      status: 'quoted',
      tokenAmount: 50,
    })
    expect(
      buildQuote(A, 100, { priceUsd: 2, totalReserveUsd: 1999.99 }),
    ).toEqual({ address: A, status: 'no_depth' })
    expect(
      buildQuote(A, 100, { priceUsd: 2, totalReserveUsd: null }).status,
    ).toBe('no_depth')
    expect(buildQuote(A, 100, undefined).status).toBe('no_depth')
  })

  it('marks quotes older than 60 seconds stale', () => {
    const t = '2026-01-01T00:00:00.000Z'
    const base = Date.parse(t)
    expect(isQuoteStale(t, base + 60_000)).toBe(false)
    expect(isQuoteStale(t, base + 60_001)).toBe(true)
  })

  it('computes quotes from the live SOL price', async () => {
    const f = vi.fn(async (u: unknown) =>
      String(u).includes('/simple/price')
        ? json({ solana: { usd: 100, last_updated_at: 1 } })
        : json(tokenBody),
    )
    vi.stubGlobal('fetch', f)
    // 1 SOL at 100 USD = 100 USD ticket
    const set = await quoteTicket(1_000_000_000n, [A, B], {}, () => 0)
    expect(set.ticketUsd).toBe(100)
    expect(set.quotedAt).toBe('1970-01-01T00:00:00.000Z')
    expect(set.quotes[0]).toMatchObject({
      address: A,
      status: 'quoted',
      tokenAmount: 100,
    })
    expect(set.quotes[1]).toMatchObject({ address: B, status: 'no_depth' })
  })

  it('offers a token at exactly 20x through quoteTicket and refuses at the next cent below', async () => {
    const body = (reserve: string) => ({
      data: {
        attributes: {
          token_prices: { [A]: '1.0' },
          total_reserve_in_usd: { [A]: reserve },
        },
      },
    })
    for (const [reserve, status] of [
      ['2000', 'quoted'],
      ['1999.99', 'no_depth'],
    ] as const) {
      vi.stubGlobal(
        'fetch',
        vi.fn(async (u: unknown) =>
          String(u).includes('/simple/price')
            ? json({ solana: { usd: 100, last_updated_at: 1 } })
            : json(body(reserve)),
        ),
      )
      const set = await quoteTicket(1_000_000_000n, [A])
      expect(set.quotes[0].status).toBe(status)
    }
  })

  it('propagates a network error so the UI can show Quotes unavailable', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        throw new TypeError('network down')
      }),
    )
    await expect(quoteTicket(1_000_000_000n, [A])).rejects.toBeDefined()
  })

  it('propagates a CoinGecko failure so the UI can show Quotes unavailable', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response('{}', { status: 404 })),
    )
    await expect(quoteTicket(1_000_000_000n, [A])).rejects.toMatchObject({
      name: 'CgError',
    })
  })
})
