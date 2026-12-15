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
import {
  Alert,
  AlertDescription,
  AlertTitle,
} from '@/components/glaze/ui/alert'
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
import { shortAddress } from '@/lib/short-address'
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyTitle,
} from '@/components/glaze/ui/empty-state'
import { Skeleton, SkeletonText } from '@/components/glaze/ui/skeleton'
import { NetworkLabel, ScoreBadge } from '@/components/primary/ScoreBadge'
import { ProofDrawer } from '@/components/primary/ProofDrawer'
import { WalletFace } from '@/components/WalletFace'
import { BondList, type BondItem } from '@/components/passport/BondList'
import {
  CreatedDropList,
  type CreatedDropItem,
} from '@/components/passport/CreatedDropList'
import { DeleteDataButton } from '@/components/passport/DeleteDataButton'
import { PassList, type PassItem } from '@/components/passport/PassList'

export const metadata: Metadata = { title: 'Your passport | Vouch' }

const DROP_TYPE_EVENT_PASS = 1
const CREATED_DROPS_LIMIT = 12

function nowSeconds(): number {
  return Math.floor(Date.now() / 1000)
}

function Unavailable({ text }: { text: string }) {
  return (
    <div className='flex w-full flex-col gap-4'>
      <h1 className='type-title'>We couldn&apos;t load your passport</h1>
      <Alert status='warn'>
        <AlertTitle>Your passport is not available</AlertTitle>
        <AlertDescription>
          {text} Reload this page to try again.
        </AlertDescription>
      </Alert>
    </div>
  )
}

function StatusCard({
  wallet,
  proofOk,
  proof,
  passCount,
  bondCount,
  createdCount,
}: {
  wallet: string
  proofOk: boolean
  proof: ReturnType<typeof toSummary> | null
  passCount: number
  bondCount: number
  createdCount: number
}) {
  return (
    <Card role='group' aria-labelledby='status-heading'>
      <CardHeader>
        <div className='col-start-1 flex items-center gap-3'>
          <WalletFace address={wallet} size={40} blink />
          <div className='flex min-w-0 flex-col gap-0.5'>
            <CardTitle>
              <h2 id='status-heading' className='type-label'>
                Your status
              </h2>
            </CardTitle>
            <CardDescription>
              Wallet{' '}
              <span className='mono text-text-1'>{shortAddress(wallet)}</span>
            </CardDescription>
          </div>
        </div>
        {proofOk && proof ? (
          <CardAction>
            <NetworkLabel kind='history' />
          </CardAction>
        ) : null}
      </CardHeader>
      <CardContent flush>
        <div className='grid divide-y divide-line-faint sm:grid-cols-3 sm:divide-x sm:divide-y-0'>
          <div className='flex flex-col gap-0.5 px-3 py-3'>
            <span className='type-caption text-text-2'>Passes claimed</span>
            <span className='type-heading data text-text-1'>{passCount}</span>
          </div>
          <div className='flex flex-col gap-0.5 px-3 py-3'>
            <span className='type-caption text-text-2'>Active deposits</span>
            <span className='type-heading data text-text-1'>{bondCount}</span>
          </div>
          <div className='flex flex-col gap-0.5 px-3 py-3'>
            <span className='type-caption text-text-2'>Drops created</span>
            <span className='type-heading data text-text-1'>{createdCount}</span>
          </div>
        </div>
      </CardContent>
      <CardContent className='flex flex-col gap-3 border-t border-line-faint'>
        {!proofOk ? (
          <Alert status='warn'>
            <AlertTitle>Your status is not available</AlertTitle>
            <AlertDescription>
              {ERROR_COPY.service_unavailable}
            </AlertDescription>
          </Alert>
        ) : proof ? (
          <div className='flex flex-col items-start gap-3'>
            <ScoreBadge
              verdict={proof.verdict as Verdict}
              score={proof.score}
            />
            <ProofDrawer proof={proof} reused />
          </div>
        ) : (
          <div className='flex flex-col gap-1'>
            <h3 className='type-label'>You have no recent check</h3>
            <p className='type-body-sm text-text-2'>
              Claim a drop to get your status.
            </p>
          </div>
        )}
      </CardContent>
      <CardFooter>
        <CardMeta>
          <Attribution />
        </CardMeta>
      </CardFooter>
    </Card>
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
  const [titleRows, proofRow, referralRows, createdRows] = await Promise.all([
    dbTry('passport.titles', () =>
      slugs.length > 0
        ? prisma.drop.findMany({
            where: { slug: { in: slugs } },
            select: { id: true, slug: true, title: true },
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
    // Read-only list of the session wallet's own live and closed drops.
    dbTry('passport.created', () =>
      prisma.drop.findMany({
        where: {
          creatorWallet: wallet,
          deletedAt: null,
          status: { in: ['PUBLISHED', 'CLOSED'] },
        },
        orderBy: { createdAt: 'desc' },
        take: CREATED_DROPS_LIMIT,
        select: {
          slug: true,
          title: true,
          type: true,
          status: true,
          maxSupply: true,
          createdAt: true,
        },
      }),
    ),
  ])
  const createdDrops: CreatedDropItem[] = createdRows.ok
    ? createdRows.value.flatMap(r =>
        r.status === 'PUBLISHED' || r.status === 'CLOSED'
          ? [
              {
                slug: r.slug,
                title: r.title,
                type: r.type,
                status: r.status,
                maxSupply: r.maxSupply,
                createdAtMs: r.createdAt.getTime(),
              },
            ]
          : [],
      )
    : []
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
  const dropsBySlug = new Map(
    titleRows.ok ? titleRows.value.map(r => [r.slug, r]) : [],
  )
  const titleFor = (slug: string) => dropsBySlug.get(slug)?.title ?? slug

  const passes: PassItem[] = chain.passes.map(p => {
    const slug = p.drop?.slug ?? 'unknown'
    const isEvent = p.drop?.dropType === DROP_TYPE_EVENT_PASS
    return {
      receiptAddress: p.receipt.address.toBase58(),
      dropId: isEvent ? undefined : dropsBySlug.get(slug)?.id,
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
    <div className='flex w-full flex-col gap-6'>
      <div className='flex flex-col gap-1'>
        <h1 className='type-title'>Your passport</h1>
        <p className='type-body text-text-2'>
          Your status, passes and deposits in one place.
        </p>
      </div>

      <StatusCard
        wallet={wallet}
        proofOk={proofRow.ok}
        proof={proof}
        passCount={passes.length}
        bondCount={bonds.length}
        createdCount={createdDrops.length}
      />

      {empty ? (
        <section aria-labelledby='empty-heading'>
          <h2 id='empty-heading' className='sr-only'>
            Passes and deposits
          </h2>
          <Empty>
            <EmptyHeader>
              <EmptyTitle>Nothing here yet</EmptyTitle>
              <EmptyDescription>
                You have no passes or deposits. Browse the live drops to claim
                your first one.
              </EmptyDescription>
            </EmptyHeader>
            <EmptyContent>
              <Button render={<Link href='/' />} nativeButton={false}>
                Browse live drops
              </Button>
            </EmptyContent>
          </Empty>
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
      {createdRows.ok ? (
        <CreatedDropList drops={createdDrops} />
      ) : (
        <Alert status='warn'>
          <AlertTitle>Your drops are not available</AlertTitle>
          <AlertDescription>
            We couldn&apos;t load the drops you created. Reload this page to try
            again.
          </AlertDescription>
        </Alert>
      )}
      <DeleteDataButton />
    </div>
  )
}

function PassportFallback() {
  return (
    <div role='status' className='flex w-full flex-col gap-6'>
      <p className='sr-only'>Loading your passport</p>
      <div aria-hidden className='flex flex-col gap-2'>
        <SkeletonText type='heading' />
        <SkeletonText type='body' />
      </div>
      <Card aria-hidden>
        <CardContent className='flex flex-col gap-3'>
          <SkeletonText type='label' />
          <SkeletonText type='body' lines={2} />
          <Skeleton className='h-(--control) w-40 rounded-pill' />
        </CardContent>
      </Card>
    </div>
  )
}

export default function PassportPage() {
  return (
    <main className='mx-auto flex w-full max-w-224 flex-1 flex-col px-5 py-8'>
      <Suspense fallback={<PassportFallback />}>
        <PassportContent />
      </Suspense>
    </main>
  )
}
