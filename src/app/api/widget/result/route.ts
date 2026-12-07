import 'server-only'
import { createHash } from 'node:crypto'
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
import { SiwsError, verifySignedNonce, widgetResources } from '@/lib/siws'
import { verifyWallet } from '@/lib/verify'
import {
  buildPayload,
  normalizeOrigin,
  originAllowed,
  signPayload,
} from '@/lib/widget'

const MAX_BODY_BYTES = 2048

const bodySchema = z
  .object({
    site: z.string().min(1).max(64),
    /** Origin of the host page that embeds the widget. */
    origin: z.string().min(1).max(256),
    /** Wallet that signed the widget message. */
    wallet: z.string().min(1).max(64),
    nonce: z.string().min(1).max(64),
    /** Base64 ed25519 signature over the message from /api/widget/nonce. */
    signature: z.string().min(1).max(128),
  })
  .strict()

/**
 * Issues a signed widget result for a wallet that proves ownership with a signed, single-use
 * nonce in the request body. No cookie or Auth.js session is used, so it works in a cross-site
 * iframe. The signed message names the site and host origin, so it cannot be replayed on another
 * site. The host origin must be registered for the site (R20.7). If verification is unavailable the response carries no verdict (R20.5).
 */
export async function POST(request: NextRequest): Promise<Response> {
  const requestId = await newRequestId()
  try {
    const ip = clientIp(request)
    const limited = await guardRate(requestId, 'widget-result-ip', ip, 30, 3600)
    if (limited) return limited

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
        'Request body must be { "site", "origin", "wallet", "nonce", "signature" }.',
        NO_STORE,
      )
    }

    // A database failure throws StoreUnavailableError, which errorResponse maps to 503.
    const siteRes = await dbTry('widget.result.site', () =>
      prisma.reputationSite.findUnique({
        where: { siteKey: parsed.data.site },
      }),
    )
    if (!siteRes.ok) throw siteRes.error
    const site = siteRes.value
    // Unknown site and unregistered origin are indistinguishable to the caller.
    if (!site || !originAllowed(parsed.data.origin, site.allowedOrigins)) {
      return apiError(
        requestId,
        'origin_not_allowed',
        403,
        'This site is not registered for that origin.',
        NO_STORE,
      )
    }
    // A request from a browser must come from the host origin or from Vouch itself (the iframe).
    const header = request.headers.get('origin')
    if (header) {
      const o = normalizeOrigin(header)
      if (
        o !== request.nextUrl.origin &&
        !originAllowed(header, site.allowedOrigins)
      ) {
        return apiError(
          requestId,
          'origin_not_allowed',
          403,
          'This site is not registered for that origin.',
          NO_STORE,
        )
      }
    }

    // Proof of wallet ownership. The expected message carries this site and origin, so a
    // signature made for another site fails here. The nonce is consumed only when it is valid.
    let wallet: string
    try {
      wallet = await verifySignedNonce(
        {
          address: parsed.data.wallet,
          nonce: parsed.data.nonce,
          signature: parsed.data.signature,
        },
        new Date(),
        request.headers,
        widgetResources(site.siteKey, normalizeOrigin(parsed.data.origin) ?? ''),
      )
    } catch (err) {
      if (!(err instanceof SiwsError)) throw err
      if (err.code === 'service_unavailable') {
        return apiError(
          requestId,
          'service_unavailable',
          503,
          siwsCopy('service_unavailable'),
          { ...NO_STORE, 'Retry-After': '30' },
        )
      }
      return apiError(requestId, err.code, 401, siwsCopy(err.code), NO_STORE)
    }

    const result = await verifyWallet({
      wallet,
      source: 'WIDGET',
      requestId,
      ipHash: createHash('sha256').update(ip).digest('hex'),
    })

    switch (result.status) {
      case 'ok': {
        const nowSeconds = Math.floor(Date.now() / 1000)
        const payload = buildPayload({
          site: site.siteKey,
          wallet,
          verdict: result.proof.verdict,
          score: result.proof.score,
          nowSeconds,
        })
        const { token, id, signature } = signPayload(payload)
        const stored = await dbTry('widget_result_create', () =>
          prisma.widgetResult.create({
            data: {
              id,
              siteId: site.id,
              walletAddress: wallet,
              verdict: payload.verdict,
              band: payload.band,
              issuedAt: new Date(payload.iat * 1000),
              expiresAt: new Date(payload.exp * 1000),
              signature,
            },
          }),
        )
        if (!stored.ok) {
          return apiError(
            requestId,
            'service_unavailable',
            503,
            errorCopy('service_unavailable'),
            {
              ...NO_STORE,
              'Retry-After': '30',
            },
          )
        }
        return Response.json(
          { requestId, state: 'ok', token, result: payload },
          { headers: NO_STORE },
        )
      }
      case 'unavailable':
        // Distinct state, no verdict (R20.5).
        return Response.json(
          { requestId, state: 'unavailable' },
          { headers: { ...NO_STORE, 'Retry-After': '30' } },
        )
      case 'invalid_wallet':
        return apiError(
          requestId,
          'invalid_wallet',
          400,
          errorCopy('invalid_wallet'),
          NO_STORE,
        )
      case 'rate_limited':
        return apiError(
          requestId,
          'rate_limited',
          429,
          errorCopy('rate_limited', { n: result.retryAfterSeconds }),
          {
            ...NO_STORE,
            'Retry-After': String(result.retryAfterSeconds),
          },
        )
      case 'busy':
        return apiError(
          requestId,
          'busy',
          503,
          errorCopy('busy', { n: result.retryAfterSeconds }),
          {
            ...NO_STORE,
            'Retry-After': String(result.retryAfterSeconds),
          },
        )
    }
  } catch (err) {
    return errorResponse(requestId, err)
  }
}
