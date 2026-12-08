import { Suspense } from 'react'
import type { Metadata } from 'next'
import { Card, CardContent, CardFooter, CardHeader } from '@/components/glaze/ui/card'
import { Skeleton, SkeletonText } from '@/components/glaze/ui/skeleton'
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

function ConnectFallback() {
  return (
    <section
      role='status'
      className='flex w-full max-w-sm flex-col gap-5'
    >
      <span className='sr-only'>Loading sign-in</span>
      <div aria-hidden='true' className='flex flex-col gap-2'>
        <SkeletonText type='heading' />
        <SkeletonText type='body' lines={2} />
      </div>
      <Card aria-hidden='true'>
        <CardHeader>
          <SkeletonText type='label' />
          <SkeletonText type='body' lines={2} />
        </CardHeader>
        <CardContent className='flex flex-col gap-3'>
          <Skeleton className='h-12 w-full rounded-panel' />
          <SkeletonText type='body' lines={2} />
        </CardContent>
        <CardFooter>
          <Skeleton className='h-8 w-20 rounded-pill' />
          <Skeleton className='h-8 w-28 rounded-pill' />
        </CardFooter>
      </Card>
    </section>
  )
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
      <Suspense fallback={<ConnectFallback />}>
        <ConnectContent searchParams={props.searchParams} />
      </Suspense>
    </main>
  )
}
