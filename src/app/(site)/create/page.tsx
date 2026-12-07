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
    <main className='mx-auto flex w-full max-w-2xl flex-1 flex-col gap-6 p-6'>
      <h1 className='text-3xl font-semibold tracking-tight'>Create a drop</h1>
      <Suspense
        fallback={
          <p role='status' className='text-sm text-neutral-700'>
            Loading
          </p>
        }
      >
        <CreateContent />
      </Suspense>
    </main>
  )
}
