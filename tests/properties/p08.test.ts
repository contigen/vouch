// Feature: vouch, Property 8: Every wallet request is well-formed and key-bearing
// **Validates: Requirements 2.1, 2.3, 2.6**
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import fc from 'fast-check'
import { arbSolanaAddress } from '../arbitraries'

vi.mock('server-only', () => ({}))
vi.mock('@/lib/env', () => ({
  env: () => ({ COINGECKO_API_KEY: 'test-key-p08', COINGECKO_MAX_PAGES: 3 }),
}))
vi.mock('@/lib/budget', () => ({
  reserve: async () => ({ ok: true, used: 1, limit: 300 }),
}))
vi.mock('@/lib/prisma', () => ({
  prisma: { $queryRaw: async () => [{ count: 0 }] },
}))

import { CG_BASE_URL, getBalances, getPnl, getTrades, getTransfers } from '@/lib/coingecko'

interface Captured {
  url: URL
  key: string | undefined
}

let captured: Captured[] = []

beforeEach(() => {
  captured = []
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: URL | string, init?: RequestInit) => {
      const headers = new Headers(init?.headers)
      captured.push({ url: new URL(String(input)), key: headers.get('x-cg-pro-api-key') ?? undefined })
      // An empty object fails schema parsing, which is fine: only the request is under test.
      return new Response('{}', { status: 200 })
    }),
  )
})

afterEach(() => {
  vi.unstubAllGlobals()
})

async function request(run: () => Promise<unknown>): Promise<Captured> {
  captured = []
  await run().catch(() => undefined)
  expect(captured).toHaveLength(1)
  return captured[0]
}

describe('Property 8: wallet request builders', () => {
  it('every builder targets the base URL with the API key header and the right path and query', async () => {
    await fc.assert(
      fc.asyncProperty(arbSolanaAddress, fc.integer({ min: 1_600_000_000, max: 1_900_000_000 }), async (addr, ref) => {
        const base = new URL(CG_BASE_URL)
        const prefix = base.pathname

        const bal = await request(() => getBalances(addr))
        const tr = await request(() => getTransfers(addr, ref))
        const td = await request(() => getTrades(addr, ref))
        const pnl = await request(() => getPnl(addr))

        for (const c of [bal, tr, td, pnl]) {
          expect(c.url.origin).toBe(base.origin)
          expect(c.url.pathname.startsWith(prefix + '/')).toBe(true)
          expect(c.key).toBe('test-key-p08')
          // The key never travels in the URL.
          expect(c.url.href).not.toContain('test-key-p08')
        }

        expect(bal.url.pathname).toBe(`${prefix}/onchain/wallets/${addr}/balances`)
        expect(bal.url.searchParams.get('networks')).toBe('solana')
        expect(bal.url.searchParams.get('reserve_in_usd_min')).toBe('5000')
        expect(bal.url.searchParams.get('value_usd_min')).toBe('1')

        expect(tr.url.pathname).toBe(`${prefix}/onchain/networks/solana/wallets/${addr}/transfers`)
        expect(td.url.pathname).toBe(`${prefix}/onchain/networks/solana/wallets/${addr}/trades`)
        expect(td.url.searchParams.get('include_anomalous')).toBe('true')

        expect(pnl.url.pathname).toBe(`${prefix}/onchain/wallets/${addr}/pnl`)
        expect(pnl.url.searchParams.get('networks')).toBe('solana')
      }),
      { numRuns: 100 },
    )
  })
})
