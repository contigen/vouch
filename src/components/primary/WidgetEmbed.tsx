'use client'

import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react'
import { useWallet, WalletProvider } from '@solana/wallet-adapter-react'
import { WalletModalProvider } from '@solana/wallet-adapter-react-ui'
import { Attribution } from '@/components/Attribution'
import { WalletButton } from '@/components/WalletButton'
import { plainStatus, SCORE_ATTRIBUTION } from '@/lib/plain-status'
import type { Verdict } from '@/lib/policy'
import { signFailureCopy, toBase64 } from '@/lib/wallet-errors'

type Phase = 'idle' | 'working' | 'done' | 'unavailable' | 'error'

const COPY = {
  heading: 'Check your wallet with Vouch',
  intro: "You'll sign a short message. It costs nothing and can't move your money.",
  button: 'Check my wallet',
  pickWallet: 'Choose a wallet first, then check it.',
  noSigning: "This wallet can't sign messages, so it can't be checked yet.",
  generic: "We couldn't check your wallet. Try again.",
  unavailable: 'Verification is unavailable right now. Try again in a minute.',
  working: 'Checking your wallet',
  done: 'Done. The result was sent to the page that asked.',
} as const

/** The message the host script receives. `source` and `site` let it ignore anything else. */
export type WidgetMessage =
  | { source: 'vouch-widget'; site: string; type: 'ready' }
  | { source: 'vouch-widget'; site: string; type: 'height'; height: number }
  | {
      source: 'vouch-widget'
      site: string
      type: 'result'
      token: string
      result: { wallet: string; verdict: Verdict; band: string; iat: number; exp: number }
    }
  | { source: 'vouch-widget'; site: string; type: 'unavailable' }
  | { source: 'vouch-widget'; site: string; type: 'error'; message: string }

type Props = {
  siteKey: string
  /** Registered origin of the host page. Used as the postMessage targetOrigin, never `*`. */
  hostOrigin: string
}

/**
 * The embed runs in a cross-site iframe, where cookies and storage may be blocked or partitioned.
 * It uses no session. Ownership is proved per request with a signed message. This wrapper gives
 * the embed its own wallet context with autoConnect off, so it never reads a remembered wallet
 * from localStorage and the visitor always picks one.
 */
export function WidgetEmbed(props: Props): ReactNode {
  const wallets = useMemo(() => [], [])
  return (
    <WalletProvider wallets={wallets} autoConnect={false}>
      <WalletModalProvider>
        <WidgetEmbedPanel {...props} />
      </WalletModalProvider>
    </WalletProvider>
  )
}

export function WidgetEmbedPanel({ siteKey, hostOrigin }: Props) {
  const { publicKey, signMessage } = useWallet()
  const [phase, setPhase] = useState<Phase>('idle')
  const [error, setError] = useState<string | null>(null)
  const [status, setStatus] = useState<string | null>(null)

  const post = useCallback(
    (message: WidgetMessage) => {
      // Explicit targetOrigin: the browser drops the message if the parent is any other origin.
      if (window.parent !== window) window.parent.postMessage(message, hostOrigin)
    },
    [hostOrigin],
  )

  // Tell the host the page is ready and keep its iframe height in step with the content.
  useEffect(() => {
    post({ source: 'vouch-widget', site: siteKey, type: 'ready' })
    const el = document.documentElement
    let last = 0
    const report = () => {
      const height = Math.ceil(el.scrollHeight)
      if (height === last) return
      last = height
      post({ source: 'vouch-widget', site: siteKey, type: 'height', height })
    }
    report()
    const observer = new ResizeObserver(report)
    observer.observe(el)
    return () => observer.disconnect()
  }, [post, siteKey])

  const run = useCallback(async () => {
    setError(null)
    if (!publicKey) {
      setPhase('error')
      setError(COPY.pickWallet)
      return
    }
    const address = publicKey.toBase58()
    try {
      setPhase('working')
      setStatus(COPY.working)

      if (!signMessage) {
        setPhase('error')
        setError(COPY.noSigning)
        return
      }
      // Cookieless proof of ownership. The message names the Vouch host, this site and its host origin.
      const nonceRes = await fetch('/api/widget/nonce', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ address, site: siteKey, origin: hostOrigin }),
      })
      const issued = (await nonceRes.json().catch(() => null)) as {
        nonce?: string
        message?: string
      } | null
      if (!nonceRes.ok || !issued?.nonce || !issued.message) {
        setPhase('error')
        setError(
          nonceRes.ok ? COPY.generic : (issued?.message ?? COPY.generic),
        )
        return
      }
      let signature: Uint8Array
      try {
        signature = await signMessage(new TextEncoder().encode(issued.message))
      } catch (err) {
        setPhase('error')
        setError(signFailureCopy(err))
        return
      }

      const res = await fetch('/api/widget/result', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          site: siteKey,
          origin: hostOrigin,
          wallet: address,
          nonce: issued.nonce,
          signature: toBase64(signature),
        }),
      })
      const body = (await res.json().catch(() => null)) as {
        state?: string
        message?: string
        token?: string
        result?: { wallet: string; verdict: Verdict; band: string; iat: number; exp: number }
      } | null

      if (body?.state === 'unavailable') {
        // No verdict, no score (R20.5).
        setPhase('unavailable')
        post({ source: 'vouch-widget', site: siteKey, type: 'unavailable' })
        return
      }
      if (!res.ok || body?.state !== 'ok' || !body.token || !body.result) {
        setPhase('error')
        setError(body?.message ?? COPY.generic)
        post({ source: 'vouch-widget', site: siteKey, type: 'error', message: COPY.generic })
        return
      }
      setStatus(plainStatus(body.result.verdict))
      setPhase('done')
      post({
        source: 'vouch-widget',
        site: siteKey,
        type: 'result',
        token: body.token,
        result: body.result,
      })
    } catch {
      setPhase('error')
      setError(COPY.generic)
    }
  }, [publicKey, signMessage, siteKey, hostOrigin, post])

  const message =
    phase === 'error'
      ? (error ?? '')
      : phase === 'unavailable'
        ? COPY.unavailable
        : (status ?? '')

  return (
    <section className='mx-auto flex w-full max-w-md flex-col gap-4 px-4 py-6'>
      <h1 className='text-xl font-semibold tracking-tight'>{COPY.heading}</h1>
      <p className='text-base'>{COPY.intro}</p>
      <WalletButton />
      <button
        type='button'
        onClick={run}
        disabled={phase === 'working'}
        aria-describedby='widget-status'
        className='min-h-11 w-full rounded-lg bg-foreground px-4 py-2 text-base font-medium text-background focus-visible:outline-2 focus-visible:outline-offset-2 disabled:opacity-60'
      >
        {COPY.button}
      </button>
      <p id='widget-status' aria-live='polite' className='min-h-6 text-sm'>
        {message}
      </p>
      {phase === 'done' && (
        <>
          <p className='text-sm opacity-80'>{COPY.done}</p>
          <p className='text-sm opacity-80'>{SCORE_ATTRIBUTION}</p>
        </>
      )}
      <p className='text-sm'>
        <Attribution />
      </p>
    </section>
  )
}
