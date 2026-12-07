import 'server-only'
import { createHash } from 'node:crypto'
import type { NextRequest } from 'next/server'
import { auth } from '@/auth'
import { errorCopy } from '@/lib/copy'
import { dbTry, StoreUnavailableError } from '@/lib/db'
import { prisma } from '@/lib/prisma'
import { consumeRateLimit } from '@/lib/rate-limit'
import { apiError, errorResponse, newRequestId } from '@/lib/request'
import { CALL_SELECT, toSummary } from '@/lib/verify'

const NO_STORE = { 'Cache-Control': 'no-store' } as const
const READ_LIMIT = { limit: 60, windowSeconds: 60 } as const
/** Proof ids are cuids: lowercase letters and digits only. */
const ID_PATTERN = /^[a-z0-9]{10,40}$/

function clientIp(request: NextRequest): string {
  const forwarded = request.headers.get('x-forwarded-for')?.split(',')[0]?.trim()
  return forwarded || request.headers.get('x-real-ip')?.trim() || 'unknown'
}

/**
 * Read-only proof summary for the Proof_Drawer.
 *
 * Privacy (R23.2, R23.3, R23.4):
 * - The summary comes from `toSummary` over `CALL_SELECT`, so it carries hashes and timestamps
 *   but never `bodySnapshot`, derived inputs, attestations, user ids or IP data.
 * - A SIMULATOR proof is a demonstration made by an anonymous visitor, so anyone holding its
 *   unguessable id can read it until it expires (24 hours).
 * - Every other proof (WEB, BLINK, WIDGET) belongs to its wallet and is returned only to a
 *   session for that same wallet.
 * - A missing, expired or not-permitted proof gives the same 404, so the route does not
 *   reveal which ids exist.
 */
export async function GET(
  request: NextRequest,
  ctx: { params: Promise<{ id: string }> },
): Promise<Response> {
  const requestId = await newRequestId()
  try {
    const { id } = await ctx.params
    const notFound = () => apiError(requestId, 'not_found', 404, 'Proof not found.', NO_STORE)
    if (!ID_PATTERN.test(id)) return notFound()

    try {
      const subject = createHash('sha256').update(clientIp(request)).digest('hex')
      const res = await consumeRateLimit({ scope: 'proof-read', subject, ...READ_LIMIT })
      if (!res.allowed) {
        return apiError(
          requestId,
          'rate_limited',
          429,
          errorCopy('rate_limited', { n: res.retryAfterSeconds }),
          { ...NO_STORE, 'Retry-After': String(res.retryAfterSeconds) },
        )
      }
    } catch (cause) {
      if (cause instanceof StoreUnavailableError) {
        return apiError(requestId, 'service_unavailable', 503, errorCopy('service_unavailable'), {
          ...NO_STORE,
          'Retry-After': '30',
        })
      }
      throw cause
    }

    const found = await dbTry('proofs.get', () =>
      prisma.verificationProof.findFirst({
        where: { id, expiresAt: { gt: new Date() } },
        include: { calls: { select: CALL_SELECT } },
      }),
    )
    if (!found.ok) {
      return apiError(requestId, 'service_unavailable', 503, errorCopy('service_unavailable'), {
        ...NO_STORE,
        'Retry-After': '30',
      })
    }
    const row = found.value
    if (!row) return notFound()

    if (row.source !== 'SIMULATOR') {
      const session = await auth()
      if (session?.user?.walletAddress !== row.walletAddress) return notFound()
    }

    return Response.json({ requestId, proof: toSummary(row) }, { headers: NO_STORE })
  } catch (err) {
    return errorResponse(requestId, err)
  }
}
