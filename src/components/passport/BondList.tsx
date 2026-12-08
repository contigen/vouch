'use client'

import { useCallback, useEffect, useState } from 'react'
import { useConnection, useWallet } from '@solana/wallet-adapter-react'
import { Transaction } from '@solana/web3.js'
import { waitForNetwork } from '@/lib/claim-client'
import { errorCopy } from '@/lib/copy'
import { formatSol } from '@/lib/funds'
import { buildRefundHumanityBondInstruction } from '@/lib/program-client'
import { formatRemaining, secondsRemaining } from '@/lib/time'
import { Alert, AlertDescription, AlertTitle } from '@/components/glaze/ui/alert'
import { Button } from '@/components/glaze/ui/button'
import {
  Card,
  CardAction,
  CardContent,
  CardFooter,
  CardHeader,
  CardMeta,
  CardTitle,
} from '@/components/glaze/ui/card'
import {
  DataList,
  DataListItem,
  DataListLabel,
  DataListValue,
} from '@/components/glaze/ui/data-list'
import { Status } from '@/components/glaze/ui/status'
import { toast } from '@/components/glaze/ui/toast'

export interface BondItem {
  address: string
  drop: string
  dropTitle: string
  /** Lamports as a decimal string. */
  lamports: string
  /** Unix seconds, from the on-chain `unlock_timestamp`. */
  unlockTimestamp: number
}

export interface BondListProps {
  bonds: BondItem[]
  /** Demo mode from the on-chain Program_Config. Allows early refunds. */
  demoMode: boolean
  /** Server time in Unix seconds, used for the first render. */
  initialNowSeconds: number
}

const COPY = {
  heading: 'Refundable deposits',
  intro:
    'A deposit comes back to your wallet after its unlock time. You approve the refund once.',
  whenLocked: 'You can get this deposit back after the unlock time. Until then it stays locked.',
  whenReady: 'You can get this deposit back now. Select Get refund and approve it in your wallet.',
  none: 'You have no active deposits.',
  amount: 'Amount',
  unlocks: 'Unlocks',
  remaining: 'Time remaining',
  refund: 'Get refund',
  refunding: 'Waiting for your approval',
  confirming: 'Confirming',
  refundedTitle: 'Refund confirmed',
  refundedWord: 'Refunded',
  lockedWord: 'Locked',
  declinedTitle: 'Nothing was sent',
  failedTitle: 'The refund did not go through',
  done: 'Refund confirmed. The deposit is back in your wallet.',
  declined: 'You declined the request. Nothing was sent. Try again when you are ready.',
  failed: "The network didn't confirm the refund. Your deposit is still safe. Try again.",
  connectWallet: 'Connect your wallet to claim this refund.',
  unlockedNow: 'Ready to refund',
  demoEarly: 'Demo mode is on, so this can be refunded early.',
  badge: 'Devnet test funds',
} as const

function formatUnlock(unlockTimestamp: number): string {
  return (
    new Intl.DateTimeFormat('en-US', {
      dateStyle: 'medium',
      timeStyle: 'short',
      timeZone: 'UTC',
    }).format(new Date(unlockTimestamp * 1000)) + ' UTC'
  )
}

type RowState = 'idle' | 'signing' | 'confirming' | 'refunded'

function BondRow({
  bond,
  demoMode,
  nowSeconds,
}: {
  bond: BondItem
  demoMode: boolean
  nowSeconds: number
}) {
  const { connection } = useConnection()
  const { publicKey, sendTransaction } = useWallet()
  const [state, setState] = useState<RowState>('idle')
  const [error, setError] = useState<{ kind: 'declined' | 'failed'; text: string } | null>(null)

  const left = secondsRemaining(bond.unlockTimestamp, nowSeconds)
  const locked = left > 0 && !demoMode
  const busy = state === 'signing' || state === 'confirming'
  const disabled = locked || !publicKey

  const refund = useCallback(async () => {
    if (!publicKey) return
    setError(null)
    setState('signing')
    let txId: string
    try {
      const tx = new Transaction().add(
        buildRefundHumanityBondInstruction({ staker: publicKey, drop: bond.drop }),
      )
      txId = await sendTransaction(tx, connection)
    } catch {
      setError({ kind: 'declined', text: COPY.declined })
      setState('idle')
      return
    }
    setState('confirming')
    if (!(await waitForNetwork(connection, txId))) {
      setError({ kind: 'failed', text: COPY.failed })
      setState('idle')
      return
    }
    setState('refunded')
    toast.success(COPY.refundedTitle, { description: bond.dropTitle })
  }, [publicKey, bond.drop, bond.dropTitle, sendTransaction, connection])

  if (state === 'refunded') {
    return (
      <li>
        <Card>
          <CardHeader>
            <CardTitle className='break-words'>{bond.dropTitle}</CardTitle>
            <CardAction>
              <Status status='ok'>{COPY.refundedWord}</Status>
            </CardAction>
          </CardHeader>
          <CardContent>
            <p role='status' className='type-body-sm'>
              {COPY.done}
            </p>
          </CardContent>
        </Card>
      </li>
    )
  }

  const noteId = `bond-note-${bond.address}`
  const note = locked
    ? errorCopy('bond_locked', { t: formatRemaining(left) })
    : !publicKey
      ? COPY.connectWallet
      : ''

  return (
    <li>
      <Card>
        <CardHeader>
          <CardTitle className='break-words'>{bond.dropTitle}</CardTitle>
          <CardAction>
            {left > 0 && !demoMode ? (
              <Status status='queued'>{COPY.lockedWord}</Status>
            ) : (
              <Status status='waiting'>{COPY.unlockedNow}</Status>
            )}
          </CardAction>
        </CardHeader>
        <CardContent className='flex flex-col gap-3'>
          <DataList>
            <DataListItem>
              <DataListLabel>{COPY.amount}</DataListLabel>
              <DataListValue>{formatSol(BigInt(bond.lamports))} SOL</DataListValue>
            </DataListItem>
            <DataListItem>
              <DataListLabel>{COPY.unlocks}</DataListLabel>
              <DataListValue>
                <time dateTime={new Date(bond.unlockTimestamp * 1000).toISOString()}>
                  {formatUnlock(bond.unlockTimestamp)}
                </time>
              </DataListValue>
            </DataListItem>
            <DataListItem>
              <DataListLabel>{COPY.remaining}</DataListLabel>
              <DataListValue>{left > 0 ? formatRemaining(left) : COPY.unlockedNow}</DataListValue>
            </DataListItem>
          </DataList>
          <p data-testid='refund-timing' className='type-body-sm text-text-2'>
            {left > 0 && !demoMode ? COPY.whenLocked : COPY.whenReady}
          </p>
          {demoMode && left > 0 ? (
            <p className='type-body-sm text-text-2'>{COPY.demoEarly}</p>
          ) : null}
          {note ? (
            <Alert status='neutral' id={noteId}>
              <AlertDescription>{note}</AlertDescription>
            </Alert>
          ) : null}
          {error ? (
            <Alert status={error.kind === 'failed' ? 'fail' : 'warn'}>
              <AlertTitle>
                {error.kind === 'failed' ? COPY.failedTitle : COPY.declinedTitle}
              </AlertTitle>
              <AlertDescription>{error.text}</AlertDescription>
            </Alert>
          ) : null}
        </CardContent>
        <CardFooter>
          <CardMeta>{COPY.badge}</CardMeta>
          <Button
            size='sm'
            className='min-h-11'
            pending={busy}
            pendingLabel={state === 'signing' ? COPY.refunding : COPY.confirming}
            disabled={disabled}
            focusableWhenDisabled
            onClick={() => void refund()}
            aria-describedby={note ? noteId : undefined}
          >
            {COPY.refund}
          </Button>
        </CardFooter>
      </Card>
    </li>
  )
}

/** Active Humanity_Bonds with amount, unlock time, countdown and one-signature refund (R19.4 to R19.6). */
export function BondList({ bonds, demoMode, initialNowSeconds }: BondListProps) {
  const [now, setNow] = useState(initialNowSeconds)
  useEffect(() => {
    const tick = () => setNow(Math.floor(Date.now() / 1000))
    tick()
    const id = setInterval(tick, 15_000)
    return () => clearInterval(id)
  }, [])

  return (
    <section aria-labelledby='bonds-heading' className='flex flex-col gap-3'>
      <h2 id='bonds-heading' className='type-heading'>
        {COPY.heading}
      </h2>
      <p className='type-body-sm text-text-2'>{COPY.intro}</p>
      {bonds.length === 0 ? (
        <p className='type-body-sm text-text-2'>{COPY.none}</p>
      ) : (
        <ul className='flex flex-col gap-3'>
          {bonds.map(b => (
            <BondRow key={b.address} bond={b} demoMode={demoMode} nowSeconds={now} />
          ))}
        </ul>
      )}
    </section>
  )
}
