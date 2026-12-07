// Feature: vouch, Property 25: Adding a unique counterparty never lowers Pillar 2
import fc from 'fast-check'
import { describe, expect, test } from 'vitest'
import { scoreWallet, type ScorerInput } from '@/lib/entropy-scorer'
import { arbScorerInput, arbSolanaAddress } from '../arbitraries'

function p2Applied(input: ScorerInput): number {
  const r = scoreWallet(input)
  if (!r.ok) throw new Error(`unexpected scorer error: ${r.error.code}`)
  return r.value.audit.pillars.p2.applied
}

function isScaled(input: ScorerInput): boolean {
  const r = scoreWallet(input)
  return r.ok && r.value.audit.pillars.p2.rule === 'SCALED'
}

function addressesIn(input: ScorerInput): Set<string> {
  const s = new Set<string>([input.walletAddress])
  for (const t of input.transfers) {
    s.add(t.counterparty)
    s.add(t.tokenAddress)
  }
  for (const t of input.trades) {
    s.add(t.poolAddress)
    s.add(t.fromToken)
    s.add(t.toToken)
  }
  return s
}

describe('Property 25: counterparty monotonicity', () => {
  test('relabeling one transfer counterparty to a fresh address never lowers Pillar 2 when CV >= 0.15', () => {
    // **Validates: Requirements 3.15**
    fc.assert(
      fc.property(
        arbScorerInput(),
        fc.nat(),
        arbSolanaAddress,
        (input, pick, fresh) => {
          fc.pre(input.transfers.length > 0)
          fc.pre(isScaled(input)) // CV >= 0.15
          fc.pre(!addressesIn(input).has(fresh))

          const idx = pick % input.transfers.length
          const changed: ScorerInput = {
            ...input,
            transfers: input.transfers.map((t, i) =>
              i === idx ? { ...t, counterparty: fresh } : t,
            ),
          }
          expect(p2Applied(changed)).toBeGreaterThanOrEqual(p2Applied(input))
        },
      ),
      { numRuns: 100 },
    )
  })
})
