// Feature: vouch, Property 19: Pillar 1 follows the liquid-token count table exactly
import fc from 'fast-check'
import { describe, expect, test } from 'vitest'
import {
  scoreWallet,
  type Holding,
  type ScorerInput,
} from '@/lib/entropy-scorer'
import { POLICY } from '@/lib/policy'
import {
  NATIVE_SOL,
  WRAPPED_SOL,
  arbScorerInput,
  arbSolanaAddress,
} from '../arbitraries'

function tableFor(n: number): number {
  if (n === 0) return 0
  if (n === 1) return 15
  if (n <= 3) return 25
  return 35
}

/** Independent restatement: merge SOL, then count holdings passing both thresholds. */
function liquidCount(holdings: Holding[]): number {
  const merged = new Map<string, { v: number | null; r: number | null }>()
  for (const h of holdings) {
    const key = h.address === NATIVE_SOL ? WRAPPED_SOL : h.address
    const prev = merged.get(key)
    if (!prev) {
      merged.set(key, { v: h.valueUsd, r: h.totalReserveUsd })
      continue
    }
    prev.v = prev.v === null && h.valueUsd === null ? null : (prev.v ?? 0) + (h.valueUsd ?? 0)
    prev.r =
      prev.r === null ? h.totalReserveUsd
      : h.totalReserveUsd === null ? prev.r
      : Math.max(prev.r, h.totalReserveUsd)
  }
  let n = 0
  for (const { v, r } of merged.values()) {
    if (
      v !== null &&
      r !== null &&
      v >= POLICY.LIQUID_VALUE_USD &&
      r >= POLICY.LIQUID_RESERVE_USD
    ) {
      n++
    }
  }
  return n
}

const baseInput = (wallet: string, holdings: Holding[]): ScorerInput => ({
  walletAddress: wallet,
  referenceTime: 1_700_000_000,
  holdings,
  transfers: [],
  trades: [],
  pnl: [],
  truncation: { holdings: false, transfers: false, trades: false, pnl: false },
})

const holding = (
  address: string,
  valueUsd: number | null,
  totalReserveUsd: number | null,
): Holding => ({
  address,
  kind: address === NATIVE_SOL ? 'native' : 'spl',
  symbol: 'TKN',
  balance: 1,
  valueUsd,
  totalReserveUsd,
})

const pillar1 = (input: ScorerInput) => {
  const r = scoreWallet(input)
  if (!r.ok) throw new Error('unexpected scorer error')
  return r.value.audit.pillars.p1
}

describe('Property 19: Pillar 1 liquid-token count table', () => {
  test('exactly n distinct liquid tokens plus non-liquid noise yields the table value', () => {
    // **Validates: Requirements 3.3**
    const arbNoise = fc.oneof(
      fc.constant<[number | null, number | null]>([null, null]),
      fc.constant<[number | null, number | null]>([null, 1e9]),
      fc.constant<[number | null, number | null]>([1e6, null]),
      fc.constant<[number | null, number | null]>([0.99, 1e9]),
      fc.constant<[number | null, number | null]>([1e6, 4999.99]),
      fc.constant<[number | null, number | null]>([0, 0]),
    )
    fc.assert(
      fc.property(
        arbSolanaAddress,
        fc.integer({ min: 0, max: 8 }),
        fc.array(
          fc.tuple(arbSolanaAddress, fc.double({ min: 1, max: 1e7, noNaN: true }), fc.double({ min: 5000, max: 1e9, noNaN: true })),
          { minLength: 8, maxLength: 8 },
        ),
        fc.array(fc.tuple(arbSolanaAddress, arbNoise), { maxLength: 6 }),
        (wallet, n, liquidPool, noise) => {
          const used = new Set<string>()
          const holdings: Holding[] = []
          for (const [addr, v, r] of liquidPool.slice(0, n)) {
            if (used.has(addr)) continue
            used.add(addr)
            holdings.push(holding(addr, v, r))
          }
          const expectedN = holdings.length
          for (const [addr, [v, r]] of noise) {
            if (used.has(addr)) continue
            used.add(addr)
            holdings.push(holding(addr, v, r))
          }
          const p1 = pillar1(baseInput(wallet, holdings))
          expect(p1.raw).toBe(tableFor(expectedN))
          expect(p1.applied).toBe(tableFor(expectedN))
        },
      ),
      { numRuns: 100 },
    )
  })

  test('for any generated input Pillar 1 matches the table for an independently computed count', () => {
    // **Validates: Requirements 3.3**
    fc.assert(
      fc.property(arbScorerInput(), (input) => {
        const p1 = pillar1(input)
        const n = liquidCount(input.holdings)
        expect(p1.raw).toBe(tableFor(n))
        expect(p1.applied).toBe(tableFor(n))
        expect([0, 15, 25, 35]).toContain(p1.applied)
      }),
      { numRuns: 100 },
    )
  })

  test('table edges: 0, 1, 2, 3, 4 liquid tokens', () => {
    const w = 'So11111111111111111111111111111111111111112'
    const mk = (n: number) =>
      Array.from({ length: n }, (_, i) =>
        holding(`Tok${i}1111111111111111111111111111111111111`, 10, 5000),
      )
    expect([0, 1, 2, 3, 4].map((n) => pillar1(baseInput(w, mk(n))).raw)).toEqual([
      0, 15, 25, 25, 35,
    ])
  })

  test('native and wrapped SOL count once', () => {
    const p1 = pillar1(
      baseInput('W', [
        holding(NATIVE_SOL, 0.6, 9000),
        holding(WRAPPED_SOL, 0.6, 9000),
      ]),
    )
    // merged value 1.2 passes the $1 threshold; counted once -> 15
    expect(p1.raw).toBe(15)
  })
})
