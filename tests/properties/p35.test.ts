// Feature: vouch, Property 35: Replaying the scorer on stored derived inputs reproduces the stored score
import fc from 'fast-check'
import { describe, expect, test } from 'vitest'
import { scoreWallet, serializeAudit } from '@/lib/entropy-scorer'
import type { ScorerInput } from '@/lib/entropy-scorer'
import { arbScorerInput } from '../arbitraries'

/** Mirrors what verify.ts persists (derivedInputs, score, verdict, auditTrail) and what Prisma returns (JSON round trip). */
function storeAndLoad(input: ScorerInput) {
  const scored = scoreWallet(input)
  if (!scored.ok) throw new Error(`scorer rejected input: ${scored.error.code}`)
  const stored = JSON.parse(
    JSON.stringify({
      score: scored.value.score,
      verdict: scored.value.verdict,
      auditTrail: scored.value.audit,
      derivedInputs: input,
    }),
  )
  return { stored, original: scored.value }
}

describe('Property 35: score replay from stored derived inputs', () => {
  test('replaying the scorer on JSON-round-tripped derivedInputs reproduces score, verdict and audit trail', () => {
    // **Validates: Requirements 5.8, 29.9**
    fc.assert(
      fc.property(arbScorerInput(), (input) => {
        const { stored } = storeAndLoad(input)
        const replay = scoreWallet(stored.derivedInputs as ScorerInput)
        expect(replay.ok).toBe(true)
        if (!replay.ok) return
        expect(replay.value.score).toBe(stored.score)
        expect(replay.value.verdict).toBe(stored.verdict)
        expect(serializeAudit(replay.value.audit)).toBe(
          serializeAudit(stored.auditTrail),
        )
      }),
      { numRuns: 100 },
    )
  })

  test('a minimal empty input replays to the same score', () => {
    const input: ScorerInput = {
      walletAddress: '11111111111111111111111111111112',
      referenceTime: 1_700_000_000,
      holdings: [],
      transfers: [],
      trades: [],
      pnl: [],
      truncation: { holdings: false, transfers: false, trades: false, pnl: false },
    }
    const { stored } = storeAndLoad(input)
    const replay = scoreWallet(stored.derivedInputs)
    expect(replay.ok && replay.value.score).toBe(stored.score)
  })
})
