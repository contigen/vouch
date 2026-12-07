// Feature: vouch, Property 69: A Drop feed card's displayed counts and supply always match the chain state it was built from, or the last-known snapshot on failure
// **Validates: Requirements 15.10, 17.2, 17.4**
import fc from 'fast-check'
import { describe, expect, test } from 'vitest'
import {
  fallbackFeedDrop,
  liveFeedDrop,
  supplyRemaining,
  type FeedRowBase,
} from '@/lib/feed'

const u32 = fc.integer({ min: 0, max: 4_294_967_295 })
const base = (maxSupply: number): FeedRowBase => ({
  slug: 'a-drop',
  title: 'A drop',
  type: 'WAITLIST',
  maxSupply,
})

const chainState = fc
  .record({ maxSupply: fc.integer({ min: 1, max: 1_000_000 }), humans: u32, bots: u32 })
  .chain(s =>
    fc
      .integer({ min: 0, max: s.maxSupply })
      .map(claimedCount => ({ ...s, claimedCount })),
  )

const snapshot = fc.record({ claimed: u32, humans: u32, bots: u32 })
const readAt = fc.date({ min: new Date('2024-01-01'), max: new Date('2100-01-01'), noInvalidDate: true })

describe('Property 69: feed card counts', () => {
  test('live card shows exactly the chain counts and supply', () => {
    fc.assert(
      fc.property(chainState, readAt, (s, now) => {
        const card = liveFeedDrop(
          base(s.maxSupply),
          {
            claimedCount: s.claimedCount,
            humansVerifiedCount: s.humans,
            botsBlockedCount: s.bots,
          },
          now,
        )
        expect(card.counts).toEqual({ claimed: s.claimedCount, humans: s.humans, bots: s.bots })
        expect(card.stale).toBe(false)
        expect(card.countsAt).toBe(now.toISOString())
        expect(supplyRemaining(card)).toBe(s.maxSupply - s.claimedCount)
      }),
      { numRuns: 100 },
    )
  })

  test('on failure the card shows the stored snapshot with its timestamp', () => {
    fc.assert(
      fc.property(snapshot, readAt, fc.integer({ min: 1, max: 1_000_000 }), (snap, at, max) => {
        const card = fallbackFeedDrop(
          base(max),
          { lastChainState: { ...snap, poolLamports: '5', closedAt: 0 }, lastChainReadAt: at },
          true,
        )
        expect(card.counts).toEqual(snap)
        expect(card.countsAt).toBe(at.toISOString())
        expect(card.stale).toBe(true)
        expect(supplyRemaining(card)).toBe(Math.max(0, max - snap.claimed))
      }),
      { numRuns: 100 },
    )
  })

  test('with no usable snapshot the card has no counts and no supply figure', () => {
    fc.assert(
      fc.property(
        fc.oneof(
          fc.constant(null),
          fc.constant({}),
          fc.record({ claimed: fc.string(), humans: u32, bots: u32 }),
        ),
        fc.boolean(),
        (junk, rpcFailed) => {
          const card = fallbackFeedDrop(base(10), { lastChainState: junk, lastChainReadAt: null }, rpcFailed)
          expect(card.counts).toBeNull()
          expect(card.countsAt).toBeNull()
          expect(card.stale).toBe(rpcFailed)
          expect(supplyRemaining(card)).toBeNull()
        },
      ),
      { numRuns: 100 },
    )
  })
})
