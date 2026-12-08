'use client'

import { useCallback, useEffect, useId, useState } from 'react'
import { useConnection, useWallet } from '@solana/wallet-adapter-react'
import { Alert, AlertDescription } from '@/components/glaze/ui/alert'
import { Badge } from '@/components/glaze/ui/badge'
import { Button } from '@/components/glaze/ui/button'
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from '@/components/glaze/ui/card'
import {
  DataList,
  DataListItem,
  DataListLabel,
  DataListValue,
} from '@/components/glaze/ui/data-list'
import { sendCashbackInstruction } from '@/lib/cashback-client'
import { notify } from '@/lib/notify'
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
  /** Anchor id, so other parts of the page can link to this card. */
  id?: string
}

const COPY = {
  heading: 'Cashback',
  loading: 'Checking cashback',
  loadFailed:
    "We couldn't read the cashback just now. Reload this page to try again.",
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
  closedNote:
    'The cashback pool is final. Verified humans have 30 days to claim.',
  poolFinal: 'Shared among verified humans',
  humans: 'Verified humans',
  eachGets: 'Each gets',
  withdrawAt: 'You can take back what is left after',
  withdraw: 'Withdraw what is left',
  withdrawNote:
    'This sends everything still held for this drop to your wallet: unclaimed shares, rounding leftovers and the small amount kept to hold the account open.',
  withdrawn:
    'You withdrew what was left. This drop has nothing more to pay out.',
  waiting: 'Waiting for your approval',
  confirming: 'Confirming',
  done: {
    close: 'Drop closed. Verified humans can now claim their cashback.',
    claim: 'Cashback claimed. It is in your wallet.',
    withdraw: 'Done. What was left is back in your wallet.',
  },
  badge: 'Devnet test funds',
} as const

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
export function CashbackPanel({
  creator,
  slug,
  title,
  variant = 'drop',
  id,
}: CashbackPanelProps) {
  const { connection } = useConnection()
  const { publicKey, signTransaction, sendTransaction } = useWallet()
  const [drop, setDrop] = useState<DropState | null>(null)
  const [receipt, setReceipt] = useState<ClaimReceiptState | null>(null)
  const [state, setState] = useState<'loading' | 'ready' | 'failed'>('loading')
  const [busy, setBusy] = useState<Busy>(null)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [now, setNow] = useState<bigint>(() =>
    BigInt(Math.floor(Date.now() / 1000)),
  )
  const titleId = useId()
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
          ? buildCloseDropInstruction({
              creator: publicKey,
              drop: drop.address,
            })
          : action === 'claim'
            ? buildClaimCashbackInstruction({
                user: publicKey,
                drop: drop.address,
              })
            : buildWithdrawCashbackInstruction({
                creator: publicKey,
                drop: drop.address,
              })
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
      notify.success(COPY.done[action])
      await load()
    },
    [publicKey, drop, signTransaction, sendTransaction, connection, load],
  )

  if (state === 'loading') {
    return variant === 'passport' ? null : (
      <p role='status' className='type-body-sm text-text-2'>
        {COPY.loading}
      </p>
    )
  }
  if (state === 'failed') {
    return variant === 'passport' ? null : (
      <Alert status='warn'>
        <AlertDescription>{COPY.loadFailed}</AlertDescription>
      </Alert>
    )
  }
  if (!drop) return null

  const phaseFan = fanPhase(drop, receipt, now)
  const phaseCreator = isCreator ? creatorPhase(drop, now) : null
  const closed = drop.closedAt > 0n
  const share = cashbackShare(
    drop.cashbackSnapshotLamports,
    drop.snapshotHumans,
  )

  // Nothing to show on the Passport unless this wallet has a stake in the cashback.
  if (
    variant === 'passport' &&
    phaseFan !== 'claimable' &&
    phaseFan !== 'claimed' &&
    phaseFan !== 'expired'
  ) {
    return null
  }
  // A closed drop with no pool and nothing to do has nothing to say on the Drop page either.
  if (
    variant === 'drop' &&
    !closed &&
    drop.cashbackPoolLamports === 0n &&
    !isCreator
  )
    return null

  const label =
    busy === 'signing'
      ? COPY.waiting
      : busy === 'confirming'
        ? COPY.confirming
        : null
  const heading =
    variant === 'passport' && title
      ? `${COPY.heading} from ${title}`
      : COPY.heading
  const fanClaimable = !isCreator && phaseFan === 'claimable'
  const creatorCloses = isCreator && phaseCreator === 'open'
  const creatorWithdraws = isCreator && phaseCreator === 'withdrawable'
  const description =
    variant === 'drop' ? (closed ? COPY.closedNote : COPY.poolNote) : null

  // One action at most: the footer leads with it, and every message sits above in the body.
  const footer =
    fanClaimable || creatorCloses || creatorWithdraws ? (
      <CardFooter>
        <Button
          size='default'
          variant={creatorCloses ? 'destructive' : 'primary'}
          pending={busy !== null}
          pendingLabel={label}
          disabled={fanClaimable ? !publicKey : false}
          onClick={() =>
            void run(
              fanClaimable ? 'claim' : creatorCloses ? 'close' : 'withdraw',
            )
          }
        >
          {fanClaimable
            ? COPY.claim
            : creatorCloses
              ? COPY.close
              : COPY.withdraw}
        </Button>
      </CardFooter>
    ) : null

  return (
    <Card
      id={id}
      role='group'
      aria-labelledby={titleId}
      className={`${variant === 'drop' ? 'w-full' : 'w-full max-w-md'}${id ? ' scroll-mt-6' : ''}`}
    >
      <CardHeader>
        <CardTitle id={titleId}>{heading}</CardTitle>
        {description ? <CardDescription>{description}</CardDescription> : null}
      </CardHeader>
      <CardContent>
        {variant === 'drop' ? (
          <div>
            <Badge>{COPY.badge}</Badge>
          </div>
        ) : null}
        <p role='status' aria-live='polite' className='sr-only'>
          {label ?? ''}
        </p>

        {variant === 'drop' ? (
          closed ? (
            <>
              <p className='type-label'>{COPY.closed}</p>
              <DataList>
                <DataListItem>
                  <DataListLabel>{COPY.poolFinal}</DataListLabel>
                  <DataListValue>
                    {formatCashback(drop.cashbackSnapshotLamports)} SOL
                  </DataListValue>
                </DataListItem>
                <DataListItem>
                  <DataListLabel>{COPY.humans}</DataListLabel>
                  <DataListValue>{drop.snapshotHumans}</DataListValue>
                </DataListItem>
                <DataListItem>
                  <DataListLabel>{COPY.eachGets}</DataListLabel>
                  <DataListValue>{formatCashback(share)} SOL</DataListValue>
                </DataListItem>
              </DataList>
            </>
          ) : (
            <DataList>
              <DataListItem>
                <DataListLabel>{COPY.pool}</DataListLabel>
                <DataListValue>
                  {formatCashback(drop.cashbackPoolLamports)} SOL
                </DataListValue>
              </DataListItem>
            </DataList>
          )
        ) : null}

        {/* Fan view */}
        {!isCreator && phaseFan === 'pending' ? <p>{COPY.pendingFan}</p> : null}
        {fanClaimable ? (
          <DataList>
            <DataListItem>
              <DataListLabel>{COPY.yourShare}</DataListLabel>
              <DataListValue>{formatCashback(share)} SOL</DataListValue>
            </DataListItem>
            <DataListItem>
              <DataListLabel>{COPY.claimUntil}</DataListLabel>
              <DataListValue>
                <time
                  dateTime={new Date(
                    Number(claimWindowEnd(drop.closedAt)) * 1000,
                  ).toISOString()}
                >
                  {formatDate(claimWindowEnd(drop.closedAt))}
                </time>
              </DataListValue>
            </DataListItem>
          </DataList>
        ) : null}
        {!isCreator && phaseFan === 'claimed' ? (
          <p>{notice ?? COPY.alreadyClaimed}</p>
        ) : null}
        {!isCreator && phaseFan === 'expired' ? <p>{COPY.expired}</p> : null}
        {variant === 'drop' && !publicKey ? (
          <p className='text-text-2'>{COPY.connect}</p>
        ) : null}

        {/* Creator view */}
        {creatorCloses ? <p className='text-text-2'>{COPY.closeNote}</p> : null}
        {isCreator && phaseCreator === 'claiming' ? (
          <p>
            {COPY.withdrawAt}{' '}
            <time
              dateTime={new Date(
                Number(withdrawReadyAt(drop.closedAt, drop.snapshotHumans)) *
                  1000,
              ).toISOString()}
            >
              {formatDate(withdrawReadyAt(drop.closedAt, drop.snapshotHumans))}
            </time>
            .
          </p>
        ) : null}
        {creatorWithdraws ? (
          <p className='text-text-2'>{COPY.withdrawNote}</p>
        ) : null}
        {isCreator && phaseCreator === 'withdrawn' ? (
          <p>{COPY.withdrawn}</p>
        ) : null}

        {notice && !(phaseFan === 'claimed' && !isCreator) ? (
          <Alert status='ok'>
            <AlertDescription>{notice}</AlertDescription>
          </Alert>
        ) : null}
        {error ? (
          <Alert status='fail'>
            <AlertDescription>{error}</AlertDescription>
          </Alert>
        ) : null}
      </CardContent>
      {footer}
    </Card>
  )
}
