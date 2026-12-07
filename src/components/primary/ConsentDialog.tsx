'use client'

import Link from 'next/link'
import {
  Dialog,
  DialogAction,
  DialogBody,
  DialogClose,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/glaze/ui/dialog'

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
  return (
    <Dialog
      open={open}
      // Escape, the scrim and "No thanks" all close the dialog, and each one counts as declining.
      // Accepting leaves the dialog open (close={false}); the parent closes it by changing `open`.
      onOpenChange={(next) => {
        if (!next) onDecline()
      }}
    >
      <DialogContent data-testid='consent-dialog' showCloseButton={false}>
        <DialogHeader>
          <DialogTitle>{CONSENT_COPY.heading}</DialogTitle>
        </DialogHeader>
        <DialogBody>
          <ul className='list-disc space-y-2 ps-5'>
            <li>{CONSENT_COPY.reads}</li>
            <li>{CONSENT_COPY.stores}</li>
            <li>{CONSENT_COPY.keeps}</li>
            <li>{CONSENT_COPY.public}</li>
            <li>{CONSENT_COPY.sharing}</li>
          </ul>
          <p>
            <Link href='/privacy' target='_blank' className='underline underline-offset-4'>
              {CONSENT_COPY.moreInfo}
            </Link>
          </p>
        </DialogBody>
        <DialogFooter defaultAction='primary'>
          <DialogClose>{CONSENT_COPY.decline}</DialogClose>
          <DialogAction data-autofocus close={false} onClick={onAccept}>
            {CONSENT_COPY.accept}
          </DialogAction>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
