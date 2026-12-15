'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { useConnection, useWallet } from '@solana/wallet-adapter-react'
import { PublicKey, Transaction } from '@solana/web3.js'
import QRCode from 'qrcode'
import { WalletButton } from '@/components/WalletButton'
import {
  Attachment,
  AttachmentAction,
  AttachmentActions,
  AttachmentContent,
  AttachmentDescription,
  AttachmentDrop,
  AttachmentDropTrigger,
  AttachmentGlyph,
  AttachmentMedia,
  AttachmentTitle,
  formatBytes,
  type FileRejection,
} from '@/components/glaze/ui/attachment'
import {
  Alert,
  AlertTitle,
  AlertDescription,
} from '@/components/glaze/ui/alert'
import { Badge } from '@/components/glaze/ui/badge'
import { Button } from '@/components/glaze/ui/button'
import { Card, CardContent, CardFooter } from '@/components/glaze/ui/card'
import { CodeBlock } from '@/components/glaze/ui/code-block'
import { CopyButton } from '@/components/glaze/ui/copy-button'
import {
  DataList,
  DataListItem,
  DataListLabel,
  DataListValue,
} from '@/components/glaze/ui/data-list'
import {
  Item,
  ItemContent,
  ItemDescription,
  ItemGroup,
  ItemLink,
  ItemTitle,
} from '@/components/glaze/ui/item'
import { Panel } from '@/components/glaze/ui/panel'
import { Status } from '@/components/glaze/ui/status'
import {
  Step,
  StepIndicator,
  StepSeparator,
  StepText,
  StepTitle,
  StepTrigger,
  Steps,
} from '@/components/glaze/ui/steps'
import { Checkbox } from '@/components/glaze/ui/checkbox'
import {
  Field,
  FieldContent,
  FieldDescription,
  FieldError,
  FieldGroup,
  FieldLabel,
  FieldLegend,
  FieldSeparator,
  FieldSet,
  Form,
  Label,
} from '@/components/glaze/ui/field'
import { Close, Icon } from '@/components/glaze/icon'
import { Input } from '@/components/glaze/ui/input'
import { NumberInput } from '@/components/glaze/ui/number-input'
import { RadioGroup, RadioGroupOption } from '@/components/glaze/ui/radio-group'
import { Textarea } from '@/components/glaze/ui/textarea'
import {
  ClaimSendError,
  sendClaimTransaction,
  waitForNetwork,
} from '@/lib/claim-client'
import { buildCreateDropInstruction } from '@/lib/program-client'
import { dropShareLinks } from '@/lib/share-links'
import { sendFailureCopy } from '@/lib/wallet-errors'

type DropKind = 'WAITLIST' | 'EVENT_PASS'
type FieldName =
  | 'type'
  | 'title'
  | 'description'
  | 'slug'
  | 'image'
  | 'secret'
  | 'basePriceSol'
  | 'maxSupply'
type FieldErrors = Partial<Record<FieldName, string>>
type Phase =
  'form' | 'creating' | 'signing' | 'confirming' | 'publishing' | 'done'

/** DropAccount size: 8 byte discriminator + `DropAccount::INIT_SPACE` in programs/vouch/src/state.rs. */
const DROP_ACCOUNT_SPACE = 180
/** One signature at the base network fee. */
const BASE_FEE_LAMPORTS = 5_000n
const SLUG_FROM_TITLE_MAX = 32

const COPY = {
  typeLegend: 'What are you creating?',
  waitlist: 'Gated Waitlist / Secret Link / Perk',
  eventPass: 'Anti-Scalper Event / Merch Pass',
  waitlistHint:
    'Verified people unlock a secret link or perk that only they can see.',
  eventHint:
    'Sell passes at a fair price. Bots pay more, so real fans get in first.',
  title: 'Title',
  description: 'Description',
  detailsLegend: 'Details',
  image: 'Image',
  imageHint: 'PNG, JPEG or WebP, up to 1 MB.',
  imagePick: 'Choose image',
  imageReplace: 'Replace image',
  imageTitle: 'Add an image',
  imageType: 'Use a PNG, JPEG or WebP image.',
  imageSize: 'The image must be 1 MB or smaller.',
  imageCount: 'Choose one image.',
  secretLegend: 'What members unlock',
  priceLegend: 'Price',
  supplyLegend: 'Supply',
  lockedHint:
    'Your details are saved and locked, so a retry matches what is on the network.',
  priceMissing: 'Enter a price in SOL, for example 0.05.',
  priceLow: 'The price must be at least 0.001 SOL.',
  supplyInvalid: 'Enter a whole number from 1 to 1,000,000.',
  slug: 'Link name',
  slugHint: 'Lowercase letters, numbers and dashes, up to 32 characters.',
  secret: 'Secret link or perk',
  secretHint:
    'Only people who claim can see this. Only a fingerprint of it goes on the network.',
  price: 'Price in SOL',
  priceHint: 'For example 0.05. At least 0.001 SOL.',
  supply: 'Number of passes',
  quoting: 'Show token price guides',
  quotingHint:
    'Buyers also see the price in other tokens. It is a guide only. Payment is always in SOL.',
  supplyHint: 'A whole number from 1 to 1,000,000.',
  submit: 'Create drop',
  wrongWallet:
    'The connected wallet is not the wallet you signed in with. Switch wallets to continue.',
  connect: 'Connect the wallet you signed in with, then create your drop.',
  badge: 'Devnet test funds',
  estimateHeading: 'Estimated cost',
  estimateLoading: 'Working out the cost',
  estimateFail:
    "We couldn't work out the cost. The network will show the exact amount before you approve.",
  estimateNote:
    'This is a one-time fee, paid with test funds. Rent is held by the network for your drop.',
  tryAgain: 'Try again',
  declinedKeep: 'Your drop details are saved. Try again when you are ready.',
  noSigning:
    "This wallet can't sign transactions, so it can't be used to create a drop.",
  txFailed:
    "The network didn't confirm your transaction. Nothing was charged. Try again.",
  hashMismatch:
    "We couldn't prepare your drop safely. Reload the page and try again.",
  generic: 'Something went wrong. Try again.',
  network: "We couldn't reach Vouch. Check your connection and try again.",
  doneHeading: 'Your drop is live',
  dropUrl: 'Drop link',
  blinkUrl: 'Blink link',
  blinkHint: 'Share this Solana Blink link to claim in one click via Spool.',
  doneBody: 'is published. Share the link to start getting claims.',
  open: 'Open drop',
  another: 'Create another',
  flowLabel: 'Creating your drop',
  requestId: 'Request id:',
  qrAlt: 'QR code for your drop link. Scan it to open the drop.',
  qrFailed: "We couldn't draw the QR code. Use the drop link instead.",
  nextHeading: 'What happens next',
  next: [
    {
      title: 'Share the link',
      body: 'Send the drop link or the Blink to the people you want to reach.',
    },
    {
      title: 'Watch the counts',
      body: 'Your drop page shows how many people were verified and how many bots were blocked.',
      hash: '#creator-strip',
    },
    {
      title: 'Close the drop for cashback',
      body: 'When you are done, close the drop from its page to collect the cashback.',
      hash: '#cashback',
    },
  ],
  fee: 'Network fee',
  rent: 'Account cost',
  total: 'Total',
  steps: {
    creating: 'Saving your drop details',
    signing: 'Waiting for your approval in your wallet',
    confirming: 'Confirming on the network',
    publishing: 'Publishing your drop',
  },
} as const

const FIELD_ORDER: FieldName[] = [
  'type',
  'title',
  'description',
  'slug',
  'image',
  'secret',
  'basePriceSol',
  'maxSupply',
]
const MAX_IMAGE_BYTES = 1_048_576
const IMAGE_TYPES = ['image/png', 'image/jpeg', 'image/webp']
const IMAGE_ACCEPT = IMAGE_TYPES.join(',')
const MIN_PRICE_SOL = 0.001
const MAX_SUPPLY = 1_000_000

const STEP_ORDER = ['creating', 'signing', 'confirming', 'publishing'] as const

interface Failure {
  message: string
  requestId?: string
}

interface CreatedDrop {
  id: string
  slug: string
  /** Set once the network transaction is sent, so a retry only repeats the later steps. */
  signature?: string
  onNetwork?: boolean
}

interface CreateResponseBody {
  id?: string
  slug?: string
  gatedContentHash?: string
  code?: string
  message?: string
  fields?: Record<string, string>
  requestId?: string
}

function slugFromTitle(title: string): string {
  return title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, SLUG_FROM_TITLE_MAX)
    .replace(/-+$/, '')
}

export async function sha256Bytes(text: string): Promise<Uint8Array> {
  const data = new Uint8Array(new ArrayBuffer(text.length * 3))
  const { written } = new TextEncoder().encodeInto(text, data)
  return new Uint8Array(
    await crypto.subtle.digest('SHA-256', data.subarray(0, written)),
  )
}

export function toHex(bytes: Uint8Array): string {
  return Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('')
}

/** Decimal SOL text to lamports, or null when it is not a plain amount. */
function parseSolToLamports(text: string): bigint | null {
  const m = /^(\d{1,9})(?:\.(\d{1,9}))?$/.exec(text.trim())
  return m
    ? BigInt(m[1]) * 1_000_000_000n + BigInt((m[2] ?? '').padEnd(9, '0'))
    : null
}

/** A SOL amount from the number input, as the plain decimal text the request and the hash use. */
function numberToDecimal(n: number): string {
  return n.toFixed(9).replace(/\.?0+$/, '')
}

/** Lamports as SOL with every digit that matters, so a 5,000 lamport fee reads 0.000005 and not 0. */
function formatExactSol(lamports: bigint): string {
  const whole = lamports / 1_000_000_000n
  const frac = (lamports % 1_000_000_000n)
    .toString()
    .padStart(9, '0')
    .replace(/0+$/, '')
  return frac ? `${whole}.${frac}` : `${whole}`
}

function checkPrice(value: unknown): string | null {
  if (typeof value !== 'number' || !Number.isFinite(value))
    return COPY.priceMissing
  return value < MIN_PRICE_SOL ? COPY.priceLow : null
}

function checkSupply(value: unknown): string | null {
  return typeof value === 'number' &&
    Number.isInteger(value) &&
    value >= 1 &&
    value <= MAX_SUPPLY
    ? null
    : COPY.supplyInvalid
}

function ShareRow({
  label,
  value,
  hint,
  wrap,
}: {
  label: string
  value: string
  hint?: string
  wrap?: boolean
}) {
  return (
    <div className='flex flex-col gap-1.5'>
      <CodeBlock
        code={value}
        filename={label}
        defaultWrap={wrap}
        wrapToggle={false}
        copyLabel={`Copy ${label.toLowerCase()}`}
      />
      {hint && <p className='type-body-sm text-text-2'>{hint}</p>}
    </div>
  )
}

function QrImage({ url }: { url: string }) {
  const [qr, setQr] = useState<{ url: string; src: string } | null>(null)
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    let cancelled = false
    QRCode.toDataURL(url, { margin: 2, width: 220, errorCorrectionLevel: 'M' })
      .then(src => {
        if (!cancelled) setQr({ url, src })
      })
      .catch(() => {
        if (!cancelled) setFailed(true)
      })
    return () => {
      cancelled = true
    }
  }, [url])
  const src = qr && qr.url === url ? qr.src : null
  return (
    <div className='flex size-60 items-center justify-center self-center rounded-panel border border-line p-2'>
      {src ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={src}
          width={220}
          height={220}
          className='size-full rounded-tag'
          alt={COPY.qrAlt}
        />
      ) : failed ? (
        <p role='alert' className='type-body-sm p-3 text-center'>
          {COPY.qrFailed}
        </p>
      ) : null}
    </div>
  )
}

export function CreateDropForm({ sessionWallet }: { sessionWallet: string }) {
  const { connection } = useConnection()
  const { publicKey, signTransaction, sendTransaction } = useWallet()

  const [kind, setKind] = useState<DropKind>('WAITLIST')
  const [title, setTitle] = useState('')
  const [description, setDescription] = useState('')
  const [slug, setSlug] = useState('')
  const [slugEdited, setSlugEdited] = useState(false)
  const [secret, setSecret] = useState('')
  const [price, setPrice] = useState('')
  const [supply, setSupply] = useState('100')
  const [quoting, setQuoting] = useState(false)
  const [image, setImage] = useState<File | null>(null)
  const [errors, setErrors] = useState<FieldErrors>({})
  const [phase, setPhase] = useState<Phase>('form')
  const [failure, setFailure] = useState<Failure | null>(null)
  const [announce, setAnnounce] = useState('')
  const [estimate, setEstimate] = useState<
    { rent: bigint; fee: bigint } | 'error' | null
  >(null)
  const [result, setResult] = useState<{
    dropUrl: string
    actionUrl: string
    blinkUrl: string
    slug: string
  } | null>(null)
  const [saved, setSaved] = useState(false)
  const [failedPhase, setFailedPhase] = useState<Phase | null>(null)
  const phaseRef = useRef<Phase>('form')
  const created = useRef<CreatedDrop | null>(null)
  const formRef = useRef<HTMLFormElement>(null)

  // Estimate the Devnet cost before the person signs (R14.10).
  useEffect(() => {
    let cancelled = false
    connection
      .getMinimumBalanceForRentExemption(DROP_ACCOUNT_SPACE)
      .then(rent => {
        if (!cancelled)
          setEstimate({ rent: BigInt(rent), fee: BASE_FEE_LAMPORTS })
      })
      .catch(() => {
        if (!cancelled) setEstimate('error')
      })
    return () => {
      cancelled = true
    }
  }, [connection])

  const busy = phase !== 'form' && phase !== 'done'
  // Once the details are saved, they are locked so a retry cannot diverge from what is on the network.
  const locked = busy || saved
  const walletMatches = publicKey?.toBase58() === sessionWallet

  const go = useCallback((next: Phase) => {
    phaseRef.current = next
    setPhase(next)
  }, [])

  const fail = useCallback(
    (f: Failure) => {
      setFailure(f)
      setFailedPhase(phaseRef.current)
      go('form')
      setAnnounce(f.message)
    },
    [go],
  )

  const focusFirstError = (errs: FieldErrors) => {
    const first = FIELD_ORDER.find(f => errs[f])
    if (first)
      requestAnimationFrame(() =>
        formRef.current
          ?.querySelector<HTMLElement>(`#create-${first}`)
          ?.focus(),
      )
  }

  const onTitle = (value: string) => {
    setTitle(value)
    if (!slugEdited) setSlug(slugFromTitle(value))
  }

  /** A field's message goes away as soon as the person edits it. */
  const clearError = (name: FieldName) =>
    setErrors(prev => {
      if (!prev[name]) return prev
      const rest = { ...prev }
      delete rest[name]
      return rest
    })

  const onImageRejected = (rejections: FileRejection[]) => {
    const reason = rejections[0]?.reason
    setErrors(prev => ({
      ...prev,
      image:
        reason === 'size'
          ? COPY.imageSize
          : reason === 'count'
            ? COPY.imageCount
            : COPY.imageType,
    }))
  }

  const run = useCallback(async () => {
    if (!publicKey || !walletMatches) return
    setFailure(null)
    setFailedPhase(null)

    // Step 1: save the metadata as a PENDING drop. Skipped on retry.
    if (!created.current) {
      const local: FieldErrors = {}
      if (image) {
        if (!IMAGE_TYPES.includes(image.type)) local.image = COPY.imageType
        else if (image.size > MAX_IMAGE_BYTES) local.image = COPY.imageSize
      }
      const supplyNumber = Number(supply)
      if (kind === 'EVENT_PASS' && parseSolToLamports(price) === null) {
        local.basePriceSol = COPY.priceMissing
      }
      if (!/^\d+$/.test(supply.trim())) local.maxSupply = COPY.supplyInvalid
      if (Object.keys(local).length > 0) {
        setErrors(local)
        focusFirstError(local)
        return
      }

      go('creating')
      setAnnounce(COPY.steps.creating)
      const meta = {
        type: kind,
        title,
        description,
        slug,
        maxSupply: supplyNumber,
        ...(kind === 'WAITLIST'
          ? { secret }
          : { basePriceSol: price.trim(), tokenQuotingEnabled: quoting }),
      }
      let res: Response
      try {
        if (image) {
          const form = new FormData()
          form.set('meta', JSON.stringify(meta))
          form.set('image', image)
          res = await fetch('/api/drops', { method: 'POST', body: form })
        } else {
          res = await fetch('/api/drops', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(meta),
          })
        }
      } catch {
        fail({ message: COPY.network })
        return
      }
      const body = (await res
        .json()
        .catch(() => null)) as CreateResponseBody | null
      if (!res.ok || !body?.id || !body.slug || !body.gatedContentHash) {
        if (body?.fields) {
          const mapped: FieldErrors = {}
          for (const [k, v] of Object.entries(body.fields)) {
            if (FIELD_ORDER.includes(k as FieldName)) mapped[k as FieldName] = v
          }
          setErrors(mapped)
          focusFirstError(mapped)
          fail({
            message: body.message ?? COPY.generic,
            requestId: body.requestId,
          })
          return
        }
        if (res.status === 401) {
          fail({
            message:
              body?.message ?? 'Sign in with your wallet to create a drop.',
            requestId: body?.requestId,
          })
          return
        }
        fail({
          message: body?.message ?? COPY.generic,
          requestId: body?.requestId,
        })
        return
      }
      setErrors({})

      // The hash that goes on chain is computed here and must equal what the server stored.
      const localHash = toHex(
        await sha256Bytes(kind === 'WAITLIST' ? secret : ''),
      )
      if (localHash !== body.gatedContentHash) {
        fail({ message: COPY.hashMismatch, requestId: body.requestId })
        return
      }
      created.current = { id: body.id, slug: body.slug }
      setSaved(true)
    }

    const drop = created.current
    if (!drop) return

    // Step 2: one create_drop signature, sent through our RPC proxy.
    if (!drop.signature) {
      if (!signTransaction) {
        fail({ message: COPY.noSigning })
        return
      }
      go('signing')
      setAnnounce(COPY.steps.signing)
      try {
        const hash = await sha256Bytes(kind === 'WAITLIST' ? secret : '')
        const supplyNumber = Number(supply)
        const lamports =
          kind === 'EVENT_PASS' ? (parseSolToLamports(price) ?? 0n) : 0n
        const latest = await connection.getLatestBlockhash('confirmed')
        const tx = new Transaction({
          feePayer: new PublicKey(sessionWallet),
          blockhash: latest.blockhash,
          lastValidBlockHeight: latest.lastValidBlockHeight,
        }).add(
          buildCreateDropInstruction({
            creator: sessionWallet,
            slug: drop.slug,
            dropType: kind === 'WAITLIST' ? 0 : 1,
            basePriceLamports: lamports,
            maxSupply: supplyNumber,
            gatedContentHash: hash,
          }),
        )
        drop.signature = await sendClaimTransaction(
          tx,
          { signTransaction, sendTransaction },
          connection,
        )
      } catch (err) {
        fail({
          message:
            err instanceof ClaimSendError
              ? `${err.message}${err.declined ? ` ${COPY.declinedKeep}` : ''}`
              : sendFailureCopy(err),
        })
        return
      }
    }

    // Step 3: wait for the network, then ask the server to verify and publish.
    go('confirming')
    setAnnounce(COPY.steps.confirming)
    if (!drop.onNetwork) {
      if (!(await waitForNetwork(connection, drop.signature))) {
        // The transaction failed or timed out. A fresh attempt needs a new signature.
        drop.signature = undefined
        fail({ message: COPY.txFailed })
        return
      }
      drop.onNetwork = true
    }

    go('publishing')
    setAnnounce(COPY.steps.publishing)
    let last: Failure = { message: COPY.generic }
    for (let i = 0; i < 5; i += 1) {
      let res: Response
      try {
        res = await fetch(`/api/drops/${drop.id}/confirm`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ signature: drop.signature }),
        })
      } catch {
        last = { message: COPY.network }
        break
      }
      const body = (await res
        .json()
        .catch(() => null)) as CreateResponseBody | null
      if (res.ok && body) {
        setResult({
          ...dropShareLinks(window.location.origin, drop.slug),
          slug: drop.slug,
        })
        go('done')
        setAnnounce(COPY.doneHeading)
        return
      }
      last = {
        message: body?.message ?? COPY.generic,
        requestId: body?.requestId,
      }
      if (body?.code !== 'not_on_chain') break
      await new Promise(r => setTimeout(r, 2000))
    }
    fail(last)
  }, [
    publicKey,
    walletMatches,
    image,
    supply,
    kind,
    price,
    quoting,
    title,
    description,
    slug,
    secret,
    sessionWallet,
    connection,
    signTransaction,
    sendTransaction,
    fail,
    go,
  ])

  const onSubmit = (e: React.FormEvent) => {
    e.preventDefault()
    if (!busy) void run()
  }

  const reset = () => {
    created.current = null
    phaseRef.current = 'form'
    setPhase('form')
    setResult(null)
    setSaved(false)
    setFailure(null)
    setFailedPhase(null)
    setErrors({})
    setTitle('')
    setDescription('')
    setSlug('')
    setSlugEdited(false)
    setSecret('')
    setPrice('')
    setSupply('100')
    setQuoting(false)
    setImage(null)
    setAnnounce('')
  }

  if (phase === 'done' && result) {
    return (
      <section
        aria-labelledby='created-heading'
        className='flex flex-col gap-6'
      >
        <p role='status' className='sr-only'>
          {announce}
        </p>
        <div className='flex flex-col gap-1'>
          <h2 id='created-heading' className='type-title'>
            <Status status='ok' className='type-title'>
              {COPY.doneHeading}
            </Status>
          </h2>
          <p className='type-body text-text-2 [overflow-wrap:anywhere]'>
            {title} {COPY.doneBody}
          </p>
        </div>
        <Card>
          <CardContent className='gap-4 p-4'>
            <ShareRow label={COPY.dropUrl} value={result.dropUrl} />
            <ShareRow
              label={COPY.blinkUrl}
              value={result.blinkUrl}
              hint={COPY.blinkHint}
              wrap
            />
            <QrImage url={result.dropUrl} />
          </CardContent>
          <CardFooter>
            <Button size='sm' variant='secondary' onClick={reset}>
              {COPY.another}
            </Button>
            <Button
              size='sm'
              render={<a href={result.dropUrl} />}
              nativeButton={false}
            >
              {COPY.open}
            </Button>
          </CardFooter>
        </Card>
        <section aria-labelledby='next-heading' className='flex flex-col gap-2'>
          <h3 id='next-heading' className='type-heading-sm'>
            {COPY.nextHeading}
          </h3>
          <ItemGroup aria-label={COPY.nextHeading}>
            {COPY.next.map(n => (
              <Item key={n.title}>
                <ItemContent>
                  <ItemTitle>
                    {'hash' in n ? (
                      <ItemLink href={`/drop/${result.slug}${n.hash}`}>
                        {n.title}
                      </ItemLink>
                    ) : (
                      n.title
                    )}
                  </ItemTitle>
                  <ItemDescription>{n.body}</ItemDescription>
                </ItemContent>
              </Item>
            ))}
          </ItemGroup>
        </section>
      </section>
    )
  }

  const stepIndex =
    phase !== 'form' && phase !== 'done'
      ? STEP_ORDER.indexOf(phase)
      : failedPhase && failedPhase !== 'form' && failedPhase !== 'done'
        ? STEP_ORDER.indexOf(failedPhase)
        : -1
  const stepFailed = !busy && failure !== null && stepIndex >= 0
  const retrying = saved
  // A rejected field is fixed in place. The four-step list only helps once the flow has moved on.
  const fieldFailure =
    failure !== null && Object.keys(errors).length > 0 && !saved

  return (
    <Form ref={formRef} onSubmit={onSubmit} pending={busy} className='gap-6'>
      <p role='status' aria-live='polite' className='sr-only'>
        {announce}
      </p>

      <Card>
        <CardContent className='gap-6 p-4'>
          <FieldGroup className='gap-6'>
            <FieldSet disabled={locked}>
              <FieldLegend variant='label'>{COPY.typeLegend}</FieldLegend>
              <RadioGroup
                name='type'
                value={kind}
                onValueChange={v => setKind(v as DropKind)}
                disabled={locked}
              >
                <RadioGroupOption
                  id='create-type'
                  value='WAITLIST'
                  label={COPY.waitlist}
                  description={COPY.waitlistHint}
                />
                <RadioGroupOption
                  value='EVENT_PASS'
                  label={COPY.eventPass}
                  description={COPY.eventHint}
                />
              </RadioGroup>
            </FieldSet>

            <FieldSeparator />

            <FieldSet disabled={locked}>
              <FieldLegend variant='label'>{COPY.detailsLegend}</FieldLegend>
              {saved && <FieldDescription>{COPY.lockedHint}</FieldDescription>}
              <Field
                name='title'
                disabled={locked}
                invalid={errors.title ? true : undefined}
              >
                <FieldLabel>{COPY.title}</FieldLabel>
                <Input
                  id='create-title'
                  value={title}
                  onValueChange={v => {
                    onTitle(v)
                    clearError('title')
                  }}
                  autoComplete='off'
                />
                <FieldError>{errors.title}</FieldError>
              </Field>
              <Field
                name='description'
                disabled={locked}
                invalid={errors.description ? true : undefined}
              >
                <FieldLabel>{COPY.description}</FieldLabel>
                <Textarea
                  id='create-description'
                  rows={3}
                  value={description}
                  onValueChange={v => {
                    setDescription(v)
                    clearError('description')
                  }}
                />
                <FieldError>{errors.description}</FieldError>
              </Field>
              <Field
                name='slug'
                disabled={locked}
                invalid={errors.slug ? true : undefined}
              >
                <FieldLabel>{COPY.slug}</FieldLabel>
                <Input
                  id='create-slug'
                  mono
                  leading='/drop/'
                  value={slug}
                  onValueChange={v => {
                    setSlugEdited(true)
                    setSlug(v)
                    clearError('slug')
                  }}
                  autoComplete='off'
                  autoCapitalize='none'
                  spellCheck={false}
                />
                <FieldDescription>{COPY.slugHint}</FieldDescription>
                <FieldError>{errors.slug}</FieldError>
              </Field>
              <div className='flex flex-col gap-1.5'>
                <Label htmlFor='create-image' optional>
                  {COPY.image}
                </Label>
                <AttachmentDrop
                  variant='zone'
                  accept={IMAGE_ACCEPT}
                  maxSize={MAX_IMAGE_BYTES}
                  multiple={false}
                  disabled={locked}
                  onFiles={files => {
                    setImage(files[0] ?? null)
                    clearError('image')
                  }}
                  onReject={onImageRejected}
                  overlayLabel='Drop an image to attach'
                >
                  {image ? (
                    <Attachment>
                      <AttachmentMedia>
                        <AttachmentGlyph type={image.type} name={image.name} />
                      </AttachmentMedia>
                      <AttachmentContent>
                        <AttachmentTitle>{image.name}</AttachmentTitle>
                        <AttachmentDescription>
                          {formatBytes(image.size)}
                        </AttachmentDescription>
                      </AttachmentContent>
                      <AttachmentActions>
                        <AttachmentAction
                          aria-label={`Remove ${image.name}`}
                          disabled={locked}
                          onClick={() => {
                            setImage(null)
                            clearError('image')
                          }}
                        >
                          <Icon icon={Close} />
                        </AttachmentAction>
                      </AttachmentActions>
                    </Attachment>
                  ) : (
                    <p className='type-label text-text-1'>{COPY.imageTitle}</p>
                  )}
                  <FieldDescription id='create-image-hint'>
                    {COPY.imageHint}
                  </FieldDescription>
                  <AttachmentDropTrigger
                    id='create-image'
                    aria-describedby={
                      errors.image
                        ? 'create-image-hint create-image-error'
                        : 'create-image-hint'
                    }
                    aria-invalid={errors.image ? true : undefined}
                  >
                    {image ? COPY.imageReplace : COPY.imagePick}
                  </AttachmentDropTrigger>
                </AttachmentDrop>
                {errors.image && (
                  <FieldError id='create-image-error'>
                    {errors.image}
                  </FieldError>
                )}
              </div>
            </FieldSet>

            <FieldSeparator />

            <FieldSet disabled={locked}>
              <FieldLegend variant='label'>
                {kind === 'WAITLIST' ? COPY.secretLegend : COPY.priceLegend}
              </FieldLegend>
              {kind === 'WAITLIST' ? (
                <Field
                  name='secret'
                  disabled={locked}
                  invalid={errors.secret ? true : undefined}
                >
                  <FieldLabel>{COPY.secret}</FieldLabel>
                  <Textarea
                    id='create-secret'
                    rows={3}
                    value={secret}
                    onValueChange={v => {
                      setSecret(v)
                      clearError('secret')
                    }}
                    autoComplete='off'
                  />
                  <FieldDescription>{COPY.secretHint}</FieldDescription>
                  <FieldError>{errors.secret}</FieldError>
                </Field>
              ) : (
                <>
                  <Field
                    name='basePriceSol'
                    disabled={locked}
                    validate={checkPrice}
                    invalid={errors.basePriceSol ? true : undefined}
                  >
                    <FieldLabel>{COPY.price}</FieldLabel>
                    <NumberInput
                      id='create-basePriceSol'
                      unit='SOL'
                      min={MIN_PRICE_SOL}
                      // Steps count up from min, so a step coarser than min would reject 0.05.
                      step={MIN_PRICE_SOL}
                      smallStep={MIN_PRICE_SOL}
                      format={{ maximumFractionDigits: 9 }}
                      value={price === '' ? null : Number(price)}
                      onValueChange={v => {
                        setPrice(v === null ? '' : numberToDecimal(v))
                        clearError('basePriceSol')
                      }}
                    />
                    <FieldDescription>{COPY.priceHint}</FieldDescription>
                    <FieldError>{errors.basePriceSol}</FieldError>
                  </Field>
                  <Field orientation='horizontal' disabled={locked}>
                    <Checkbox
                      id='create-tokenQuotingEnabled'
                      checked={quoting}
                      onCheckedChange={checked => setQuoting(checked)}
                    />
                    <FieldContent>
                      <FieldLabel>{COPY.quoting}</FieldLabel>
                      <FieldDescription>{COPY.quotingHint}</FieldDescription>
                    </FieldContent>
                  </Field>
                </>
              )}
            </FieldSet>

            <FieldSeparator />

            <FieldSet disabled={locked}>
              <FieldLegend variant='label'>{COPY.supplyLegend}</FieldLegend>
              <Field
                name='maxSupply'
                disabled={locked}
                validate={checkSupply}
                invalid={errors.maxSupply ? true : undefined}
              >
                <FieldLabel>{COPY.supply}</FieldLabel>
                <NumberInput
                  id='create-maxSupply'
                  min={1}
                  max={MAX_SUPPLY}
                  step={1}
                  largeStep={100}
                  format={{ maximumFractionDigits: 0 }}
                  value={supply.trim() === '' ? null : Number(supply)}
                  onValueChange={v => {
                    setSupply(v === null ? '' : String(v))
                    clearError('maxSupply')
                  }}
                />
                <FieldDescription>{COPY.supplyHint}</FieldDescription>
                <FieldError>{errors.maxSupply}</FieldError>
              </Field>
            </FieldSet>
          </FieldGroup>
        </CardContent>
      </Card>

      <Panel
        aria-labelledby='estimate-heading'
        role='group'
        className='flex flex-col gap-2'
      >
        <h2 id='estimate-heading' className='type-heading-sm'>
          {COPY.estimateHeading}
        </h2>
        {estimate === null && (
          <p className='type-body-sm text-text-2'>{COPY.estimateLoading}</p>
        )}
        {estimate === 'error' && (
          <p className='type-body-sm'>{COPY.estimateFail}</p>
        )}
        {estimate && estimate !== 'error' && (
          <DataList>
            <DataListItem>
              <DataListLabel>{COPY.fee}</DataListLabel>
              <DataListValue>{formatExactSol(estimate.fee)} SOL</DataListValue>
            </DataListItem>
            <DataListItem>
              <DataListLabel>{COPY.rent}</DataListLabel>
              <DataListValue>{formatExactSol(estimate.rent)} SOL</DataListValue>
            </DataListItem>
            <DataListItem>
              <DataListLabel>{COPY.total}</DataListLabel>
              <DataListValue>
                <span className='inline-flex flex-wrap items-center gap-2'>
                  About {formatExactSol(estimate.rent + estimate.fee)} SOL
                  <Badge>{COPY.badge}</Badge>
                </span>
              </DataListValue>
            </DataListItem>
          </DataList>
        )}
        <p className='type-body-sm text-text-2'>{COPY.estimateNote}</p>
      </Panel>

      <div className='flex flex-col gap-3'>
        {(!publicKey || !walletMatches) && <WalletButton />}
        {!publicKey && (
          <p className='type-body-sm text-text-2'>{COPY.connect}</p>
        )}
        {publicKey && !walletMatches && (
          <Alert status='warn'>
            <AlertTitle>{COPY.wrongWallet}</AlertTitle>
          </Alert>
        )}
        <Button
          type='submit'
          size='lg'
          pending={busy}
          pendingLabel='Creating'
          disabled={!publicKey || !walletMatches}
        >
          {retrying && failure ? COPY.tryAgain : COPY.submit}
        </Button>
        {stepIndex >= 0 && !fieldFailure && (
          <Steps
            size='sm'
            orientation='vertical'
            value={stepIndex + 1}
            aria-label={COPY.flowLabel}
          >
            {STEP_ORDER.map((s, i) => (
              <Step
                key={s}
                step={i + 1}
                state={
                  i === stepIndex
                    ? stepFailed
                      ? 'error'
                      : 'pending'
                    : undefined
                }
              >
                <StepTrigger>
                  <StepIndicator />
                  <StepText>
                    <StepTitle>{COPY.steps[s]}</StepTitle>
                  </StepText>
                </StepTrigger>
                {i < STEP_ORDER.length - 1 && <StepSeparator />}
              </Step>
            ))}
          </Steps>
        )}
        {failure && (
          <Alert status='fail'>
            <AlertTitle>{failure.message}</AlertTitle>
            {failure.requestId && (
              <AlertDescription className='flex flex-wrap items-center gap-1'>
                <span>{COPY.requestId}</span>
                <span className='mono text-text-1'>{failure.requestId}</span>
                <CopyButton value={failure.requestId} label='request id' />
              </AlertDescription>
            )}
          </Alert>
        )}
      </div>
    </Form>
  )
}
