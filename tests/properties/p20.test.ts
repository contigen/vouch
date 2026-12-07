// Feature: vouch, Property 20: Pillar 2's floor and range conditions hold exactly at and around the boundary
import fc from 'fast-check'
import { describe, expect, test } from 'vitest'
import { scoreWallet, type ScorerInput } from '@/lib/entropy-scorer'
import { arbScorerInput, arbScorerInputNearCvBoundary } from '../arbitraries'

/** Independent restatement of the Pillar 2 inputs from the raw events. */
function restate(input: ScorerInput) {
  const byTx = new Map<string, number>()
  const note = (h: string, ts: number) => {
    const p = byTx.get(h)
    if (p === undefined || ts < p) byTx.set(h, ts)
  }
  const cps = new Set<string>()
  for (const t of input.transfers) {
    note(t.txHash, t.timestamp)
    if (t.counterparty !== '' && t.counterparty !== input.walletAddress) {
      cps.add(t.counterparty)
    }
  }
  for (const t of input.trades) {
    note(t.txHash, t.timestamp)
    if (t.poolAddress !== '') cps.add(t.poolAddress)
  }
  const times = [...byTx.values()].sort((a, b) => a - b)
  let S = 0n
  let Q = 0n
  for (let i = 0; i + 1 < times.length; i++) {
    const x = BigInt(times[i + 1] - times[i])
    S += x
    Q += x * x
  }
  return {
    events: times.length,
    m: BigInt(Math.max(0, times.length - 1)),
    S,
    Q,
    counterparties: cps.size,
  }
}

function check(input: ScorerInput) {
  const result = scoreWallet(input)
  expect(result.ok).toBe(true)
  if (!result.ok) return
  const p2 = result.value.audit.pillars.p2.applied
  const { events, m, S, Q, counterparties } = restate(input)
  if (events < 2) {
    expect(p2).toBe(5)
  } else if (S === 0n || 400n * (m * Q - S * S) < 9n * S * S) {
    expect(p2).toBe(5)
  } else if (counterparties >= 3) {
    expect(p2).toBeGreaterThanOrEqual(5)
    expect(p2).toBeLessThanOrEqual(35)
  } else {
    expect(p2).toBeGreaterThanOrEqual(5)
    expect(p2).toBeLessThanOrEqual(20)
  }
}

describe('Property 20: Pillar 2 floor and range at the CV boundary', () => {
  test('holds for inputs sitting on both sides of CV 0.15', () => {
    // **Validates: Requirements 3.5, 3.6, 3.7**
    fc.assert(fc.property(arbScorerInputNearCvBoundary, check), {
      numRuns: 100,
    })
  })

  test('holds for the general input mix', () => {
    // **Validates: Requirements 3.5, 3.6, 3.7**
    fc.assert(fc.property(arbScorerInput(), check), { numRuns: 100 })
  })
})
