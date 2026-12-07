'use client'

import { useId, useState } from 'react'
import { Alert, AlertDescription } from '@/components/glaze/ui/alert'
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
  Item,
  ItemActions,
  ItemContent,
  ItemDescription,
  ItemGroup,
  ItemTitle,
} from '@/components/glaze/ui/item'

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
  used: 'Used',
  expires: 'Expires',
  expired: 'Expired',
  unavailable: "We couldn't make a code. Try again.",
} as const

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
  const headingId = useId()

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

  const link = (code: string) => `${origin}/drop/${encodeURIComponent(slug)}?ref=${code}`

  return (
    <Card role='group' aria-labelledby={headingId} className='w-full max-w-md'>
      <CardHeader>
        <CardTitle id={headingId}>
          {COPY.heading} to {title}
        </CardTitle>
        <CardDescription>{COPY.intro}</CardDescription>
      </CardHeader>
      <CardContent>
        <p className='type-label'>
          {remaining > 0 ? COPY.remaining(remaining, max) : COPY.none}
        </p>
        <p role='status' aria-live='polite' className='text-text-2 empty:hidden'>
          {isError ? '' : message}
        </p>
        {isError && message ? (
          <Alert status='fail'>
            <AlertDescription>{message}</AlertDescription>
          </Alert>
        ) : null}
      </CardContent>
      {codes.length > 0 && (
        <CardContent flush>
          <ItemGroup variant='plain' aria-label={`Referral codes for ${title}`}>
            {codes.map(c => {
              const expired = Date.parse(c.expiresAt) <= now
              const spent = c.used || expired
              return (
                <Item key={c.code}>
                  <ItemContent>
                    <ItemTitle>
                      <span className='type-code'>{c.code}</span>
                    </ItemTitle>
                    <ItemDescription>
                      {c.used
                        ? COPY.used
                        : expired
                          ? COPY.expired
                          : `${COPY.expires} ${formatDate(c.expiresAt)}`}
                    </ItemDescription>
                  </ItemContent>
                  {!spent && (
                    <ItemActions>
                      <span className='type-caption text-text-2'>Code</span>
                      <CopyButton
                        value={c.code}
                        label={`code ${c.code}`}
                        showLabel
                        variant='secondary'
                      />
                      <span className='type-caption text-text-2'>Link</span>
                      <CopyButton
                        value={link(c.code)}
                        label={`link for ${c.code}`}
                        showLabel
                        variant='secondary'
                        disabled={!origin}
                      />
                    </ItemActions>
                  )}
                </Item>
              )
            })}
          </ItemGroup>
        </CardContent>
      )}
      {remaining > 0 && (
        <CardFooter>
          <Button size='sm' pending={busy} pendingLabel={COPY.making} onClick={() => void make()}>
            {COPY.make}
          </Button>
        </CardFooter>
      )}
    </Card>
  )
}
