'use client'

import { useSyncExternalStore } from 'react'
import { VouchPassCard } from '@/components/VouchPassCard'
import { CashbackPanel } from '@/components/primary/CashbackPanel'
import { ReferralPanel, type ReferralCodeItem } from '@/components/primary/ReferralPanel'
import type { Verdict } from '@/lib/policy'

export interface PassItem {
  receiptAddress: string
  dropSlug: string
  dropTitle: string
  creator: string
  verdict: Verdict
  /** Claim time in milliseconds since the Unix epoch. */
  claimedAtMs: number
  /** Perk unlocked by this pass, in plain English. */
  perk: string
  /** Referral codes this wallet may share for the drop. Present only for a Verified Human pass. */
  referral?: { limit: number; codes: ReferralCodeItem[] }
}

const noopSubscribe = () => () => {}
const getOrigin = () => window.location.origin

/** Claimed passes with their Vouch_Pass_Cards, unlocked perks and claimable cashback (R19.3, R11.7). */
export function PassList({ passes }: { passes: PassItem[] }) {
  const origin = useSyncExternalStore(noopSubscribe, getOrigin, () => '')
  if (passes.length === 0) return null
  return (
    <section aria-labelledby='passes-heading' className='flex flex-col gap-3'>
      <h2 id='passes-heading' className='text-xl font-semibold'>
        Your passes
      </h2>
      <ul className='flex flex-col gap-6'>
        {passes.map(p => (
          <li key={p.receiptAddress} className='flex flex-col gap-2'>
            {origin ? (
              <VouchPassCard
                title={p.dropTitle}
                creator={p.creator}
                verdict={p.verdict}
                claimedAtMs={p.claimedAtMs}
                receiptAddress={p.receiptAddress}
                dropSlug={p.dropSlug}
                origin={origin}
              />
            ) : (
              <p role='status' className='text-sm text-neutral-700'>
                Preparing your pass
              </p>
            )}
            <p className='text-sm'>
              <span className='font-medium'>Unlocked:</span> {p.perk}
            </p>
            {p.creator ? (
              <CashbackPanel
                creator={p.creator}
                slug={p.dropSlug}
                title={p.dropTitle}
                variant='passport'
              />
            ) : null}
            {p.verdict === 'VERIFIED_HUMAN' && p.referral ? (
              <ReferralPanel
                slug={p.dropSlug}
                title={p.dropTitle}
                limit={p.referral.limit}
                initialCodes={p.referral.codes}
                origin={origin}
              />
            ) : null}
          </li>
        ))}
      </ul>
    </section>
  )
}
