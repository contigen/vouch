import { Suspense, ViewTransition } from 'react'
import Link from 'next/link'
import { cacheLife, cacheTag } from 'next/cache'
import { dbTry } from '@/lib/db'
import { prisma } from '@/lib/prisma'
import { log } from '@/lib/log'
import { fetchDropByAddress } from '@/lib/program-client'
import { getConnection } from '@/lib/solana-server'
import { ERROR_COPY } from '@/lib/copy'
import { formatSol } from '@/lib/funds'
import { Attribution } from '@/components/Attribution'
import { ArrowRight, Icon } from '@/components/glaze/icon'
import { Alert, AlertDescription } from '@/components/glaze/ui/alert'
import { Badge } from '@/components/glaze/ui/badge'
import { Button } from '@/components/glaze/ui/button'
import {
  Card,
  CardContent,
  CardFooter,
  CardLink,
  CardMeta,
} from '@/components/glaze/ui/card'
import {
  DataList,
  DataListItem,
  DataListLabel,
  DataListValue,
} from '@/components/glaze/ui/data-list'
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyTitle,
} from '@/components/glaze/ui/empty-state'
import { Progress } from '@/components/glaze/ui/progress'
import { Skeleton } from '@/components/glaze/ui/skeleton'
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from '@/components/glaze/ui/tooltip'
import { HeroProtectionCard } from '@/components/primary/HeroProtectionCard'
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
        basePriceLamports: true,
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
        basePriceLamports:
          row.basePriceLamports !== undefined && row.basePriceLamports !== null
            ? row.basePriceLamports.toString()
            : '0',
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

function dropPriceSummary(drop: FeedDrop): string {
  if (drop.type !== 'EVENT_PASS') return 'Free for verified people'
  try {
    const lamports = BigInt(drop.basePriceLamports ?? '0')
    return lamports > 0n
      ? `${formatSol(lamports)} SOL for verified people`
      : 'Free for verified people'
  } catch {
    return 'Event pass'
  }
}

const STEPS = [
  {
    num: '01',
    title: 'Connect a wallet',
    body: 'Use the wallet you already have. Nothing is installed or paid.',
  },
  {
    num: '02',
    title: 'We check it is a real person',
    body: 'You sign a free message. It cannot move your money.',
  },
  {
    num: '03',
    title: 'Claim your spot',
    body: 'Verified people get in first. Bots are asked for a deposit.',
  },
]

function HowItWorks() {
  return (
    <section
      aria-labelledby='how-heading'
      className='flex flex-col gap-6 border-y border-line-faint py-8'
    >
      <div className='flex flex-wrap items-baseline justify-between gap-2'>
        <h2 id='how-heading' className='type-heading'>
          How it works
        </h2>
        <p className='type-caption text-text-2'>
          connect → verify → claim → cashback
        </p>
      </div>
      <ol className='grid gap-6 sm:grid-cols-3 sm:gap-0 sm:divide-x sm:divide-line-faint'>
        {STEPS.map((step, idx) => (
          <li
            key={step.title}
            className={
              idx === 0
                ? 'flex flex-col gap-1.5 sm:pe-6'
                : idx === 1
                  ? 'flex flex-col gap-1.5 sm:px-6'
                  : 'flex flex-col gap-1.5 sm:ps-6'
            }
          >
            <span className='type-caption data text-text-3'>{step.num}</span>
            <p className='type-label text-text-1'>{step.title}</p>
            <p className='type-body-sm text-text-2'>{step.body}</p>
          </li>
        ))}
      </ol>
    </section>
  )
}

function plural(n: number, one: string, many: string): string {
  return `${n} ${n === 1 ? one : many}`
}

/**
 * One line of proof that the product is live: totals from the same cached feed the cards
 * use, so it adds no read. Counts that could not be read are left out of the totals.
 */
async function LiveCount() {
  let drops: FeedDrop[]
  try {
    drops = await getFeed()
  } catch {
    return null
  }
  if (drops.length === 0) return null
  const counted = drops.filter(d => d.counts !== null)
  const humans = counted.reduce((n, d) => n + d.counts!.humans, 0)
  const bots = counted.reduce((n, d) => n + d.counts!.bots, 0)
  const stale = drops.some(d => d.stale)
  const dropsText = plural(drops.length, 'drop', 'drops')
  return (
    <p data-testid='live-count' className='type-body-sm data text-text-2'>
      {counted.length === 0
        ? `${dropsText} live on Devnet`
        : `${plural(humans, 'human', 'humans')} verified · ${plural(bots, 'bot', 'bots')} blocked across ${dropsText}`}
      {stale ? ' (last known counts)' : null}
    </p>
  )
}

/** Live showcase card on the hero's right column, fed from the same cached feed. */
async function HeroShowcase() {
  let drops: FeedDrop[] = []
  try {
    drops = await getFeed()
  } catch {
    drops = []
  }
  const counted = drops.filter(d => d.counts !== null)
  const humans = counted.reduce((n, d) => n + d.counts!.humans, 0)
  const bots = counted.reduce((n, d) => n + d.counts!.bots, 0)
  const maxSupply = drops.reduce((n, d) => n + d.maxSupply, 0)
  const remaining = drops.reduce(
    (n, d) => n + (supplyRemaining(d) ?? d.maxSupply),
    0,
  )
  return (
    <HeroProtectionCard
      humans={humans}
      bots={bots}
      dropsCount={drops.length}
      remaining={remaining}
      maxSupply={maxSupply}
    />
  )
}

function BotsBlockedLabel({ id }: { id: string }) {
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <span
            tabIndex={0}
            aria-describedby={id}
            className='relative z-(--z-raised) cursor-help rounded-tag underline decoration-dotted underline-offset-2'
          />
        }
      >
        Bots blocked
      </TooltipTrigger>
      <TooltipContent>{BOTS_BLOCKED_TOOLTIP}</TooltipContent>
      <span id={id} className='sr-only'>
        {BOTS_BLOCKED_TOOLTIP}
      </span>
    </Tooltip>
  )
}

/**
 * Architectural full-width ledger row fusing Flux's horizontal scannability
 * with Glaze's tactile shell, hairline dividers, and tabular figures.
 */
function DropLedgerRow({ drop }: { drop: FeedDrop }) {
  const remaining = supplyRemaining(drop)
  const claimed = drop.counts ? drop.counts.claimed : 0
  return (
    <li>
      <Card className='w-full'>
        <CardContent className='p-4'>
          <div className='grid gap-4 md:grid-cols-12 md:items-center'>
            {/* Identity & price */}
            <div className='flex min-w-0 flex-col gap-1.5 md:col-span-5'>
              <div className='flex flex-wrap items-center gap-2'>
                <ViewTransition name={`drop-title-${drop.slug}`}>
                  <h3 className='type-heading-sm min-w-0 text-text-1'>
                    <CardLink href={`/drop/${drop.slug}`}>
                      {drop.title}
                    </CardLink>
                  </h3>
                </ViewTransition>
                <Badge>
                  {drop.type === 'EVENT_PASS' ? 'Event pass' : 'Waitlist'}
                </Badge>
              </div>
              <p className='type-body-sm text-text-2'>
                {dropPriceSummary(drop)}
              </p>
              {drop.stale && drop.countsAt ? (
                <p className='type-caption text-text-2'>
                  Last known counts, read {formatTimestamp(drop.countsAt)}.
                </p>
              ) : null}
            </div>

            {/* Supply meter */}
            <div className='flex flex-col gap-2 md:col-span-4 md:border-s md:border-line-faint md:ps-5'>
              {remaining === null ? (
                <p className='type-body-sm text-text-2'>
                  {drop.maxSupply} in total. We couldn&apos;t read how many are
                  left just now.
                </p>
              ) : (
                <>
                  <p className='flex items-baseline justify-between gap-2'>
                    <span className='type-heading-sm data text-text-1'>
                      {remaining}
                    </span>{' '}
                    <span className='type-caption data text-text-2'>
                      of {drop.maxSupply} left
                    </span>
                  </p>
                  <Progress
                    mode='meter'
                    value={claimed}
                    max={drop.maxSupply}
                    warnAt={null}
                    failAt={null}
                    aria-label={`${remaining} of ${drop.maxSupply} left`}
                  />
                </>
              )}
            </div>

            {/* Gate counts */}
            <div className='md:col-span-3 md:border-s md:border-line-faint md:ps-5'>
              {drop.counts ? (
                <DataList>
                  <DataListItem className='rule-row flex-row items-center justify-between py-1'>
                    <DataListLabel>Humans verified</DataListLabel>
                    <DataListValue className='justify-end'>
                      {drop.counts.humans}
                    </DataListValue>
                  </DataListItem>
                  <DataListItem className='rule-row flex-row items-center justify-between py-1'>
                    <DataListLabel>
                      <BotsBlockedLabel id={`bots-blocked-${drop.slug}`} />
                    </DataListLabel>
                    <DataListValue className='justify-end'>
                      {drop.counts.bots}
                    </DataListValue>
                  </DataListItem>
                </DataList>
              ) : (
                <p className='type-body-sm text-text-2'>
                  We couldn&apos;t read the counts just now.
                </p>
              )}
            </div>
          </div>
        </CardContent>
        <CardFooter>
          <CardMeta>
            <Attribution />
          </CardMeta>
          <span
            aria-hidden='true'
            className='inline-flex shrink-0 items-center gap-1 type-caption text-text-2 transition-colors duration-(--dur-state) group-hover/card:text-text-1'
          >
            <span>Open drop</span>
            <Icon icon={ArrowRight} size={12} />
          </span>
        </CardFooter>
      </Card>
    </li>
  )
}

function FeedSkeleton() {
  return (
    <div role='status'>
      <span className='sr-only'>Loading drops</span>
      <div aria-hidden className='flex flex-col gap-3'>
        {[0, 1].map(i => (
          <Skeleton key={i} className='h-32 w-full rounded-shell' />
        ))}
      </div>
    </div>
  )
}

async function Feed() {
  let drops: FeedDrop[]
  try {
    drops = await getFeed()
  } catch {
    return (
      <Alert status='warn'>
        <AlertDescription>
          {ERROR_COPY.service_unavailable} Reload this page to try again.
        </AlertDescription>
      </Alert>
    )
  }
  if (drops.length === 0) {
    return (
      <Empty>
        <EmptyHeader>
          <EmptyTitle>No drops yet.</EmptyTitle>
          <EmptyDescription>
            Be the first to release a drop that real people can claim.
          </EmptyDescription>
        </EmptyHeader>
        <EmptyContent>
          <Button
            render={<Link href='/create' />}
            nativeButton={false}
            variant='secondary'
            size='sm'
          >
            Create the first drop
          </Button>
        </EmptyContent>
      </Empty>
    )
  }
  return (
    <ul className='flex flex-col gap-3'>
      {drops.map(d => (
        <DropLedgerRow key={d.slug} drop={d} />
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
    drops = (await getFeed()).map(d => ({
      slug: d.slug,
      title: d.title,
      type: d.type,
      basePriceLamports: d.basePriceLamports,
    }))
  } catch {
    // The test works without a Drop list.
  }
  return <SimulatorSection drops={drops} />
}

export default function Home() {
  return (
    <main className='mx-auto flex w-full max-w-256 flex-1 flex-col gap-14 px-5 py-12'>
      <section className='grid gap-10 pt-4 lg:grid-cols-12 lg:items-center'>
        <div className='flex flex-col gap-6 lg:col-span-7'>
          <div className='flex flex-col gap-3'>
            <h1 className='type-title max-w-measure text-text-1'>
              Prove you&apos;re a real person and claim the drop.
            </h1>
            <p className='type-body max-w-measure text-text-2'>
              Vouch keeps bots from snapping up limited drops. Checking you is
              free and takes about 20 seconds.
            </p>
          </div>
          <div className='flex flex-wrap gap-2.5'>
            <Button render={<a href='#drops' />} nativeButton={false} size='lg'>
              Browse drops
            </Button>
            <Button
              render={<Link href='/create' />}
              nativeButton={false}
              variant='secondary'
              size='lg'
            >
              Create a drop
            </Button>
          </div>
          <div className='flex flex-wrap items-center gap-x-3 gap-y-2 border-t border-line-faint pt-4'>
            <Suspense
              fallback={
                <p role='status' className='type-body-sm text-text-2'>
                  Loading live counts
                </p>
              }
            >
              <LiveCount />
            </Suspense>
            <Badge>Devnet test funds</Badge>
          </div>
        </div>
        <div className='lg:col-span-5'>
          <Suspense
            fallback={<Skeleton className='h-80 w-full rounded-shell' />}
          >
            <HeroShowcase />
          </Suspense>
        </div>
      </section>

      <HowItWorks />

      <section
        id='drops'
        aria-labelledby='drops-heading'
        className='flex scroll-mt-20 flex-col gap-5'
      >
        <div className='flex flex-wrap items-baseline justify-between gap-2'>
          <h2 id='drops-heading' className='type-heading'>
            Live drops
          </h2>
          <p className='type-body-sm text-text-2'>
            Verified people get in first. Automated wallets fund cashback.
          </p>
        </div>
        <Suspense fallback={<FeedSkeleton />}>
          <Feed />
        </Suspense>
      </section>

      <section id='bot-test' className='scroll-mt-20'>
        <Suspense
          fallback={
            <p role='status' className='type-body-sm text-text-2'>
              Loading bot test
            </p>
          }
        >
          <Simulator />
        </Suspense>
      </section>
    </main>
  )
}
