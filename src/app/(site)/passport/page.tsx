import { Suspense } from 'react'
import type { Metadata } from 'next'
import Link from 'next/link'
import { connection } from 'next/server'
import { redirect } from 'next/navigation'
import { auth } from '@/auth'
import { dbTry } from '@/lib/db'
import { prisma } from '@/lib/prisma'
import { ERROR_COPY } from '@/lib/copy'
import { fetchPassportChain, type PassportChainData } from '@/lib/passport'
import { fetchConfig } from '@/lib/program-client'
import { getConnection } from '@/lib/solana-server'
import { toSummary, CALL_SELECT } from '@/lib/verify'
import type { Verdict } from '@/lib/policy'
import { Attribution } from '@/components/Attribution'
import { NetworkLabel, ScoreBadge } from '@/components/primary/ScoreBadge'
import { ProofDrawer } from '@/components/primary/ProofDrawer'
import { BondList, type BondItem } from '@/components/passport/BondList'
import { DeleteDataButton } from '@/components/passport/DeleteDataButton'
import { PassList, type PassItem } from '@/components/passport/PassList'

export const metadata: Metadata = { title: 'Your passport | Vouch' }

const DROP_TYPE_EVENT_PASS = 1

function nowSeconds(): number {
  return Math.floor(Date.now() / 1000)
}

function Unavailable({ text }: { text: string }) {
  return (
    <div role='alert'>
      <h1 className='text-2xl font-semibold'>
        We couldn&apos;t load your passport
      </h1>
      <p className='mt-2 text-sm text-neutral-700'>
        {text} Reload this page to try again.
      </p>
    </div>
  )
}

async function PassportContent() {
  await connection()
  const session = await auth()
  const wallet = session?.user?.walletAddress
  if (!wallet) redirect('/connect?callbackUrl=%2Fpassport&reason=required')

  let chain: PassportChainData
  let demoMode = false
  try {
    const [c, config] = await Promise.all([
      fetchPassportChain(wallet),
      fetchConfig(getConnection()),
    ])
    chain = c
    demoMode = config?.demoMode === true
  } catch {
    return <Unavailable text="We can't reach the network right now." />
  }

  // Titles and the latest proof come from the database. The chain stays authoritative (R19.7).
  const slugs = chain.passes.flatMap(p => (p.drop ? [p.drop.slug] : []))
  const [titleRows, proofRow, referralRows] = await Promise.all([
    dbTry('passport.titles', () =>
      slugs.length > 0
        ? prisma.drop.findMany({
            where: { slug: { in: slugs } },
            select: { slug: true, title: true },
          })
        : Promise.resolve([]),
    ),
    dbTry('passport.latestProof', () =>
      prisma.verificationProof.findFirst({
        where: { walletAddress: wallet, expiresAt: { gt: new Date() } },
        orderBy: { completedAt: 'desc' },
        include: { calls: { select: CALL_SELECT } },
      }),
    ),
    dbTry('passport.referrals', () =>
      slugs.length > 0
        ? prisma.drop.findMany({
            where: { slug: { in: slugs } },
            select: {
              slug: true,
              referralsPerHuman: true,
              referrals: {
                where: { issuerWallet: wallet },
                orderBy: { createdAt: 'asc' },
                select: { code: true, expiresAt: true, status: true },
              },
            },
          })
        : Promise.resolve([]),
    ),
  ])
  const referralsBySlug = new Map(
    referralRows.ok
      ? referralRows.value.map(r => [
          r.slug,
          {
            limit: r.referralsPerHuman,
            codes: r.referrals.map(c => ({
              code: c.code,
              expiresAt: c.expiresAt.toISOString(),
              used: c.status !== 'UNUSED',
            })),
          },
        ])
      : [],
  )
  const titles = new Map(
    titleRows.ok ? titleRows.value.map(r => [r.slug, r.title]) : [],
  )
  const titleFor = (slug: string) => titles.get(slug) ?? slug

  const passes: PassItem[] = chain.passes.map(p => {
    const slug = p.drop?.slug ?? 'unknown'
    const isEvent = p.drop?.dropType === DROP_TYPE_EVENT_PASS
    return {
      receiptAddress: p.receipt.address.toBase58(),
      dropSlug: slug,
      dropTitle: titleFor(slug),
      creator: p.drop?.creator.toBase58() ?? '',
      verdict: p.verdict,
      claimedAtMs: Number(p.receipt.claimedAt) * 1000,
      perk: isEvent ? 'Event entry' : 'Waitlist spot and gated content',
      referral: referralsBySlug.get(slug),
    }
  })

  const dropTitleByAddress = new Map(
    chain.passes.flatMap(p =>
      p.drop
        ? [[p.drop.address.toBase58(), titleFor(p.drop.slug)] as const]
        : [],
    ),
  )
  const bonds: BondItem[] = chain.bonds.map(b => ({
    address: b.address,
    drop: b.drop,
    dropTitle: dropTitleByAddress.get(b.drop) ?? 'Drop deposit',
    lamports: b.lamports.toString(),
    unlockTimestamp: b.unlockTimestamp,
  }))

  const proof = proofRow.ok && proofRow.value ? toSummary(proofRow.value) : null
  const empty = passes.length === 0 && bonds.length === 0

  return (
    <div className='flex w-full flex-col gap-8'>
      <h1 className='text-2xl font-semibold'>Your passport</h1>

      <section aria-labelledby='status-heading' className='flex flex-col gap-1'>
        <h2 id='status-heading' className='text-xl font-semibold'>
          Your status
        </h2>
        {!proofRow.ok ? (
          <p role='alert' className='text-sm'>
            {ERROR_COPY.service_unavailable}
          </p>
        ) : proof ? (
          <>
            <ScoreBadge
              verdict={proof.verdict as Verdict}
              score={proof.score}
            />
            <NetworkLabel kind='history' />
            <ProofDrawer proof={proof} reused />
          </>
        ) : (
          <p className='text-sm text-neutral-700'>
            You have no recent check. Claim a drop to get your status.
          </p>
        )}
        <p className='text-xs text-neutral-700'>
          <Attribution />
        </p>
      </section>

      {empty ? (
        <section
          aria-labelledby='empty-heading'
          className='flex flex-col gap-2'
        >
          <h2 id='empty-heading' className='text-xl font-semibold'>
            Nothing here yet
          </h2>
          <p className='text-sm text-neutral-700'>
            You have no passes or deposits. Browse the live drops to claim your
            first one.
          </p>
          <Link
            href='/'
            className='inline-flex min-h-11 w-fit items-center rounded-lg bg-foreground px-4 py-2 font-medium text-background focus-visible:outline-2 focus-visible:outline-offset-2'
          >
            Browse live drops
          </Link>
        </section>
      ) : (
        <>
          <PassList passes={passes} />
          <BondList
            bonds={bonds}
            demoMode={demoMode}
            initialNowSeconds={nowSeconds()}
          />
        </>
      )}
      <DeleteDataButton />
    </div>
  )
}

export default function PassportPage() {
  return (
    <main className='mx-auto flex w-full max-w-2xl flex-1 flex-col p-6'>
      <Suspense
        fallback={
          <p role='status' className='text-sm text-neutral-700'>
            Loading your passport
          </p>
        }
      >
        <PassportContent />
      </Suspense>
    </main>
  )
}
