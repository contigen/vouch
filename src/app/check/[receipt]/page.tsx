import { Suspense } from 'react'
import type { Metadata } from 'next'
import { fetchDropByAddress, decodeClaimReceipt } from '@/lib/program-client'
import { programId, readAccount, toPublicKey } from '@/lib/solana'
import { getConnection } from '@/lib/solana-server'
import { dbTry } from '@/lib/db'
import { prisma } from '@/lib/prisma'
import { ERROR_COPY } from '@/lib/copy'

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

async function CheckResultView({ params, searchParams }: { params: Params; searchParams: SearchParams }) {
  const { receipt } = await params
  const { drop } = await searchParams
  const slug = Array.isArray(drop) ? drop[0] : drop
  const result = await checkReceipt(receipt, slug || undefined)

  if (result.kind === 'valid') {
    return (
      <div role="status">
        <h1 className="text-2xl font-semibold">Valid pass for {result.title}</h1>
        <p className="mt-2 text-sm text-neutral-700">
          This pass was claimed and recorded. Let the guest in.
        </p>
      </div>
    )
  }
  if (result.kind === 'invalid') {
    return (
      <div role="status">
        <h1 className="text-2xl font-semibold">Not valid</h1>
        <p className="mt-2 text-sm text-neutral-700">
          We found no pass for this code. Ask the guest to show the pass again.
        </p>
      </div>
    )
  }
  return (
    <div role="alert">
      <h1 className="text-2xl font-semibold">We couldn&apos;t check this pass</h1>
      <p className="mt-2 text-sm text-neutral-700">
        {ERROR_COPY.service_unavailable} Reload this page to check again.
      </p>
    </div>
  )
}

export default function CheckPage(props: { params: Params; searchParams: SearchParams }) {
  return (
    <main className="mx-auto flex w-full max-w-md flex-1 flex-col justify-center p-6">
      <Suspense
        fallback={
          <p role="status" className="text-sm text-neutral-700">
            Checking this pass
          </p>
        }
      >
        <CheckResultView params={props.params} searchParams={props.searchParams} />
      </Suspense>
    </main>
  )
}
