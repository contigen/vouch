'use client'

import { useState, type ReactNode } from 'react'
import { Attribution } from '@/components/Attribution'
import { Alert, AlertDescription, AlertTitle } from '@/components/glaze/ui/alert'
import { Button } from '@/components/glaze/ui/button'
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardMeta,
  CardTitle,
} from '@/components/glaze/ui/card'
import { Field, FieldError, FieldLabel } from '@/components/glaze/ui/field'
import { Status } from '@/components/glaze/ui/status'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/glaze/ui/table'
import { Textarea } from '@/components/glaze/ui/textarea'
import { formatSol } from '@/lib/funds'
import { decideOffer, type DropType } from '@/lib/offer'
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
  /** The selected drop's type and base price. Lets each row show what the wallet would be asked to pay. */
  offerDrop?: { type: DropType; basePriceLamports: string }
  /** Renders the Proof_Drawer for a proof id. The proof link toggles this content. */
  renderProof?: (proofId: string) => ReactNode
  /** The drop picker, shown above the address field when there are drops to pick from. */
  dropPicker?: ReactNode
}

interface SimulateFailure {
  message: string
  /** True when the route answered 429, so the card says "Too many tries". */
  rateLimited: boolean
}

/** Plain words for what a verdict would pay on this drop. Derived here, nothing is sent anywhere. */
function askedText(verdict: Verdict, drop: { type: DropType; basePriceLamports: string }): string {
  let base: bigint
  try {
    base = BigInt(drop.basePriceLamports)
  } catch {
    return 'Not available'
  }
  const offer = decideOffer(verdict, drop.type, base, false)
  const price = offer.priceLamports
  const bond = offer.bondLamports
  if (price > 0n && bond > 0n)
    return `${formatSol(price)} SOL price plus ${formatSol(bond)} SOL refundable deposit`
  if (bond > 0n) return `${formatSol(bond)} SOL refundable deposit`
  if (price > 0n) return `${formatSol(price)} SOL`
  return 'Nothing to pay'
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
): Promise<{ ok: true; data: SimulateResponse } | ({ ok: false } & SimulateFailure)> {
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
    if (!res.ok) {
      return {
        ok: false,
        rateLimited: res.status === 429,
        message: errorMessage(body, 'The test could not run. Try again soon.'),
      }
    }
    return { ok: true, data: body as SimulateResponse }
  } catch {
    return {
      ok: false,
      rateLimited: false,
      message: 'The test could not run. Check your connection and try again.',
    }
  }
}

export function BotSimulator({ dropSlug, offerDrop, renderProof, dropPicker }: BotSimulatorProps) {
  const [input, setInput] = useState('')
  const [rows, setRows] = useState<SimulatorRow[]>([])
  const [calls, setCalls] = useState<number | null>(null)
  const [busy, setBusy] = useState(false)
  const [retrying, setRetrying] = useState<string | null>(null)
  const [failure, setFailure] = useState<SimulateFailure | null>(null)
  const [open, setOpen] = useState<string | null>(null)

  const addresses = input
    .split(/[\s,]+/)
    .map((s) => s.trim())
    .filter(Boolean)
  const tooMany = addresses.length > MAX_WALLETS

  async function run() {
    if (tooMany || busy) return
    setBusy(true)
    setFailure(null)
    setOpen(null)
    const result = await simulate(addresses, dropSlug)
    if (result.ok) {
      setRows(result.data.rows)
      setCalls(result.data.callsUsed)
    } else {
      setFailure(result)
    }
    setBusy(false)
  }

  async function retry(wallet: string) {
    if (busy) return
    setBusy(true)
    setRetrying(wallet)
    setFailure(null)
    const result = await simulate([wallet], dropSlug)
    if (result.ok) {
      const next = result.data.rows[0]
      if (next) setRows((prev) => prev.map((r) => (r.wallet === wallet ? next : r)))
      setCalls((c) => (c ?? 0) + result.data.callsUsed)
    } else {
      setFailure(result)
    }
    setRetrying(null)
    setBusy(false)
  }

  const scored = rows.filter((r) => r.status === 'ok')
  const notVerified = scored.filter(
    (r) => r.status === 'ok' && r.verdict !== 'VERIFIED_HUMAN',
  ).length

  return (
    <Card aria-labelledby='bot-sim-heading'>
      <CardHeader>
        <CardTitle>
          <h2 id='bot-sim-heading' className='type-heading-sm'>
            Bot test
          </h2>
        </CardTitle>
        <CardDescription>
          Run the same checks on five new test wallets, or on up to five
          addresses you enter. These results are only a demonstration. They do
          not change any Drop or its counts, and nothing is sent to the
          blockchain, so no money moves.
        </CardDescription>
      </CardHeader>
      <CardContent className='gap-4'>
        {dropPicker}
        <Field
          name='addresses'
          invalid={tooMany ? true : undefined}
          disabled={busy}
        >
          <FieldLabel>
            Wallet addresses (optional, up to 5, separated by spaces or commas)
          </FieldLabel>
          <Textarea
            id='bot-sim-addresses'
            rows={2}
            value={input}
            onValueChange={setInput}
            autoComplete='off'
          />
          <FieldError match={tooMany}>
            Enter at most {MAX_WALLETS} addresses.
          </FieldError>
        </Field>
        {failure && (
          <Alert status='fail'>
            <AlertTitle>
              {failure.rateLimited ? 'Too many tries' : 'The test could not run'}
            </AlertTitle>
            <AlertDescription>{failure.message}</AlertDescription>
          </Alert>
        )}
        {scored.length > 0 && (
          <p className='flex flex-wrap items-baseline gap-x-2' aria-live='polite'>
            <span className='type-heading data'>
              {notVerified} of {scored.length}
            </span>
            <span className='type-body-sm text-text-2'>
              test {scored.length === 1 ? 'wallet was' : 'wallets were'} not
              verified as a real person
            </span>
          </p>
        )}
      </CardContent>
      {rows.length === 0 && !busy && (
        <CardContent className='pt-0'>
          <p className='type-body-sm text-text-2'>
            Results appear here after you run the test.
          </p>
        </CardContent>
      )}
      {rows.length > 0 && (
        <CardContent flush>
          <Table frame='none' aria-label='Bot test results'>
            <TableHeader>
              <TableRow>
                <TableHead>Wallet</TableHead>
                <TableHead>Result</TableHead>
                {offerDrop && <TableHead>Would be asked for</TableHead>}
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((row) => (
                <ResultRows
                  key={row.wallet}
                  row={row}
                  open={open}
                  setOpen={setOpen}
                  renderProof={renderProof}
                  offerDrop={offerDrop}
                  busy={busy}
                  retrying={retrying === row.wallet}
                  onRetry={() => retry(row.wallet)}
                />
              ))}
            </TableBody>
          </Table>
        </CardContent>
      )}
      <CardContent className='gap-1 pt-0 type-caption text-text-2'>
        <p>
          <Attribution />
        </p>
        <p>Results from the bot test are deleted after 24 hours.</p>
      </CardContent>
      <CardFooter>
        <CardMeta className='overflow-visible whitespace-normal'>
          {calls !== null
            ? `CoinGecko calls used in this test: ${calls}`
            : 'Test wallets are simulated'}
        </CardMeta>
        <Button
          onClick={run}
          pending={busy && retrying === null}
          disabled={tooMany || (busy && retrying !== null)}
        >
          Run the bot test
        </Button>
      </CardFooter>
    </Card>
  )
}

interface ResultRowsProps {
  row: SimulatorRow
  open: string | null
  setOpen: (id: string | null) => void
  renderProof?: (proofId: string) => ReactNode
  offerDrop?: { type: DropType; basePriceLamports: string }
  busy: boolean
  retrying: boolean
  onRetry: () => void
}

function ResultRows({
  row,
  open,
  setOpen,
  renderProof,
  offerDrop,
  busy,
  retrying,
  onRetry,
}: ResultRowsProps) {
  const proofOpen = row.status === 'ok' && open === row.proofId
  return (
    <>
      <TableRow className='align-top'>
        <TableHead scope='row' className='font-normal'>
          <span className='block type-label'>{row.label}</span>
          <span className='mono text-text-2 [overflow-wrap:anywhere]' title={row.wallet}>
            {shortWallet(row.wallet)}
          </span>
        </TableHead>
        {row.status === 'ok' ? (
          <TableCell className='whitespace-normal'>
            <div className='flex flex-col items-start gap-2'>
              <ScoreBadge verdict={row.verdict} score={row.score} hideLimitation />
              {renderProof ? (
                <Button
                  size='sm'
                  variant='secondary'
                  aria-expanded={proofOpen}
                  onClick={() => setOpen(proofOpen ? null : row.proofId)}
                >
                  {proofOpen ? 'Hide proof' : 'View proof'}
                </Button>
              ) : (
                <span className='mono'>Proof {row.proofId}</span>
              )}
            </div>
          </TableCell>
        ) : (
          <TableCell className='whitespace-normal'>
            <div className='flex flex-col items-start gap-2'>
              <Status status='fail'>Not available</Status>
              <p className='type-body-sm text-text-2'>{row.message}</p>
              <Button
                size='sm'
                variant='secondary'
                pending={retrying}
                disabled={busy && !retrying}
                onClick={onRetry}
              >
                Retry
              </Button>
            </div>
          </TableCell>
        )}
        {offerDrop && (
          <TableCell className='whitespace-normal'>
            {row.status === 'ok' ? askedText(row.verdict, offerDrop) : 'Not checked'}
          </TableCell>
        )}
      </TableRow>
      {proofOpen && renderProof && row.status === 'ok' && (
        <TableRow>
          <TableCell colSpan={offerDrop ? 3 : 2} className='whitespace-normal'>
            {renderProof(row.proofId)}
          </TableCell>
        </TableRow>
      )}
    </>
  )
}
