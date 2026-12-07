'use client'

import { useCallback, useEffect, useState } from 'react'
import { useConnection, useWallet } from '@solana/wallet-adapter-react'
import { sendCashbackInstruction } from '@/lib/cashback-client'
import {
  cashbackShare,
  claimWindowEnd,
  creatorPhase,
  fanPhase,
  formatCashback,
  withdrawReadyAt,
} from '@/lib/cashback'
import {
  buildClaimCashbackInstruction,
  buildCloseDropInstruction,
  buildWithdrawCashbackInstruction,
  fetchClaimReceipt,
  fetchDrop,
  type ClaimReceiptState,
  type DropState,
} from '@/lib/program-client'

export interface CashbackPanelProps {
  /** Creator wallet address of the drop. */
  creator: string
  slug: string
  title?: string
  /**
   * `drop` shows the live pool to everyone. `passport` stays hidden unless the signed-in
   * wallet has cashback to claim, has claimed it, or missed the window.
   */
  variant?: 'drop' | 'passport'
}

const COPY = {
  heading: 'Cashback',
  loading: 'Checking cashback',
  loadFailed: "We couldn't read the cashback just now. Reload this page to try again.",
  pool: 'Cashback pool so far',
  poolNote:
    'Wallets that look automated pay a higher price. The extra goes into this pool and is shared equally among verified humans when the drop closes.',
  connect: 'Connect your wallet to see your cashback.',
  yourShare: 'Your cashback',
  pendingFan: 'You are in line for an equal share when this drop closes.',
  claim: 'Claim cashback',
  claimed: 'Cashback claimed. It is in your wallet.',
  alreadyClaimed: 'You already claimed your cashback.',
  expired: 'The 30 days to claim your cashback have ended.',
  claimUntil: 'Claim before',
  close: 'Close this drop',
  closeNote:
    'Closing stops new claims and fixes the cashback each verified human can claim. You cannot undo this.',
  closed: 'This drop is closed.',
  closedNote: 'The cashback pool is final. Verified humans have 30 days to claim.',
  poolFinal: 'Shared among verified humans',
  humans: 'Verified humans',
  eachGets: 'Each gets',
  withdrawAt: 'You can take back what is left after',
  withdraw: 'Withdraw what is left',
  withdrawNote:
    'This sends everything still held for this drop to your wallet: unclaimed shares, rounding leftovers and the small amount kept to hold the account open.',
  withdrawn: 'You withdrew what was left. This drop has nothing more to pay out.',
  waiting: 'Waiting for your approval',
  confirming: 'Confirming',
  done: {
    close: 'Drop closed. Verified humans can now claim their cashback.',
    claim: 'Cashback claimed. It is in your wallet.',
    withdraw: 'Done. What was left is back in your wallet.',
  },
  badge: 'Devnet test funds',
} as const

const buttonClass =
  'min-h-11 min-w-11 rounded-lg px-4 py-2 text-base font-medium focus-visible:outline-2 focus-visible:outline-offset-2 disabled:opacity-60 bg-foreground text-background'

type Action = 'close' | 'claim' | 'withdraw'
type Busy = null | 'signing' | 'confirming'

function formatDate(seconds: bigint): string {
  return (
    new Intl.DateTimeFormat('en-US', {
      dateStyle: 'medium',
      timeStyle: 'short',
      timeZone: 'UTC',
    }).format(new Date(Number(seconds) * 1000)) + ' UTC'
  )
}

/**
 * Cashback for one drop (R11.7): the live pool for everyone, and for the signed-in wallet either
 * the creator's close and withdraw buttons or an eligible fan's claim button. Each action is one
 * approval in the wallet.
 */
export function CashbackPanel({ creator, slug, title, variant = 'drop' }: CashbackPanelProps) {
  const { connection } = useConnection()
  const { publicKey, signTransaction, sendTransaction } = useWallet()
  const [drop, setDrop] = useState<DropState | null>(null)
  const [receipt, setReceipt] = useState<ClaimReceiptState | null>(null)
  const [state, setState] = useState<'loading' | 'ready' | 'failed'>('loading')
  const [busy, setBusy] = useState<Busy>(null)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [now, setNow] = useState<bigint>(() => BigInt(Math.floor(Date.now() / 1000)))
  const wallet = publicKey?.toBase58() ?? null
  const isCreator = wallet !== null && wallet === creator

  const load = useCallback(async () => {
    try {
      const d = await fetchDrop(creator, slug, connection)
      const r =
        d && wallet && wallet !== creator
          ? await fetchClaimReceipt(d.address, wallet, connection)
          : null
      setDrop(d)
      setReceipt(r)
      setNow(BigInt(Math.floor(Date.now() / 1000)))
      setState('ready')
    } catch {
      setState('failed')
    }
  }, [creator, slug, connection, wallet])

  useEffect(() => {
    // The read is async; state is set after the network answers, not synchronously.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load()
  }, [load])

  const run = useCallback(
    async (action: Action) => {
      if (!publicKey || !drop) return
      setError(null)
      setNotice(null)
      setBusy('signing')
      const instruction =
        action === 'close'
          ? buildCloseDropInstruction({ creator: publicKey, drop: drop.address })
          : action === 'claim'
            ? buildClaimCashbackInstruction({ user: publicKey, drop: drop.address })
            : buildWithdrawCashbackInstruction({ creator: publicKey, drop: drop.address })
      const result = await sendCashbackInstruction(
        instruction,
        publicKey,
        { signTransaction, sendTransaction },
        connection,
      )
      if (!result.ok) {
        setError(result.message)
        setBusy(null)
        return
      }
      setBusy(null)
      setNotice(COPY.done[action])
      await load()
    },
    [publicKey, drop, signTransaction, sendTransaction, connection, load],
  )

  if (state === 'loading') {
    return variant === 'passport' ? null : (
      <p role='status' className='text-sm text-neutral-700'>
        {COPY.loading}
      </p>
    )
  }
  if (state === 'failed') {
    return variant === 'passport' ? null : (
      <p role='alert' className='text-sm'>
        {COPY.loadFailed}
      </p>
    )
  }
  if (!drop) return null

  const phaseFan = fanPhase(drop, receipt, now)
  const phaseCreator = isCreator ? creatorPhase(drop, now) : null
  const closed = drop.closedAt > 0n
  const share = cashbackShare(drop.cashbackSnapshotLamports, drop.snapshotHumans)

  // Nothing to show on the Passport unless this wallet has a stake in the cashback.
  if (variant === 'passport' && phaseFan !== 'claimable' && phaseFan !== 'claimed' && phaseFan !== 'expired') {
    return null
  }
  // A closed drop with no pool and nothing to do has nothing to say on the Drop page either.
  if (variant === 'drop' && !closed && drop.cashbackPoolLamports === 0n && !isCreator) return null

  const label = busy === 'signing' ? COPY.waiting : busy === 'confirming' ? COPY.confirming : null
  const heading = variant === 'passport' && title ? `${COPY.heading} from ${title}` : COPY.heading

  return (
    <section
      aria-labelledby={`cashback-heading-${slug}-${variant}`}
      className='flex w-full max-w-md flex-col gap-3 rounded-xl border border-neutral-300 p-4'
    >
      <h2 id={`cashback-heading-${slug}-${variant}`} className='text-xl font-semibold'>
        {heading}
      </h2>
      <p role='status' aria-live='polite' className='sr-only'>
        {label ?? ''}
      </p>

      {variant === 'drop' ? (
        <>
          {closed ? (
            <>
              <p className='text-sm font-medium'>{COPY.closed}</p>
              <dl className='space-y-1 text-sm'>
                <div className='flex gap-2'>
                  <dt className='text-neutral-700'>{COPY.poolFinal}</dt>
                  <dd>{formatCashback(drop.cashbackSnapshotLamports)} SOL</dd>
                </div>
                <div className='flex gap-2'>
                  <dt className='text-neutral-700'>{COPY.humans}</dt>
                  <dd>{drop.snapshotHumans}</dd>
                </div>
                <div className='flex gap-2'>
                  <dt className='text-neutral-700'>{COPY.eachGets}</dt>
                  <dd>{formatCashback(share)} SOL</dd>
                </div>
              </dl>
              <p className='text-sm text-neutral-700'>{COPY.closedNote}</p>
            </>
          ) : (
            <>
              <p className='text-sm'>
                <span className='text-neutral-700'>{COPY.pool}: </span>
                <strong>{formatCashback(drop.cashbackPoolLamports)} SOL</strong>
              </p>
              <p className='text-sm text-neutral-700'>{COPY.poolNote}</p>
            </>
          )}
          <p className='text-xs font-semibold'>{COPY.badge}</p>
        </>
      ) : null}

      {/* Fan view */}
      {!isCreator && phaseFan === 'pending' ? <p className='text-sm'>{COPY.pendingFan}</p> : null}
      {!isCreator && (phaseFan === 'claimable' || phaseFan === 'claimed' || phaseFan === 'expired') ? (
        <div className='flex flex-col gap-2'>
          {phaseFan === 'claimable' ? (
            <>
              <p className='text-sm'>
                <span className='text-neutral-700'>{COPY.yourShare}: </span>
                <strong>{formatCashback(share)} SOL</strong>
              </p>
              <p className='text-sm text-neutral-700'>
                {COPY.claimUntil} <time dateTime={new Date(Number(claimWindowEnd(drop.closedAt)) * 1000).toISOString()}>{formatDate(claimWindowEnd(drop.closedAt))}</time>
              </p>
              <button
                type='button'
                className={`${buttonClass} w-fit`}
                disabled={busy !== null || !publicKey}
                onClick={() => void run('claim')}
              >
                {label ?? COPY.claim}
              </button>
            </>
          ) : phaseFan === 'claimed' ? (
            <p className='text-sm'>{notice ?? COPY.alreadyClaimed}</p>
          ) : (
            <p className='text-sm'>{COPY.expired}</p>
          )}
        </div>
      ) : null}
      {variant === 'drop' && !publicKey ? <p className='text-sm text-neutral-700'>{COPY.connect}</p> : null}

      {/* Creator view */}
      {isCreator && phaseCreator === 'open' ? (
        <div className='flex flex-col gap-2'>
          <p className='text-sm text-neutral-700'>{COPY.closeNote}</p>
          <button
            type='button'
            className={`${buttonClass} w-fit`}
            disabled={busy !== null}
            onClick={() => void run('close')}
          >
            {label ?? COPY.close}
          </button>
        </div>
      ) : null}
      {isCreator && phaseCreator === 'claiming' ? (
        <p className='text-sm'>
          {COPY.withdrawAt}{' '}
          <time dateTime={new Date(Number(withdrawReadyAt(drop.closedAt, drop.snapshotHumans)) * 1000).toISOString()}>
            {formatDate(withdrawReadyAt(drop.closedAt, drop.snapshotHumans))}
          </time>
          .
        </p>
      ) : null}
      {isCreator && phaseCreator === 'withdrawable' ? (
        <div className='flex flex-col gap-2'>
          <p className='text-sm text-neutral-700'>{COPY.withdrawNote}</p>
          <button
            type='button'
            className={`${buttonClass} w-fit`}
            disabled={busy !== null}
            onClick={() => void run('withdraw')}
          >
            {label ?? COPY.withdraw}
          </button>
        </div>
      ) : null}
      {isCreator && phaseCreator === 'withdrawn' ? <p className='text-sm'>{COPY.withdrawn}</p> : null}

      {notice && !(phaseFan === 'claimed' && !isCreator) ? (
        <p role='status' className='text-sm'>
          {notice}
        </p>
      ) : null}
      {error ? (
        <p role='alert' className='text-sm'>
          {error}
        </p>
      ) : null}
    </section>
  )
}
