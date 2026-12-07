// Task 6.7: boundary unit tests for the entropy scorer.
import { describe, expect, test } from 'vitest'
import {
  computePillar1,
  computePillar2,
  finalScore,
  scoreWallet,
  type Holding,
  type ScorerInput,
  type TransferEvent,
} from '@/lib/entropy-scorer'
import { verdictFor } from '@/lib/policy'

const WALLET = 'Wallet1111111111111111111111111111111111111'
const REF = 1_700_000_000

const liquidHolding = (i: number): Holding => ({
  address: `Liquid${i}`.padEnd(32, 'x'),
  kind: 'spl',
  symbol: `L${i}`,
  balance: 10,
  valueUsd: 1,
  totalReserveUsd: 5000,
})

const holdings = (n: number): Holding[] =>
  Array.from({ length: n }, (_, i) => liquidHolding(i))

/** Transfers whose timestamps are exactly `start` plus the running sum of `gaps`. */
function transfersFromGaps(
  gaps: number[],
  counterpartyCount: number,
): TransferEvent[] {
  const stamps = [REF - 10_000_000]
  for (const g of gaps) stamps.push(stamps[stamps.length - 1] + g)
  return stamps.map((timestamp, i) => ({
    txHash: `tx${i}`,
    timestamp,
    direction: 'in',
    tokenAddress: 'Token',
    counterparty: `Party${i % counterpartyCount}`,
  }))
}

function alternating(b: number, d: number, pairs: number): number[] {
  const gaps: number[] = []
  for (let i = 0; i < pairs; i++) gaps.push(b + d, b - d)
  return gaps
}

function baseInput(over: Partial<ScorerInput> = {}): ScorerInput {
  return {
    walletAddress: WALLET,
    referenceTime: REF,
    holdings: [],
    transfers: [],
    trades: [],
    pnl: [],
    truncation: {
      holdings: false,
      transfers: false,
      trades: false,
      pnl: false,
    },
    ...over,
  }
}

describe('Pillar 1 liquid token counts', () => {
  test.each([
    [0, 0, 'NO_TOKENS'],
    [1, 15, '1_TOKEN'],
    [2, 25, '2_OR_3_TOKENS'],
    [3, 25, '2_OR_3_TOKENS'],
    [4, 35, '4_OR_MORE_TOKENS'],
  ])('%i liquid tokens give %i points', (n, points, rule) => {
    const r = computePillar1(holdings(n))
    expect(r.count).toBe(n)
    expect(r.points).toBe(points)
    expect(r.rule).toBe(rule)
  })

  test('scoreWallet applies the same points', () => {
    const r = scoreWallet(baseInput({ holdings: holdings(4) }))
    expect(r.ok && r.value.audit.pillars.p1.applied).toBe(35)
  })
})

describe('Pillar 2 CV boundary from exact interval sequences', () => {
  test('CV 0.149 is below the threshold', () => {
    // gaps 1149, 851: mean 1000, deviation 149, CV exactly 0.149
    const r = computePillar2({
      walletAddress: WALLET,
      transfers: transfersFromGaps(alternating(1000, 149, 5), 5),
      trades: [],
    })
    expect(r.rule).toBe('CV_BELOW_THRESHOLD')
    expect(r.points).toBe(5)
  })

  test('CV exactly 0.15 is not below the threshold', () => {
    // gaps 115, 85: mean 100, deviation 15, CV exactly 0.15
    const r = computePillar2({
      walletAddress: WALLET,
      transfers: transfersFromGaps(alternating(100, 15, 5), 5),
      trades: [],
    })
    expect(r.rule).toBe('SCALED')
    expect(r.points).toBeGreaterThanOrEqual(5)
  })
})

describe('Pillar 2 counterparty cap', () => {
  // Highly irregular cadence so the uncapped raw value exceeds 20.
  const gaps = [1, 100_000, 5, 200_000, 1, 300_000, 2, 150_000, 1, 90_000]
  const many = [...gaps, ...gaps, ...gaps]

  test('2 unique counterparties cap at 20', () => {
    const r = computePillar2({
      walletAddress: WALLET,
      transfers: transfersFromGaps(many, 2),
      trades: [],
    })
    expect(r.counterparties).toBe(2)
    expect(r.range).toEqual([5, 20])
    expect(r.points).toBe(20)
  })

  test('3 unique counterparties lift the cap to 35', () => {
    const r = computePillar2({
      walletAddress: WALLET,
      transfers: transfersFromGaps(many, 3),
      trades: [],
    })
    expect(r.counterparties).toBe(3)
    expect(r.range).toEqual([5, 35])
    expect(r.points).toBeGreaterThan(20)
  })
})

describe('score and verdict boundaries', () => {
  test.each([
    [29, 'SUSPECTED_BOT'],
    [30, 'NEW_EXPLORER'],
    [59, 'NEW_EXPLORER'],
    [60, 'VERIFIED_HUMAN'],
  ] as const)('score %i is %s', (score, verdict) => {
    expect(verdictFor(score)).toBe(verdict)
    expect(finalScore(score).score).toBe(score)
  })

  test('rounding is half up around the verdict edges', () => {
    expect(finalScore(29.49).score).toBe(29)
    expect(finalScore(29.5).score).toBe(30)
    expect(finalScore(59.5).score).toBe(60)
  })

  test('end to end: 2 tokens (25) + empty history (5) = 30 NEW_EXPLORER', () => {
    const r = scoreWallet(baseInput({ holdings: holdings(2) }))
    expect(r.ok).toBe(true)
    if (r.ok) {
      expect(r.value.score).toBe(30)
      expect(r.value.verdict).toBe('NEW_EXPLORER')
    }
  })

  test('end to end: 4 tokens (35) + empty history (5) = 40', () => {
    const r = scoreWallet(baseInput({ holdings: holdings(4) }))
    expect(r.ok && r.value.score).toBe(40)
  })
})

describe('clamping', () => {
  test('totals below 0 clamp to 0', () => {
    expect(finalScore(-15)).toEqual({ score: 0, clamped: true })
    expect(finalScore(-0.5).score).toBe(0)
  })

  test('totals above 100 clamp to 100', () => {
    expect(finalScore(105)).toEqual({ score: 100, clamped: true })
    expect(finalScore(100.4).score).toBe(100)
  })

  test('in-range totals are not flagged as clamped', () => {
    expect(finalScore(0).clamped).toBe(false)
    expect(finalScore(100).clamped).toBe(false)
  })

  test('end to end: no holdings, empty history, anomalous trade clamps 5-20 to 0', () => {
    const r = scoreWallet(
      baseInput({
        trades: [
          {
            txHash: 'a',
            timestamp: REF - 100,
            poolAddress: 'Pool',
            kind: 'sell',
            fromToken: 'X',
            toToken: 'Y',
            isAnomalous: true,
          },
        ],
      }),
    )
    expect(r.ok).toBe(true)
    if (r.ok) {
      expect(r.value.audit.total).toBe(-15)
      expect(r.value.audit.clamped).toBe(true)
      expect(r.value.score).toBe(0)
      expect(r.value.verdict).toBe('SUSPECTED_BOT')
    }
  })
})
