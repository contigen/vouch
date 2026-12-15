import { Suspense, ViewTransition } from 'react'
import type { Metadata } from 'next'
import Link from 'next/link'
import { notFound } from 'next/navigation'
import { cacheLife, cacheTag } from 'next/cache'
import { dbTry } from '@/lib/db'
import { prisma } from '@/lib/prisma'
import { fetchDrop } from '@/lib/program-client'
import { getConnection } from '@/lib/solana-server'
import { POLICY } from '@/lib/policy'
import { imageUrl } from '@/lib/images'
import { ERROR_COPY } from '@/lib/copy'
import { ClaimPanel } from '@/components/ClaimPanel'
import { CashbackPanel } from '@/components/primary/CashbackPanel'
import { CreatorIsland } from './CreatorIsland'
import {
  Alert,
  AlertAction,
  AlertDescription,
  AlertTitle,
} from '@/components/glaze/ui/alert'
import { Badge } from '@/components/glaze/ui/badge'
import { Button } from '@/components/glaze/ui/button'
import {
  Card,
  CardAction,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardMeta,
  CardTitle,
} from '@/components/glaze/ui/card'
import { ArrowLeft, Icon } from '@/components/glaze/icon'
import {
  DataList,
  DataListItem,
  DataListLabel,
  DataListValue,
} from '@/components/glaze/ui/data-list'
import { Progress, ProgressLabel } from '@/components/glaze/ui/progress'
import { Skeleton, SkeletonText } from '@/components/glaze/ui/skeleton'

/** Exact Attribution_Text (Requirement 22). */
const ATTRIBUTION_TEXT = 'Onchain & market data powered by CoinGecko API'
const PLACEHOLDER_SLUG = '__placeholder__'
const LAMPORTS_PER_SOL = 1_000_000_000n

type Params = Promise<{ slug: string }>

export interface DropMeta {
  slug: string
  title: string
  description: string
  type: 'WAITLIST' | 'EVENT_PASS'
  status: 'PUBLISHED' | 'CLOSED'
  creatorWallet: string
  /** Lamports as a decimal string so the value is serializable and cacheable. */
  basePriceLamports: string
  maxSupply: number
  onchainAddress: string | null
  imageSha256: string | null
  tokenQuotingEnabled: boolean
}

export interface DropCounts {
  claimed: number
  humans: number
  bots: number
  maxSupply: number
  closed: boolean
}

/** Public Drop metadata. Cached; a database failure throws so it is never cached. */
async function getDropMeta(slug: string): Promise<DropMeta | null> {
  'use cache'
  cacheLife({ stale: 30, revalidate: 60, expire: 600 })
  cacheTag('drop:' + slug)
  const res = await dbTry('drop.meta', () =>
    prisma.drop.findUnique({
      where: { slug },
      select: {
        slug: true,
        title: true,
        description: true,
        type: true,
        status: true,
        creatorWallet: true,
        basePriceLamports: true,
        maxSupply: true,
        onchainAddress: true,
        imageSha256: true,
        tokenQuotingEnabled: true,
        deletedAt: true,
      },
    }),
  )
  if (!res.ok) throw res.error
  const row = res.value
  if (
    !row ||
    row.deletedAt ||
    (row.status !== 'PUBLISHED' && row.status !== 'CLOSED')
  ) {
    return null
  }
  return {
    slug: row.slug,
    title: row.title,
    description: row.description,
    type: row.type,
    status: row.status,
    creatorWallet: row.creatorWallet,
    basePriceLamports: row.basePriceLamports.toString(),
    maxSupply: row.maxSupply,
    onchainAddress: row.onchainAddress,
    imageSha256: row.imageSha256 ?? null,
    tokenQuotingEnabled: row.tokenQuotingEnabled,
  }
}

/** Counts read from the Drop_Account on chain. Short cache; an RPC failure throws. */
async function getDropCounts(
  creatorWallet: string,
  slug: string,
): Promise<DropCounts | null> {
  'use cache'
  cacheLife({ stale: 15, revalidate: 15, expire: 120 })
  cacheTag('drop:' + slug)
  const drop = await fetchDrop(creatorWallet, slug, getConnection())
  if (!drop) return null
  return {
    claimed: drop.claimedCount,
    humans: drop.humansVerifiedCount,
    bots: drop.botsBlockedCount,
    maxSupply: drop.maxSupply,
    closed: drop.closedAt > 0n,
  }
}

async function safeMeta(
  slug: string,
): Promise<DropMeta | null | 'unavailable'> {
  if (slug === PLACEHOLDER_SLUG) return null
  try {
    return await getDropMeta(slug)
  } catch {
    return 'unavailable'
  }
}

async function safeCounts(meta: DropMeta): Promise<DropCounts | null> {
  try {
    return await getDropCounts(meta.creatorWallet, meta.slug)
  } catch {
    return null
  }
}

function formatSol(lamports: bigint): string {
  const whole = lamports / LAMPORTS_PER_SOL
  const frac = (lamports % LAMPORTS_PER_SOL)
    .toString()
    .padStart(9, '0')
    .replace(/0+$/, '')
  return frac ? `${whole}.${frac}` : `${whole}`
}

function Amount({ lamports }: { lamports: bigint }) {
  return (
    <span className='inline-flex flex-wrap items-center gap-x-2 gap-y-1'>
      {formatSol(lamports)} SOL of test funds
      <Badge variant='outline'>Devnet test funds</Badge>
    </span>
  )
}

function PriceInfo({ meta }: { meta: DropMeta }) {
  const base = BigInt(meta.basePriceLamports)
  const event = meta.type === 'EVENT_PASS'
  return (
    <>
      <DataListItem>
        <DataListLabel>Price</DataListLabel>
        <DataListValue>
          {event ? <Amount lamports={base} /> : 'Free for verified people'}
        </DataListValue>
      </DataListItem>
      <DataListItem>
        <DataListLabel>New wallet deposit</DataListLabel>
        <DataListValue>
          <Amount lamports={POLICY.BOND_EXPLORER_LAMPORTS} />
        </DataListValue>
      </DataListItem>
    </>
  )
}

function priceNote(type: DropMeta['type']): string {
  return type === 'EVENT_PASS'
    ? 'New wallets can also put down a refundable deposit. Wallets that look automated pay a higher price.'
    : 'New wallets put down a refundable deposit.'
}

function FactsSkeleton() {
  return (
    <div role='status' className='flex flex-col gap-6'>
      <span className='sr-only'>Loading this drop</span>
      <div>
        <Link
          href='/#drops'
          className='inline-flex items-center gap-1.5 rounded-pill type-body-sm text-text-2 transition-colors duration-(--dur-state) hover:text-text-1'
        >
          <Icon icon={ArrowLeft} size={14} />
          <span>Live drops</span>
        </Link>
      </div>
      <div aria-hidden className='flex flex-col gap-2.5'>
        <SkeletonText type='heading' className='max-w-md' />
        <SkeletonText type='body' lines={2} className='max-w-measure' />
      </div>
      <div aria-hidden className='grid gap-8 lg:grid-cols-12 lg:items-start'>
        <div className='flex flex-col gap-6 lg:col-span-7'>
          <Skeleton className='h-64 w-full rounded-shell' />
        </div>
        <div className='lg:col-span-5'>
          <Skeleton className='h-56 w-full rounded-shell' />
        </div>
      </div>
    </div>
  )
}

export async function generateStaticParams() {
  // Cache Components rejects an empty list at build time, so a placeholder
  // validates the route. Real slugs render on first visit and are cached.
  return [{ slug: PLACEHOLDER_SLUG }]
}

export async function generateMetadata({
  params,
}: {
  params: Params
}): Promise<Metadata> {
  const { slug } = await params
  const meta = await safeMeta(slug)
  if (!meta || meta === 'unavailable') return { title: 'Drop | Vouch' }
  const counts = await safeCounts(meta)
  const remaining = counts
    ? Math.max(0, counts.maxSupply - counts.claimed)
    : null
  const price =
    meta.type === 'EVENT_PASS'
      ? `${formatSol(BigInt(meta.basePriceLamports))} SOL of test funds`
      : 'Free for verified people'
  const parts = [
    meta.description,
    remaining === null ? null : `${remaining} of ${meta.maxSupply} left.`,
    `${price}.`,
    counts
      ? `${counts.humans} humans verified, ${counts.bots} bots blocked.`
      : null,
    `${ATTRIBUTION_TEXT}.`,
  ].filter(Boolean)
  const description = parts.join(' ')
  const dropImage = meta.imageSha256 ? imageUrl(meta.imageSha256) : null
  return {
    title: `${meta.title} | Vouch`,
    description,
    openGraph: {
      title: meta.title,
      description,
      type: 'website',
      ...(dropImage ? { images: [{ url: dropImage, alt: meta.title }] } : {}),
    },
    twitter: {
      card: dropImage ? 'summary_large_image' : 'summary',
      title: meta.title,
      description,
      ...(dropImage ? { images: [dropImage] } : {}),
    },
  }
}

async function DropDetails({ params }: { params: Params }) {
  const { slug } = await params
  const meta = await safeMeta(slug)
  if (meta === null) notFound()
  if (meta === 'unavailable') {
    return (
      <div className='space-y-4'>
        <h1 className='type-title'>We couldn&apos;t load this drop</h1>
        <Alert status='warn'>
          <AlertDescription>
            {ERROR_COPY.service_unavailable} Reload this page to try again.
          </AlertDescription>
        </Alert>
      </div>
    )
  }
  const counts = await safeCounts(meta)
  const remaining = counts
    ? Math.max(0, counts.maxSupply - counts.claimed)
    : null
  const soldOut = remaining === 0
  const closed = meta.status === 'CLOSED' || counts?.closed === true

  return (
    <div className='flex flex-col gap-6'>
      <div>
        <Link
          href='/#drops'
          className='inline-flex items-center gap-1.5 rounded-pill type-body-sm text-text-2 transition-colors duration-(--dur-state) hover:text-text-1'
        >
          <Icon icon={ArrowLeft} size={14} />
          <span>Live drops</span>
        </Link>
      </div>

      <header className='flex flex-col gap-5 sm:flex-row sm:items-center'>
        {meta.imageSha256 ? (
          <div className='shell size-24 shrink-0 sm:size-28'>
            <div className='panel size-full overflow-hidden'>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={imageUrl(meta.imageSha256)}
                alt={meta.title}
                width={112}
                height={112}
                className='size-full object-cover'
              />
            </div>
          </div>
        ) : null}
        <div className='flex min-w-0 flex-col gap-2.5'>
          <div className='flex flex-wrap items-center gap-x-3 gap-y-2'>
            <ViewTransition name={`drop-title-${meta.slug}`}>
              <h1 className='type-title'>{meta.title}</h1>
            </ViewTransition>
            <Badge>
              {meta.type === 'EVENT_PASS' ? 'Event pass' : 'Waitlist'}
            </Badge>
          </div>
          <p className='type-body max-w-measure whitespace-pre-line text-text-2'>
            {meta.description}
          </p>
        </div>
      </header>

      {closed || soldOut ? (
        <Alert status='neutral'>
          <AlertTitle>
            {closed ? 'This drop is closed' : 'This drop is sold out'}
          </AlertTitle>
          <AlertDescription>
            {closed
              ? 'It is not taking new claims.'
              : 'Every pass has been claimed.'}
          </AlertDescription>
          <AlertAction>
            <Button
              size='sm'
              variant='secondary'
              render={<Link href='/#drops' />}
              nativeButton={false}
            >
              Browse live drops
            </Button>
          </AlertAction>
        </Alert>
      ) : null}

      <div className='grid gap-8 lg:grid-cols-12 lg:items-start'>
        <div className='flex flex-col gap-6 lg:col-span-7'>
          <Card aria-label='Drop details' role='group'>
            <CardHeader>
              <CardTitle>Availability and pricing</CardTitle>
              <CardDescription>{priceNote(meta.type)}</CardDescription>
              <CardAction>
                <Badge variant='outline'>Devnet test funds</Badge>
              </CardAction>
            </CardHeader>
            <CardContent className='flex flex-col gap-3'>
              {counts && remaining !== null ? (
                <div className='flex flex-col gap-2'>
                  <p className='flex items-baseline gap-2'>
                    <span className='type-heading data text-text-1'>
                      {remaining}
                    </span>{' '}
                    <span className='type-body-sm data text-text-2'>
                      of {counts.maxSupply} left
                    </span>
                  </p>
                  <Progress
                    mode='meter'
                    value={counts.claimed}
                    max={counts.maxSupply}
                    warnAt={null}
                    failAt={null}
                  >
                    <ProgressLabel className='sr-only'>
                      {remaining} of {counts.maxSupply} left
                    </ProgressLabel>
                  </Progress>
                </div>
              ) : (
                <p className='type-body-sm text-text-2'>
                  {meta.maxSupply} in total. We couldn&apos;t read how many are
                  left just now.
                </p>
              )}
            </CardContent>
            <CardContent flush>
              <DataList className='px-3 py-1'>
                <PriceInfo meta={meta} />
                {counts ? (
                  <>
                    <DataListItem className='rule-row'>
                      <DataListLabel>Humans verified</DataListLabel>
                      <DataListValue>{counts.humans}</DataListValue>
                    </DataListItem>
                    <DataListItem className='rule-row'>
                      <DataListLabel>Bots blocked</DataListLabel>
                      <DataListValue>{counts.bots}</DataListValue>
                    </DataListItem>
                  </>
                ) : null}
              </DataList>
            </CardContent>
            <CardFooter>
              <CardMeta>
                Counts are read directly from the drop on Solana.
              </CardMeta>
            </CardFooter>
          </Card>

          {/* The session is read here, outside the cached drop functions. */}
          <Suspense fallback={null}>
            <CreatorIsland
              creator={meta.creatorWallet}
              slug={meta.slug}
              title={meta.title}
              counts={counts}
              closed={closed}
            />
          </Suspense>

          <CashbackPanel
            id='cashback'
            creator={meta.creatorWallet}
            slug={meta.slug}
          />
        </div>

        <div className='lg:sticky lg:top-20 lg:col-span-5'>
          <Suspense
            fallback={
              <div role='status'>
                <span className='sr-only'>Loading your claim options</span>
                <Skeleton aria-hidden className='h-40 w-full rounded-shell' />
              </div>
            }
          >
            <ClaimPanel
              slug={meta.slug}
              title={meta.title}
              creator={meta.creatorWallet}
              dropType={meta.type}
              basePriceLamports={meta.basePriceLamports}
              soldOut={soldOut || closed}
              tokenQuotingEnabled={meta.tokenQuotingEnabled}
            />
          </Suspense>
        </div>
      </div>
    </div>
  )
}

export default function DropPage({ params }: { params: Params }) {
  return (
    <main className='mx-auto flex w-full max-w-256 flex-1 flex-col gap-6 px-5 py-8'>
      <Suspense fallback={<FactsSkeleton />}>
        <DropDetails params={params} />
      </Suspense>
    </main>
  )
}
