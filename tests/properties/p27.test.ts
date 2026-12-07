// Feature: vouch, Property 27: The score is independent of list order
import fc from 'fast-check'
import { describe, expect, test } from 'vitest'
import { scoreWallet, serializeAudit } from '@/lib/entropy-scorer'
import { arbScorerInput } from '../arbitraries'

/** Deterministic Fisher-Yates shuffle driven by a 32-bit seed (LCG). */
function shuffle<T>(items: readonly T[], seed: number): T[] {
  const out = [...items]
  let s = seed >>> 0
  for (let i = out.length - 1; i > 0; i--) {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0
    const j = s % (i + 1)
    ;[out[i], out[j]] = [out[j], out[i]]
  }
  return out
}

describe('Property 27: score is independent of list order', () => {
  test('permuting holdings, transfers, trades and pnl leaves score, verdict and audit unchanged', () => {
    // **Validates: Requirements 3.17**
    fc.assert(
      fc.property(
        arbScorerInput(),
        fc.integer({ min: 0, max: 0xffffffff }),
        (input, seed) => {
          const permuted = {
            ...input,
            holdings: shuffle(input.holdings, seed),
            transfers: shuffle(input.transfers, seed + 1),
            trades: shuffle(input.trades, seed + 2),
            pnl: shuffle(input.pnl, seed + 3),
          }
          const a = scoreWallet(input)
          const b = scoreWallet(permuted)
          expect(a.ok).toBe(true)
          expect(b.ok).toBe(true)
          if (!a.ok || !b.ok) return
          expect(b.value.score).toBe(a.value.score)
          expect(b.value.verdict).toBe(a.value.verdict)
          expect(serializeAudit(b.value.audit)).toBe(
            serializeAudit(a.value.audit),
          )
        },
      ),
      { numRuns: 100 },
    )
  })
})
