'use client'

import { useCallback, useState } from 'react'
import { useRouter } from 'next/navigation'
import { signIn } from 'next-auth/react'
import { useWallet } from '@solana/wallet-adapter-react'
import { WalletButton } from '@/components/WalletButton'
import { siwsCopy } from '@/lib/copy'
import { signFailureCopy, toBase64 } from '@/lib/wallet-errors'

type Phase =
  'idle' | 'connecting' | 'waiting' | 'verifying' | 'signed_in' | 'error'

const CONNECT_COPY = {
  heading: "Prove you're a person, for free",
  intro:
    "You'll sign a short message. It costs nothing and can't move your money.",
  button: 'Sign in',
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

type Props = { callbackPath: string }

export function ConnectPanel({ callbackPath }: Props) {
  const router = useRouter()
  const { publicKey, signMessage, connected, connecting } = useWallet()
  const [phase, setPhase] = useState<Phase>('idle')
  const [error, setError] = useState<string | null>(null)

  const busy =
    phase === 'connecting' || phase === 'waiting' || phase === 'verifying'

  const run = useCallback(async () => {
    setError(null)
    if (!publicKey) {
      setPhase('error')
      setError(CONNECT_COPY.pickWallet)
      return
    }
    if (!signMessage) {
      setPhase('error')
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

  const status = phase === 'error' ? (error ?? '') : CONNECT_COPY.status[phase]

  return (
    <section className='mx-auto flex w-full max-w-md flex-col gap-6 px-4 py-12'>
      <h1 className='text-3xl font-semibold tracking-tight'>
        {CONNECT_COPY.heading}
      </h1>
      <p className='text-base'>{CONNECT_COPY.intro}</p>

      <div className='flex flex-col gap-3'>
        <WalletButton />
        <button
          type='button'
          onClick={run}
          disabled={busy || phase === 'signed_in' || connecting}
          aria-describedby='connect-status connect-ledger-note'
          className='min-h-11 w-full rounded-lg bg-foreground px-4 py-2 text-base font-medium text-background focus-visible:outline-2 focus-visible:outline-offset-2 disabled:opacity-60'
        >
          {CONNECT_COPY.button}
        </button>
        <p id='connect-ledger-note' className='text-sm opacity-80'>
          {CONNECT_COPY.ledgerNote}
        </p>
      </div>

      <p
        id='connect-status'
        aria-live='polite'
        className='min-h-6 text-sm'
        data-connected={connected ? 'true' : 'false'}
      >
        {status}
      </p>
    </section>
  )
}
