'use client'

import Link from 'next/link'
import { useCallback, useState, useSyncExternalStore, type ReactNode } from 'react'
import { useConnection, useWallet } from '@solana/wallet-adapter-react'
import { Alert, AlertDescription, AlertTitle } from '@/components/glaze/ui/alert'
import { Button } from '@/components/glaze/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/glaze/ui/card'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/glaze/ui/collapsible'
import { CopyButton } from '@/components/glaze/ui/copy-button'
import { Field, FieldDescription, FieldError, FieldLabel } from '@/components/glaze/ui/field'
import { Input } from '@/components/glaze/ui/input'
import { DataList, DataListItem, DataListLabel, DataListValue } from '@/components/glaze/ui/data-list'
import { Status } from '@/components/glaze/ui/status'
import { Step, StepDescription, StepIndicator, StepSeparator, StepText, StepTitle, StepTrigger, Steps } from '@/components/glaze/ui/steps'
import { WalletButton } from '@/components/WalletButton'
import { WalletPicker } from '@/components/shell/WalletPicker'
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
import { LABEL_COPY } from '@/lib/copy'
import { formatSol } from '@/lib/funds'
import { POLICY } from '@/lib/policy'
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
  /** True when the drop is sold out or closed. The page shows the notice, so the panel renders nothing. */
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
  start: 'Verify and claim',
  cancel: 'Cancel',
  idleTitle: 'Claim your spot',
  idleBody:
    'Takes about 20 seconds. You sign in with a free message and approve a payment only if one applies.',
  creatorTitle: 'You created this drop',
  creatorBody:
    "Creators can't claim their own drop. Share your drop or Blink link, or switch to another wallet to test claiming.",
  creatorManage: 'Manage drop',
  creatorSwitch: 'Switch wallet',
  referralFound: 'Referral code found',
  referralFoundBody:
    'We will apply it to your claim if it can be used for this drop.',
  referralTrigger: 'Have a referral code?',
  referralLabel: 'Referral code',
  referralHint: 'A valid code can replace the deposit. We check it when you apply it.',
  referralApply: 'Apply code',
  referralRemove: 'Remove code',
  referralApplied: 'Code applied',
  referralAppliedAnnounce: 'Referral code applied. Your offer was updated.',
  referralRemovedAnnounce: 'Referral code removed. Your offer was updated.',
  referralEmpty: 'Enter a code first.',
  refund: 'Refund',
  outcomesTrigger: 'What could happen',
  outcomes: [
    ['Verified human', 'Your wallet history looks like a real person. You pay the listed price, if there is one.'],
    ['New wallet', 'There is little history to read. You put down a refundable deposit, or use a referral code.'],
    ['Looks automated', 'You can still claim, but the price is higher.'],
  ],
  connectHeading: 'Choose a wallet',
  connectBody: 'Connect the wallet you want to claim with, then continue.',
  connectContinue: 'Continue',
  signInHeading: 'Sign in with your wallet',
  signInStep:
    'Sign in with a free message. It costs nothing and cannot move your money.',
  signInHint: 'Your wallet will ask you to approve a short message.',
  verifyingHeading: 'Checking your wallet',
  verifyingBody:
    'We only read public history. Nothing is sent or spent in this step.',
  flowLabel: 'Checking your wallet',
  steps: {
    signIn: 'Waiting for your approval to sign in',
    reading: "Reading this wallet's public history",
    scoring: 'Scoring',
    preparing: 'Preparing your claim',
    opening: 'Opening your wallet…',
    approve: 'Waiting for your approval',
    confirming: 'Confirming',
  },
  stepDetail: {
    reading: 'Public data only',
    scoring: 'Calculated by Vouch',
    preparing: 'Working out your offer',
  },
  waitHint: {
    opening: 'Nothing is charged until you approve in your wallet.',
    signing: 'Check your wallet. You can decline there and nothing is charged.',
    confirming:
      'Your approval was sent. Keep this page open while the network confirms.',
  },
  offerHeading: 'Your claim',
  approve: 'Approve and claim',
  youPay: 'You pay',
  ticketPrice: 'Ticket price',
  deposit: 'Deposit',
  total: 'Total',
  nothing: 'Nothing, this claim is free',
  unavailableHeading: 'No result was produced',
  tryAgain: 'Try again',
  back: 'Back',
  chooseAnother: 'Choose another wallet',
  continueWithoutCode: 'Continue without code',
  errorHeading: "Your claim didn't finish",
  noSigningHeading: 'Try a different wallet',
  alreadyClaimedHeading: 'You already claimed this drop',
  referralHeading: "That referral code didn't work",
  fundsHeading: 'Not enough test funds',
  doneHeading: "You're in",
  doneWaitlist: 'Your claim is confirmed on the network.',
  paid: 'You paid',
  free: 'This claim was free.',
  viewPassport: 'View your passport',
  noSigning:
    "This wallet can't sign messages, so it can't be used to sign in yet.",
  txFailed:
    "The network didn't confirm your claim, so you were not charged. Try again.",
  requestId: 'Request id',
} as const

const STEP_ORDER = ['reading', 'scoring', 'preparing'] as const

type FailureAction = 'retry' | 'pick_wallet' | 'back' | 'clear_referral' | 'passport'

interface Failure {
  message: string
  requestId?: string
  heading?: string
  action?: FailureAction
}

/** Reads a referral code from the drop link (?ref=). The server decides whether it can be used. */
function readReferral(): string | undefined {
  const ref = new URLSearchParams(window.location.search).get('ref')?.trim()
  return ref ? ref.slice(0, 64) : undefined
}

const subscribeNone = () => () => {}

/** Keeps every action at least 44px tall on touch screens. */
const TARGET = 'min-h-11'

/** The row that holds a group's actions: one primary, flat secondaries beside it. */
function Actions({ children }: { children: ReactNode }) {
  return <div className='flex flex-wrap items-center gap-2'>{children}</div>
}

/** A request id the person can copy and quote to support. */
function RequestId({ id }: { id: string }) {
  return (
    <p className='flex flex-wrap items-center gap-1 type-body-sm text-text-2'>
      <span>{COPY.requestId}</span>
      <span className='mono text-text-1'>{id}</span>
      <CopyButton value={id} label='request id' />
    </p>
  )
}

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
  const referral = useSyncExternalStore(
    subscribeNone,
    readReferral,
    () => undefined,
  )
  // undefined = use the code from the link. A string, even empty, is the person's own choice.
  const [chosenReferral, setChosenReferral] = useState<string | undefined>()
  const [codeInput, setCodeInput] = useState<string | null>(null)
  const [codeError, setCodeError] = useState('')
  const [applying, setApplying] = useState(false)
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
  const [pickerOpen, setPickerOpen] = useState(false)

  const code =
    chosenReferral === undefined ? referral : chosenReferral || undefined

  const fail = useCallback((f: Failure, next: Phase = 'error') => {
    setFailure(f)
    setPhase(next)
    setAnnounce(f.message)
  }, [])

  const goVerify = useCallback(async (referralOverride?: string | null) => {
    if (!publicKey) {
      setPhase('connect')
      return
    }
    const effectiveCode =
      referralOverride === undefined ? code : referralOverride || undefined
    const address = publicKey.toBase58()
    if (address === creator) {
      setPhase('idle')
      return
    }
    setFailure(null)

    // Sign in once per wallet.
    if ((await sessionWallet()) !== address) {
      if (!signMessage) {
        fail({
          heading: COPY.noSigningHeading,
          message: COPY.noSigning,
          action: 'pick_wallet',
        })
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
    const offer = await prepareClaim(dropSlug, effectiveCode)
    if (!offer.ok) {
      if (offer.code === 'insufficient_funds') {
        fail({
          heading: COPY.fundsHeading,
          message: offer.message,
          requestId: offer.requestId,
          action: 'back',
        })
      } else if (offer.code === 'invalid_referral') {
        fail({
          heading: COPY.referralHeading,
          message: offer.message,
          requestId: offer.requestId,
          action: 'clear_referral',
        })
      } else if (offer.code === 'already_claimed') {
        fail({
          heading: COPY.alreadyClaimedHeading,
          message: offer.message,
          requestId: offer.requestId,
          action: 'passport',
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
  }, [publicKey, signMessage, dropSlug, creator, code, fail])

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
    const fresh = await prepareClaim(dropSlug, code)
    if (!fresh.ok) {
      if (fresh.code === 'insufficient_funds') {
        fail({
          heading: COPY.fundsHeading,
          message: fresh.message,
          requestId: fresh.requestId,
          action: 'back',
        })
      } else if (fresh.code === 'invalid_referral') {
        fail({
          heading: COPY.referralHeading,
          message: fresh.message,
          requestId: fresh.requestId,
          action: 'clear_referral',
        })
      } else if (fresh.code === 'already_claimed') {
        fail({
          heading: COPY.alreadyClaimedHeading,
          message: fresh.message,
          requestId: fresh.requestId,
          action: 'passport',
        })
      } else {
        fail(
          { message: fresh.message, requestId: fresh.requestId },
          fresh.code === 'unavailable' ? 'unavailable' : 'error',
        )
      }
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
      if (confirmed.code === 'already_claimed') {
        fail({
          heading: COPY.alreadyClaimedHeading,
          message: confirmed.message,
          requestId: confirmed.requestId,
          action: 'passport',
        })
      } else {
        fail({ message: confirmed.message, requestId: confirmed.requestId })
      }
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
    code,
    fail,
  ])

  /** Builds the offer again with a typed code (or none). A bad code keeps the current offer and says why. */
  const applyReferral = useCallback(
    async (next: string) => {
      const value = next.trim().slice(0, 64)
      setCodeError('')
      if (!value && chosenReferral === undefined && !referral) {
        setCodeError(COPY.referralEmpty)
        return
      }
      setApplying(true)
      const res = await prepareClaim(dropSlug, value || undefined)
      setApplying(false)
      if (!res.ok) {
        if (res.code === 'invalid_referral') {
          setCodeError(res.message)
        } else {
          fail(
            { message: res.message, requestId: res.requestId },
            res.code === 'unavailable' ? 'unavailable' : 'error',
          )
        }
        return
      }
      setChosenReferral(value)
      setCodeInput(value)
      setPrepared(res.prepared)
      setAnnounce(
        value ? COPY.referralAppliedAnnounce : COPY.referralRemovedAnnounce,
      )
    },
    [chosenReferral, referral, dropSlug, fail],
  )

  const reset = () => {
    setFailure(null)
    setPhase('idle')
    setAnnounce('')
  }

  const backToOffer = () => {
    setFailure(null)
    setAnnounce('')
    setPhase(prepared && verdict ? 'offer' : 'idle')
  }

  const continueWithoutReferral = () => {
    setChosenReferral('')
    setCodeInput('')
    setCodeError('')
    void goVerify(null)
  }


  const busy =
    phase === 'opening' || phase === 'signing' || phase === 'confirming'
  const hasProof = proof?.auditTrail?.pillars != null
  const required = prepared ? BigInt(prepared.offer.requiredLamports) : 0n
  // Quote only a priced offer (a ticket price above zero), never a free claim or a deposit alone.
  const ticket = prepared ? BigInt(prepared.offer.priceLamports) : 0n
  const bond = prepared ? BigInt(prepared.offer.bondLamports) : 0n
  const lockDays = Math.round(POLICY.BOND_LOCK_SECONDS / 86400)
  const inputValue = codeInput ?? code ?? ''
  const verifyingIndex = STEP_ORDER.indexOf(step)
  const waitText =
    phase === 'opening'
      ? COPY.steps.opening
      : phase === 'signing'
        ? COPY.steps.approve
        : COPY.steps.confirming
  const waitHint =
    phase === 'opening' || phase === 'signing' || phase === 'confirming'
      ? COPY.waitHint[phase]
      : ''

  const isCreator = Boolean(publicKey && publicKey.toBase58() === creator)

  // The sold-out and closed notice is shown by the drop page, so there is nothing to claim here.
  if (phase === 'idle' && soldOut) return null

  const amount = (lamports: bigint) => `${formatSol(lamports)} SOL`

  return (
    <section
      aria-labelledby='claim-heading'
      className='flex w-full flex-col gap-4'
    >
      <h2 id='claim-heading' className='sr-only'>
        Claim {title}
      </h2>

      <p aria-live='polite' role='status' className='sr-only'>
        {announce}
      </p>

      {phase === 'idle' && isCreator && (
        <Card role='group' aria-labelledby='claim-creator-title'>
          <CardHeader>
            <CardTitle id='claim-creator-title'>{COPY.creatorTitle}</CardTitle>
            <CardDescription>{COPY.creatorBody}</CardDescription>
          </CardHeader>
          <CardContent className='flex flex-wrap gap-2'>
            <Button
              size='sm'
              variant='secondary'
              render={<a href='#creator-strip' />}
              nativeButton={false}
            >
              {COPY.creatorManage}
            </Button>
            <Button
              size='sm'
              variant='secondary'
              onClick={() => setPickerOpen(true)}
            >
              {COPY.creatorSwitch}
            </Button>
          </CardContent>
        </Card>
      )}

      {phase === 'idle' && !isCreator && (
        <Card role='group' aria-labelledby='claim-idle-title'>
          <CardHeader>
            <CardTitle id='claim-idle-title'>{COPY.idleTitle}</CardTitle>
            <CardDescription>{COPY.idleBody}</CardDescription>
          </CardHeader>
          <CardContent className='flex flex-col gap-3'>
            {referral && (
              <Alert status='ok' announce={false}>
                <AlertTitle>{COPY.referralFound}</AlertTitle>
                <AlertDescription>{COPY.referralFoundBody}</AlertDescription>
              </Alert>
            )}
            <Collapsible>
              <CollapsibleTrigger>{COPY.outcomesTrigger}</CollapsibleTrigger>
              <CollapsibleContent>
                <div className='flex flex-col gap-2 pt-2 type-body-sm text-text-2'>
                  <ul className='flex flex-col gap-1.5'>
                    {COPY.outcomes.map(([name, text]) => (
                      <li key={name}>
                        <span className='text-text-1'>{name}.</span> {text}
                      </li>
                    ))}
                  </ul>
                  <Alert announce={false}>
                    <AlertDescription>{LABEL_COPY.limitation}</AlertDescription>
                  </Alert>
                </div>
              </CollapsibleContent>
            </Collapsible>
            <Actions>
              <Button
                size='lg'
                className={`${TARGET} grow`}
                onClick={() => setPhase('consent')}
              >
                {COPY.start}
              </Button>
            </Actions>
          </CardContent>
        </Card>
      )}

      <ConsentDialog
        open={phase === 'consent'}
        onAccept={() => void goVerify()}
        onDecline={reset}
      />

      {phase === 'connect' && (
        <Card role='group' aria-labelledby='claim-connect-title'>
          <CardHeader>
            <CardTitle id='claim-connect-title'>{COPY.connectHeading}</CardTitle>
            <CardDescription>{COPY.connectBody}</CardDescription>
          </CardHeader>
          <CardContent className='flex flex-col gap-3'>
            <div>
              <WalletButton showPassport={false} />
            </div>
            <Actions>
              <Button
                size='lg'
                className={`${TARGET} grow`}
                disabled={!publicKey}
                onClick={() => void goVerify()}
              >
                {COPY.connectContinue}
              </Button>
              <Button
                size='lg'
                variant='secondary'
                className={TARGET}
                onClick={reset}
              >
                {COPY.cancel}
              </Button>
            </Actions>
          </CardContent>
        </Card>
      )}

      {phase === 'sign_in' && (
        <Card role='group' aria-labelledby='claim-sign-in-title'>
          <CardHeader>
            <CardTitle id='claim-sign-in-title'>{COPY.signInHeading}</CardTitle>
            <CardDescription>{COPY.signInStep}</CardDescription>
          </CardHeader>
          <CardContent className='flex flex-col gap-1'>
            <Status status='waiting'>{COPY.steps.signIn}</Status>
            <p className='type-body-sm text-text-2'>{COPY.signInHint}</p>
          </CardContent>
        </Card>
      )}

      {phase === 'verifying' && (
        <Card role='group' aria-labelledby='claim-verifying-title'>
          <CardHeader>
            <CardTitle id='claim-verifying-title'>
              {COPY.verifyingHeading}
            </CardTitle>
            <CardDescription>{COPY.verifyingBody}</CardDescription>
          </CardHeader>
          <CardContent>
            <Steps
              size='sm'
              orientation='vertical'
              value={verifyingIndex + 1}
              aria-label={COPY.flowLabel}
            >
              {STEP_ORDER.map((s, i) => (
                <Step
                  key={s}
                  step={i + 1}
                  state={i === verifyingIndex ? 'pending' : undefined}
                >
                  <StepTrigger>
                    <StepIndicator />
                    <StepText>
                      <StepTitle>{COPY.steps[s]}</StepTitle>
                      <StepDescription>{COPY.stepDetail[s]}</StepDescription>
                    </StepText>
                  </StepTrigger>
                  {i < STEP_ORDER.length - 1 && <StepSeparator />}
                </Step>
              ))}
            </Steps>
          </CardContent>
        </Card>
      )}

      {(phase === 'offer' || busy) && verdict && prepared && (
        <Card role='group' aria-labelledby='claim-offer-title'>
          <CardHeader>
            <CardTitle id='claim-offer-title'>{COPY.offerHeading}</CardTitle>
            <CardDescription>{prepared.message}</CardDescription>
          </CardHeader>
          <CardContent className='flex flex-col gap-4'>
            <div className='flex flex-col items-start gap-2'>
              <ScoreBadge verdict={verdict} score={proof?.score} />
              <NetworkLabel kind='history' />
              {proof && hasProof && (
                <ProofDrawer proof={proof} reused={reused} />
              )}
            </div>
            <DataList>
              {ticket > 0n && bond > 0n ? (
                <>
                  <DataListItem>
                    <DataListLabel>{COPY.ticketPrice}</DataListLabel>
                    <DataListValue>{amount(ticket)}</DataListValue>
                  </DataListItem>
                  <DataListItem>
                    <DataListLabel>{COPY.deposit}</DataListLabel>
                    <DataListValue>{amount(bond)}</DataListValue>
                  </DataListItem>
                </>
              ) : null}
              {bond > 0n && (
                <DataListItem>
                  <DataListLabel>{COPY.refund}</DataListLabel>
                  <DataListValue>
                    Available after {lockDays} {lockDays === 1 ? 'day' : 'days'}, from your passport
                  </DataListValue>
                </DataListItem>
              )}
              <DataListItem>
                <DataListLabel>
                  {ticket > 0n && bond > 0n ? COPY.total : COPY.youPay}
                </DataListLabel>
                <DataListValue>
                  {required > 0n ? (
                    <span className='inline-flex flex-wrap items-center gap-2'>
                      <span className='font-semibold'>{amount(required)}</span>
                      <NetworkLabel kind='testFunds' />
                    </span>
                  ) : (
                    COPY.nothing
                  )}
                </DataListValue>
              </DataListItem>
            </DataList>
            {verdict === 'NEW_EXPLORER' && (
              <Collapsible>
                <CollapsibleTrigger
                  summary={code ? COPY.referralApplied : undefined}
                >
                  {COPY.referralTrigger}
                </CollapsibleTrigger>
                <CollapsibleContent>
                  <form
                    className='flex flex-col gap-2 pt-2'
                    onSubmit={e => {
                      e.preventDefault()
                      void applyReferral(inputValue)
                    }}
                  >
                    <Field
                      name='referral'
                      disabled={busy || applying}
                      invalid={codeError ? true : undefined}
                    >
                      <FieldLabel>{COPY.referralLabel}</FieldLabel>
                      <Input
                        value={inputValue}
                        onChange={e => {
                          setCodeInput(e.target.value)
                          setCodeError('')
                        }}
                        maxLength={64}
                        autoComplete='off'
                        autoCapitalize='off'
                        spellCheck={false}
                        mono
                      />
                      <FieldDescription>{COPY.referralHint}</FieldDescription>
                      {codeError && <FieldError match>{codeError}</FieldError>}
                    </Field>
                    <Actions>
                      <Button
                        type='submit'
                        variant='secondary'
                        className={TARGET}
                        pending={applying}
                        pendingLabel='Checking the code'
                        disabled={busy}
                      >
                        {COPY.referralApply}
                      </Button>
                      {code && (
                        <Button
                          type='button'
                          variant='secondary'
                          className={TARGET}
                          disabled={busy || applying}
                          onClick={() => void applyReferral('')}
                        >
                          {COPY.referralRemove}
                        </Button>
                      )}
                    </Actions>
                  </form>
                </CollapsibleContent>
              </Collapsible>
            )}
            {tokenQuotingEnabled && ticket > 0n && (
              <TokenQuotes
                ticketLamports={ticket.toString()}
                tokens={QUOTE_TOKENS}
              />
            )}
            {busy && (
              <div className='flex flex-col gap-1'>
                <Status status={phase === 'signing' ? 'waiting' : 'running'}>
                  {waitText}
                </Status>
                <p className='type-body-sm text-text-2'>{waitHint}</p>
              </div>
            )}
            <Actions>
              <Button
                size='lg'
                variant='confirm'
                className={`${TARGET} grow`}
                pending={busy}
                pendingLabel={waitText}
                onClick={() => void approve()}
              >
                {COPY.approve}
              </Button>
              <Button
                size='lg'
                variant='secondary'
                className={TARGET}
                disabled={busy}
                onClick={reset}
              >
                {COPY.cancel}
              </Button>
            </Actions>
          </CardContent>
        </Card>
      )}

      {phase === 'done' && claim && (
        <>
          <Card role='group' aria-labelledby='claim-done-title'>
            <CardHeader>
              <CardTitle id='claim-done-title'>
                <Status status='ok' size='default'>
                  {COPY.doneHeading}
                </Status>
              </CardTitle>
              <CardDescription>
                {dropType === 'EVENT_PASS' ? title : COPY.doneWaitlist}
              </CardDescription>
            </CardHeader>
            <CardContent className='flex flex-col gap-3'>
              <p className='flex flex-wrap items-center gap-2 type-body-sm'>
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
                <div>
                  <ProofDrawer
                    proof={proof}
                    reused={reused}
                    txSignature={claim.txId}
                  />
                </div>
              )}
              {dropType === 'WAITLIST' && waitlistSlot}
              {dropType === 'WAITLIST' && (
                <Actions>
                  <Button
                    size='lg'
                    variant='secondary'
                    className={TARGET}
                    nativeButton={false}
                    render={<Link href='/passport' />}
                  >
                    {COPY.viewPassport}
                  </Button>
                </Actions>
              )}
            </CardContent>
          </Card>
          {dropType === 'EVENT_PASS' && (
            <VouchPassCard
              title={title}
              creator={creator}
              verdict={claim.verdict}
              claimedAtMs={Date.parse(claim.claimedAt)}
              receiptAddress={claim.receiptAddress}
              dropSlug={dropSlug}
              origin={origin}
              notifySaved
            />
          )}
        </>
      )}

      {(phase === 'unavailable' || phase === 'error') && failure && (
        <div className='flex flex-col gap-3'>
          <Alert status={phase === 'unavailable' ? 'warn' : 'fail'}>
            <AlertTitle>
              {phase === 'unavailable'
                ? COPY.unavailableHeading
                : (failure.heading ?? COPY.errorHeading)}
            </AlertTitle>
            <AlertDescription>{failure.message}</AlertDescription>
          </Alert>
          {failure.requestId && <RequestId id={failure.requestId} />}
          <Actions>
            {phase === 'error' && failure.action === 'pick_wallet' ? (
              <Button
                size='lg'
                className={TARGET}
                onClick={() => setPickerOpen(true)}
              >
                {COPY.chooseAnother}
              </Button>
            ) : phase === 'error' && failure.action === 'back' ? (
              <Button
                size='lg'
                className={TARGET}
                onClick={backToOffer}
              >
                {COPY.back}
              </Button>
            ) : phase === 'error' && failure.action === 'clear_referral' ? (
              <Button
                size='lg'
                className={TARGET}
                onClick={continueWithoutReferral}
              >
                {COPY.continueWithoutCode}
              </Button>
            ) : phase === 'error' && failure.action === 'passport' ? (
              <Button
                size='lg'
                className={TARGET}
                nativeButton={false}
                render={<Link href='/passport' />}
              >
                {COPY.viewPassport}
              </Button>
            ) : (
              <Button
                size='lg'
                className={TARGET}
                onClick={phase === 'unavailable' ? () => void goVerify() : reset}
              >
                {COPY.tryAgain}
              </Button>
            )}
          </Actions>
        </div>
      )}

      <WalletPicker
        open={pickerOpen}
        onOpenChange={setPickerOpen}
        onConnected={reset}
      />
    </section>
  )
}
