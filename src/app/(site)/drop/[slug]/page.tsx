import { Suspense } from 'react'
import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { cacheLife, cacheTag } from 'next/cache'
import { dbTry } from '@/lib/db'
import { prisma } from '@/lib/prisma'
import { fetchDrop } from '@/lib/program-client'
import { getConnection } from '@/lib/solana-server'
import { POLICY } from '@/lib/policy'
import { ERROR_COPY } from '@/lib/copy'
import { ClaimPanel } from '@/components/ClaimPanel'
import { CashbackPanel } from '@/components/primary/CashbackPanel'

/** Exact Attribution_Text (Requirement 22). */
const ATTRIBUTION_TEXT = 'Onchain & market data powered by CoinGecko API'
const ATTRIBUTION_URL = 'https://www.coingecko.com/en/api'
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
    <span>
      {formatSol(lamports)} SOL of test funds{' '}
      <span className='ml-1 rounded bg-amber-100 px-1.5 py-0.5 text-xs font-medium text-amber-900'>
        Devnet test funds
      </span>
    </span>
  )
}

function PriceInfo({ meta }: { meta: DropMeta }) {
  const base = BigInt(meta.basePriceLamports)
  if (meta.type === 'EVENT_PASS') {
    return (
      <div className='space-y-1'>
        <p>
          Price for verified people: <Amount lamports={base} />
        </p>
        <p className='text-neutral-700'>
          New wallets can also put down a refundable deposit of{' '}
          <Amount lamports={POLICY.BOND_EXPLORER_LAMPORTS} />. Wallets that look
          automated pay a higher price.
        </p>
      </div>
    )
  }
  return (
    <div className='space-y-1'>
      <p>Free for verified people.</p>
      <p className='text-neutral-700'>
        New wallets put down a refundable deposit of{' '}
        <Amount lamports={POLICY.BOND_EXPLORER_LAMPORTS} />.
      </p>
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
  return {
    title: `${meta.title} | Vouch`,
    description,
    openGraph: { title: meta.title, description, type: 'website' },
    twitter: { card: 'summary', title: meta.title, description },
  }
}

async function DropDetails({ params }: { params: Params }) {
  const { slug } = await params
  const meta = await safeMeta(slug)
  if (meta === null) notFound()
  if (meta === 'unavailable') {
    return (
      <div role='alert'>
        <h1 className='text-2xl font-semibold'>
          We couldn&apos;t load this drop
        </h1>
        <p className='mt-2 text-sm text-neutral-700'>
          {ERROR_COPY.service_unavailable} Reload this page to try again.
        </p>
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
    <div className='space-y-6'>
      <header className='space-y-2'>
        <p className='text-sm font-medium text-neutral-600'>
          {meta.type === 'EVENT_PASS' ? 'Event pass' : 'Waitlist'}
        </p>
        <h1 className='text-3xl font-semibold'>{meta.title}</h1>
        <p className='whitespace-pre-line text-neutral-800'>
          {meta.description}
        </p>
      </header>

      <section aria-label='Drop details' className='space-y-4 text-sm'>
        <p>
          {counts ? (
            <>
              <strong>{remaining}</strong> of {counts.maxSupply} left
              {closed
                ? '. This drop is closed.'
                : soldOut
                  ? '. This drop is sold out.'
                  : ''}
            </>
          ) : (
            <>
              {meta.maxSupply} in total. We couldn&apos;t read how many are left
              just now.
            </>
          )}
        </p>
        <PriceInfo meta={meta} />
        {counts ? (
          <dl className='grid grid-cols-2 gap-3'>
            <div className='rounded border border-neutral-200 p-3'>
              <dt className='text-neutral-600'>Humans verified</dt>
              <dd className='text-2xl font-semibold'>{counts.humans}</dd>
            </div>
            <div className='rounded border border-neutral-200 p-3'>
              <dt className='text-neutral-600'>Bots blocked</dt>
              <dd className='text-2xl font-semibold'>{counts.bots}</dd>
            </div>
          </dl>
        ) : null}
      </section>

      <Suspense
        fallback={
          <p role='status' className='text-sm text-neutral-700'>
            Loading your claim options
          </p>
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
      <CashbackPanel creator={meta.creatorWallet} slug={meta.slug} />
    </div>
  )
}

export default function DropPage({ params }: { params: Params }) {
  return (
    <main className='mx-auto flex w-full max-w-xl flex-1 flex-col gap-6 p-6'>
      <Suspense
        fallback={
          <p role='status' className='text-sm text-neutral-700'>
            Loading this drop
          </p>
        }
      >
        <DropDetails params={params} />
      </Suspense>
      <footer className='text-xs text-neutral-600'>
        <a
          href={ATTRIBUTION_URL}
          rel='noopener noreferrer'
          target='_blank'
          className='underline'
        >
          {ATTRIBUTION_TEXT}
        </a>
      </footer>
    </main>
  )
}
