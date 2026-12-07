import { readFileSync } from 'node:fs'
import path from 'node:path'
import { describe, expect, test } from 'vitest'
import {
  parseBalances,
  parsePnl,
  parseTrades,
  parseTransfers,
} from '@/lib/coingecko-schemas'
import { deriveScorerInput, rawToDecimal } from '@/lib/derive-inputs'
import { scoreWallet } from '@/lib/entropy-scorer'

const DIR = path.resolve(__dirname, '../../tests/fixtures/cg')
const wallets = JSON.parse(readFileSync(path.join(DIR, 'wallets.json'), 'utf8'))
  .wallets as Record<string, string>
const load = (kind: string, file: string): unknown =>
  JSON.parse(readFileSync(path.join(DIR, kind, `${file}.json`), 'utf8'))
const REF = Math.floor(Date.parse('2026-06-01T12:00:00Z') / 1000)

function derive(kind: 'organic' | 'bot' | 'empty') {
  return deriveScorerInput({
    walletAddress: wallets[kind],
    referenceTime: REF,
    balances: parseBalances(load(kind, 'balances')).data.attributes.balances,
    transfers: parseTransfers(load(kind, 'transfers')).data,
    trades: parseTrades(load(kind, 'trades')).data,
    pnl: parsePnl(load(kind, 'pnl')).data.attributes.token_stats,
    truncation: { holdings: false, transfers: false, trades: false, pnl: false },
  })
}

describe('deriveScorerInput', () => {
  test('organic fixture derives a valid, scoreable input', () => {
    const { input } = derive('organic')
    expect(input.holdings.length).toBeGreaterThan(0)
    expect(input.transfers.every((t) => Number.isInteger(t.timestamp))).toBe(true)
    const r = scoreWallet(input)
    expect(r.ok).toBe(true)
  })

  test('bot fixture derives a valid input and scores no higher than organic', () => {
    const bot = scoreWallet(derive('bot').input)
    const organic = scoreWallet(derive('organic').input)
    expect(bot.ok && organic.ok).toBe(true)
    if (bot.ok && organic.ok) {
      expect(bot.value.score).toBeLessThan(organic.value.score)
    }
  })

  test('empty wallet derives empty arrays and nothing unavailable', () => {
    const { input, notAvailable } = derive('empty')
    expect(input.holdings).toEqual([])
    expect(input.transfers).toEqual([])
    expect(input.trades).toEqual([])
    expect(notAvailable).toEqual([])
  })

  test('counterparty is the other side of the transfer', () => {
    const { input } = derive('organic')
    const raw = parseTransfers(load('organic', 'transfers')).data
    raw.forEach((t, i) => {
      const a = t.attributes
      expect(input.transfers[i].counterparty).toBe(
        a.direction === 'in' ? a.from_address : a.to_address,
      )
    })
  })

  test('null value, reserve and balance are not defaulted', () => {
    const { input, notAvailable } = deriveScorerInput({
      walletAddress: 'W',
      referenceTime: REF,
      balances: [
        {
          network: 'solana',
          address: 'Tok',
          token_type: 'spl',
          decimals: 6,
          balance_raw: '1500000',
          balance: null,
          value_usd: null,
          total_reserve_in_usd: null,
        },
      ],
      transfers: [],
      trades: [],
      pnl: [
        { address: 'Tok', realized_pnl_usd: null, unrealized_pnl_usd: '3' },
      ],
      truncation: { holdings: false, transfers: false, trades: false, pnl: false },
    })
    expect(input.holdings[0]).toMatchObject({
      balance: 1.5,
      valueUsd: null,
      totalReserveUsd: null,
    })
    expect(input.pnl).toEqual([])
    expect(notAvailable.map((m) => m.metric)).toEqual([
      'holdings[Tok].valueUsd',
      'holdings[Tok].totalReserveUsd',
      'pnl[Tok].realizedUsd',
    ])
  })

  test('rawToDecimal handles padding and bad input', () => {
    expect(rawToDecimal('5', 9)).toBe(0.000000005)
    expect(rawToDecimal('123', 0)).toBe(123)
    expect(rawToDecimal('abc', 6)).toBeNull()
  })
})
