import { Suspense } from 'react'
import type { Metadata } from 'next'
import { connection } from 'next/server'
import { redirect } from 'next/navigation'
import { auth } from '@/auth'
import { CreateDropForm } from '@/components/primary/CreateDropForm'

export const metadata: Metadata = { title: 'Create a drop | Vouch' }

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
      <Suspense
        fallback={
          <p role='status' className='type-body-sm text-text-2'>
            Loading
          </p>
        }
      >
        <CreateContent />
      </Suspense>
    </main>
  )
}
