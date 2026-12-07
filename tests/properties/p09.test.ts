// Feature: vouch, Property 9: Pagination follows the cursor until null or the cap, and truncation is reported correctly
// **Validates: Requirements 2.4, 2.5, 6.9**
import { afterEach, describe, it, expect, vi } from 'vitest'
import fc from 'fast-check'

const state = vi.hoisted(() => ({ maxPages: 3 }))
vi.mock('server-only', () => ({}))
vi.mock('@/lib/env', () => ({
  env: () => ({
    COINGECKO_API_KEY: 'test-key',
    COINGECKO_MAX_PAGES: state.maxPages,
  }),
}))
vi.mock('@/lib/prisma', () => ({
  prisma: { $queryRaw: vi.fn(async () => [{ count: 1 }]) },
}))
vi.mock('@/lib/budget', () => ({
  reserve: vi.fn(async () => ({ ok: true, used: 1, limit: 300 })),
}))

import { getTransfers, getTrades } from '@/lib/coingecko'

const WALLET = '7xKXtg2CW87d97TXJSDpbD5jBkheTqA83TZRuJosgAsU'
const REF = 1_780_000_000

const row = (tag: string) => ({
  id: tag,
  type: 'transfer',
  attributes: {
    tx_hash: tag,
    direction: 'in',
    token_address: 'So11111111111111111111111111111111111111112',
    amount_raw: '1',
    block_timestamp: '2026-05-20T00:00:00Z',
    from_address: 'a',
    to_address: 'b',
  },
})

const tradeRow = (tag: string) => ({
  id: tag,
  type: 'trade',
  attributes: {
    tx_hash: tag,
    block_timestamp: '2026-05-20T00:00:00Z',
    pool_address: 'pool',
    kind: 'buy',
    is_anomalous: false,
    from_token_address: 'So11111111111111111111111111111111111111112',
    to_token_address: 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v',
    from_token_amount: '1',
    to_token_amount: '1',
  },
})

afterEach(() => vi.unstubAllGlobals())

describe('Property 9: pagination', () => {
  for (const [name, call, mk] of [
    ['transfers', getTransfers, row],
    ['trades', getTrades, tradeRow],
  ] as const) {
    it(`${name}: requests min(chain, cap) pages, concatenates rows, flags truncation exactly`, async () => {
      await fc.assert(
        fc.asyncProperty(
          fc.integer({ min: 1, max: 8 }),
          fc.integer({ min: 1, max: 5 }),
          fc.uniqueArray(fc.stringMatching(/^[A-Za-z0-9]{4,12}$/), {
            minLength: 8,
            maxLength: 8,
          }),
          fc.integer({ min: 0, max: 3 }),
          async (chainLength, cap, cursors, rowsPerPage) => {
            state.maxPages = cap
            // Page i is reached with cursor[i-1]; page 0 has no cursor. Last page has next_cursor null.
            const pageOf = new Map<string | null, number>([[null, 0]])
            cursors.forEach((c, i) => pageOf.set(c, i + 1))
            const seen: (string | null)[] = []
            let pageCalls = 0
            const f = vi.fn(async (input: URL | string) => {
              const url = new URL(String(input))
              // The background monthly-credit check may hit /key once; it is not a page request.
              if (url.pathname.endsWith('/key')) return new Response('{}', { status: 200 })
              const cursor = url.searchParams.get('cursor')
              pageCalls++
              seen.push(cursor)
              const i = pageOf.get(cursor)!
              const data = Array.from({ length: rowsPerPage }, (_, k) =>
                mk(`p${i}r${k}`),
              )
              const meta = {
                next_cursor: i < chainLength - 1 ? cursors[i] : null,
              }
              return new Response(JSON.stringify({ data, meta }), {
                status: 200,
              })
            })
            vi.stubGlobal('fetch', f)

            const r = await call(WALLET, REF)
            const expected = Math.min(chainLength, cap)
            expect(pageCalls).toBe(expected)
            expect(r.calls).toHaveLength(expected)
            expect(r.data).toHaveLength(expected * rowsPerPage)
            expect(r.truncated).toBe(chainLength > cap)
            // Each request carries the cursor returned by the previous page.
            expect(seen).toEqual([null, ...cursors.slice(0, expected - 1)])
          },
        ),
        { numRuns: 100 },
      )
    })
  }

  it('treats an empty-string cursor as the end of the chain', async () => {
    state.maxPages = 3
    const f = vi.fn(
      async () =>
        new Response(JSON.stringify({ data: [], meta: { next_cursor: '' } }), {
          status: 200,
        }),
    )
    vi.stubGlobal('fetch', f)
    const r = await getTransfers(WALLET, REF)
    expect(f).toHaveBeenCalledTimes(1)
    expect(r.truncated).toBe(false)
  })
})
