import { verdictFor, type Verdict } from './policy'

export type PlainStatusIcon = 'check-circle' | 'compass' | 'shield'

export interface PlainStatusInfo {
  text: string
  /** Icon name; always render it next to the text, never colour alone. */
  icon: PlainStatusIcon
  tier: 1 | 2 | 3
}

const TABLE: Record<Verdict, PlainStatusInfo> = {
  VERIFIED_HUMAN: {
    text: 'Verified Human • Tier 1 Organic Member',
    icon: 'check-circle',
    tier: 1,
  },
  NEW_EXPLORER: { text: 'New Explorer • Tier 2', icon: 'compass', tier: 2 },
  SUSPECTED_BOT: {
    text: 'Extra checks needed • Tier 3',
    icon: 'shield',
    tier: 3,
  },
}

/** Shown wherever a score is shown (R32.2). */
export const SCORE_ATTRIBUTION =
  'Vouch Score is calculated by Vouch from CoinGecko onchain data'

/** Plain-English status for a verdict. */
export function plainStatus(verdict: Verdict): string {
  return TABLE[verdict].text
}

/** Full status info (text, icon, tier) for a verdict. */
export function plainStatusInfo(verdict: Verdict): PlainStatusInfo {
  return TABLE[verdict]
}

/**
 * Plain-English status for a verdict and score. When the verdict is omitted
 * it is derived from the score; a supplied verdict must agree with the score,
 * otherwise the score decides.
 */
export function plainStatusFor(score: number, verdict?: Verdict): string {
  const derived = verdictFor(score)
  return TABLE[verdict === derived ? verdict : derived].text
}
