'use client'

import { useState } from 'react'

export interface ReferralCodeItem {
  code: string
  /** ISO 8601 expiry time. */
  expiresAt: string
  /** True once someone has used the code. */
  used: boolean
}

export interface ReferralPanelProps {
  slug: string
  title: string
  /** How many codes this person may make for the drop. */
  limit: number
  /** Codes already made for this drop. */
  initialCodes: ReferralCodeItem[]
  /** Site origin, used to build share links. Empty until known. */
  origin: string
}

const COPY = {
  heading: 'Invite a friend',
  intro:
    'A friend who is new to this wallet can use your code to claim without a deposit. Each code works once.',
  remaining: (n: number, limit: number) => `${n} of ${limit} codes left`,
  none: 'You have used all your codes for this drop.',
  make: 'Make a referral code',
  making: 'Making your code',
  copyCode: 'Copy code',
  copyLink: 'Copy link',
  copied: 'Copied',
  copyFailed: "We couldn't copy that. Select it and copy it by hand.",
  used: 'Used',
  expires: 'Expires',
  expired: 'Expired',
  unavailable: "We couldn't make a code. Try again.",
} as const

const buttonClass =
  'min-h-11 min-w-11 rounded-lg px-4 py-2 text-base font-medium focus-visible:outline-2 focus-visible:outline-offset-2 disabled:opacity-60 bg-foreground text-background'
const smallButton =
  'min-h-11 min-w-11 rounded-lg border border-current px-3 py-2 text-sm font-medium focus-visible:outline-2 focus-visible:outline-offset-2'

function formatDate(iso: string): string {
  return (
    new Intl.DateTimeFormat('en-US', {
      dateStyle: 'medium',
      timeStyle: 'short',
      timeZone: 'UTC',
    }).format(new Date(iso)) + ' UTC'
  )
}

/** Lets a verified human make, copy and share referral codes for one drop (R4.8, R4.10). */
export function ReferralPanel({ slug, title, limit, initialCodes, origin }: ReferralPanelProps) {
  const [codes, setCodes] = useState<ReferralCodeItem[]>(initialCodes)
  const [max, setMax] = useState(limit)
  const [now] = useState(() => Date.now())
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const [isError, setIsError] = useState(false)
  const remaining = Math.max(0, max - codes.length)
  const headingId = `referral-heading-${slug}`

  const say = (text: string, error = false) => {
    setMessage(text)
    setIsError(error)
  }

  const make = async () => {
    setBusy(true)
    say('')
    try {
      const res = await fetch('/api/referrals', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ dropSlug: slug }),
      })
      const json = (await res.json().catch(() => null)) as {
        code?: string
        expiresAt?: string
        message?: string
      } | null
      if (res.ok && json?.code && json.expiresAt) {
        const item = { code: json.code, expiresAt: json.expiresAt, used: false }
        setCodes(prev => [...prev, item])
        say('Your code is ready.')
      } else {
        if (res.status === 409) setMax(codes.length)
        say(typeof json?.message === 'string' ? json.message : COPY.unavailable, true)
      }
    } catch {
      say("We couldn't reach Vouch. Check your connection and try again.", true)
    } finally {
      setBusy(false)
    }
  }

  const copy = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text)
      say(COPY.copied)
    } catch {
      say(COPY.copyFailed, true)
    }
  }

  const link = (code: string) => `${origin}/drop/${encodeURIComponent(slug)}?ref=${code}`

  return (
    <section
      aria-labelledby={headingId}
      className='flex w-full max-w-md flex-col gap-3 rounded-xl border border-neutral-300 p-4'
    >
      <h3 id={headingId} className='text-lg font-semibold'>
        {COPY.heading} to {title}
      </h3>
      <p className='text-sm text-neutral-700'>{COPY.intro}</p>
      <p className='text-sm font-medium'>
        {remaining > 0 ? COPY.remaining(remaining, max) : COPY.none}
      </p>

      {codes.length > 0 && (
        <ul className='flex flex-col gap-3'>
          {codes.map(c => {
            const expired = Date.parse(c.expiresAt) <= now
            const spent = c.used || expired
            return (
              <li key={c.code} className='flex flex-col gap-2'>
                <p className='text-sm'>
                  <code className='font-mono text-base font-semibold'>{c.code}</code>
                  {' '}
                  <span className='text-neutral-700'>
                    {c.used ? COPY.used : expired ? COPY.expired : `${COPY.expires} ${formatDate(c.expiresAt)}`}
                  </span>
                </p>
                {!spent && (
                  <div className='flex flex-wrap gap-2'>
                    <button
                      type='button'
                      className={smallButton}
                      aria-label={`${COPY.copyCode} ${c.code}`}
                      onClick={() => void copy(c.code)}
                    >
                      {COPY.copyCode}
                    </button>
                    <button
                      type='button'
                      className={smallButton}
                      aria-label={`${COPY.copyLink} for ${c.code}`}
                      disabled={!origin}
                      onClick={() => void copy(link(c.code))}
                    >
                      {COPY.copyLink}
                    </button>
                  </div>
                )}
              </li>
            )
          })}
        </ul>
      )}

      {remaining > 0 && (
        <button type='button' className={`${buttonClass} w-fit`} disabled={busy} onClick={() => void make()}>
          {busy ? COPY.making : COPY.make}
        </button>
      )}

      <p role={isError ? 'alert' : 'status'} aria-live='polite' className='min-h-5 text-sm'>
        {message}
      </p>
    </section>
  )
}
