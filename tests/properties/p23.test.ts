// Feature: vouch, Property 23: The audit trail is complete and serializes losslessly
import fc from 'fast-check'
import { describe, expect, test } from 'vitest'
import { scoreWallet, serializeAudit } from '@/lib/entropy-scorer'
import { verdictFor } from '@/lib/policy'
import { arbScorerInput } from '../arbitraries'

/** Deep equality where numbers match when equal to 6 decimal places. */
function equalAt6(a: unknown, b: unknown, path = '$'): string | null {
  if (typeof a === 'number' && typeof b === 'number') {
    return Math.abs(a - b) <= 5e-7 + 1e-12 ? null : `${path}: ${a} != ${b}`
  }
  if (a === null || b === null || typeof a !== 'object' || typeof b !== 'object') {
    return a === b ? null : `${path}: ${String(a)} != ${String(b)}`
  }
  if (Array.isArray(a) !== Array.isArray(b)) return `${path}: array mismatch`
  const ka = Object.keys(a as object).filter((k) => (a as Record<string, unknown>)[k] !== undefined).sort()
  const kb = Object.keys(b as object).filter((k) => (b as Record<string, unknown>)[k] !== undefined).sort()
  if (ka.join('|') !== kb.join('|')) return `${path}: keys ${ka} != ${kb}`
  for (const k of ka) {
    const r = equalAt6(
      (a as Record<string, unknown>)[k],
      (b as Record<string, unknown>)[k],
      `${path}.${k}`,
    )
    if (r) return r
  }
  return null
}

describe('Property 23: audit trail is complete and round-trips', () => {
  test('audit contains every metric, threshold, pillar and flag, and survives canonical JSON', () => {
    // **Validates: Requirements 3.11, 3.18**
    fc.assert(
      fc.property(arbScorerInput(), (input) => {
        const result = scoreWallet(input)
        expect(result.ok).toBe(true)
        if (!result.ok) return
        const { audit, score, verdict } = result.value

        // Completeness.
        expect(audit.scorerVersion).toEqual(expect.any(String))
        expect(audit.referenceTime).toBe(input.referenceTime)
        expect(audit.inputs.holdings.count).toEqual(expect.any(Number))
        expect(Array.isArray(audit.inputs.holdings.liquid)).toBe(true)
        expect(Array.isArray(audit.inputs.holdings.unvalued)).toBe(true)
        expect(typeof audit.inputs.holdings.solMerged).toBe('boolean')
        expect(audit.inputs.events.transfers).toBe(input.transfers.length)
        expect(audit.inputs.events.trades).toBe(input.trades.length)
        expect(audit.inputs.events.uniqueTransactions).toEqual(expect.any(Number))
        expect(audit.inputs.events.counterparties).toEqual(expect.any(Number))
        expect(audit.inputs.intervals.count).toEqual(expect.any(Number))
        expect(typeof audit.inputs.intervals.sum).toBe('string')
        expect(typeof audit.inputs.intervals.sumSquares).toBe('string')
        expect(audit.inputs.pnl.nonZeroTokens).toEqual(expect.any(Number))
        expect(audit.inputs.pnl.distinctPools).toEqual(expect.any(Number))
        expect(audit.inputs.anomalousTrades).toEqual(expect.any(Number))
        expect(audit.thresholds.length).toBeGreaterThan(0)
        for (const t of audit.thresholds) {
          expect(typeof t.name).toBe('string')
          expect(Number.isFinite(t.value)).toBe(true)
          expect(typeof t.met).toBe('boolean')
        }
        for (const p of [audit.pillars.p1, audit.pillars.p2, audit.pillars.p3]) {
          expect(Number.isFinite(p.raw)).toBe(true)
          expect(Number.isFinite(p.applied)).toBe(true)
          expect(p.range).toHaveLength(2)
        }
        expect(audit.truncation).toEqual(input.truncation)
        expect(typeof audit.clamped).toBe('boolean')
        expect(audit.score).toBe(score)
        expect(audit.verdict).toBe(verdict)
        expect(verdict).toBe(verdictFor(score))

        // Lossless round trip at 6 decimal places.
        const parsed = JSON.parse(serializeAudit(audit))
        expect(equalAt6(audit, parsed)).toBeNull()

        // Serialization is stable.
        expect(serializeAudit(parsed)).toBe(serializeAudit(audit))
      }),
      { numRuns: 100 },
    )
  })

  test('a minimal empty input round-trips', () => {
    const result = scoreWallet({
      walletAddress: '11111111111111111111111111111112',
      referenceTime: 1_700_000_000,
      holdings: [],
      transfers: [],
      trades: [],
      pnl: [],
      truncation: { holdings: false, transfers: false, trades: false, pnl: false },
    })
    expect(result.ok).toBe(true)
    if (!result.ok) return
    const parsed = JSON.parse(serializeAudit(result.value.audit))
    expect(equalAt6(result.value.audit, parsed)).toBeNull()
  })
})
