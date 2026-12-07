import { Suspense } from 'react'
import Link from 'next/link'
import { cacheLife, cacheTag } from 'next/cache'
import { dbTry } from '@/lib/db'
import { prisma } from '@/lib/prisma'
import { log } from '@/lib/log'
import { fetchDropByAddress } from '@/lib/program-client'
import { getConnection } from '@/lib/solana-server'
import { ERROR_COPY } from '@/lib/copy'
import { Attribution } from '@/components/Attribution'
import {
  SimulatorSection,
  type SimulatorDrop,
} from '@/components/primary/SimulatorSection'
import {
  fallbackFeedDrop,
  liveFeedDrop,
  supplyRemaining,
  type FeedDrop,
} from '@/lib/feed'

const FEED_LIMIT = 12
const BOTS_BLOCKED_TOOLTIP =
  'Wallets that looked like automated accounts and were asked for a refundable deposit or a higher price'

/**
 * Published Drops with on-chain counts. Cached and tagged 'drops' so the create, confirm
 * and delete routes refresh it. A database failure throws so the error is never cached.
 * An RPC failure falls back to the last stored counts.
 */
async function getFeed(): Promise<FeedDrop[]> {
  'use cache'
  cacheLife({ stale: 15, revalidate: 30, expire: 300 })
  cacheTag('drops')
  const res = await dbTry('feed.list', () =>
    prisma.drop.findMany({
      where: { status: 'PUBLISHED', deletedAt: null },
      orderBy: { publishedAt: 'desc' },
      take: FEED_LIMIT,
      select: {
        id: true,
        slug: true,
        title: true,
        type: true,
        maxSupply: true,
        onchainAddress: true,
        lastChainState: true,
        lastChainReadAt: true,
      },
    }),
  )
  if (!res.ok) throw res.error
  const connection = getConnection()
  return Promise.all(
    res.value.map(async (row): Promise<FeedDrop> => {
      const base = {
        slug: row.slug,
        title: row.title,
        type: row.type,
        maxSupply: row.maxSupply,
      }
      if (!row.onchainAddress) return fallbackFeedDrop(base, row, false)
      try {
        const state = await fetchDropByAddress(row.onchainAddress, connection)
        if (!state) throw new Error('drop account not found')
        const now = new Date()
        const live = liveFeedDrop(base, state, now)
        const counts = live.counts!
        // Remember this read for later RPC outages. A failed save must not hide fresh counts.
        await dbTry('feed.saveCounts', () =>
          prisma.drop.update({
            where: { id: row.id },
            data: {
              lastChainState: {
                ...counts,
                poolLamports: state.cashbackPoolLamports.toString(),
                closedAt: Number(state.closedAt),
              },
              lastChainReadAt: now,
            },
          }),
        )
        return live
      } catch {
        log.warn('feed_rpc_unavailable', { event: 'feed_rpc_unavailable' })
        return fallbackFeedDrop(base, row, true)
      }
    }),
  )
}

/** Fixed UTC format so server and client text always match. */
function formatTimestamp(iso: string): string {
  return `${iso.slice(0, 16).replace('T', ' ')} UTC`
}

function BotsBlockedLabel() {
  return (
    <span className='group relative inline-block'>
      <span
        tabIndex={0}
        aria-describedby='bots-blocked-help'
        className='cursor-help underline decoration-dotted'
      >
        Bots Blocked
      </span>
      <span
        role='tooltip'
        id='bots-blocked-help'
        className='pointer-events-none absolute left-0 top-full z-10 mt-1 hidden w-60 rounded bg-neutral-900 p-2 text-xs text-white group-focus-within:block group-hover:block'
      >
        {BOTS_BLOCKED_TOOLTIP}.
      </span>
    </span>
  )
}

function DropCard({ drop }: { drop: FeedDrop }) {
  const remaining = supplyRemaining(drop)
  return (
    <li className='flex flex-col gap-3 rounded border border-neutral-200 p-4'>
      <div>
        <p className='text-xs font-medium text-neutral-600'>
          {drop.type === 'EVENT_PASS' ? 'Event pass' : 'Waitlist'}
        </p>
        <h3 className='text-lg font-semibold'>
          <Link href={`/drop/${drop.slug}`} className='hover:underline'>
            {drop.title}
          </Link>
        </h3>
      </div>
      <p className='text-sm'>
        {remaining === null ? (
          <>{drop.maxSupply} in total</>
        ) : (
          <>
            <strong>{remaining}</strong> of {drop.maxSupply} left
          </>
        )}
      </p>
      {drop.counts ? (
        <dl className='grid grid-cols-2 gap-2 text-sm'>
          <div>
            <dt className='text-neutral-600'>Humans Verified</dt>
            <dd className='text-xl font-semibold'>{drop.counts.humans}</dd>
          </div>
          <div>
            <dt className='text-neutral-600'>
              <BotsBlockedLabel />
            </dt>
            <dd className='text-xl font-semibold'>{drop.counts.bots}</dd>
          </div>
        </dl>
      ) : (
        <p className='text-sm text-neutral-700'>
          We couldn&apos;t read the counts just now.
        </p>
      )}
      {drop.stale && drop.countsAt ? (
        <p className='text-xs text-neutral-700'>
          Last known counts, read {formatTimestamp(drop.countsAt)}.
        </p>
      ) : null}
      <p className='mt-auto text-xs text-neutral-600'>
        <Attribution />
      </p>
    </li>
  )
}

async function Feed() {
  let drops: FeedDrop[]
  try {
    drops = await getFeed()
  } catch {
    return (
      <p role='alert' className='text-sm text-neutral-700'>
        {ERROR_COPY.service_unavailable} Reload this page to try again.
      </p>
    )
  }
  if (drops.length === 0) {
    return (
      <div className='rounded border border-dashed border-neutral-300 p-8 text-center'>
        <p className='text-neutral-700'>No drops yet.</p>
        <Link
          href='/create'
          className='mt-3 inline-block rounded bg-neutral-900 px-4 py-2 text-sm font-medium text-white'
        >
          Create the first Drop
        </Link>
      </div>
    )
  }
  return (
    <ul className='grid gap-4 sm:grid-cols-2'>
      {drops.map(d => (
        <DropCard key={d.slug} drop={d} />
      ))}
    </ul>
  )
}

/**
 * Bot test. Reads only the cached feed for the Drop list. Its results never reach the feed
 * counts: the simulate route imports no Drop counters (R18.5).
 */
async function Simulator() {
  let drops: SimulatorDrop[] = []
  try {
    drops = (await getFeed()).map(d => ({ slug: d.slug, title: d.title }))
  } catch {
    // The test works without a Drop list.
  }
  return <SimulatorSection drops={drops} />
}

export default function Home() {
  return (
    <main className='mx-auto flex w-full max-w-3xl flex-1 flex-col gap-10 p-6'>
      <section className='flex flex-col gap-4 pt-8'>
        <h1 className='text-4xl font-semibold tracking-tight'>Vouch</h1>
        <p className='text-lg text-neutral-800'>
          Vouch lets creators release limited drops that real people can claim
          and bots can&apos;t snap up.
        </p>
        <div className='flex flex-wrap gap-3'>
          <a
            href='#drops'
            className='rounded bg-neutral-900 px-4 py-2 text-sm font-medium text-white'
          >
            Browse drops
          </a>
          <Link
            href='/create'
            className='rounded border border-neutral-300 px-4 py-2 text-sm font-medium'
          >
            Create a Drop
          </Link>
        </div>
      </section>
      <section
        id='drops'
        aria-labelledby='drops-heading'
        className='flex flex-col gap-4'
      >
        <h2 id='drops-heading' className='text-xl font-semibold'>
          Live drops
        </h2>
        <Suspense
          fallback={
            <p role='status' className='text-sm text-neutral-700'>
              Loading drops
            </p>
          }
        >
          <Feed />
        </Suspense>
      </section>
      <Suspense
        fallback={
          <p role='status' className='text-sm text-neutral-700'>
            Loading bot test
          </p>
        }
      >
        <Simulator />
      </Suspense>
    </main>
  )
}
