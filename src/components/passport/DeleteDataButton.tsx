'use client'
import { useRouter } from 'next/navigation'
import { useRef, useState } from 'react'
import { errorCopy } from '@/lib/copy'
const COPY = {
  heading: 'Your data',
  intro:
    'You can delete your stored check results, referral codes and sign-in codes. This happens within 60 seconds.',
  onChain: 'On-chain receipts and bonds are public and cannot be deleted.',
  button: 'Delete my verification data',
  confirmTitle: 'Delete your verification data?',
  confirmBody:
    'This deletes your stored check results, referral codes and sign-in codes. It cannot be undone. Your on-chain receipts and bonds stay, because they are public.',
  confirm: 'Yes, delete',
  cancel: 'Cancel',
  deleting: 'Deleting',
  done: 'Your verification data was deleted. On-chain receipts and bonds remain public.',
  failed: "We couldn't delete your data. Nothing was changed. Try again.",
} as const
const buttonClass =
  'min-h-11 min-w-11 rounded-lg px-4 py-2 text-base font-medium focus-visible:outline-2 focus-visible:outline-offset-2 disabled:opacity-60'
type Phase = 'idle' | 'confirm' | 'deleting' | 'done' | 'failed'
/** Passport button with a confirmation step for "Delete my verification data" (R19.8, R23.5). */
export function DeleteDataButton() {
  const router = useRouter()
  const [phase, setPhase] = useState<Phase>('idle')
  const [error, setError] = useState<string | null>(null)
  const openRef = useRef<HTMLButtonElement>(null)
  async function run() {
    setPhase('deleting')
    setError(null)
    try {
      const res = await fetch('/api/me/data', { method: 'DELETE' })
      if (res.status === 401) {
        router.push('/connect?callbackUrl=%2Fpassport')
        return
      }
      if (res.status === 429 || res.status === 503) {
        setError(errorCopy('service_unavailable'))
        setPhase('failed')
        return
      }
      if (!res.ok) throw new Error('failed')
      setPhase('done')
      router.refresh()
    } catch {
      setError(COPY.failed)
      setPhase('failed')
    }
  }
  const busy = phase === 'deleting'
  return (
    <section aria-labelledby='data-heading' className='flex flex-col gap-2'>
      <h2 id='data-heading' className='text-xl font-semibold'>
        {COPY.heading}
      </h2>
      <p className='text-sm text-neutral-700'>{COPY.intro}</p>
      <p className='text-sm text-neutral-700'>{COPY.onChain}</p>
      {phase === 'confirm' || busy ? (
        <div
          role='group'
          aria-labelledby='data-confirm-title'
          className='flex flex-col gap-2 rounded-lg border border-neutral-400 p-4'
        >
          <p id='data-confirm-title' className='font-medium'>
            {COPY.confirmTitle}
          </p>
          <p className='text-sm'>{COPY.confirmBody}</p>
          <div className='flex flex-wrap gap-2'>
            <button
              type='button'
              className={`${buttonClass} bg-foreground text-background`}
              onClick={run}
              disabled={busy}
              autoFocus
            >
              {busy ? COPY.deleting : COPY.confirm}
            </button>
            <button
              type='button'
              className={`${buttonClass} border border-neutral-500`}
              onClick={() => {
                setPhase('idle')
                requestAnimationFrame(() => openRef.current?.focus())
              }}
              disabled={busy}
            >
              {COPY.cancel}
            </button>
          </div>
        </div>
      ) : (
        <button
          ref={openRef}
          type='button'
          className={`${buttonClass} w-fit border border-neutral-500`}
          onClick={() => setPhase('confirm')}
        >
          {COPY.button}
        </button>
      )}
      <p role='status' className='text-sm'>
        {phase === 'done' ? COPY.done : ''}
      </p>
      {error && (
        <p role='alert' className='text-sm'>
          {error}
        </p>
      )}
    </section>
  )
}
