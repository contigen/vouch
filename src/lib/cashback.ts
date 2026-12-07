/** Pure cashback rules mirrored from the program (R11). No network access. */
import { formatSol } from './funds'
import type { ClaimReceiptState, DropState } from './program-client'

/** Seconds fans have to claim, and the creator waits before withdrawing. Matches `CASHBACK_WINDOW_SECONDS`. */
export const CASHBACK_WINDOW_SECONDS = 2_592_000n
/** Matches `CASHBACK_ZERO_HUMANS_GRACE_SECONDS`, used when nobody was verified as a human. */
export const CASHBACK_ZERO_HUMANS_GRACE_SECONDS = 2_592_000n
const VERDICT_HUMAN = 2

/** Equal floor share of the distributable pool. Zero when there are no eligible humans. */
export function cashbackShare(snapshotLamports: bigint, humans: number): bigint {
  return humans > 0 ? snapshotLamports / BigInt(humans) : 0n
}

/** Unix second after which fans can no longer claim. */
export function claimWindowEnd(closedAt: bigint): bigint {
  return closedAt + CASHBACK_WINDOW_SECONDS
}

/** Unix second after which the creator may withdraw (strictly later than this). */
export function withdrawReadyAt(closedAt: bigint, snapshotHumans: number): bigint {
  return closedAt + (snapshotHumans === 0 ? CASHBACK_ZERO_HUMANS_GRACE_SECONDS : CASHBACK_WINDOW_SECONDS)
}

export type CreatorCashbackPhase =
  /** Drop still open: the creator may close it. */
  | 'open'
  /** Closed and inside the fans' claim window. */
  | 'claiming'
  /** Window over, funds can be withdrawn. */
  | 'withdrawable'
  /** Already withdrawn. */
  | 'withdrawn'

export function creatorPhase(drop: DropState, nowSeconds: bigint): CreatorCashbackPhase {
  if (drop.closedAt === 0n) return 'open'
  if (drop.creatorWithdrawn) return 'withdrawn'
  return nowSeconds > withdrawReadyAt(drop.closedAt, drop.snapshotHumans) ? 'withdrawable' : 'claiming'
}

export type FanCashbackPhase =
  | 'not_eligible'
  /** Drop still open: the amount is not final yet. */
  | 'pending'
  | 'claimable'
  | 'claimed'
  | 'expired'

/** Eligible means a verified human who paid the regular price, not a surge price (R11.4). */
export function isEligibleReceipt(receipt: ClaimReceiptState): boolean {
  return receipt.verdict === VERDICT_HUMAN && !receipt.isSurge
}

export function fanPhase(drop: DropState, receipt: ClaimReceiptState | null, nowSeconds: bigint): FanCashbackPhase {
  if (!receipt || !isEligibleReceipt(receipt)) return 'not_eligible'
  if (receipt.cashbackClaimed) return 'claimed'
  if (drop.closedAt === 0n) return 'pending'
  return nowSeconds <= claimWindowEnd(drop.closedAt) ? 'claimable' : 'expired'
}

/** SOL text that never rounds a nonzero amount down to "0". */
export function formatCashback(lamports: bigint): string {
  const text = formatSol(lamports)
  return lamports > 0n && text === '0' ? 'less than 0.0001' : text
}
