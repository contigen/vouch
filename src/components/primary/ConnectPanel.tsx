'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import { signIn } from 'next-auth/react'
import { useWallet } from '@solana/wallet-adapter-react'
import { Alert, AlertAction, AlertDescription, AlertTitle } from '@/components/glaze/ui/alert'
import { Button } from '@/components/glaze/ui/button'
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from '@/components/glaze/ui/card'
import { Step, StepDescription, StepIndicator, StepSeparator, StepText, StepTitle, StepTrigger, Steps } from '@/components/glaze/ui/steps'
import { WalletPicker } from '@/components/shell/WalletPicker'
import { shortAddress } from '@/lib/short-address'
import { siwsCopy } from '@/lib/copy'
import { signFailureCopy, toBase64 } from '@/lib/wallet-errors'

type Phase =
  'idle' | 'connecting' | 'waiting' | 'verifying' | 'signed_in' | 'error'

/** What the error asks the visitor to do next. */
type ErrorKind = 'pick' | 'no_signing' | 'retry'

const CONNECT_COPY = {
  heading: "Prove you're a person, for free",
  intro:
    "You'll sign a short message. It costs nothing and can't move your money.",
  button: 'Sign in',
  pending: 'Signing in',
  connect: 'Connect wallet',
  change: 'Change wallet',
  chooseWallet: 'Choose a wallet',
  chooseAnother: 'Choose another wallet',
  retry: 'Try again',
  reassurance: 'Free. No funds move.',
  connectTitle: 'Connect your wallet',
  connectBody: 'Pick the wallet you want to use. Vouch only sees its public address.',
  signTitle: 'Sign in with a free message',
  signBody: 'Your wallet will ask you to approve a short message. Nothing is sent or spent.',
  flowLabel: 'Sign in',
  stepConnect: 'Connect',
  stepSign: 'Sign in',
  stepConnectWaiting: 'Choose a wallet',
  titles: {
    pick: 'Connect a wallet first',
    no_signing: 'Try a different wallet',
    retry: "Sign-in didn't finish",
  },
  ledgerNote: "Hardware wallets that can't sign messages can't sign in yet.",
  pickWallet: 'Choose a wallet first, then sign in.',
  noSigning:
    "This wallet can't sign messages, so it can't be used to sign in yet.",
  generic: "We couldn't sign you in. Try again.",
  status: {
    idle: '',
    connecting: 'Connecting to your wallet',
    waiting: 'Waiting for your approval',
    verifying: 'Checking your approval',
    signed_in: 'Signed in. Taking you there',
    error: '',
  },
} as const

type Props = {
  callbackPath: string
  /** One calm line explaining why the visitor was sent here. */
  notice?: string
}

export function ConnectPanel({ callbackPath, notice }: Props) {
  const router = useRouter()
  const { publicKey, signMessage, connected, connecting } = useWallet()
  const [phase, setPhase] = useState<Phase>('idle')
  const [error, setError] = useState<string | null>(null)
  const [errorKind, setErrorKind] = useState<ErrorKind>('retry')
  const [pickerOpen, setPickerOpen] = useState(false)
  const autoSignInRef = useRef(false)

  const busy =
    phase === 'connecting' || phase === 'waiting' || phase === 'verifying'

  const run = useCallback(async () => {
    setError(null)
    setErrorKind('retry')
    if (!publicKey) {
      setPhase('error')
      setErrorKind('pick')
      setError(CONNECT_COPY.pickWallet)
      return
    }
    if (!signMessage) {
      setPhase('error')
      setErrorKind('no_signing')
      setError(CONNECT_COPY.noSigning)
      return
    }
    const address = publicKey.toBase58()
    try {
      setPhase('connecting')
      const res = await fetch('/api/siws/nonce', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ address }),
      })
      const issued = (await res.json().catch(() => null)) as {
        nonce?: string
        message?: string
        code?: string
        requestId?: string
      } | null
      if (!res.ok || !issued?.nonce || !issued.message) {
        setPhase('error')
        const ref = issued?.requestId
          ? ` Reference ${issued.requestId.slice(0, 8)}.`
          : ''
        setError(`${issued?.message ?? CONNECT_COPY.generic}${ref}`)
        return
      }

      setPhase('waiting')
      let signature: Uint8Array
      try {
        signature = await signMessage(new TextEncoder().encode(issued.message))
      } catch (err) {
        setPhase('error')
        setError(signFailureCopy(err))
        return
      }

      setPhase('verifying')
      const result = await signIn('credentials', {
        address,
        nonce: issued.nonce,
        signature: toBase64(signature),
        redirect: false,
      })
      if (!result || result.error || !result.ok) {
        setPhase('error')
        setError(result?.code ? siwsCopy(result.code) : CONNECT_COPY.generic)
        return
      }
      setPhase('signed_in')
      router.replace(callbackPath)
      router.refresh()
    } catch {
      setPhase('error')
      setError(CONNECT_COPY.generic)
    }
  }, [publicKey, signMessage, router, callbackPath])

  const cannotSign = connected && !signMessage
  const shownError =
    phase === 'error' && error
      ? { kind: errorKind, text: error }
      : cannotSign
        ? { kind: 'no_signing' as const, text: CONNECT_COPY.noSigning }
        : null
  const status = shownError ? '' : CONNECT_COPY.status[phase]
  const hasWallet = connected && publicKey !== null
  const done = phase === 'signed_in'
  const currentStep = done ? 3 : hasWallet ? 2 : 1
  const titleId = 'connect-card-title'
  const canSignIn = !busy && !done && !connecting && !cannotSign

  // Once a visitor picks a wallet in the modal, finish sign-in automatically in the same flow.
  useEffect(() => {
    if (!autoSignInRef.current || !connected || !publicKey || busy) return
    autoSignInRef.current = false
    const timer = setTimeout(() => {
      void run()
    }, 0)
    return () => clearTimeout(timer)
  }, [connected, publicKey, busy, run])

  const handleWalletConnected = () => {
    if (connected && publicKey && !busy) {
      autoSignInRef.current = false
      void run()
    } else {
      autoSignInRef.current = true
    }
  }

  const openPicker = () => setPickerOpen(true)
  const signInButton = (
    <Button
      size='default'
      variant={hasWallet ? 'primary' : 'secondary'}
      type='button'
      onClick={run}
      pending={busy}
      pendingLabel={CONNECT_COPY.pending}
      disabled={!canSignIn && !busy}
      aria-describedby='connect-status connect-ledger-note'
    >
      {CONNECT_COPY.button}
    </Button>
  )

  return (
    <section className='flex w-full max-w-sm flex-col gap-5'>
      <div className='flex flex-col gap-2'>
        <h1 className='type-title'>{CONNECT_COPY.heading}</h1>
        <p className='type-body text-text-2'>{CONNECT_COPY.intro}</p>
      </div>

      {notice && (
        <Alert status='neutral' announce={false}>
          <AlertDescription>{notice}</AlertDescription>
        </Alert>
      )}

      <Card role='group' aria-labelledby={titleId}>
        <CardHeader>
          <CardTitle id={titleId}>
            {hasWallet ? CONNECT_COPY.signTitle : CONNECT_COPY.connectTitle}
          </CardTitle>
          <CardDescription>
            {hasWallet ? CONNECT_COPY.signBody : CONNECT_COPY.connectBody}
          </CardDescription>
        </CardHeader>
        <CardContent>
          <div className='flex flex-col gap-3'>
            <Steps
              size='sm'
              value={currentStep}
              aria-label={CONNECT_COPY.flowLabel}
            >
              <Step step={1}>
                <StepTrigger>
                  <StepIndicator />
                  <StepText>
                    <StepTitle>{CONNECT_COPY.stepConnect}</StepTitle>
                    <StepDescription>
                      {hasWallet
                        ? shortAddress(publicKey.toBase58())
                        : CONNECT_COPY.stepConnectWaiting}
                    </StepDescription>
                  </StepText>
                </StepTrigger>
                <StepSeparator />
              </Step>
              <Step
                step={2}
                state={
                  busy
                    ? 'pending'
                    : shownError && hasWallet
                      ? 'error'
                      : undefined
                }
              >
                <StepTrigger>
                  <StepIndicator />
                  <StepText>
                    <StepTitle>{CONNECT_COPY.stepSign}</StepTitle>
                  </StepText>
                </StepTrigger>
              </Step>
            </Steps>

            {shownError && (
              <Alert status='fail'>
                <AlertTitle>{CONNECT_COPY.titles[shownError.kind]}</AlertTitle>
                <AlertDescription>{shownError.text}</AlertDescription>
                <AlertAction>
                  {shownError.kind === 'retry' ? (
                    <Button
                      size='sm'
                      variant='secondary'
                      onClick={run}
                      disabled={!canSignIn}
                    >
                      {CONNECT_COPY.retry}
                    </Button>
                  ) : (
                    <Button
                      size='sm'
                      variant='secondary'
                      onClick={openPicker}
                    >
                      {shownError.kind === 'pick'
                        ? CONNECT_COPY.chooseWallet
                        : CONNECT_COPY.chooseAnother}
                    </Button>
                  )}
                </AlertAction>
              </Alert>
            )}

            <p
              id='connect-status'
              aria-live='polite'
              className='type-body-sm min-h-5 text-text-2'
              data-connected={connected ? 'true' : 'false'}
            >
              {status}
            </p>
            <p className='type-body-sm text-text-1'>
              {CONNECT_COPY.reassurance}
            </p>
            <p id='connect-ledger-note' className='type-caption text-text-2'>
              {CONNECT_COPY.ledgerNote}
            </p>
          </div>
        </CardContent>
        <CardFooter>
          {hasWallet ? (
            <>
              <Button
                size='default'
                variant='secondary'
                onClick={openPicker}
                disabled={busy || done}
              >
                {CONNECT_COPY.change}
              </Button>
              {signInButton}
            </>
          ) : (
            <>
              {signInButton}
              <Button
                size='default'
                onClick={openPicker}
                pending={connecting}
                pendingLabel={status || CONNECT_COPY.status.connecting}
              >
                {CONNECT_COPY.connect}
              </Button>
            </>
          )}
        </CardFooter>
      </Card>

      <WalletPicker
        open={pickerOpen}
        onOpenChange={setPickerOpen}
        onConnected={handleWalletConnected}
      />
    </section>
  )
}
