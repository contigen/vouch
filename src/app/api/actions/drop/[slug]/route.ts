import 'server-only'
import { readBodyText } from '@/lib/body'
import { createHash } from 'node:crypto'
import type { NextRequest } from 'next/server'
import { z } from 'zod'
import type {
  ActionError,
  ActionGetResponse,
  ActionPostResponse,
} from '@solana/actions-spec'
import { ACTIONS_HEADERS } from '@/lib/actions-headers'
import { runClaimPipeline, type ClaimRefusalReason } from '@/lib/claim-pipeline'
import { errorCopy } from '@/lib/copy'
import { dbTry } from '@/lib/db'
import { formatSol } from '@/lib/funds'
import { imageUrl } from '@/lib/images'
import { consumeRateLimit } from '@/lib/rate-limit'
import { newRequestId } from '@/lib/request'
import { isValidSlug } from '@/lib/slug'
import { isValidWallet } from '@/lib/verify'

const ATTRIBUTION_TEXT = 'Onchain & market data powered by CoinGecko API'
const CONSENT_NOTICE =
  "By continuing, you let Vouch read this wallet's public history. Vouch stores the score and proof for 30 days."
const MAX_BODY_BYTES = 2048
const IP_LIMIT = 10
const IP_WINDOW_SECONDS = 60
const ACCOUNT_LIMIT = 10
const ACCOUNT_WINDOW_SECONDS = 60 * 60
const ICON_PATH = '/apple-icon'

const REFUSAL_STATUS: Record<ClaimRefusalReason, number> = {
  invalid_wallet: 400,
  drop_not_found: 404,
  closed: 409,
  sold_out: 409,
  already_claimed: 409,
  insufficient_funds: 402,
  unsupported_offer: 409,
  invalid_referral: 400,
  busy: 503,
  rate_limited: 429,
  unavailable: 503,
}

type Ctx = { params: Promise<{ slug: string }> }

/** Every response, including errors, carries the full Actions header set and is never cached. */
function respond(
  body: unknown,
  status: number,
  extra: Record<string, string> = {},
): Response {
  return Response.json(body, {
    status,
    headers: { ...ACTIONS_HEADERS, 'Cache-Control': 'no-store', ...extra },
  })
}

/** Actions error body: `message` per the spec, plus the request id. */
function actionError(
  requestId: string,
  message: string,
  status: number,
  extra: Record<string, string> = {},
): Response {
  const body: ActionError & { requestId: string } = { message, requestId }
  return respond(body, status, extra)
}

/** Unknown fields are rejected. */
const bodySchema = z.object({ account: z.string().min(1).max(64) }).strict()

function clientIp(request: NextRequest): string {
  const forwarded = request.headers
    .get('x-forwarded-for')
    ?.split(',')[0]
    ?.trim()
  return forwarded || request.headers.get('x-real-ip')?.trim() || 'unknown'
}

/** Optional `?ref=` code. The pipeline validates it and only uses it for a NEW_EXPLORER. */
function referralFromQuery(request: NextRequest): string | undefined {
  const ref = request.nextUrl.searchParams.get('ref')?.trim()
  return ref ? ref.slice(0, 64) : undefined
}

function limited(requestId: string, retryAfterSeconds: number): Response {
  return actionError(
    requestId,
    errorCopy('rate_limited', { n: retryAfterSeconds }),
    429,
    {
      'Retry-After': String(retryAfterSeconds),
    },
  )
}

/** Public origin as the caller sees it: forwarded host and proto first, so tunnels and proxies get their own URLs. */
function publicOrigin(request: NextRequest): string {
  const h = request.headers
  const host =
    h.get('x-forwarded-host')?.split(',')[0]?.trim() || h.get('host')?.trim()
  if (!host || !/^[A-Za-z0-9.\-[\]:]+$/.test(host))
    return request.nextUrl.origin
  const proto = h.get('x-forwarded-proto')?.split(',')[0]?.trim()
  const scheme =
    proto === 'http' || proto === 'https'
      ? proto
      : request.nextUrl.protocol.replace(':', '')
  return `${scheme}://${host}`
}

type DropPublic = {
  title: string
  description: string
  type: string
  basePriceLamports: bigint
  imageSha256: string | null
}

/** Public fields only. The Gated_Secret columns are never selected. */
async function loadDrop(
  slug: string,
): Promise<{ ok: true; drop: DropPublic | null } | { ok: false }> {
  if (!isValidSlug(slug)) return { ok: true, drop: null }
  const res = await dbTry('actions.loadDrop', async () => {
    const { prisma } = await import('@/lib/prisma')
    return prisma.drop.findUnique({
      where: { slug },
      select: {
        title: true,
        description: true,
        type: true,
        status: true,
        basePriceLamports: true,
        imageSha256: true,
        deletedAt: true,
      },
    })
  })
  if (!res.ok) return { ok: false }
  const row = res.value
  if (!row || row.deletedAt || row.status === 'PENDING')
    return { ok: true, drop: null }
  return {
    ok: true,
    drop: {
      title: row.title,
      description: row.description,
      type: row.type,
      basePriceLamports: row.basePriceLamports,
      imageSha256: row.imageSha256 ?? null,
    },
  }
}

export async function OPTIONS(): Promise<Response> {
  return new Response(null, { status: 204, headers: { ...ACTIONS_HEADERS } })
}

export async function GET(request: NextRequest, ctx: Ctx): Promise<Response> {
  const requestId = await newRequestId()
  try {
    const { slug } = await ctx.params
    const found = await loadDrop(slug)
    if (!found.ok)
      return actionError(requestId, errorCopy('service_unavailable'), 503, {
        'Retry-After': '30',
      })
    if (!found.drop)
      return actionError(requestId, "We couldn't find that drop.", 404)
    const { drop } = found

    // Carry a shared referral code through to the POST so the link keeps working.
    const ref = referralFromQuery(request)
    const href = `/api/actions/drop/${encodeURIComponent(slug)}${ref ? `?ref=${encodeURIComponent(ref)}` : ''}`
    const price =
      drop.basePriceLamports > 0n
        ? `Listed price: ${formatSol(drop.basePriceLamports)} SOL of test funds.`
        : 'This drop is free for verified wallets.'
    const iconPath = drop.imageSha256 ? imageUrl(drop.imageSha256) : ICON_PATH
    const body: ActionGetResponse = {
      type: 'action',
      icon: new URL(iconPath, publicOrigin(request)).toString(),
      title: drop.title,
      label: 'Verify Humanity & Claim',
      description: `${drop.description}\n\n${price}\n\n${CONSENT_NOTICE}\n\n${ATTRIBUTION_TEXT}`,
      links: {
        actions: [
          {
            type: 'transaction',
            label: 'Verify Humanity & Claim',
            href,
          },
        ],
      },
    }
    return respond(body, 200)
  } catch {
    return actionError(requestId, errorCopy('service_unavailable'), 503, {
      'Retry-After': '30',
    })
  }
}

export async function POST(request: NextRequest, ctx: Ctx): Promise<Response> {
  const requestId = await newRequestId()
  try {
    const { slug } = await ctx.params

    const text = await readBodyText(request, MAX_BODY_BYTES)
    if (text === null)
      return actionError(requestId, 'Request body is too large.', 413)
    let json: unknown
    try {
      json = JSON.parse(text)
    } catch {
      return actionError(requestId, 'Request body must be valid JSON.', 400)
    }
    const parsed = bodySchema.safeParse(json)
    if (!parsed.success)
      return actionError(
        requestId,
        'Request body must be { "account": string }.',
        400,
      )
    const account = parsed.data.account
    if (!isValidWallet(account))
      return actionError(requestId, errorCopy('invalid_wallet'), 400)
    const ip = clientIp(request)
    const ipLimit = await consumeRateLimit({
      scope: 'actions-ip',
      subject: ip,
      limit: IP_LIMIT,
      windowSeconds: IP_WINDOW_SECONDS,
    })
    if (!ipLimit.allowed) return limited(requestId, ipLimit.retryAfterSeconds)
    const accountLimit = await consumeRateLimit({
      scope: 'actions-account',
      subject: account,
      limit: ACCOUNT_LIMIT,
      windowSeconds: ACCOUNT_WINDOW_SECONDS,
    })
    if (!accountLimit.allowed)
      return limited(requestId, accountLimit.retryAfterSeconds)

    // The pipeline reports an unknown drop as drop_not_found (404).
    const result = await runClaimPipeline({
      wallet: account,
      dropSlug: slug,
      source: 'BLINK', // the proof source for Actions (the pipeline has no separate ACTION value)
      requestId,
      ipHash: createHash('sha256').update(ip).digest('hex'),
      referralCode: referralFromQuery(request),
    })

    if (result.status === 'ok') {
      const body: ActionPostResponse = {
        type: 'transaction',
        transaction: result.transactionBase64,
        message: result.message,
      }
      return respond(body, 200)
    }

    const extra: Record<string, string> = {}
    if (result.retryAfterSeconds !== undefined)
      extra['Retry-After'] = String(result.retryAfterSeconds)
    else if (result.reason === 'unavailable') extra['Retry-After'] = '30'
    return actionError(
      requestId,
      result.message,
      REFUSAL_STATUS[result.reason],
      extra,
    )
  } catch {
    // Includes database outages from the rate limiter: fail closed, no transaction.
    return actionError(requestId, errorCopy('verification_unavailable'), 503, {
      'Retry-After': '30',
    })
  }
}
