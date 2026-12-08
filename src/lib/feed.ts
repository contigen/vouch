/** Pure counting and fallback logic for the landing-page Drops feed (R15.10, R17.2, R17.4). */

export interface Counts {
  claimed: number
  humans: number
  bots: number
}

export interface FeedDrop {
  slug: string
  title: string
  type: 'WAITLIST' | 'EVENT_PASS'
  maxSupply: number
  /** Base price in lamports as text (bigint is not serialisable in the cache). */
  basePriceLamports?: string
  counts: Counts | null
  /** ISO time of the read the counts come from. Null when no count was ever stored. */
  countsAt: string | null
  /** True when the live read failed and the counts are the last stored ones. */
  stale: boolean
}

export interface FeedRowBase {
  slug: string
  title: string
  type: 'WAITLIST' | 'EVENT_PASS'
  maxSupply: number
  basePriceLamports?: string
}

export interface FeedRowStored {
  lastChainState: unknown
  lastChainReadAt: Date | null
}

export function isCounts(v: unknown): v is Counts {
  if (!v || typeof v !== 'object') return false
  const o = v as Record<string, unknown>
  return (
    typeof o.claimed === 'number' &&
    typeof o.humans === 'number' &&
    typeof o.bots === 'number'
  )
}

/** The last stored snapshot, or null when none was ever saved. */
export function storedSnapshot(row: FeedRowStored): {
  counts: Counts | null
  at: string | null
} {
  const s = row.lastChainState
  return {
    counts: isCounts(s)
      ? { claimed: s.claimed, humans: s.humans, bots: s.bots }
      : null,
    at: row.lastChainReadAt ? row.lastChainReadAt.toISOString() : null,
  }
}

/** Card for a successful live read: counts come straight from the chain state. */
export function liveFeedDrop(
  base: FeedRowBase,
  state: {
    claimedCount: number
    humansVerifiedCount: number
    botsBlockedCount: number
  },
  now: Date,
): FeedDrop {
  return {
    ...base,
    counts: {
      claimed: state.claimedCount,
      humans: state.humansVerifiedCount,
      bots: state.botsBlockedCount,
    },
    countsAt: now.toISOString(),
    stale: false,
  }
}

/** Card for a failed (or impossible) live read: the last stored snapshot with its time. */
export function fallbackFeedDrop(
  base: FeedRowBase,
  row: FeedRowStored,
  rpcFailed: boolean,
): FeedDrop {
  const { counts, at } = storedSnapshot(row)
  return {
    ...base,
    counts,
    countsAt: at,
    stale: rpcFailed || counts !== null,
  }
}

/** Supply left: max_supply - claimed_count, never below zero. Null when no counts. */
export function supplyRemaining(drop: {
  maxSupply: number
  counts: Counts | null
}): number | null {
  return drop.counts ? Math.max(0, drop.maxSupply - drop.counts.claimed) : null
}
