import 'server-only'
import type { NextRequest } from 'next/server'
import { z } from 'zod'
import { guardRate } from '@/lib/api-guard'
import { readBodyText } from '@/lib/body'
import { errorCopy, siwsCopy } from '@/lib/copy'
import { dbTry } from '@/lib/db'
import { prisma } from '@/lib/prisma'
import {
  apiError,
  clientIp,
  errorResponse,
  newRequestId,
  NO_STORE,
} from '@/lib/request'
import { SiwsError, isValidAddress, issueNonce, widgetResources } from '@/lib/siws'
import { normalizeOrigin, originAllowed } from '@/lib/widget'

const MAX_BODY_BYTES = 2048

const bodySchema = z
  .object({
    address: z.string().min(1).max(64),
    site: z.string().min(1).max(64),
    /** Origin of the host page that embeds the widget. */
    origin: z.string().min(1).max(256),
  })
  .strict()

/**
 * Issues a SIWS nonce for the widget. The message to sign names the Vouch host (the iframe's
 * origin) and carries the site key and host origin as Resources, so a signature made for one
 * site cannot be replayed on another. No cookie or session is involved.
 */
export async function POST(request: NextRequest): Promise<Response> {
  const requestId = await newRequestId()
  try {
    const limited = await guardRate(
      requestId,
      'widget-nonce-ip',
      clientIp(request),
      10,
      60,
    )
    if (limited) return limited

    const text = await readBodyText(request, MAX_BODY_BYTES)
    if (text === null)
      return apiError(requestId, 'body_too_large', 413, 'Request body is too large.')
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
        'Request body must be { "address": string, "site": string, "origin": string }.',
        NO_STORE,
      )
    }
    const { address, site: siteKey, origin } = parsed.data
    if (!isValidAddress(address)) {
      return apiError(requestId, 'invalid_wallet', 400, errorCopy('invalid_wallet'), NO_STORE)
    }

    const siteRes = await dbTry('widget.nonce.site', () =>
      prisma.reputationSite.findUnique({ where: { siteKey } }),
    )
    if (!siteRes.ok) throw siteRes.error
    const site = siteRes.value
    const hostOrigin = normalizeOrigin(origin)
    if (!site || !hostOrigin || !originAllowed(hostOrigin, site.allowedOrigins)) {
      return apiError(
        requestId,
        'origin_not_allowed',
        403,
        'This site is not registered for that origin.',
        NO_STORE,
      )
    }

    try {
      const issued = await issueNonce(
        address,
        new Date(),
        request.headers,
        widgetResources(site.siteKey, hostOrigin),
      )
      return Response.json(issued, { headers: NO_STORE })
    } catch (err) {
      if (err instanceof SiwsError && err.code === 'service_unavailable') {
        return apiError(
          requestId,
          'service_unavailable',
          503,
          siwsCopy('service_unavailable'),
          { ...NO_STORE, 'Retry-After': '30' },
        )
      }
      throw err
    }
  } catch (err) {
    return errorResponse(requestId, err)
  }
}
