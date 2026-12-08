import { Suspense } from 'react'
import type { Metadata } from 'next'
import { connection } from 'next/server'
import { redirect } from 'next/navigation'
import { auth } from '@/auth'
import { Card, CardContent, CardHeader } from '@/components/glaze/ui/card'
import { Skeleton, SkeletonText } from '@/components/glaze/ui/skeleton'
import { CreateDropForm } from '@/components/primary/CreateDropForm'

export const metadata: Metadata = { title: 'Create a drop | Vouch' }

function CreateFallback() {
  return (
    <div role='status' className='flex flex-col gap-6'>
      <span className='sr-only'>Loading drop form</span>
      <Card aria-hidden='true'>
        <CardHeader>
          <SkeletonText type='label' />
          <SkeletonText type='body' />
        </CardHeader>
        <CardContent className='flex flex-col gap-4'>
          <Skeleton className='h-9 w-full rounded-pill' />
          <Skeleton className='h-24 w-full rounded-panel' />
          <Skeleton className='h-9 w-full rounded-pill' />
        </CardContent>
      </Card>
      <Skeleton aria-hidden='true' className='h-10 w-40 rounded-pill' />
    </div>
  )
}

/** The session is a runtime read, so it sits inside Suspense and the shell stays static. */
async function CreateContent() {
  await connection()
  const session = await auth()
  const wallet = session?.user?.walletAddress
  if (!wallet) redirect('/connect?callbackUrl=%2Fcreate&reason=required')
  return <CreateDropForm sessionWallet={wallet} />
}

export default function CreatePage() {
  return (
    <main className='mx-auto flex w-full max-w-3xl flex-1 flex-col gap-8 px-5 py-8'>
      <div className='flex flex-col gap-1.5'>
        <h1 className='type-title'>Create a drop</h1>
        <p className='max-w-measure type-body-sm text-text-2'>
          Choose what you are creating, add the details, and approve one
          transaction in your wallet to publish.
        </p>
      </div>
      <Suspense fallback={<CreateFallback />}>
        <CreateContent />
      </Suspense>
    </main>
  )
}
