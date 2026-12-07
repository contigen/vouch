import 'server-only'
import type { NextRequest } from 'next/server'
import { z } from 'zod'
import { guardRate } from '@/lib/api-guard'
import { quoteTicket } from '@/lib/quotes'
import { NO_STORE, apiError, clientIp, errorResponse, newRequestId } from '@/lib/request'
import { isValidWallet } from '@/lib/verify'

const MAX_TOKENS = 20
const LIMIT_PER_MINUTE = 10

const querySchema = z
  .object({
    ticket: z.string().regex(/^\d{1,19}$/),
    tokens: z.string().min(1).max(1024),
  })
  .strict()

/** Read-only price quotes for one ticket. Informational only (R21.6). */
export async function GET(request: NextRequest): Promise<Response> {
  const requestId = await newRequestId()
  try {
    const params = request.nextUrl.searchParams
    const parsed = querySchema.safeParse(Object.fromEntries(params))
    if (!parsed.success) {
      return apiError(requestId, 'invalid_query', 400, 'Send a ticket price and a list of tokens.')
    }
    const ticketLamports = BigInt(parsed.data.ticket)
    const tokens = [...new Set(parsed.data.tokens.split(',').map((t) => t.trim()))]
    if (tokens.length > MAX_TOKENS || tokens.some((t) => !isValidWallet(t))) {
      return apiError(requestId, 'invalid_query', 400, `Send up to ${MAX_TOKENS} valid token addresses.`)
    }

    const limited = await guardRate(requestId, 'quotes-ip', clientIp(request), LIMIT_PER_MINUTE, 60)
    if (limited) return limited

    let quotes
    try {
      quotes = await quoteTicket(ticketLamports, tokens, { signal: request.signal })
    } catch {
      return apiError(requestId, 'quotes_unavailable', 502, 'Quotes unavailable')
    }
    return Response.json({ requestId, ...quotes }, { headers: NO_STORE })
  } catch (err) {
    return errorResponse(requestId, err)
  }
}
