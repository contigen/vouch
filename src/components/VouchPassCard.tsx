'use client'

import { useEffect, useState } from 'react'
import QRCode from 'qrcode'
import { plainStatusInfo, type PlainStatusIcon } from '@/lib/plain-status'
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

function StatusIcon({ icon }: { icon: PlainStatusIcon }) {
  const common = {
    width: 20,
    height: 20,
    viewBox: '0 0 24 24',
    fill: 'none',
    stroke: 'currentColor',
    strokeWidth: 2,
    strokeLinecap: 'round' as const,
    strokeLinejoin: 'round' as const,
    'aria-hidden': true,
    focusable: false,
  }
  if (icon === 'check-circle') {
    return (
      <svg {...common}>
        <circle cx='12' cy='12' r='9' />
        <path d='m8 12 3 3 5-6' />
      </svg>
    )
  }
  if (icon === 'compass') {
    return (
      <svg {...common}>
        <circle cx='12' cy='12' r='9' />
        <path d='m15.5 8.5-2 5-5 2 2-5z' />
      </svg>
    )
  }
  return (
    <svg {...common}>
      <path d='M12 3 5 6v5c0 4.5 3 8 7 10 4-2 7-5.5 7-10V6z' />
    </svg>
  )
}

/**
 * Vouch Pass shown after a successful Event pass claim. The card has no
 * animation, so it is static under `prefers-reduced-motion` (R26.6).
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
  } = props
  const status = plainStatusInfo(verdict)
  const checkUrl = buildCheckUrl(origin, receiptAddress, dropSlug)
  const [qr, setQr] = useState<{ url: string; src: string } | null>(null)
  const [failed, setFailed] = useState(false)

  useEffect(() => {
    let cancelled = false
    QRCode.toDataURL(checkUrl, {
      margin: 1,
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

  const qrSrc = qr && qr.url === checkUrl ? qr.src : null

  return (
    <section
      aria-label='Vouch Pass'
      className='w-full max-w-sm rounded-2xl border border-neutral-300 bg-white p-5 text-neutral-900 shadow-sm'
    >
      <p className='text-xs font-semibold uppercase tracking-wide text-neutral-700'>
        Vouch Pass
      </p>
      <h2 className='mt-1 text-xl font-semibold break-words'>{title}</h2>
      <dl className='mt-3 space-y-1 text-sm'>
        <div className='flex gap-2'>
          <dt className='text-neutral-700'>Created by</dt>
          <dd className='font-mono break-all' title={creator}>
            {shortAddress(creator)}
          </dd>
        </div>
        <div className='flex gap-2'>
          <dt className='text-neutral-700'>Claimed</dt>
          <dd>
            <time dateTime={new Date(claimedAtMs).toISOString()}>
              {formatClaimTime(claimedAtMs)}
            </time>
          </dd>
        </div>
      </dl>
      <p className='mt-3 flex items-center gap-2 text-sm font-medium'>
        <StatusIcon icon={status.icon} />
        <span>{status.text}</span>
      </p>
      <div className='mt-4 flex flex-col items-center gap-2'>
        <div className='flex h-[220px] w-[220px] items-center justify-center rounded-lg bg-white'>
          {qrSrc ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={qrSrc}
              width={220}
              height={220}
              alt={`QR code for the ${title} pass. Scan it to check that this pass is valid.`}
            />
          ) : failed ? (
            <p role='alert' className='p-3 text-center text-sm'>
              We couldn&apos;t draw the QR code. Reload the page to try again.
            </p>
          ) : (
            <p role='status' className='text-sm text-neutral-700'>
              Preparing your QR code
            </p>
          )}
        </div>
        <p className='text-xs text-neutral-700'>Show this code at the door.</p>
      </div>
    </section>
  )
}
