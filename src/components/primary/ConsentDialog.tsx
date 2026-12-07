'use client'

import { useEffect, useRef } from 'react'
import Link from 'next/link'

/** Consent notice copy (R23.1). Plain English only. */
export const CONSENT_COPY = {
  heading: 'Before we check this wallet',
  reads: "Vouch reads this wallet's public Solana history, using CoinGecko data.",
  stores:
    'We store the wallet address, the drop, your score and result, the checks behind it, and fingerprints of the data we read. We do not keep the raw data after about 10 minutes.',
  keeps:
    'Results are kept for 30 days. Test checks are kept for 24 hours. Request counters are kept for at most 24 hours.',
  public: 'Receipts and deposits on the blockchain are public and cannot be deleted.',
  sharing: 'We do not sell or share this analysis.',
  moreInfo: 'Read the full privacy page',
  accept: 'Continue',
  decline: 'No thanks',
} as const

type Props = {
  open: boolean
  onAccept: () => void
  onDecline: () => void
}

/** Modal shown before a first verification. Proceeds only on accept (R23.1). */
export function ConsentDialog({ open, onAccept, onDecline }: Props) {
  const ref = useRef<HTMLDialogElement>(null)

  useEffect(() => {
    const dialog = ref.current
    if (!dialog) return
    if (open && !dialog.open) dialog.showModal()
    if (!open && dialog.open) dialog.close()
  }, [open])

  return (
    <dialog
      ref={ref}
      aria-labelledby='consent-heading'
      data-testid='consent-dialog'
      // Escape and backdrop close count as declining.
      onCancel={(e) => {
        e.preventDefault()
        onDecline()
      }}
      className='m-auto max-w-md rounded-lg border border-neutral-300 bg-white p-6 text-neutral-900 backdrop:bg-black/50'
    >
      <h2 id='consent-heading' className='text-lg font-semibold'>
        {CONSENT_COPY.heading}
      </h2>
      <ul className='mt-3 list-disc space-y-2 pl-5 text-sm'>
        <li>{CONSENT_COPY.reads}</li>
        <li>{CONSENT_COPY.stores}</li>
        <li>{CONSENT_COPY.keeps}</li>
        <li>{CONSENT_COPY.public}</li>
        <li>{CONSENT_COPY.sharing}</li>
      </ul>
      <p className='mt-3 text-sm'>
        <Link href='/privacy' target='_blank' className='underline'>
          {CONSENT_COPY.moreInfo}
        </Link>
      </p>
      <div className='mt-5 flex flex-wrap gap-3'>
        <button
          type='button'
          autoFocus
          onClick={onAccept}
          className='min-h-11 rounded bg-neutral-900 px-5 text-sm font-medium text-white'
        >
          {CONSENT_COPY.accept}
        </button>
        <button
          type='button'
          onClick={onDecline}
          className='min-h-11 rounded border border-neutral-400 px-5 text-sm font-medium'
        >
          {CONSENT_COPY.decline}
        </button>
      </div>
    </dialog>
  )
}
