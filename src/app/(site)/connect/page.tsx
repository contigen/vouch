import { Suspense } from 'react'
import type { Metadata } from 'next'
import { ConnectPanel } from '@/components/primary/ConnectPanel'
import { safeCallbackPath } from '@/lib/safe-redirect'

export const metadata: Metadata = { title: 'Sign in | Vouch' }

type SearchParams = Promise<Record<string, string | string[] | undefined>>

/** Why the visitor landed here. Only these values are shown; anything else is ignored. */
const REASON_NOTICES: Record<string, string> = {
  required: 'Sign in to see that page. It takes a few seconds.',
  session: 'Your sign-in ended. Sign in again to carry on.',
}

function first(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value
}

async function ConnectContent({
  searchParams,
}: {
  searchParams: SearchParams
}) {
  const params = await searchParams
  const callbackPath =
    safeCallbackPath(first(params.callbackUrl) ?? null) ?? '/'
  const reason = first(params.reason)
  const notice =
    reason && Object.hasOwn(REASON_NOTICES, reason)
      ? REASON_NOTICES[reason]
      : undefined
  return <ConnectPanel callbackPath={callbackPath} notice={notice} />
}

export default function ConnectPage(props: { searchParams: SearchParams }) {
  return (
    <main className='flex flex-1 items-start justify-center px-4 py-10 sm:py-16'>
      <Suspense fallback={null}>
        <ConnectContent searchParams={props.searchParams} />
      </Suspense>
    </main>
  )
}
