'use client'

import { useState, type ReactNode } from 'react'
import { Attribution } from '@/components/Attribution'
import type { Verdict } from '@/lib/policy'
import { ScoreBadge } from './ScoreBadge'

const MAX_WALLETS = 5

export type SimulatorRow =
  | {
      wallet: string
      label: string
      status: 'ok'
      score: number
      verdict: Verdict
      plainStatus: string
      proofId: string
      reused: boolean
      callsUsed: number
    }
  | { wallet: string; label: string; status: 'unavailable'; message: string }

interface SimulateResponse {
  rows: SimulatorRow[]
  callsUsed: number
  generated: boolean
}

export interface BotSimulatorProps {
  dropSlug?: string
  /** Renders the Proof_Drawer for a proof id. The proof link toggles this content. */
  renderProof?: (proofId: string) => ReactNode
}

function shortWallet(w: string): string {
  return w.length > 12 ? `${w.slice(0, 4)}…${w.slice(-4)}` : w
}

function errorMessage(body: unknown, fallback: string): string {
  const b = body as { error?: { message?: unknown }; message?: unknown } | null
  const m = b?.error?.message ?? b?.message
  return typeof m === 'string' && m ? m : fallback
}

async function simulate(
  wallets: string[],
  dropSlug?: string,
): Promise<{ ok: true; data: SimulateResponse } | { ok: false; message: string }> {
  try {
    const res = await fetch('/api/simulate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        ...(dropSlug ? { dropSlug } : {}),
        ...(wallets.length ? { wallets } : {}),
      }),
    })
    const body: unknown = await res.json().catch(() => null)
    if (!res.ok) return { ok: false, message: errorMessage(body, 'The test could not run. Try again soon.') }
    return { ok: true, data: body as SimulateResponse }
  } catch {
    return { ok: false, message: 'The test could not run. Check your connection and try again.' }
  }
}

export function BotSimulator({ dropSlug, renderProof }: BotSimulatorProps) {
  const [input, setInput] = useState('')
  const [rows, setRows] = useState<SimulatorRow[]>([])
  const [calls, setCalls] = useState<number | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [open, setOpen] = useState<string | null>(null)

  const addresses = input
    .split(/[\s,]+/)
    .map((s) => s.trim())
    .filter(Boolean)
  const tooMany = addresses.length > MAX_WALLETS

  async function run() {
    if (tooMany || busy) return
    setBusy(true)
    setError(null)
    setOpen(null)
    const result = await simulate(addresses, dropSlug)
    if (result.ok) {
      setRows(result.data.rows)
      setCalls(result.data.callsUsed)
    } else {
      setError(result.message)
    }
    setBusy(false)
  }

  async function retry(wallet: string) {
    if (busy) return
    setBusy(true)
    setError(null)
    const result = await simulate([wallet], dropSlug)
    if (result.ok) {
      const next = result.data.rows[0]
      if (next) setRows((prev) => prev.map((r) => (r.wallet === wallet ? next : r)))
      setCalls((c) => (c ?? 0) + result.data.callsUsed)
    } else {
      setError(result.message)
    }
    setBusy(false)
  }

  return (
    <section aria-labelledby='bot-sim-heading' className='space-y-3'>
      <h2 id='bot-sim-heading' className='text-xl font-semibold'>
        Bot test
      </h2>
      <p className='text-sm'>
        Run the same checks on five new test wallets, or on up to five addresses you enter. These
        results are only a demonstration. They do not change any Drop or its counts.
      </p>
      <div className='space-y-1'>
        <label htmlFor='bot-sim-addresses' className='block text-sm font-medium'>
          Wallet addresses (optional, up to 5, separated by spaces or commas)
        </label>
        <textarea
          id='bot-sim-addresses'
          className='w-full rounded border p-2 text-sm'
          rows={2}
          value={input}
          onChange={(e) => setInput(e.target.value)}
          aria-describedby={tooMany ? 'bot-sim-too-many' : undefined}
          aria-invalid={tooMany}
        />
        {tooMany && (
          <p id='bot-sim-too-many' role='alert' className='text-sm'>
            Enter at most {MAX_WALLETS} addresses.
          </p>
        )}
      </div>
      <button
        type='button'
        onClick={run}
        disabled={busy || tooMany}
        className='rounded border px-4 py-2 font-medium disabled:opacity-60'
      >
        {busy ? 'Running…' : 'Simulate Bot Attack'}
      </button>

      <div role='status' aria-live='polite'>
        {error && <p>{error}</p>}
      </div>

      {rows.length > 0 && (
        <table className='w-full text-left text-sm'>
          <caption className='sr-only'>Bot test results</caption>
          <thead>
            <tr>
              <th scope='col'>Wallet</th>
              <th scope='col'>Score</th>
              <th scope='col'>Result</th>
              <th scope='col'>Details</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.wallet} className='align-top'>
                <th scope='row' className='font-normal'>
                  <span className='block font-medium'>{row.label}</span>
                  <span className='break-all' title={row.wallet}>
                    {shortWallet(row.wallet)}
                  </span>
                </th>
                {row.status === 'ok' ? (
                  <>
                    <td>{row.score}</td>
                    <td>
                      <ScoreBadge verdict={row.verdict} hideLimitation />
                      <p>{row.plainStatus}</p>
                    </td>
                    <td>
                      {renderProof ? (
                        <button
                          type='button'
                          className='underline'
                          aria-expanded={open === row.proofId}
                          onClick={() => setOpen(open === row.proofId ? null : row.proofId)}
                        >
                          {open === row.proofId ? 'Hide proof' : 'View proof'}
                        </button>
                      ) : (
                        <span>Proof {row.proofId}</span>
                      )}
                      {open === row.proofId && renderProof && <div>{renderProof(row.proofId)}</div>}
                    </td>
                  </>
                ) : (
                  <>
                    <td>Not available</td>
                    <td>{row.message}</td>
                    <td>
                      <button
                        type='button'
                        className='underline'
                        disabled={busy}
                        onClick={() => retry(row.wallet)}
                      >
                        Retry
                      </button>
                    </td>
                  </>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      )}

      {calls !== null && (
        <p className='text-sm'>
          CoinGecko calls used in this test: {calls}
        </p>
      )}
      <p className='text-sm'>
        <Attribution />
      </p>
    </section>
  )
}
