'use client'

import { useCallback, useEffect, useState } from 'react'
import { useConnection, useWallet } from '@solana/wallet-adapter-react'
import { Transaction } from '@solana/web3.js'
import { waitForNetwork } from '@/lib/claim-client'
import { errorCopy } from '@/lib/copy'
import { formatSol } from '@/lib/funds'
import { buildRefundHumanityBondInstruction } from '@/lib/program-client'
import { formatRemaining, secondsRemaining } from '@/lib/time'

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
  none: 'You have no active deposits.',
  amount: 'Amount',
  unlocks: 'Unlocks',
  remaining: 'Time remaining',
  refund: 'Claim Refund',
  refunding: 'Waiting for your approval',
  confirming: 'Confirming',
  done: 'Refund confirmed. The deposit is back in your wallet.',
  declined: 'You declined the request. Nothing was sent. Try again when you are ready.',
  failed: "The network didn't confirm the refund. Your deposit is still safe. Try again.",
  connectWallet: 'Connect your wallet to claim this refund.',
  unlockedNow: 'Ready to refund',
  demoEarly: 'Demo mode is on, so this can be refunded early.',
  badge: 'Devnet test funds',
} as const

const buttonClass =
  'min-h-11 min-w-11 rounded-lg px-4 py-2 text-base font-medium focus-visible:outline-2 focus-visible:outline-offset-2 disabled:opacity-60 bg-foreground text-background'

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
  const [error, setError] = useState<string | null>(null)

  const left = secondsRemaining(bond.unlockTimestamp, nowSeconds)
  const locked = left > 0 && !demoMode
  const busy = state === 'signing' || state === 'confirming'
  const disabled = locked || busy || !publicKey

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
      setError(COPY.declined)
      setState('idle')
      return
    }
    setState('confirming')
    if (!(await waitForNetwork(connection, txId))) {
      setError(COPY.failed)
      setState('idle')
      return
    }
    setState('refunded')
  }, [publicKey, bond.drop, sendTransaction, connection])

  if (state === 'refunded') {
    return (
      <li className='rounded-xl border border-neutral-300 p-4'>
        <p className='font-medium break-words'>{bond.dropTitle}</p>
        <p role='status' className='mt-2 text-sm'>
          {COPY.done}
        </p>
      </li>
    )
  }

  return (
    <li className='rounded-xl border border-neutral-300 p-4'>
      <p className='font-medium break-words'>{bond.dropTitle}</p>
      <dl className='mt-2 space-y-1 text-sm'>
        <div className='flex gap-2'>
          <dt className='text-neutral-700'>{COPY.amount}</dt>
          <dd>{formatSol(BigInt(bond.lamports))} SOL</dd>
        </div>
        <div className='flex gap-2'>
          <dt className='text-neutral-700'>{COPY.unlocks}</dt>
          <dd>
            <time dateTime={new Date(bond.unlockTimestamp * 1000).toISOString()}>
              {formatUnlock(bond.unlockTimestamp)}
            </time>
          </dd>
        </div>
        <div className='flex gap-2'>
          <dt className='text-neutral-700'>{COPY.remaining}</dt>
          <dd>{left > 0 ? formatRemaining(left) : COPY.unlockedNow}</dd>
        </div>
      </dl>
      {demoMode && left > 0 ? <p className='mt-2 text-sm'>{COPY.demoEarly}</p> : null}
      <p className='mt-2 text-xs font-semibold'>{COPY.badge}</p>
      <button
        type='button'
        className={`${buttonClass} mt-3`}
        disabled={disabled}
        onClick={() => void refund()}
        aria-describedby={`bond-note-${bond.address}`}
      >
        {state === 'signing' ? COPY.refunding : state === 'confirming' ? COPY.confirming : COPY.refund}
      </button>
      <p id={`bond-note-${bond.address}`} className='mt-2 text-sm text-neutral-700'>
        {locked
          ? errorCopy('bond_locked', { t: formatRemaining(left) })
          : !publicKey
            ? COPY.connectWallet
            : ''}
      </p>
      {error ? (
        <p role='alert' className='mt-2 text-sm'>
          {error}
        </p>
      ) : null}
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
      <h2 id='bonds-heading' className='text-xl font-semibold'>
        {COPY.heading}
      </h2>
      {bonds.length === 0 ? (
        <p className='text-sm text-neutral-700'>{COPY.none}</p>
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
