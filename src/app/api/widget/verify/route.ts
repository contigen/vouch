import 'server-only'
import type { NextRequest } from 'next/server'
import { z } from 'zod'
import { guardRate } from '@/lib/api-guard'
import { readBodyText } from '@/lib/body'
import { sha256Hex } from '@/lib/crypto'
import { dbTry } from '@/lib/db'
import { prisma } from '@/lib/prisma'
import {
  apiError,
  clientIp,
  errorResponse,
  newRequestId,
  NO_STORE,
} from '@/lib/request'
import { openToken, secretMatches } from '@/lib/widget'

const MAX_BODY_BYTES = 4096

const bodySchema = z.object({ token: z.string().min(1).max(2048) }).strict()

/**
 * The host's server confirms a widget result: signature, expiry and single use (R20.3).
 * Authenticated with the site secret as a Bearer token. Server to server, so no CORS headers.
 */
export async function POST(request: NextRequest): Promise<Response> {
  const requestId = await newRequestId()
  try {
    const limited = await guardRate(
      requestId,
      'widget-verify-ip',
      clientIp(request),
      120,
      60,
    )
    if (limited) return limited

    const bearer = /^Bearer (.+)$/.exec(
      request.headers.get('authorization') ?? '',
    )?.[1]
    if (!bearer)
      return apiError(
        requestId,
        'unauthorized',
        401,
        'Missing site secret.',
        NO_STORE,
      )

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
        'Request body must be { "token": string }.',
        NO_STORE,
      )
    }

    const payload = openToken(parsed.data.token)
    if (!payload)
      return Response.json(
        { requestId, valid: false, reason: 'invalid' },
        { headers: NO_STORE },
      )

    // A database failure throws StoreUnavailableError, which errorResponse maps to 503.
    const siteRes = await dbTry('widget.verify.site', () =>
      prisma.reputationSite.findUnique({ where: { siteKey: payload.site } }),
    )
    if (!siteRes.ok) throw siteRes.error
    const site = siteRes.value
    if (!site || !secretMatches(bearer, site.secretHash)) {
      return apiError(
        requestId,
        'unauthorized',
        401,
        'Invalid site secret.',
        NO_STORE,
      )
    }

    const now = new Date()
    // Atomic single use: only one caller can flip consumedAt from null.
    const consumedRes = await dbTry('widget.verify.consume', () =>
      prisma.widgetResult.updateMany({
        where: {
          id: sha256Hex(parsed.data.token),
          siteId: site.id,
          consumedAt: null,
          expiresAt: { gt: now },
        },
        data: { consumedAt: now },
      }),
    )
    if (!consumedRes.ok) throw consumedRes.error
    if (consumedRes.value.count === 1) {
      return Response.json(
        { requestId, valid: true, result: payload },
        { headers: NO_STORE },
      )
    }

    const rowRes = await dbTry('widget.verify.lookup', () =>
      prisma.widgetResult.findFirst({
        where: { id: sha256Hex(parsed.data.token), siteId: site.id },
        select: { consumedAt: true, expiresAt: true },
      }),
    )
    if (!rowRes.ok) throw rowRes.error
    const row = rowRes.value
    const reason = !row ? 'invalid' : row.consumedAt ? 'consumed' : 'expired'
    return Response.json(
      { requestId, valid: false, reason },
      { headers: NO_STORE },
    )
  } catch (err) {
    return errorResponse(requestId, err)
  }
}
