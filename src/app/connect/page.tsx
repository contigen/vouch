import { Suspense } from 'react'
import type { Metadata } from 'next'
import { ConnectPanel } from '@/components/primary/ConnectPanel'
import { safeCallbackPath } from '@/lib/safe-redirect'

export const metadata: Metadata = { title: 'Sign in | Vouch' }

type SearchParams = Promise<Record<string, string | string[] | undefined>>

async function ConnectContent({ searchParams }: { searchParams: SearchParams }) {
  const { callbackUrl } = await searchParams
  const raw = Array.isArray(callbackUrl) ? callbackUrl[0] : callbackUrl
  const callbackPath = safeCallbackPath(raw ?? null) ?? '/'
  return <ConnectPanel callbackPath={callbackPath} />
}

export default function ConnectPage(props: { searchParams: SearchParams }) {
  return (
    <main className="flex flex-1 items-start justify-center">
      <Suspense fallback={null}>
        <ConnectContent searchParams={props.searchParams} />
      </Suspense>
    </main>
  )
}
