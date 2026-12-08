'use client'

import { useEffect, useId, useState } from 'react'
import Link from 'next/link'
import QRCode from 'qrcode'
import { Badge } from '@/components/glaze/ui/badge'
import { Button } from '@/components/glaze/ui/button'
import {
  Card,
  CardAction,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardMeta,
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
import { Icon, Information } from '@/components/glaze/icon'
import { WalletFace } from '@/components/WalletFace'
import { notify } from '@/lib/notify'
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
  /**
   * Render without an outer Card shell when placed directly inside a Dialog
   * (Glaze dialogs already draw the shell + panel, avoiding nested cards).
   */
  embedded?: boolean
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
      <span className='inline-flex items-center gap-1'>
        <Icon icon={Information} size={14} aria-hidden />
        <span>{info.text}</span>
      </span>
    )
  }
  return (
    <Status status={verdict === 'VERIFIED_HUMAN' ? 'ok' : 'warn'} size='sm'>
      {info.text}
    </Status>
  )
}

function usePassQr(checkUrl: string) {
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

  return { qrSrc: qr && qr.url === checkUrl ? qr.src : null, failed }
}

function PassQrMat({
  title,
  qrSrc,
  failed,
}: {
  title: string
  qrSrc: string | null
  failed: boolean
}) {
  return (
    <div className='flex w-full flex-col items-center gap-2.5 rounded-panel bg-field p-5'>
      <div className='flex size-52 items-center justify-center rounded-panel border border-line bg-paper p-2'>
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
    </div>
  )
}

function PassMetaRows({
  verdict,
  creator,
  claimedAtMs,
}: {
  verdict: Verdict
  creator: string
  claimedAtMs: number
}) {
  return (
    <DataList className='w-full'>
      <DataListItem className='rule-row flex-row items-center justify-between gap-4'>
        <DataListLabel>Status</DataListLabel>
        <DataListValue className='justify-end'>
          <VerdictStatus verdict={verdict} />
        </DataListValue>
      </DataListItem>
      <DataListItem className='rule-row flex-row items-center justify-between gap-4'>
        <DataListLabel>Created by</DataListLabel>
        <DataListValue mono title={creator} className='justify-end'>
          <WalletFace address={creator} size={16} />
          <span>{shortAddress(creator)}</span>
        </DataListValue>
      </DataListItem>
      <DataListItem className='rule-row flex-row items-center justify-between gap-4'>
        <DataListLabel>Claimed</DataListLabel>
        <DataListValue className='justify-end'>
          <time dateTime={new Date(claimedAtMs).toISOString()}>
            {formatClaimTime(claimedAtMs)}
          </time>
        </DataListValue>
      </DataListItem>
    </DataList>
  )
}

/**
 * Vouch Pass shown after a successful Event pass claim or inside the Passport dialog.
 * Static under `prefers-reduced-motion` (R26.6).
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
    embedded = false,
  } = props
  const titleId = useId()
  const checkUrl = buildCheckUrl(origin, receiptAddress, dropSlug)
  const { qrSrc, failed } = usePassQr(checkUrl)

  useEffect(() => {
    if (notifySaved) notify.success('Pass saved to your passport')
  }, [notifySaved])

  if (embedded) {
    return (
      <div className='flex w-full flex-col gap-4'>
        <PassQrMat title={title} qrSrc={qrSrc} failed={failed} />
        <PassMetaRows
          verdict={verdict}
          creator={creator}
          claimedAtMs={claimedAtMs}
        />
      </div>
    )
  }

  return (
    <Card role='group' aria-labelledby={titleId} className='w-full max-w-sm'>
      <CardHeader>
        <CardTitle id={titleId} className='break-words'>
          {title}
        </CardTitle>
        <CardDescription>Verified event pass</CardDescription>
        <CardAction>
          <Badge>Vouch Pass</Badge>
        </CardAction>
      </CardHeader>
      <CardContent>
        <PassQrMat title={title} qrSrc={qrSrc} failed={failed} />
      </CardContent>
      <CardContent flush>
        <div className='px-3 py-1'>
          <PassMetaRows
            verdict={verdict}
            creator={creator}
            claimedAtMs={claimedAtMs}
          />
        </div>
      </CardContent>
      <CardFooter>
        <CardMeta>Door check</CardMeta>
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
