'use client'
import { useRouter } from 'next/navigation'
import { useState } from 'react'
import { errorCopy } from '@/lib/copy'
import { notify } from '@/lib/notify'
import { Alert, AlertDescription, AlertTitle } from '@/components/glaze/ui/alert'
import { Button } from '@/components/glaze/ui/button'
import {
  Dialog,
  DialogAction,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/glaze/ui/dialog'
const COPY = {
  heading: 'Your data',
  intro:
    'You can delete your stored check results, referral codes and sign-in codes. This happens within 60 seconds.',
  onChain: 'On-chain receipts and bonds are public and cannot be deleted.',
  button: 'Delete my verification data',
  confirmTitle: 'Delete your verification data?',
  confirmBody:
    'This deletes your stored check results, referral codes and sign-in codes. It cannot be undone. Your on-chain receipts and bonds stay, because they are public.',
  confirm: 'Delete my data',
  cancel: 'Keep my data',
  failedTitle: 'Your data was not deleted',
  deleting: 'Deleting',
  done: 'Your verification data was deleted. On-chain receipts and bonds remain public.',
  failed: "We couldn't delete your data. Nothing was changed. Try again.",
} as const
type Phase = 'idle' | 'confirm' | 'deleting' | 'done' | 'failed'
/** Passport button with a confirmation step for "Delete my verification data" (R19.8, R23.5). */
export function DeleteDataButton() {
  const router = useRouter()
  const [phase, setPhase] = useState<Phase>('idle')
  const [error, setError] = useState<string | null>(null)
  async function run() {
    setPhase('deleting')
    setError(null)
    try {
      const res = await fetch('/api/me/data', { method: 'DELETE' })
      if (res.status === 401) {
        router.push('/connect?callbackUrl=%2Fpassport&reason=session')
        setPhase('idle')
        return
      }
      if (res.status === 429 || res.status === 503) {
        setError(errorCopy('service_unavailable'))
        setPhase('failed')
        return
      }
      if (!res.ok) throw new Error('failed')
      setPhase('done')
      notify.success('Verification data deleted')
      router.refresh()
    } catch {
      setError(COPY.failed)
      setPhase('failed')
    }
  }
  const busy = phase === 'deleting'
  return (
    <section aria-labelledby='data-heading' className='flex flex-col gap-3'>
      <h2 id='data-heading' className='type-heading'>
        {COPY.heading}
      </h2>
      <p className='type-body-sm text-text-2'>{COPY.intro}</p>
      <Alert status='neutral' announce={false}>
        <AlertDescription>{COPY.onChain}</AlertDescription>
      </Alert>
      <Dialog
        role='alertdialog'
        open={phase === 'confirm' || busy}
        onOpenChange={next => {
          if (next) setPhase('confirm')
          else setPhase(p => (p === 'confirm' ? 'idle' : p))
        }}
      >
        <DialogTrigger render={<Button variant='secondary' className='w-fit' />}>
          {COPY.button}
        </DialogTrigger>
        <DialogContent size='default'>
          <DialogHeader>
            <DialogTitle>{COPY.confirmTitle}</DialogTitle>
            <DialogDescription>{COPY.confirmBody}</DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <DialogClose>{COPY.cancel}</DialogClose>
            <DialogAction
              variant='destructive'
              onAction={run}
              pendingLabel={COPY.deleting}
            >
              {COPY.confirm}
            </DialogAction>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <p role='status' className='type-body-sm'>
        {phase === 'done' ? COPY.done : ''}
      </p>
      {error && (
        <Alert status='fail'>
          <AlertTitle>{COPY.failedTitle}</AlertTitle>
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      )}
    </section>
  )
}
