import { Suspense } from 'react'
import type { Metadata } from 'next'
import { fetchDropByAddress, decodeClaimReceipt } from '@/lib/program-client'
import { programId, readAccount, toPublicKey } from '@/lib/solana'
import { getConnection } from '@/lib/solana-server'
import { dbTry } from '@/lib/db'
import { prisma } from '@/lib/prisma'
import Link from 'next/link'
import { ERROR_COPY } from '@/lib/copy'
import { Alert, AlertDescription, AlertTitle } from '@/components/glaze/ui/alert'
import { Button } from '@/components/glaze/ui/button'
import { Card, CardContent, CardFooter, CardMeta } from '@/components/glaze/ui/card'
import { Skeleton, SkeletonText } from '@/components/glaze/ui/skeleton'
import { Status } from '@/components/glaze/ui/status'
import { FailedMark, Icon, Success, Warning } from '@/components/glaze/icon'

export const metadata: Metadata = { title: 'Check a pass | Vouch' }

type Params = Promise<{ receipt: string }>
type SearchParams = Promise<Record<string, string | string[] | undefined>>

type CheckResult =
  | { kind: 'valid'; title: string }
  | { kind: 'invalid' }
  | { kind: 'unavailable' }

async function checkReceipt(receiptAddress: string, dropSlug: string | undefined): Promise<CheckResult> {
  let address
  try {
    address = toPublicKey(receiptAddress)
  } catch {
    return { kind: 'invalid' }
  }
  try {
    const account = await readAccount(address, getConnection())
    if (!account || !account.owner.equals(programId())) return { kind: 'invalid' }
    let receipt
    try {
      receipt = decodeClaimReceipt(address, account.data)
    } catch {
      // Owned by the program but not a claim receipt.
      return { kind: 'invalid' }
    }
    const drop = await fetchDropByAddress(receipt.drop, getConnection())
    if (!drop) return { kind: 'invalid' }
    if (dropSlug !== undefined && dropSlug !== drop.slug) return { kind: 'invalid' }

    const row = await dbTry('check.dropTitle', () =>
      prisma.drop.findUnique({
        where: { onchainAddress: drop.address.toBase58() },
        select: { title: true },
      }),
    )
    if (!row.ok) return { kind: 'unavailable' }
    return { kind: 'valid', title: row.value?.title ?? drop.slug }
  } catch {
    return { kind: 'unavailable' }
  }
}

function BackLink() {
  return (
    <Button size="sm" variant="secondary" render={<Link href="/" />} nativeButton={false}>
      Back to Vouch
    </Button>
  )
}

function CheckCard({ children }: { children: React.ReactNode }) {
  return (
    <Card className="w-full max-w-sm">
      <CardContent className="flex flex-col gap-3 py-6">{children}</CardContent>
      <CardFooter>
        <CardMeta>Door check</CardMeta>
        <BackLink />
      </CardFooter>
    </Card>
  )
}

async function CheckResultView({ params, searchParams }: { params: Params; searchParams: SearchParams }) {
  const { receipt } = await params
  const { drop } = await searchParams
  const slug = Array.isArray(drop) ? drop[0] : drop
  const result = await checkReceipt(receipt, slug || undefined)

  if (result.kind === 'valid') {
    return (
      <CheckCard>
        <div role="status" className="flex flex-col gap-3">
          <Icon icon={Success} size={40} weight="bold" className="text-ok-text" />
          <h1 className="type-title text-ok-text">Valid pass for {result.title}</h1>
          <p className="type-body text-text-1">
            This pass was claimed and recorded. Let the guest in.
          </p>
        </div>
      </CheckCard>
    )
  }
  if (result.kind === 'invalid') {
    return (
      <CheckCard>
        <div role="status" className="flex flex-col gap-3">
          <Icon icon={FailedMark} size={40} weight="bold" className="text-fail-text" />
          <h1 className="type-title text-fail-text">Not valid</h1>
          <p className="type-body text-text-1">
            We found no pass for this code. Ask the guest to show the pass again.
          </p>
        </div>
      </CheckCard>
    )
  }
  return (
    <CheckCard>
      <Icon icon={Warning} size={40} weight="bold" className="text-warn-text" />
      <h1 className="type-title text-text-1">We couldn&apos;t check this pass</h1>
      <Alert status="warn">
        <AlertTitle>This is not a result</AlertTitle>
        <AlertDescription>
          {ERROR_COPY.service_unavailable} Reload this page to check again.
        </AlertDescription>
      </Alert>
    </CheckCard>
  )
}

function CheckFallback() {
  return (
    <CheckCard>
      <div role="status" className="flex flex-col gap-3">
        <Skeleton className="size-10 rounded-pill" />
        <SkeletonText type="heading" lines={2} />
        <Status status="running">Checking this pass</Status>
      </div>
    </CheckCard>
  )
}

export default function CheckPage(props: { params: Params; searchParams: SearchParams }) {
  return (
    <main className="mx-auto flex w-full flex-1 flex-col items-center justify-center p-6">
      <Suspense fallback={<CheckFallback />}>
        <CheckResultView params={props.params} searchParams={props.searchParams} />
      </Suspense>
    </main>
  )
}
