import 'server-only'
import type { NextRequest } from 'next/server'
import { z } from 'zod'
import { auth } from '@/auth'
import { readBodyText } from '@/lib/body'
import { errorCopy } from '@/lib/copy'
import { consumeRateLimit } from '@/lib/rate-limit'
import { issueReferral } from '@/lib/referrals'
import { apiError, errorResponse, newRequestId } from '@/lib/request'

const MAX_BODY_BYTES = 1024
const WALLET_LIMIT = 20
const WALLET_WINDOW_SECONDS = 60 * 60
const NO_STORE = { 'Cache-Control': 'no-store' } as const

const bodySchema = z.object({ dropSlug: z.string().min(1).max(64) }).strict()

/** Issues a referral code to a wallet that holds a Verified Human receipt for the Drop. */
export async function POST(request: NextRequest): Promise<Response> {
  const requestId = await newRequestId()
  try {
    const session = await auth()
    const wallet = session?.user?.walletAddress
    if (!session?.user?.id || !wallet) {
      return apiError(requestId, 'unauthorized', 401, 'Sign in with your wallet to get a referral code.', NO_STORE)
    }

    const text = await readBodyText(request, MAX_BODY_BYTES)
    if (text === null) return apiError(requestId, 'body_too_large', 413, 'Request body is too large.')
    let json: unknown
    try {
      json = JSON.parse(text)
    } catch {
      return apiError(requestId, 'invalid_body', 400, 'Request body must be valid JSON.', NO_STORE)
    }
    const parsed = bodySchema.safeParse(json)
    if (!parsed.success) {
      return apiError(requestId, 'invalid_body', 400, 'Request body must be { "dropSlug": string }.', NO_STORE)
    }

    const limit = await consumeRateLimit({
      scope: 'referral-issue-wallet',
      subject: wallet,
      limit: WALLET_LIMIT,
      windowSeconds: WALLET_WINDOW_SECONDS,
    })
    if (!limit.allowed) {
      return apiError(
        requestId,
        'rate_limited',
        429,
        errorCopy('rate_limited', { n: limit.retryAfterSeconds }),
        { ...NO_STORE, 'Retry-After': String(limit.retryAfterSeconds) },
      )
    }

    const result = await issueReferral({ wallet, dropSlug: parsed.data.dropSlug })
    switch (result.status) {
      case 'ok':
        return Response.json(
          { requestId, code: result.referral.code, expiresAt: result.referral.expiresAt.toISOString() },
          { headers: NO_STORE },
        )
      case 'drop_not_found':
        return apiError(requestId, 'drop_not_found', 404, "We couldn't find that drop.", NO_STORE)
      case 'not_eligible':
        return apiError(
          requestId,
          'not_eligible',
          403,
          'Only a wallet that claimed this drop as a verified human can share referral codes.',
          NO_STORE,
        )
      case 'limit_reached':
        return apiError(
          requestId,
          'limit_reached',
          409,
          `You have already made ${result.limit} referral codes for this drop.`,
          NO_STORE,
        )
    }
  } catch (err) {
    return errorResponse(requestId, err)
  }
}
