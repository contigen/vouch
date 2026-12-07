'use client'

import { useCallback, useState, type ReactNode } from 'react'
import { useConnection, useWallet } from '@solana/wallet-adapter-react'
import { WalletButton } from '@/components/WalletButton'
import { VouchPassCard } from '@/components/VouchPassCard'
import {
  confirmClaim,
  ClaimSendError,
  decodeTransaction,
  prepareClaim,
  runVerification,
  sendClaimTransaction,
  sessionWallet,
  signInWithWallet,
  waitForNetwork,
  type ConfirmedClaim,
  type PreparedClaim,
} from '@/lib/claim-client'
import { errorCopy } from '@/lib/copy'
import { formatSol } from '@/lib/funds'
import { sendFailureCopy } from '@/lib/wallet-errors'
import { QUOTE_TOKENS } from '@/lib/quote-tokens'
import { TokenQuotes } from '@/components/TokenQuotes'
import type { Verdict } from '@/lib/policy'
import type { ProofSummary } from '@/lib/verify'
import { ConsentDialog } from './ConsentDialog'
import { NetworkLabel, ScoreBadge } from './ScoreBadge'
import { ProofDrawer } from './ProofDrawer'

export type ClaimDropType = 'WAITLIST' | 'EVENT_PASS'

export interface ClaimPanelProps {
  slug: string
  title: string
  /** Creator wallet address, shown on the pass. */
  creator: string
  dropType: ClaimDropType
  /** Face value in base units, passed by the page. The server decides the real offer. */
  basePriceLamports?: string | number | bigint
  /** True when the drop is sold out or closed. The claim button is replaced by a notice. */
  soldOut?: boolean
  /** Creator setting. When true, a priced offer also lists the price in other tokens. Off by default. */
  tokenQuotingEnabled?: boolean
  /** Shown after a Waitlist claim, for example the unlocked secret. */
  waitlistSlot?: ReactNode
}

type Phase =
  | 'idle'
  | 'consent'
  | 'connect'
  | 'sign_in'
  | 'verifying'
  | 'offer'
  | 'opening'
  | 'signing'
  | 'confirming'
  | 'done'
  | 'unavailable'
  | 'error'

const COPY = {
  start: 'Verify & Claim',
  cancel: 'Cancel',
  connectHeading: 'Choose a wallet',
  connectBody: 'Connect the wallet you want to claim with, then continue.',
  connectContinue: 'Continue',
  signInStep:
    'Sign in with a free message. It costs nothing and cannot move your money.',
  verifyingHeading: 'Checking your wallet',
  steps: {
    signIn: 'Waiting for your approval to sign in',
    reading: "Reading this wallet's public history",
    scoring: 'Scoring',
    preparing: 'Preparing your claim',
    opening: 'Opening your wallet…',
    approve: 'Waiting for your approval',
    confirming: 'Confirming',
  },
  offerHeading: 'Your claim',
  approve: 'Approve and claim',
  unavailableHeading: 'No result was produced',
  unavailableWhy: 'Reason:',
  tryAgain: 'Try again',
  referralHeading: "That referral code didn't work",
  fundsHeading: 'Not enough test funds',
  doneHeading: "You're in",
  doneWaitlist: 'Your claim is confirmed on the network.',
  paid: 'You paid',
  free: 'This claim was free.',
  noSigning:
    "This wallet can't sign messages, so it can't be used to sign in yet.",
  txFailed:
    "The network didn't confirm your claim, so you were not charged. Try again.",
  requestId: 'Request id',
} as const

const STEP_ORDER = ['reading', 'scoring', 'preparing'] as const

interface Failure {
  message: string
  requestId?: string
  heading?: string
}

/** Reads a referral code from the drop link (?ref=). The server decides whether it can be used. */
function readReferral(): string | undefined {
  const ref = new URLSearchParams(window.location.search).get('ref')?.trim()
  return ref ? ref.slice(0, 64) : undefined
}

const buttonClass =
  'min-h-11 min-w-11 rounded-lg px-4 py-2 text-base font-medium focus-visible:outline-2 focus-visible:outline-offset-2 disabled:opacity-60'
const primaryButton = `${buttonClass} bg-foreground text-background`
const secondaryButton = `${buttonClass} border border-current`

export function ClaimPanel({
  slug: dropSlug,
  title,
  creator,
  dropType,
  soldOut,
  tokenQuotingEnabled = false,
  waitlistSlot,
}: ClaimPanelProps) {
  const { connection } = useConnection()
  const { publicKey, signMessage, signTransaction, sendTransaction } =
    useWallet()
  const [phase, setPhase] = useState<Phase>('idle')
  const [step, setStep] = useState<(typeof STEP_ORDER)[number]>('reading')
  const [announce, setAnnounce] = useState('')
  const [failure, setFailure] = useState<Failure | null>(null)
  const [verdict, setVerdict] = useState<Verdict | null>(null)
  const [proof, setProof] = useState<ProofSummary | null>(null)
  const [reused, setReused] = useState(false)
  const [prepared, setPrepared] = useState<PreparedClaim | null>(null)
  const [claim, setClaim] = useState<ConfirmedClaim | null>(null)
  const [origin, setOrigin] = useState('')

  const fail = useCallback((f: Failure, next: Phase = 'error') => {
    setFailure(f)
    setPhase(next)
    setAnnounce(f.message)
  }, [])

  const goVerify = useCallback(async () => {
    if (!publicKey) {
      setPhase('connect')
      return
    }
    const address = publicKey.toBase58()
    setFailure(null)

    // Sign in once per wallet.
    if ((await sessionWallet()) !== address) {
      if (!signMessage) {
        fail({ message: COPY.noSigning })
        return
      }
      setPhase('sign_in')
      setAnnounce(COPY.steps.signIn)
      const problem = await signInWithWallet(address, signMessage)
      if (problem) {
        fail({ message: problem })
        return
      }
    }

    setPhase('verifying')
    setStep('reading')
    setAnnounce(COPY.steps.reading)
    const result = await runVerification(address, dropSlug)
    if (!result.ok) {
      const unavailable =
        result.code === 'verification_unavailable' || result.code === 'busy'
      fail(
        { message: result.message, requestId: result.requestId },
        unavailable ? 'unavailable' : 'error',
      )
      return
    }
    setVerdict(result.verdict)
    setProof(result.proof ?? null)
    setReused(result.reused)
    setStep('scoring')
    setAnnounce(COPY.steps.scoring)

    setStep('preparing')
    setAnnounce(COPY.steps.preparing)
    const offer = await prepareClaim(dropSlug, readReferral())
    if (!offer.ok) {
      if (offer.code === 'insufficient_funds') {
        fail({
          heading: COPY.fundsHeading,
          message: offer.message,
          requestId: offer.requestId,
        })
      } else if (offer.code === 'invalid_referral') {
        fail({
          heading: COPY.referralHeading,
          message: offer.message,
          requestId: offer.requestId,
        })
      } else if (offer.code === 'unavailable') {
        fail(
          { message: offer.message, requestId: offer.requestId },
          'unavailable',
        )
      } else {
        fail({ message: offer.message, requestId: offer.requestId })
      }
      return
    }
    setPrepared(offer.prepared)
    setPhase('offer')
    setAnnounce('Your result is ready')
  }, [publicKey, signMessage, dropSlug, fail])

  const approve = useCallback(async () => {
    if (!prepared || !publicKey) return
    setFailure(null)

    // No client RPC call runs before the prompt. The server already checked funds when it
    // built this transaction (R9.8), and the transaction carries its own fee payer and
    // blockhash, so the wallet adapter has nothing to fetch before it opens the wallet.
    setPhase('opening')
    setAnnounce(COPY.steps.opening)
    // The transaction from the offer screen carries a blockhash (about a minute) and an
    // attestation (2 minutes) that expire while the person reads. Build a fresh one now.
    const fresh = await prepareClaim(dropSlug, readReferral())
    if (!fresh.ok) {
      fail(
        { message: fresh.message, requestId: fresh.requestId },
        fresh.code === 'unavailable' ? 'unavailable' : 'error',
      )
      return
    }
    if (
      fresh.prepared.offer.requiredLamports !== prepared.offer.requiredLamports
    ) {
      setPrepared(fresh.prepared)
      setPhase('offer')
      setAnnounce('Your offer changed. Review it and approve again.')
      return
    }
    // The adapter gives no "request delivered" signal, so switch the copy shortly after the call.
    const promptTimer = setTimeout(() => {
      setPhase(p => (p === 'opening' ? 'signing' : p))
      setAnnounce(COPY.steps.approve)
    }, 1200)
    let txId: string
    try {
      txId = await sendClaimTransaction(
        decodeTransaction(fresh.prepared.transactionBase64),
        { signTransaction, sendTransaction },
        connection,
      )
    } catch (err) {
      fail({
        message:
          err instanceof ClaimSendError ? err.message : sendFailureCopy(err),
      })
      return
    } finally {
      clearTimeout(promptTimer)
    }

    setPhase('confirming')
    setAnnounce(COPY.steps.confirming)
    if (!(await waitForNetwork(connection, txId))) {
      fail({ message: COPY.txFailed })
      return
    }
    const confirmed = await confirmClaim(dropSlug, txId)
    if (!confirmed.ok) {
      fail({ message: confirmed.message, requestId: confirmed.requestId })
      return
    }
    setClaim(confirmed.claim)
    setOrigin(window.location.origin)
    setPhase('done')
    setAnnounce(COPY.doneHeading)
  }, [
    prepared,
    publicKey,
    connection,
    signTransaction,
    sendTransaction,
    dropSlug,
    fail,
  ])

  const reset = () => {
    setFailure(null)
    setPhase('idle')
    setAnnounce('')
  }

  const hasProof = proof?.auditTrail?.pillars != null
  const required = prepared ? BigInt(prepared.offer.requiredLamports) : 0n
  // Quote only a priced offer (a ticket price above zero), never a free claim or a deposit alone.
  const ticket = prepared ? BigInt(prepared.offer.priceLamports) : 0n

  return (
    <section
      aria-labelledby='claim-heading'
      className='flex w-full max-w-md flex-col gap-4'
    >
      <h2 id='claim-heading' className='sr-only'>
        Claim {title}
      </h2>

      <p aria-live='polite' role='status' className='sr-only'>
        {announce}
      </p>

      {phase === 'idle' && soldOut && <p>{errorCopy('sold_out')}</p>}

      {phase === 'idle' && !soldOut && (
        <button
          type='button'
          className={primaryButton}
          onClick={() => setPhase('consent')}
        >
          {COPY.start}
        </button>
      )}

      <ConsentDialog
        open={phase === 'consent'}
        onAccept={() => void goVerify()}
        onDecline={reset}
      />

      {phase === 'connect' && (
        <div className='flex flex-col gap-3'>
          <h3 className='text-lg font-semibold'>{COPY.connectHeading}</h3>
          <p>{COPY.connectBody}</p>
          <WalletButton />
          <div className='flex flex-wrap gap-3'>
            <button
              type='button'
              className={primaryButton}
              disabled={!publicKey}
              onClick={() => void goVerify()}
            >
              {COPY.connectContinue}
            </button>
            <button type='button' className={secondaryButton} onClick={reset}>
              {COPY.cancel}
            </button>
          </div>
        </div>
      )}

      {phase === 'sign_in' && (
        <p className='flex items-center gap-2'>
          <span
            aria-hidden
            className='h-3 w-3 rounded-full bg-current motion-safe:animate-pulse'
          />
          {COPY.signInStep}
        </p>
      )}

      {phase === 'verifying' && (
        <div className='flex flex-col gap-3'>
          <h3 className='text-lg font-semibold'>{COPY.verifyingHeading}</h3>
          <ol className='flex flex-col gap-1'>
            {STEP_ORDER.map((s, i) => {
              const current = STEP_ORDER.indexOf(step)
              const state =
                i < current ? 'Done' : i === current ? 'In progress' : 'Waiting'
              return (
                <li key={s} aria-current={i === current ? 'step' : undefined}>
                  <span className='font-medium'>{COPY.steps[s]}</span>
                  <span className='ml-2 text-sm'>{state}</span>
                </li>
              )
            })}
          </ol>
        </div>
      )}

      {phase === 'offer' && verdict && prepared && (
        <div className='flex flex-col gap-3'>
          <h3 className='text-lg font-semibold'>{COPY.offerHeading}</h3>
          <ScoreBadge verdict={verdict} score={proof?.score} />
          <NetworkLabel kind='history' />
          {proof && hasProof && <ProofDrawer proof={proof} reused={reused} />}
          <p>{prepared.message}</p>
          {required > 0n && (
            <p className='flex flex-wrap items-center gap-2'>
              <span className='font-semibold'>
                {formatSol(required)} SOL of test funds
              </span>
              <NetworkLabel kind='testFunds' />
            </p>
          )}
          {tokenQuotingEnabled && ticket > 0n && (
            <TokenQuotes
              ticketLamports={ticket.toString()}
              tokens={QUOTE_TOKENS}
            />
          )}
          <div className='flex flex-wrap gap-3'>
            <button
              type='button'
              className={primaryButton}
              onClick={() => void approve()}
            >
              {COPY.approve}
            </button>
            <button type='button' className={secondaryButton} onClick={reset}>
              {COPY.cancel}
            </button>
          </div>
        </div>
      )}

      {(phase === 'opening' || phase === 'signing') && (
        <p className='flex items-center gap-2'>
          <span
            aria-hidden
            className='h-3 w-3 rounded-full bg-current motion-safe:animate-pulse'
          />
          {phase === 'opening' ? COPY.steps.opening : COPY.steps.approve}
        </p>
      )}

      {phase === 'confirming' && (
        <p className='flex items-center gap-2'>
          <span
            aria-hidden
            className='h-3 w-3 rounded-full bg-current motion-safe:animate-pulse'
          />
          {COPY.steps.confirming}
        </p>
      )}

      {phase === 'done' && claim && (
        <div className='flex flex-col gap-4'>
          <h3 className='text-lg font-semibold'>{COPY.doneHeading}</h3>
          <p className='flex flex-wrap items-center gap-2'>
            {BigInt(claim.paidLamports) > 0n ? (
              <>
                <span>
                  {COPY.paid} {formatSol(BigInt(claim.paidLamports))} SOL of
                  test funds.
                </span>
                <NetworkLabel kind='testFunds' />
              </>
            ) : (
              <span>{COPY.free}</span>
            )}
          </p>
          {proof && hasProof && (
            <ProofDrawer
              proof={proof}
              reused={reused}
              txSignature={claim.txId}
            />
          )}
          {dropType === 'EVENT_PASS' ? (
            <VouchPassCard
              title={title}
              creator={creator}
              verdict={claim.verdict}
              claimedAtMs={Date.parse(claim.claimedAt)}
              receiptAddress={claim.receiptAddress}
              dropSlug={dropSlug}
              origin={origin}
            />
          ) : (
            <>
              <p>{COPY.doneWaitlist}</p>
              {waitlistSlot}
            </>
          )}
        </div>
      )}

      {phase === 'unavailable' && failure && (
        <div role='alert' className='flex flex-col gap-3'>
          <h3 className='text-lg font-semibold'>{COPY.unavailableHeading}</h3>
          <p>{failure.message}</p>
          <button
            type='button'
            className={primaryButton}
            onClick={() => void goVerify()}
          >
            {COPY.tryAgain}
          </button>
          {failure.requestId && (
            <p className='text-xs'>
              {COPY.requestId}: {failure.requestId}
            </p>
          )}
        </div>
      )}

      {phase === 'error' && failure && (
        <div role='alert' className='flex flex-col gap-3'>
          {failure.heading && (
            <h3 className='text-lg font-semibold'>{failure.heading}</h3>
          )}
          <p>{failure.message}</p>
          <button type='button' className={primaryButton} onClick={reset}>
            {COPY.tryAgain}
          </button>
          {failure.requestId && (
            <p className='text-xs'>
              {COPY.requestId}: {failure.requestId}
            </p>
          )}
        </div>
      )}
    </section>
  )
}
