'use client'
import { useEffect, useState } from 'react'
import { Alert, AlertAction, AlertTitle } from '@/components/glaze/ui/alert'
import { Button } from '@/components/glaze/ui/button'
import { Skeleton } from '@/components/glaze/ui/skeleton'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/glaze/ui/table'
import type { QuoteSet, TokenQuote } from '@/lib/quotes'

/** Same rule as `isQuoteStale` in quotes.ts (server-only module): older than 60 seconds (R21.7). */
const STALE_AFTER_MS = 60_000
function isStale(quotedAt: string, now: number): boolean {
  const t = Date.parse(quotedAt)
  return Number.isNaN(t) || now - t > STALE_AFTER_MS
}

export interface TokenQuotesToken {
  address: string
  /** Short name such as "USDC". Falls back to a shortened address. */
  symbol?: string
}

export interface TokenQuotesProps {
  /** Ticket price in lamports, as a decimal string. */
  ticketLamports: string
  tokens: readonly TokenQuotesToken[]
}

type State =
  | { status: 'loading' }
  | { status: 'failed' }
  | { status: 'ready'; data: QuoteSet }

const TICK_MS = 5000

function shortAddress(address: string): string {
  return address.length > 10 ? `${address.slice(0, 4)}…${address.slice(-4)}` : address
}

function formatTime(iso: string): string {
  return (
    new Intl.DateTimeFormat('en-US', { timeStyle: 'medium', timeZone: 'UTC' }).format(new Date(iso)) +
    ' UTC'
  )
}

function formatAmount(value: number): string {
  return new Intl.NumberFormat('en-US', { maximumSignificantDigits: 6 }).format(value)
}

function QuoteRow({ quote, label, stale }: { quote: TokenQuote; label: string; stale: boolean }) {
  return (
    <TableRow>
      <TableCell>{label}</TableCell>
      <TableCell numeric>
        {quote.status === 'quoted' ? (
          <span className={stale ? 'text-text-3 line-through' : undefined}>
            about {formatAmount(quote.tokenAmount)}
          </span>
        ) : (
          <span className='text-text-2'>Not enough market depth</span>
        )}
      </TableCell>
    </TableRow>
  )
}

/**
 * Shows the ticket price in other tokens. The numbers are for information only.
 * Payment always uses Devnet SOL (R21.1, R21.6).
 */
export function TokenQuotes({ ticketLamports, tokens }: TokenQuotesProps) {
  const [state, setState] = useState<State>({ status: 'loading' })
  const [now, setNow] = useState(() => Date.now())

  const [attempt, setAttempt] = useState(0)
  const reload = () => {
    setState({ status: 'loading' })
    setAttempt((n) => n + 1)
  }

  useEffect(() => {
    const controller = new AbortController()
    const query = new URLSearchParams({
      ticket: ticketLamports,
      tokens: tokens.map((t) => t.address).join(','),
    })
    fetch(`/api/quotes?${query}`, { cache: 'no-store', signal: controller.signal })
      .then((res) => {
        if (!res.ok) throw new Error('quotes request failed')
        return res.json() as Promise<QuoteSet>
      })
      .then((data) => {
        setState({ status: 'ready', data })
        setNow(Date.now())
      })
      .catch(() => {
        if (!controller.signal.aborted) setState({ status: 'failed' })
      })
    return () => controller.abort()
  }, [ticketLamports, tokens, attempt])

  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), TICK_MS)
    return () => clearInterval(id)
  }, [])

  const labels = new Map(tokens.map((t) => [t.address, t.symbol ?? shortAddress(t.address)]))
  const stale = state.status === 'ready' && isStale(state.data.quotedAt, now)

  return (
    <section aria-labelledby='token-quotes-heading' className='flex flex-col gap-3'>
      <h3 id='token-quotes-heading' className='type-heading-sm'>
        Ticket price in other tokens
      </h3>

      {state.status === 'loading' && (
        <div role='status' className='flex flex-col gap-2'>
          <span className='sr-only'>Loading quotes…</span>
          <Skeleton className='h-(--row) w-full' />
          <Skeleton className='h-(--row) w-full' />
        </div>
      )}

      {state.status === 'failed' && (
        <Alert status='warn'>
          <AlertTitle>Quotes unavailable</AlertTitle>
          <AlertAction>
            <Button size='sm' variant='secondary' onClick={reload}>
              Try again
            </Button>
          </AlertAction>
        </Alert>
      )}

      {state.status === 'ready' && (
        <>
          {state.data.quotes.length > 0 && (
            <Table aria-label='Ticket price in other tokens'>
              <TableHeader>
                <TableRow>
                  <TableHead>Token</TableHead>
                  <TableHead numeric>Price</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {state.data.quotes.map((q) => (
                  <QuoteRow
                    key={q.address}
                    quote={q}
                    label={labels.get(q.address) ?? shortAddress(q.address)}
                    stale={stale}
                  />
                ))}
              </TableBody>
            </Table>
          )}
          {stale && (
            <Alert status='warn'>
              <AlertTitle>These quotes are out of date.</AlertTitle>
            </Alert>
          )}
          <div className='flex items-center justify-between gap-3'>
            <p className='type-body-sm text-text-2'>
              Quoted at{' '}
              <time dateTime={state.data.quotedAt}>{formatTime(state.data.quotedAt)}</time>
            </p>
            <Button size='sm' variant='secondary' onClick={reload}>
              Refresh prices
            </Button>
          </div>
        </>
      )}

      <p className='type-body-sm text-text-2'>
        These prices are a guide only. You pay with Devnet SOL, whatever token is shown here.
      </p>
    </section>
  )
}
