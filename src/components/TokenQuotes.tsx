'use client'
import { useEffect, useState } from 'react'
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
    <li className="flex items-baseline justify-between gap-4">
      <span className="font-medium">{label}</span>
      {quote.status === 'quoted' ? (
        <span className={stale ? 'text-zinc-500 line-through' : undefined}>
          about {formatAmount(quote.tokenAmount)}
        </span>
      ) : (
        <span className="text-zinc-600">Not enough market depth</span>
      )}
    </li>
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
    <section aria-labelledby="token-quotes-heading" className="space-y-2 text-sm">
      <h3 id="token-quotes-heading" className="font-semibold">
        Ticket price in other tokens
      </h3>

      {state.status === 'loading' && <p role="status">Loading quotes…</p>}

      {state.status === 'failed' && (
        <div role="alert" className="space-y-2">
          <p>Quotes unavailable</p>
          <button type="button" className="underline" onClick={reload}>
            Try again
          </button>
        </div>
      )}

      {state.status === 'ready' && (
        <>
          {state.data.quotes.length > 0 && (
            <ul className="space-y-1">
              {state.data.quotes.map((q) => (
                <QuoteRow
                  key={q.address}
                  quote={q}
                  label={labels.get(q.address) ?? shortAddress(q.address)}
                  stale={stale}
                />
              ))}
            </ul>
          )}
          <p className="text-zinc-600">
            Quoted at <time dateTime={state.data.quotedAt}>{formatTime(state.data.quotedAt)}</time>
            {stale && (
              <>
                {' '}
                <strong>These quotes are out of date.</strong>{' '}
                <button type="button" className="underline" onClick={reload}>
                  Refresh quotes
                </button>
              </>
            )}
          </p>
        </>
      )}

      <p className="text-zinc-600">
        These prices are a guide only. You pay with Devnet SOL, whatever token is shown here.
      </p>
    </section>
  )
}
