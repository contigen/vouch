'use client'

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react'
import { useWallet, WalletProvider } from '@solana/wallet-adapter-react'
import { Attribution } from '@/components/Attribution'
import { WalletButton } from '@/components/WalletButton'
import { WalletPicker } from '@/components/shell/WalletPicker'
import {
  Alert,
  AlertAction,
  AlertDescription,
  AlertTitle,
} from '@/components/glaze/ui/alert'
import { Badge } from '@/components/glaze/ui/badge'
import { Button } from '@/components/glaze/ui/button'
import {
  Card,
  CardAction,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardMeta,
  CardTitle,
} from '@/components/glaze/ui/card'
import { Status } from '@/components/glaze/ui/status'
import { plainStatus, SCORE_ATTRIBUTION } from '@/lib/plain-status'
import type { Verdict } from '@/lib/policy'
import { signFailureCopy, toBase64 } from '@/lib/wallet-errors'

/** Frame height kept while the wallet picker is open, in px. The host script caps it at 900. */
const DIALOG_MIN_HEIGHT = 420

type Phase = 'idle' | 'working' | 'done' | 'unavailable' | 'error'

const COPY = {
  heading: 'Check your wallet with Vouch',
  intro:
    "You'll sign a short message. It costs nothing and can't move your money.",
  badge: 'Free check',
  button: 'Check my wallet',
  pickWallet: 'Choose a wallet first, then check it.',
  noSigningHeading: 'Try a different wallet',
  chooseAnother: 'Choose another wallet',
  noSigning: "This wallet can't sign messages, so it can't be checked yet.",
  generic: "We couldn't check your wallet. Try again.",
  unavailable: 'Verification is unavailable right now. Try again in a minute.',
  working: 'Checking your wallet',
  done: 'Done. The result was sent to the page that asked.',
} as const

function VouchMark() {
  return (
    <svg
      aria-hidden='true'
      width='15'
      height='15'
      viewBox='0 0 18 18'
      fill='none'
      className='shrink-0 text-text-1'
    >
      <path
        d='M3.25 4.25L7.9 13.75L14.75 4.25'
        stroke='currentColor'
        strokeWidth='1.75'
        strokeLinecap='round'
        strokeLinejoin='round'
      />
      <path
        d='M10.8 4.25L7.9 8.6'
        stroke='currentColor'
        strokeWidth='1.4'
        strokeLinecap='round'
        opacity='0.45'
      />
    </svg>
  )
}

/** The message the host script receives. `source` and `site` let it ignore anything else. */
export type WidgetMessage =
  | { source: 'vouch-widget'; site: string; type: 'ready' }
  | { source: 'vouch-widget'; site: string; type: 'height'; height: number }
  | {
      source: 'vouch-widget'
      site: string
      type: 'result'
      token: string
      result: {
        wallet: string
        verdict: Verdict
        band: string
        iat: number
        exp: number
      }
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
      <WidgetEmbedPanel {...props} />
    </WalletProvider>
  )
}

export function WidgetEmbedPanel({ siteKey, hostOrigin }: Props) {
  const { publicKey, signMessage } = useWallet()
  const [phase, setPhase] = useState<Phase>('idle')
  const [error, setError] = useState<string | null>(null)
  const [errorKind, setErrorKind] = useState<'generic' | 'no_signing'>(
    'generic',
  )
  const [pickerOpen, setPickerOpen] = useState(false)
  const [verdict, setVerdict] = useState<Verdict | null>(null)
  const rootRef = useRef<HTMLDivElement>(null)

  const post = useCallback(
    (message: WidgetMessage) => {
      // Explicit targetOrigin: the browser drops the message if the parent is any other origin.
      if (window.parent !== window)
        window.parent.postMessage(message, hostOrigin)
    },
    [hostOrigin],
  )

  // Tell the host the page is ready and keep its iframe height in step with the content.
  useEffect(() => {
    post({ source: 'vouch-widget', site: siteKey, type: 'ready' })
    // Measure the card wrapper, not the document: the document is never shorter than the iframe,
    // so it could grow the frame but never shrink it back to the content.
    const el = rootRef.current
    if (!el) return
    let last = 0
    const report = () => {
      // The wallet picker is a dialog portalled outside the card. Its height follows the
      // frame, so while it is open the frame keeps a floor tall enough to show its list.
      const dialogOpen = document.querySelector('[role="dialog"]') !== null
      const height = Math.max(
        Math.ceil(el.getBoundingClientRect().height),
        dialogOpen ? DIALOG_MIN_HEIGHT : 0,
      )
      if (height === last) return
      last = height
      post({ source: 'vouch-widget', site: siteKey, type: 'height', height })
    }
    report()
    const observer = new ResizeObserver(report)
    observer.observe(el)
    const mutations = new MutationObserver(report)
    mutations.observe(document.body, { childList: true, subtree: true })
    return () => {
      observer.disconnect()
      mutations.disconnect()
    }
  }, [post, siteKey])

  const run = useCallback(async () => {
    setError(null)
    setErrorKind('generic')
    if (!publicKey) {
      setPhase('error')
      setError(COPY.pickWallet)
      return
    }
    const address = publicKey.toBase58()
    try {
      setPhase('working')
      setVerdict(null)

      if (!signMessage) {
        setPhase('error')
        setErrorKind('no_signing')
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
        setError(nonceRes.ok ? COPY.generic : (issued?.message ?? COPY.generic))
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
        result?: {
          wallet: string
          verdict: Verdict
          band: string
          iat: number
          exp: number
        }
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
        post({
          source: 'vouch-widget',
          site: siteKey,
          type: 'error',
          message: COPY.generic,
        })
        return
      }
      setVerdict(body.result.verdict)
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

  return (
    <div ref={rootRef} className='mx-auto w-full max-w-sm p-2'>
      <Card role='group' aria-labelledby='widget-title'>
        <CardHeader>
          <CardTitle
            id='widget-title'
            role='heading'
            aria-level={1}
            className='flex items-center gap-1.5'
          >
            <VouchMark />
            <span>{COPY.heading}</span>
          </CardTitle>
          <CardDescription>{COPY.intro}</CardDescription>
          <CardAction>
            <Badge>{COPY.badge}</Badge>
          </CardAction>
        </CardHeader>
        <CardContent className='flex flex-col gap-3'>
          <div className='flex flex-col gap-2'>
            <WalletButton showPassport={false} />
            <Button
              size='lg'
              className='w-full'
              onClick={run}
              pending={phase === 'working'}
              pendingLabel='Checking'
            >
              {COPY.button}
            </Button>
          </div>
          {phase === 'working' && (
            <Status status='running' live>
              {COPY.working}
            </Status>
          )}
          {phase === 'unavailable' && (
            <Alert status='warn'>
              <AlertTitle>{COPY.unavailable}</AlertTitle>
            </Alert>
          )}
          {phase === 'error' && error && (
            <Alert status='fail'>
              <AlertTitle>
                {errorKind === 'no_signing' ? COPY.noSigningHeading : error}
              </AlertTitle>
              {errorKind === 'no_signing' && (
                <>
                  <AlertDescription>{error}</AlertDescription>
                  <AlertAction>
                    <Button
                      size='sm'
                      variant='secondary'
                      onClick={() => setPickerOpen(true)}
                    >
                      {COPY.chooseAnother}
                    </Button>
                  </AlertAction>
                </>
              )}
            </Alert>
          )}
        </CardContent>
        {phase === 'done' && verdict && (
          <CardContent flush>
            <div className='flex flex-col gap-1.5 px-3 py-3'>
              <Status
                status={verdict === 'VERIFIED_HUMAN' ? 'ok' : 'warn'}
                live
              >
                {plainStatus(verdict)}
              </Status>
              <p className='type-body-sm text-text-2'>{COPY.done}</p>
              <p className='type-caption text-text-2'>{SCORE_ATTRIBUTION}</p>
            </div>
          </CardContent>
        )}
        <CardFooter>
          <CardMeta>
            <Attribution />
          </CardMeta>
        </CardFooter>
      </Card>
      <WalletPicker
        open={pickerOpen}
        onOpenChange={setPickerOpen}
        onConnected={() => {
          setError(null)
          setErrorKind('generic')
          setPhase('idle')
        }}
      />
    </div>
  )
}
