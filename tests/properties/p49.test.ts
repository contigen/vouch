// Feature: vouch, Property 49: "Not enough test funds" is shown exactly when the balance is insufficient
// **Validates: Requirements 9.8**
import fc from 'fast-check'
import { describe, expect, test } from 'vitest'
import { FEE_BUFFER_LAMPORTS, hasSufficientFunds, totalRequirement, type FundsInput } from '@/lib/funds'

const lamports = fc.bigInt({ min: 0n, max: 10_000_000_000_000n })

const fundsInput: fc.Arbitrary<FundsInput> = fc.record(
  {
    requiredLamports: lamports,
    receiptRentLamports: lamports,
    escrowRentLamports: lamports,
    feeBufferLamports: lamports,
  },
  { requiredKeys: ['requiredLamports', 'receiptRentLamports'] },
)

/** Independent restatement: price+bond, rent, optional escrow rent and fee buffer (default applies when absent). */
function requirement(i: FundsInput): bigint {
  return i.requiredLamports + i.receiptRentLamports + (i.escrowRentLamports ?? 0n) + (i.feeBufferLamports ?? FEE_BUFFER_LAMPORTS)
}

describe('Property 49: insufficient funds warning iff balance < requirement', () => {
  test('hasSufficientFunds is false exactly when balance < requirement', () => {
    fc.assert(
      fc.property(lamports, fundsInput, (balance, input) => {
        expect(totalRequirement(input)).toBe(requirement(input))
        expect(!hasSufficientFunds(balance, input)).toBe(balance < requirement(input))
      }),
      { numRuns: 100 },
    )
  })

  test('boundary: requirement - 1 is insufficient, requirement and requirement + 1 are sufficient', () => {
    fc.assert(
      fc.property(fundsInput, (input) => {
        const r = requirement(input)
        expect(hasSufficientFunds(r - 1n, input)).toBe(false)
        expect(hasSufficientFunds(r, input)).toBe(true)
        expect(hasSufficientFunds(r + 1n, input)).toBe(true)
      }),
      { numRuns: 100 },
    )
  })
})
