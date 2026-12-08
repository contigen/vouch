'use client'

import { useState, useSyncExternalStore } from 'react'
import { VouchPassCard } from '@/components/VouchPassCard'
import { Button } from '@/components/glaze/ui/button'
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from '@/components/glaze/ui/collapsible'
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogTitle,
  DialogTrigger,
} from '@/components/glaze/ui/dialog'
import {
  Item,
  ItemActions,
  ItemContent,
  ItemDescription,
  ItemGroup,
  ItemLink,
  ItemMeta,
  ItemTitle,
} from '@/components/glaze/ui/item'
import { CashbackPanel } from '@/components/primary/CashbackPanel'
import {
  ReferralPanel,
  type ReferralCodeItem,
} from '@/components/primary/ReferralPanel'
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

function formatClaimed(ms: number): string {
  return new Intl.DateTimeFormat('en-US', {
    dateStyle: 'medium',
    timeZone: 'UTC',
  }).format(new Date(ms))
}

/** One pass: a scannable row, with the pass card, referral codes and cashback one step away. */
function PassRow({ pass, origin }: { pass: PassItem; origin: string }) {
  const [open, setOpen] = useState(false)
  const showReferral = pass.verdict === 'VERIFIED_HUMAN' && pass.referral
  return (
    <li className='flex flex-col gap-2'>
      <ItemGroup aria-label={`Pass for ${pass.dropTitle}`}>
        <Item>
          <ItemContent>
            <ItemTitle>{pass.dropTitle}</ItemTitle>
            <ItemDescription>Unlocked: {pass.perk}</ItemDescription>
            <ItemDescription className='@md/item:hidden'>
              Claimed {formatClaimed(pass.claimedAtMs)}
            </ItemDescription>
          </ItemContent>
          <ItemMeta>
            <time dateTime={new Date(pass.claimedAtMs).toISOString()}>
              {formatClaimed(pass.claimedAtMs)}
            </time>
          </ItemMeta>
          <ItemActions>
            <Dialog open={open} onOpenChange={setOpen}>
              <DialogTrigger
                render={
                  <Button
                    size='sm'
                    variant='secondary'
                    aria-label={`Show pass for ${pass.dropTitle}`}
                    disabled={!origin}
                  />
                }
              >
                Show pass
              </DialogTrigger>
              <DialogContent size='default'>
                <DialogTitle className='sr-only'>
                  Pass for {pass.dropTitle}
                </DialogTitle>
                <DialogDescription className='sr-only'>
                  Show the QR code to check that this pass is valid.
                </DialogDescription>
                <DialogBody className='items-center pt-12'>
                  <VouchPassCard
                    title={pass.dropTitle}
                    creator={pass.creator}
                    verdict={pass.verdict}
                    claimedAtMs={pass.claimedAtMs}
                    receiptAddress={pass.receiptAddress}
                    dropSlug={pass.dropSlug}
                    origin={origin}
                    showPassportLink={false}
                  />
                </DialogBody>
              </DialogContent>
            </Dialog>
          </ItemActions>
        </Item>
        {pass.verdict === 'VERIFIED_HUMAN' ? (
          <Item data-testid='cashback-pointer'>
            <ItemContent>
              <ItemTitle>
                <ItemLink
                  href={`/drop/${pass.dropSlug}#cashback`}
                  aria-label={`Cashback for ${pass.dropTitle}`}
                >
                  Cashback
                </ItemLink>
              </ItemTitle>
              <ItemDescription>
                Verified humans share the cashback pool when the creator closes
                the drop. Open the drop to see it.
              </ItemDescription>
            </ItemContent>
          </Item>
        ) : null}
      </ItemGroup>
      {showReferral && pass.referral ? (
        <Collapsible>
          <CollapsibleTrigger
            size='sm'
            summary={`Up to ${pass.referral.limit} codes`}
            aria-label={`Referral codes for ${pass.dropTitle}`}
          >
            Referral codes
          </CollapsibleTrigger>
          <CollapsibleContent keepMounted>
            <div className='pt-2'>
              <ReferralPanel
                slug={pass.dropSlug}
                title={pass.dropTitle}
                limit={pass.referral.limit}
                initialCodes={pass.referral.codes}
                origin={origin}
              />
            </div>
          </CollapsibleContent>
        </Collapsible>
      ) : null}
      {pass.creator ? (
        <CashbackPanel
          creator={pass.creator}
          slug={pass.dropSlug}
          title={pass.dropTitle}
          variant='passport'
        />
      ) : null}
    </li>
  )
}

/** Claimed passes with their Vouch_Pass_Cards, unlocked perks and claimable cashback (R19.3, R11.7). */
export function PassList({ passes }: { passes: PassItem[] }) {
  const origin = useSyncExternalStore(noopSubscribe, getOrigin, () => '')
  if (passes.length === 0) return null
  return (
    <section aria-labelledby='passes-heading' className='flex flex-col gap-3'>
      <h2 id='passes-heading' className='type-heading'>
        Your passes
      </h2>
      <ul className='flex flex-col gap-4'>
        {passes.map(p => (
          <PassRow key={p.receiptAddress} pass={p} origin={origin} />
        ))}
      </ul>
    </section>
  )
}
