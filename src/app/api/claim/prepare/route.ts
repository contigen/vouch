import 'server-only'
import { readBodyText } from '@/lib/body'
import { createHash } from 'node:crypto'
import type { NextRequest } from 'next/server'
import { z } from 'zod'
import { auth } from '@/auth'
import { runClaimPipeline, type ClaimRefusalReason } from '@/lib/claim-pipeline'
import { errorCopy } from '@/lib/copy'
import { consumeRateLimit } from '@/lib/rate-limit'
import { apiError, errorResponse, newRequestId } from '@/lib/request'

const MAX_BODY_BYTES = 8192
const IP_LIMIT = 10
const IP_WINDOW_SECONDS = 60
/** Generous on purpose: cancelling the wallet prompt and retrying must not lock a user out. */
const WALLET_LIMIT = 30
const WALLET_WINDOW_SECONDS = 60 * 60

/** Unknown fields are rejected. */
const bodySchema = z
  .object({
    proofId: z.string().min(1).max(64),
    dropSlug: z.string().min(1).max(64),
    referral: z.string().min(1).max(64).optional(),
  })
  .strict()

const NO_STORE = { 'Cache-Control': 'no-store' } as const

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

function clientIp(request: NextRequest): string {
  const forwarded = request.headers
    .get('x-forwarded-for')
    ?.split(',')[0]
    ?.trim()
  return forwarded || request.headers.get('x-real-ip')?.trim() || 'unknown'
}

function limited(requestId: string, retryAfterSeconds: number): Response {
  return apiError(
    requestId,
    'rate_limited',
    429,
    errorCopy('rate_limited', { n: retryAfterSeconds }),
    { ...NO_STORE, 'Retry-After': String(retryAfterSeconds) },
  )
}

export async function POST(request: NextRequest): Promise<Response> {
  const requestId = await newRequestId()
  try {
    const session = await auth()
    const userId = session?.user?.id
    const wallet = session?.user?.walletAddress
    if (!userId || !wallet) {
      return apiError(
        requestId,
        'unauthorized',
        401,
        'Sign in with your wallet to claim.',
        NO_STORE,
      )
    }

    const text = await readBodyText(request, MAX_BODY_BYTES)
    if (text === null)
      return apiError(
        requestId,
        'body_too_large',
        413,
        'Request body is too large.',
      )
    let json: unknown
    try {
      json = JSON.parse(text)
    } catch {
      return apiError(
        requestId,
        'invalid_body',
        400,
        'Request body must be valid JSON.',
        NO_STORE,
      )
    }
    const parsed = bodySchema.safeParse(json)
    if (!parsed.success) {
      return apiError(
        requestId,
        'invalid_body',
        400,
        'Request body must be { "proofId": string, "dropSlug": string, "referral"?: string }.',
        NO_STORE,
      )
    }

    const ip = clientIp(request)
    const ipLimit = await consumeRateLimit({
      scope: 'claim-prepare-ip',
      subject: ip,
      limit: IP_LIMIT,
      windowSeconds: IP_WINDOW_SECONDS,
    })
    if (!ipLimit.allowed) return limited(requestId, ipLimit.retryAfterSeconds)
    const walletLimit = await consumeRateLimit({
      scope: 'claim-prepare-wallet',
      subject: wallet,
      limit: WALLET_LIMIT,
      windowSeconds: WALLET_WINDOW_SECONDS,
    })
    if (!walletLimit.allowed)
      return limited(requestId, walletLimit.retryAfterSeconds)

    // The wallet comes from the session, never from the body. The proof is looked up
    // (or created) by the pipeline for that wallet, so a client proofId is not trusted.
    const result = await runClaimPipeline({
      wallet,
      dropSlug: parsed.data.dropSlug,
      source: 'WEB',
      requestId,
      ipHash: createHash('sha256').update(ip).digest('hex'),
      userId,
      referralCode: parsed.data.referral,
    })

    if (result.status === 'ok') {
      return Response.json(
        {
          requestId,
          transactionBase64: result.transactionBase64,
          message: result.message,
          offer: {
            ...result.offer,
            priceLamports: result.offer.priceLamports.toString(),
            bondLamports: result.offer.bondLamports.toString(),
            requiredLamports: result.offer.requiredLamports.toString(),
          },
          proofId: result.proofId,
          expiresAt: result.expiresAt,
        },
        { headers: NO_STORE },
      )
    }

    const headers: Record<string, string> = { ...NO_STORE }
    if (result.retryAfterSeconds !== undefined) {
      headers['Retry-After'] = String(result.retryAfterSeconds)
    } else if (result.reason === 'unavailable') {
      headers['Retry-After'] = '30'
    }
    return apiError(
      requestId,
      result.reason,
      REFUSAL_STATUS[result.reason],
      result.message,
      headers,
    )
  } catch (err) {
    return errorResponse(requestId, err)
  }
}
