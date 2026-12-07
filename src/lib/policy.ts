/**
 * Shared policy constants. Mirrored by programs/vouch/src/constants.rs;
 * a parity test fails if a value differs.
 */
export const POLICY = {
  VERIFIED_MIN: 60, // score >= 60
  EXPLORER_MIN: 30, // 30..59
  SURGE_MULTIPLIER: 10n,
  BOND_EXPLORER_LAMPORTS: 20_000_000n, // 0.02 SOL
  BOND_BOT_LAMPORTS: 50_000_000n, // 0.05 SOL
  BOND_LOCK_SECONDS: 604_800, // 7 days
  ATTESTATION_TTL_SECONDS: 120,
  MIN_EVENT_BASE_LAMPORTS: 1_000_000n, // 0.001 SOL, so 9x surplus opens a rent-exempt vault
  CASHBACK_WINDOW_SECONDS: 2_592_000, // 30 days
  CASHBACK_ZERO_HUMANS_GRACE_SECONDS: 2_592_000,
  LIQUID_RESERVE_USD: 5000,
  LIQUID_VALUE_USD: 1,
  CV_THRESHOLD_NUM: 9n,
  CV_THRESHOLD_DEN: 400n, // CV^2 < 9/400 means CV < 0.15
  HISTORY_WINDOW_SECONDS: 30 * 86400 - 3600, // G-7
  HOLDING_DURATION_SECONDS: 7 * 86400,
  PNL_NONZERO_EPSILON_USD: 0.01,
} as const

export type Verdict = 'VERIFIED_HUMAN' | 'NEW_EXPLORER' | 'SUSPECTED_BOT'

/** score >= 60 VERIFIED_HUMAN, 30..59 NEW_EXPLORER, < 30 SUSPECTED_BOT. */
export function verdictFor(score: number): Verdict {
  if (score >= POLICY.VERIFIED_MIN) return 'VERIFIED_HUMAN'
  if (score >= POLICY.EXPLORER_MIN) return 'NEW_EXPLORER'
  return 'SUSPECTED_BOT'
}
