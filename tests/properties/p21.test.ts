// Feature: vouch, Property 21: For any valid ScorerInput, Pillar 3 equals the sum of three independent components: minus 20 if any trade is anomalous, plus 15 if the earliest-held Liquid_Token age is at least 7 days, plus 15 if non-zero-PnL tokens touch at least 2 distinct pools.
import fc from 'fast-check'
import { describe, expect, test } from 'vitest'
import {
  NATIVE_SOL_ADDRESS,
  WRAPPED_SOL_ADDRESS,
  scoreWallet,
  type ScorerInput,
} from '@/lib/entropy-scorer'
import { POLICY } from '@/lib/policy'
import { arbScorerInput } from '../arbitraries'

const norm = (a: string) => (a === NATIVE_SOL_ADDRESS ? WRAPPED_SOL_ADDRESS : a)

/**
 * Rewire a generated input so the holding-duration and pool components fire
 * often: some inbound transfers move a held liquid token (or native SOL),
 * and some PnL rows point at tokens that trades actually touch.
 */
function rewire(input: ScorerInput, picks: number[]): ScorerInput {
  const liquidish = input.holdings
    .filter(
      (h) =>
        h.valueUsd !== null &&
        h.totalReserveUsd !== null &&
        h.valueUsd >= POLICY.LIQUID_VALUE_USD &&
        h.totalReserveUsd >= POLICY.LIQUID_RESERVE_USD,
    )
    .map((h) => h.address)
  const pick = (i: number) => picks[i % picks.length]
  const transfers = input.transfers.map((t, i) =>
    liquidish.length > 0 && pick(i) % 3 !== 0
      ? {
          ...t,
          direction: 'in' as const,
          tokenAddress: liquidish[pick(i) % liquidish.length],
        }
      : t,
  )
  const tradeTokens = input.trades.flatMap((t) => [t.fromToken, t.toToken])
  const pnl = input.pnl.map((s, j) =>
    tradeTokens.length > 0 && pick(j + 1) % 4 !== 0
      ? { ...s, address: tradeTokens[pick(j + 1) % tradeTokens.length] }
      : s,
  )
  return { ...input, transfers, pnl }
}

/** Independent model of the three components. */
function model(input: ScorerInput, liquid: string[]) {
  const anomaly = input.trades.some((t) => t.isAnomalous) ? -20 : 0

  const liquidSet = new Set(liquid)
  let oldestAge: number | null = null
  for (const token of liquidSet) {
    const times: number[] = []
    for (const t of input.transfers) {
      if (t.direction === 'in' && norm(t.tokenAddress) === token) {
        times.push(t.timestamp)
      }
    }
    for (const t of input.trades) {
      if (t.kind === 'buy' && norm(t.toToken) === token) times.push(t.timestamp)
    }
    if (times.length === 0) continue
    const age = input.referenceTime - Math.min(...times)
    if (oldestAge === null || age > oldestAge) oldestAge = age
  }
  const holding =
    oldestAge !== null && oldestAge >= 7 * 86400 ? 15 : 0

  const nonZero = new Set(
    input.pnl
      .filter(
        (s) =>
          Math.abs(s.realizedUsd) >= 0.01 ||
          Math.abs(s.unrealizedUsd ?? 0) >= 0.01,
      )
      .map((s) => norm(s.address)),
  )
  const pools = new Set(
    input.trades
      .filter(
        (t) =>
          t.poolAddress !== '' &&
          (nonZero.has(norm(t.fromToken)) || nonZero.has(norm(t.toToken))),
      )
      .map((t) => t.poolAddress),
  )
  const poolPoints = pools.size >= 2 ? 15 : 0
  return { anomaly, holding, pools: poolPoints }
}

describe('Property 21: Pillar 3 is the sum of three independent components', () => {
  test('components and total match an independent model', () => {
    // **Validates: Requirements 3.8**
    const seen = { anomaly: 0, holding: 0, pools: 0 }
    fc.assert(
      fc.property(
        arbScorerInput(),
        fc.array(fc.nat({ max: 1000 }), { minLength: 1, maxLength: 8 }),
        (generated, picks) => {
          const input = rewire(generated, picks)
          const result = scoreWallet(input)
          expect(result.ok).toBe(true)
          if (!result.ok) return
          const { audit } = result.value
          const expected = model(input, audit.inputs.holdings.liquid)
          const p3 = audit.pillars.p3
          expect(p3.components).toEqual(expected)
          const sum = expected.anomaly + expected.holding + expected.pools
          expect(p3.raw).toBe(sum)
          expect(p3.applied).toBe(sum)
          if (expected.anomaly !== 0) seen.anomaly++
          if (expected.holding !== 0) seen.holding++
          if (expected.pools !== 0) seen.pools++
        },
      ),
      { numRuns: 100 },
    )
    // The generator must actually exercise every component.
    expect(seen.anomaly).toBeGreaterThan(0)
    expect(seen.holding).toBeGreaterThan(0)
    expect(seen.pools).toBeGreaterThan(0)
  })

  test('a clean wallet with no events scores 0 for Pillar 3', () => {
    const result = scoreWallet({
      walletAddress: '11111111111111111111111111111112',
      referenceTime: 1_700_000_000,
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
    })
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.value.audit.pillars.p3.raw).toBe(0)
  })
})
