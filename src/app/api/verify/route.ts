import 'server-only'
import { readBodyText } from '@/lib/body'
import { createHash } from 'node:crypto'
import type { NextRequest } from 'next/server'
import { z } from 'zod'
import { auth } from '@/auth'
import { errorCopy } from '@/lib/copy'
import { apiError, errorResponse, newRequestId } from '@/lib/request'
import { verifyWallet } from '@/lib/verify'

const MAX_BODY_BYTES = 8192

/** Unknown fields are rejected. Wallet validity is checked by `verifyWallet`. */
const bodySchema = z
  .object({
    wallet: z.string().min(1).max(64),
    dropSlug: z.string().min(1).max(64).optional(),
    consent: z.boolean().optional(),
  })
  .strict()

function clientIp(request: NextRequest): string {
  const forwarded = request.headers.get('x-forwarded-for')?.split(',')[0]?.trim()
  return forwarded || request.headers.get('x-real-ip')?.trim() || 'unknown'
}

const NO_STORE = { 'Cache-Control': 'no-store' } as const

export async function POST(request: NextRequest): Promise<Response> {
  const requestId = await newRequestId()
  try {
    const session = await auth()
    const userId = session?.user?.id
    if (!userId) {
      return apiError(requestId, 'unauthorized', 401, 'Sign in with your wallet to verify.', NO_STORE)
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
      return apiError(
        requestId,
        'invalid_body',
        400,
        'Request body must be { "wallet": string, "dropSlug"?: string, "consent"?: boolean }.',
        NO_STORE,
      )
    }

    const result = await verifyWallet({
      wallet: parsed.data.wallet,
      source: 'WEB',
      requestId,
      ipHash: createHash('sha256').update(clientIp(request)).digest('hex'),
      userId,
    })

    switch (result.status) {
      case 'ok':
        return Response.json(
          {
            requestId,
            reused: result.reused,
            plainStatus: result.proof.plainStatus,
            proof: result.proof,
          },
          { headers: NO_STORE },
        )
      case 'invalid_wallet':
        return apiError(requestId, 'invalid_wallet', 400, errorCopy('invalid_wallet'), NO_STORE)
      case 'rate_limited':
        return apiError(
          requestId,
          'rate_limited',
          429,
          errorCopy('rate_limited', { n: result.retryAfterSeconds }),
          { ...NO_STORE, 'Retry-After': String(result.retryAfterSeconds) },
        )
      case 'busy':
        return apiError(
          requestId,
          'busy',
          503,
          errorCopy('busy', { n: result.retryAfterSeconds }),
          { ...NO_STORE, 'Retry-After': String(result.retryAfterSeconds) },
        )
      case 'unavailable':
        if (result.reason === 'store') {
          return apiError(requestId, 'service_unavailable', 503, errorCopy('service_unavailable'), {
            ...NO_STORE,
            'Retry-After': '30',
          })
        }
        return apiError(
          requestId,
          'verification_unavailable',
          503,
          errorCopy('verification_unavailable'),
          { ...NO_STORE, 'Retry-After': '30' },
        )
    }
  } catch (err) {
    return errorResponse(requestId, err)
  }
}
