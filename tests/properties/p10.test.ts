// Feature: vouch, Property 10: Null balance is recomputed from the raw amount
// **Validates: Requirements 2.7**
import { afterEach, describe, expect, it, vi } from 'vitest'
import fc from 'fast-check'

vi.mock('server-only', () => ({}))
vi.mock('@/lib/env', () => ({
  env: () => ({ COINGECKO_API_KEY: 'test-key', COINGECKO_MAX_PAGES: 2 }),
}))
vi.mock('@/lib/prisma', () => ({
  prisma: { $queryRaw: vi.fn(async () => [{ count: 1 }]) },
}))
vi.mock('@/lib/budget', () => ({
  reserve: vi.fn(async () => ({ ok: true, used: 1, limit: 300 })),
}))

import { getBalances } from '@/lib/coingecko'
import { deriveScorerInput, rawToDecimal } from '@/lib/derive-inputs'
import type { CgBalanceItem } from '@/lib/coingecko-schemas'

const WALLET = '7xKXtg2CW87d97TXJSDpbD5jBkheTqA83TZRuJosgAsU'

/** Independent reference: exact decimal text of raw / 10^decimals via BigInt. */
function expectedText(raw: bigint, decimals: number): string {
  const s = raw.toString().padStart(decimals + 1, '0')
  const cut = s.length - decimals
  return decimals === 0 ? s : `${s.slice(0, cut)}.${s.slice(cut)}`
}

const arbCase = fc.record({
  raw: fc.bigInt({ min: 0n, max: 10n ** 20n }),
  decimals: fc.integer({ min: 0, max: 18 }),
})

function item(raw: bigint, decimals: number): CgBalanceItem {
  return {
    network: 'solana',
    address: 'TokenMint1111111111111111111111111111111111',
    token_type: 'spl',
    symbol: 'TST',
    decimals,
    balance_raw: raw.toString(),
    balance: null,
    value_usd: '10',
    total_reserve_in_usd: '100000',
  }
}

afterEach(() => vi.unstubAllGlobals())

describe('Property 10: null balance is recomputed from the raw amount', () => {
  it('rawToDecimal matches the exact BigInt reference', () => {
    fc.assert(
      fc.property(arbCase, ({ raw, decimals }) => {
        const got = rawToDecimal(raw.toString(), decimals)
        expect(got).toBe(Number(expectedText(raw, decimals)))
      }),
      { numRuns: 100 },
    )
  })

  it('getBalances fills a null balance from balance_raw and decimals', async () => {
    await fc.assert(
      fc.asyncProperty(arbCase, async ({ raw, decimals }) => {
        const body = {
          data: {
            attributes: {
              wallet_address: WALLET,
              total_holdings: 1,
              balances: [item(raw, decimals)],
            },
          },
        }
        vi.stubGlobal(
          'fetch',
          vi.fn(async () => new Response(JSON.stringify(body), { status: 200 })),
        )
        const r = await getBalances(WALLET)
        expect(r.data).toHaveLength(1)
        const b = r.data[0].balance
        expect(b).not.toBeNull()
        expect(b).not.toBeUndefined()
        expect(Number(b)).toBe(Number(expectedText(raw, decimals)))
      }),
      { numRuns: 100 },
    )
  })

  it('a present balance is kept and a null one is recomputed in the derived holding', () => {
    fc.assert(
      fc.property(arbCase, ({ raw, decimals }) => {
        const nullItem = item(raw, decimals)
        const res = deriveScorerInput({
          walletAddress: WALLET,
          referenceTime: 1_780_000_000,
          balances: [nullItem],
          transfers: [],
          trades: [],
          pnl: [],
          truncation: { holdings: false, transfers: false, trades: false, pnl: false },
        })
        expect(res.input.holdings).toHaveLength(1)
        expect(res.input.holdings[0].balance).toBe(
          Number(expectedText(raw, decimals)),
        )
        expect(res.notAvailable.some((n) => n.metric.endsWith('.balance'))).toBe(false)
      }),
      { numRuns: 100 },
    )
  })
})
