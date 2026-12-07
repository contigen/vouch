import 'server-only'
import { errorCopy } from './copy'
import { consumeRateLimit } from './rate-limit'
import { apiError } from './request'

/**
 * Consumes one rate-limit slot. Returns a 429 (with Retry-After) when the limit is reached,
 * or null when allowed. A database outage throws StoreUnavailableError, which
 * `errorResponse` turns into a 503, so the request fails closed.
 */
export async function guardRate(
  requestId: string,
  scope: string,
  subject: string,
  limit: number,
  windowSeconds: number,
): Promise<Response | null> {
  const res = await consumeRateLimit({ scope, subject, limit, windowSeconds })
  if (res.allowed) return null
  return apiError(requestId, 'rate_limited', 429, errorCopy('rate_limited', { n: res.retryAfterSeconds }), {
    'Retry-After': String(res.retryAfterSeconds),
  })
}
