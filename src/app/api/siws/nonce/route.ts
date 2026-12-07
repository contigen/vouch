import 'server-only'
import type { NextRequest } from 'next/server'
import { readBodyText } from '@/lib/body'
import { z } from 'zod'
import { errorCopy, siwsCopy } from '@/lib/copy'
import { consumeRateLimit } from '@/lib/rate-limit'
import { apiError, errorResponse, newRequestId } from '@/lib/request'
import { SiwsError, isValidAddress, issueNonce } from '@/lib/siws'

const MAX_BODY_BYTES = 8192
const LIMIT_PER_WINDOW = 10
const WINDOW_SECONDS = 60

const bodySchema = z.object({ address: z.string().min(1).max(64) }).strict()

function clientIp(request: NextRequest): string {
  const forwarded = request.headers
    .get('x-forwarded-for')
    ?.split(',')[0]
    ?.trim()
  return forwarded || request.headers.get('x-real-ip')?.trim() || 'unknown'
}

/** Returns the seconds to wait when the limit is reached, or null when allowed. Throws when the store is down. */
async function reserveNonceSlot(ip: string, now: Date): Promise<number | null> {
  const result = await consumeRateLimit({
    scope: 'siws-nonce',
    subject: ip,
    limit: LIMIT_PER_WINDOW,
    windowSeconds: WINDOW_SECONDS,
    now,
  })
  return result.allowed ? null : result.retryAfterSeconds
}

export async function POST(request: NextRequest): Promise<Response> {
  const requestId = await newRequestId()
  try {
    const text = await readBodyText(request, MAX_BODY_BYTES)
    if (text === null) return apiError(requestId, 'body_too_large', 413, 'Request body is too large.')
    let json: unknown
    try {
      json = JSON.parse(text)
    } catch {
      return apiError(
        requestId,
        'invalid_body',
        400,
        'Request body must be valid JSON.',
      )
    }
    const parsed = bodySchema.safeParse(json)
    if (!parsed.success) {
      return apiError(
        requestId,
        'invalid_body',
        400,
        'Request body must be { "address": string }.',
      )
    }
    const { address } = parsed.data
    if (!isValidAddress(address)) {
      return apiError(
        requestId,
        'invalid_wallet',
        400,
        errorCopy('invalid_wallet'),
      )
    }

    let retryAfter: number | null
    try {
      retryAfter = await reserveNonceSlot(clientIp(request), new Date())
    } catch {
      return apiError(
        requestId,
        'service_unavailable',
        503,
        siwsCopy('service_unavailable'),
        {
          'Retry-After': '30',
        },
      )
    }
    if (retryAfter !== null) {
      return apiError(
        requestId,
        'rate_limited',
        429,
        errorCopy('rate_limited', { n: retryAfter }),
        { 'Retry-After': String(retryAfter) },
      )
    }

    try {
      const issued = await issueNonce(address, new Date(), request.headers)
      return Response.json(issued, { headers: { 'Cache-Control': 'no-store' } })
    } catch (err) {
      if (err instanceof SiwsError && err.code === 'service_unavailable') {
        return apiError(
          requestId,
          'service_unavailable',
          503,
          siwsCopy('service_unavailable'),
          {
            'Retry-After': '30',
          },
        )
      }
      throw err
    }
  } catch (err) {
    return errorResponse(requestId, err)
  }
}
