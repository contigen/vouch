/** Lamport budget checks for a claim. Pure. */

/** Network fee headroom for one transaction with a compute budget and an ed25519 instruction. */
export const FEE_BUFFER_LAMPORTS = 10_000n

/**
 * ClaimReceipt account size: 8 byte discriminator + 32 + 32 + 1 + 1 + 1 + 8 + 1 + 1 + 8 + 1.
 * Must match `ClaimReceipt::INIT_SPACE` in programs/vouch/src/state.rs.
 */
export const CLAIM_RECEIPT_SPACE = 94

export interface FundsInput {
  /** Total the wallet pays to the program (price + bond). */
  requiredLamports: bigint
  /** Rent-exempt minimum for the ClaimReceipt. */
  receiptRentLamports: bigint
  /** Rent-exempt minimum for a BondEscrow, when the offer opens one. */
  escrowRentLamports?: bigint
  feeBufferLamports?: bigint
}

/** Everything the wallet must hold: price, bond, rent for new accounts and a fee buffer. */
export function totalRequirement(input: FundsInput): bigint {
  return (
    input.requiredLamports +
    input.receiptRentLamports +
    (input.escrowRentLamports ?? 0n) +
    (input.feeBufferLamports ?? FEE_BUFFER_LAMPORTS)
  )
}

/** True when `balance >= requirement`. The insufficient-funds warning is the negation (R9.8). */
export function hasSufficientFunds(balanceLamports: bigint, input: FundsInput): boolean {
  return balanceLamports >= totalRequirement(input)
}

/** "0.05" style SOL text with up to 4 decimals and no trailing zeros. */
export function formatSol(lamports: bigint): string {
  const whole = lamports / 1_000_000_000n
  const frac = lamports % 1_000_000_000n
  const fracText = frac.toString().padStart(9, '0').slice(0, 4).replace(/0+$/, '')
  return fracText ? `${whole}.${fracText}` : `${whole}`
}
