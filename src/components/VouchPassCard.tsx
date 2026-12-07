'use client'

import { useEffect, useId, useState } from 'react'
import Link from 'next/link'
import QRCode from 'qrcode'
import { Button } from '@/components/glaze/ui/button'
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from '@/components/glaze/ui/card'
import { CopyButton } from '@/components/glaze/ui/copy-button'
import {
  DataList,
  DataListItem,
  DataListLabel,
  DataListValue,
} from '@/components/glaze/ui/data-list'
import { Status } from '@/components/glaze/ui/status'
import { toast } from '@/components/glaze/ui/toast'
import { Icon, Information } from '@/components/glaze/icon'
import { plainStatusInfo } from '@/lib/plain-status'
import type { Verdict } from '@/lib/policy'

export interface VouchPassCardProps {
  title: string
  /** Creator wallet address or display name. */
  creator: string
  verdict: Verdict
  /** Claim time, milliseconds since the Unix epoch. */
  claimedAtMs: number
  /** Address of the on-chain claim receipt. */
  receiptAddress: string
  dropSlug: string
  /** Site origin such as `https://vouch.example`. */
  origin: string
  /** Show the "Pass saved to your passport" toast once, right after a claim. */
  notifySaved?: boolean
  /** Show the "View your passport" link. Turn off where the card is already on the passport page. */
  showPassportLink?: boolean
}

/** URL encoded in the QR code (R15.4). */
export function buildCheckUrl(
  origin: string,
  receiptAddress: string,
  dropSlug: string,
): string {
  const base = origin.replace(/\/+$/, '')
  return `${base}/check/${encodeURIComponent(receiptAddress)}?drop=${encodeURIComponent(dropSlug)}`
}

function formatClaimTime(ms: number): string {
  return (
    new Intl.DateTimeFormat('en-US', {
      dateStyle: 'medium',
      timeStyle: 'short',
      timeZone: 'UTC',
    }).format(new Date(ms)) + ' UTC'
  )
}

function shortAddress(value: string): string {
  return value.length > 12 ? `${value.slice(0, 4)}…${value.slice(-4)}` : value
}

function VerdictStatus({ verdict }: { verdict: Verdict }) {
  const info = plainStatusInfo(verdict)
  if (verdict === 'NEW_EXPLORER') {
    return (
      <span className='inline-flex items-baseline gap-1'>
        <Icon icon={Information} aria-hidden />
        <span>{info.text}</span>
      </span>
    )
  }
  return (
    <Status status={verdict === 'VERIFIED_HUMAN' ? 'ok' : 'warn'}>
      {info.text}
    </Status>
  )
}

/**
 * Vouch Pass shown after a successful Event pass claim. The card has no
 * animation of its own, so it is static under `prefers-reduced-motion` (R26.6).
 */
export function VouchPassCard(props: VouchPassCardProps) {
  const {
    title,
    creator,
    verdict,
    claimedAtMs,
    receiptAddress,
    dropSlug,
    origin,
    notifySaved,
    showPassportLink = true,
  } = props
  const titleId = useId()
  const checkUrl = buildCheckUrl(origin, receiptAddress, dropSlug)
  const [qr, setQr] = useState<{ url: string; src: string } | null>(null)
  const [failed, setFailed] = useState(false)

  useEffect(() => {
    let cancelled = false
    QRCode.toDataURL(checkUrl, {
      margin: 2,
      width: 220,
      errorCorrectionLevel: 'M',
    })
      .then(src => {
        if (!cancelled) setQr({ url: checkUrl, src })
      })
      .catch(() => {
        if (!cancelled) setFailed(true)
      })
    return () => {
      cancelled = true
    }
  }, [checkUrl])

  useEffect(() => {
    if (notifySaved) toast.success('Pass saved to your passport')
  }, [notifySaved])

  const qrSrc = qr && qr.url === checkUrl ? qr.src : null

  return (
    <Card role='group' aria-labelledby={titleId} className='w-full max-w-sm'>
      <CardHeader>
        <CardTitle id={titleId} className='break-words'>
          {title}
        </CardTitle>
        <CardDescription>Vouch Pass</CardDescription>
      </CardHeader>
      <CardContent className='flex flex-col items-center gap-3'>
        <div className='flex size-60 items-center justify-center rounded-panel border border-line p-2'>
          {qrSrc ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={qrSrc}
              width={220}
              height={220}
              className='size-full rounded-tag'
              alt={`QR code for the ${title} pass. Scan it to check that this pass is valid.`}
            />
          ) : failed ? (
            <p role='alert' className='type-body-sm p-3 text-center'>
              We couldn&apos;t draw the QR code. Reload the page to try again.
            </p>
          ) : (
            <p role='status' className='type-body-sm text-text-2'>
              Preparing your QR code
            </p>
          )}
        </div>
        <p className='type-caption text-text-2'>Show this code at the door.</p>
        <DataList className='w-full'>
          <DataListItem>
            <DataListLabel>Status</DataListLabel>
            <DataListValue>
              <VerdictStatus verdict={verdict} />
            </DataListValue>
          </DataListItem>
          <DataListItem>
            <DataListLabel>Created by</DataListLabel>
            <DataListValue mono title={creator}>
              {shortAddress(creator)}
            </DataListValue>
          </DataListItem>
          <DataListItem>
            <DataListLabel>Claimed</DataListLabel>
            <DataListValue>
              <time dateTime={new Date(claimedAtMs).toISOString()}>
                {formatClaimTime(claimedAtMs)}
              </time>
            </DataListValue>
          </DataListItem>
        </DataList>
      </CardContent>
      <CardFooter>
        <CopyButton
          value={checkUrl}
          label='pass link'
          showLabel
          variant='secondary'
          size='sm'
        />
        {showPassportLink ? (
          <Button
            size='sm'
            nativeButton={false}
            render={<Link href='/passport' />}
          >
            View your passport
          </Button>
        ) : null}
      </CardFooter>
    </Card>
  )
}
