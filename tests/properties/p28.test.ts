// Feature: vouch, Property 28: Malformed input is rejected before any score is produced
import fc from 'fast-check'
import { describe, expect, test } from 'vitest'
import { scoreWallet, type ScorerInput } from '@/lib/entropy-scorer'
import { arbScorerInput } from '../arbitraries'

type Code = 'MALFORMED_TIMESTAMP' | 'NEGATIVE_AMOUNT' | 'NON_FINITE'
interface Target {
  field: string
  /** Returns the mutation for `bad`, or null if that kind does not apply. */
  apply: (input: ScorerInput, bad: Bad) => { code: Code } | null
}
type Bad = 'negative' | 'fractional' | 'nan' | 'inf' | 'neg-inf'

function badValue(bad: Bad, original: number): number {
  switch (bad) {
    case 'negative':
      return -(Math.abs(original) + 1)
    case 'fractional':
      return Math.floor(original) + 0.5
    case 'nan':
      return NaN
    case 'inf':
      return Infinity
    case 'neg-inf':
      return -Infinity
  }
}

function targets(input: ScorerInput): Target[] {
  const out: Target[] = []
  const ts = (list: 'transfers' | 'trades', i: number): Target => ({
    field: `${list}[${i}].timestamp`,
    apply: (inp, bad) => {
      const ev = inp[list][i]
      ev.timestamp = badValue(bad, ev.timestamp)
      return { code: bad === 'negative' || bad === 'fractional' ? 'MALFORMED_TIMESTAMP' : 'NON_FINITE' }
    },
  })
  input.transfers.forEach((_, i) => out.push(ts('transfers', i)))
  input.trades.forEach((_, i) => out.push(ts('trades', i)))

  const amount = (
    i: number,
    key: 'balance' | 'valueUsd' | 'totalReserveUsd',
  ): Target => ({
    field: `holdings[${i}].${key}`,
    apply: (inp, bad) => {
      if (bad === 'fractional') return null
      const h = inp.holdings[i]
      const cur = h[key]
      if (cur === null) return null
      h[key] = badValue(bad, cur)
      return { code: bad === 'negative' ? 'NEGATIVE_AMOUNT' : 'NON_FINITE' }
    },
  })
  input.holdings.forEach((h, i) => {
    out.push(amount(i, 'balance'))
    if (h.valueUsd !== null) out.push(amount(i, 'valueUsd'))
    if (h.totalReserveUsd !== null) out.push(amount(i, 'totalReserveUsd'))
  })

  const pnl = (i: number, key: 'realizedUsd' | 'unrealizedUsd'): Target => ({
    field: `pnl[${i}].${key}`,
    apply: (inp, bad) => {
      // Negative PnL is a valid loss; only non-finite values are malformed.
      if (bad === 'negative' || bad === 'fractional') return null
      inp.pnl[i][key] = badValue(bad, 0)
      return { code: 'NON_FINITE' }
    },
  })
  input.pnl.forEach((s, i) => {
    out.push(pnl(i, 'realizedUsd'))
    if (s.unrealizedUsd !== null) out.push(pnl(i, 'unrealizedUsd'))
  })
  return out
}

describe('Property 28: malformed input is rejected before any score is produced', () => {
  test('exactly one corrupted field yields a typed error naming that field', () => {
    fc.assert(
      fc.property(
        arbScorerInput(),
        fc.nat(),
        fc.constantFrom<Bad>('negative', 'fractional', 'nan', 'inf', 'neg-inf'),
        (valid, pick, bad) => {
          const input = structuredClone(valid)
          const all = targets(input)
          fc.pre(all.length > 0)
          const target = all[pick % all.length]
          const applied = target.apply(input, bad)
          fc.pre(applied !== null)

          const result = scoreWallet(input)
          expect(result.ok).toBe(false)
          if (result.ok) return
          expect(result.error.field).toBe(target.field)
          expect(result.error.code).toBe(applied!.code)
          expect('value' in result).toBe(false)
        },
      ),
      { numRuns: 100 },
    )
  })

  test('valid inputs are accepted', () => {
    fc.assert(
      fc.property(arbScorerInput(), (input) => {
        expect(scoreWallet(input).ok).toBe(true)
      }),
      { numRuns: 100 },
    )
  })
})
