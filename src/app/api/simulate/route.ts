import 'server-only'
import { readBodyText } from '@/lib/body'
import { createHash } from 'node:crypto'
import type { NextRequest } from 'next/server'
import bs58 from 'bs58'
import nacl from 'tweetnacl'
import { z } from 'zod'
import { errorCopy } from '@/lib/copy'
import { StoreUnavailableError } from '@/lib/db'
import { consumeRateLimit } from '@/lib/rate-limit'
import { apiError, errorResponse, newRequestId } from '@/lib/request'
import { isValidWallet, verifyWallet } from '@/lib/verify'

// This route deliberately imports no program client and no Drop counters (R18.5).

const MAX_BODY_BYTES = 4096
const MAX_WALLETS = 5
const RUN_LIMIT_MINUTE = { limit: 1, windowSeconds: 60 } as const
const RUN_LIMIT_HOUR = { limit: 10, windowSeconds: 3600 } as const
const NO_STORE = { 'Cache-Control': 'no-store' } as const

/** Unknown fields are rejected. */
const bodySchema = z
  .object({
    dropSlug: z.string().min(1).max(64).optional(),
    wallets: z.array(z.string().min(1).max(64)).optional(),
  })
  .strict()

function clientIp(request: NextRequest): string {
  const forwarded = request.headers.get('x-forwarded-for')?.split(',')[0]?.trim()
  return forwarded || request.headers.get('x-real-ip')?.trim() || 'unknown'
}

/** Five fresh public keys. Secret keys are zeroed before this returns. */
function generatePublicKeys(count: number): string[] {
  const keys: string[] = []
  for (let i = 0; i < count; i++) {
    const pair = nacl.sign.keyPair()
    keys.push(bs58.encode(pair.publicKey))
    pair.secretKey.fill(0)
  }
  return keys
}

type Row =
  | {
      wallet: string
      label: 'Simulated test wallet'
      status: 'ok'
      score: number
      verdict: string
      plainStatus: string
      proofId: string
      reused: boolean
      callsUsed: number
    }
  | {
      wallet: string
      label: 'Simulated test wallet'
      status: 'unavailable'
      message: 'Lookup unavailable'
    }

export async function POST(request: NextRequest): Promise<Response> {
  const requestId = await newRequestId()
  try {
    const text = await readBodyText(request, MAX_BODY_BYTES)
    if (text === null) return apiError(requestId, 'body_too_large', 413, 'Request body is too large.')
    let json: unknown = {}
    if (text.trim() !== '') {
      try {
        json = JSON.parse(text)
      } catch {
        return apiError(requestId, 'invalid_body', 400, 'Request body must be valid JSON.', NO_STORE)
      }
    }
    const parsed = bodySchema.safeParse(json)
    if (!parsed.success) {
      return apiError(
        requestId,
        'invalid_body',
        400,
        'Request body must be { "dropSlug"?: string, "wallets"?: string[] }.',
        NO_STORE,
      )
    }

    const supplied = [...new Set((parsed.data.wallets ?? []).map((w) => w.trim()))]
    if (supplied.length > MAX_WALLETS) {
      return apiError(requestId, 'too_many_wallets', 400, `Send at most ${MAX_WALLETS} wallet addresses.`, NO_STORE)
    }
    if (supplied.some((w) => !isValidWallet(w))) {
      return apiError(requestId, 'invalid_wallet', 400, errorCopy('invalid_wallet'), NO_STORE)
    }

    // One run per minute and 10 per hour per hashed IP. Fails closed.
    const ipHash = createHash('sha256').update(clientIp(request)).digest('hex')
    try {
      for (const [scope, lim] of [
        ['simulate-minute', RUN_LIMIT_MINUTE],
        ['simulate-hour', RUN_LIMIT_HOUR],
      ] as const) {
        const res = await consumeRateLimit({ scope, subject: ipHash, ...lim })
        if (!res.allowed) {
          return apiError(
            requestId,
            'rate_limited',
            429,
            errorCopy('rate_limited', { n: res.retryAfterSeconds }),
            { ...NO_STORE, 'Retry-After': String(res.retryAfterSeconds) },
          )
        }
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

    const wallets = supplied.length > 0 ? supplied : generatePublicKeys(MAX_WALLETS)
    // Separate subject so the simulator does not spend the claim flow's per-IP verify budget.
    const verifyIpHash = createHash('sha256').update(`simulate:${ipHash}`).digest('hex')

    const settled = await Promise.allSettled(
      wallets.map((wallet) =>
        verifyWallet({ wallet, source: 'SIMULATOR', requestId, ipHash: verifyIpHash }),
      ),
    )

    let callsUsed = 0
    const rows: Row[] = settled.map((s, i) => {
      const wallet = wallets[i]!
      const base = { wallet, label: 'Simulated test wallet' } as const
      if (s.status === 'fulfilled' && s.value.status === 'ok') {
        const { proof, reused } = s.value
        // A reused proof made no CoinGecko call in this run.
        const used = reused ? 0 : proof.calls.length
        callsUsed += used
        return {
          ...base,
          status: 'ok',
          score: proof.score,
          verdict: proof.verdict,
          plainStatus: proof.plainStatus,
          proofId: proof.id,
          reused,
          callsUsed: used,
        }
      }
      return { ...base, status: 'unavailable', message: 'Lookup unavailable' }
    })

    return Response.json(
      { requestId, dropSlug: parsed.data.dropSlug ?? null, generated: supplied.length === 0, rows, callsUsed },
      { headers: NO_STORE },
    )
  } catch (err) {
    return errorResponse(requestId, err)
  }
}
