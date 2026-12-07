import 'server-only'
import type { NextRequest } from 'next/server'
import { readBodyText } from '@/lib/body'
import { consumeRateLimit } from '@/lib/rate-limit'
import { newRequestId } from '@/lib/request'
import { RPC_MAX_BODY_BYTES, validateRpcBody } from '@/lib/rpc-proxy'
import { serverRpcUrl } from '@/lib/solana-server'

// Same-origin JSON-RPC proxy so the browser never sees the upstream URL or API key.

const LIMIT_PER_WINDOW = 120
const WINDOW_SECONDS = 60
const UPSTREAM_TIMEOUT_MS = 15_000
const HEADERS = { 'Cache-Control': 'no-store' } as const

function failWith(requestId: string) {
  return (status: number, message: string, extra?: Record<string, string>): Response =>
    Response.json({ error: { message }, requestId }, { status, headers: { ...HEADERS, ...extra } })
}

function clientIp(request: NextRequest): string {
  const forwarded = request.headers.get('x-forwarded-for')?.split(',')[0]?.trim()
  return forwarded || request.headers.get('x-real-ip')?.trim() || 'unknown'
}

/** A present Origin header must match the host the request was sent to. */
function sameOrigin(request: NextRequest): boolean {
  const origin = request.headers.get('origin')
  if (!origin) return true
  const host = request.headers.get('x-forwarded-host') ?? request.headers.get('host')
  try {
    return host !== null && new URL(origin).host === host
  } catch {
    return false
  }
}

export async function POST(request: NextRequest): Promise<Response> {
  const fail = failWith(await newRequestId())
  if (!sameOrigin(request)) return fail(403, 'Forbidden.')
  const text = await readBodyText(request, RPC_MAX_BODY_BYTES)
  if (text === null) return fail(413, 'Request body is too large.')
  let body: unknown
  try {
    body = JSON.parse(text)
  } catch {
    return fail(400, 'Invalid JSON.')
  }
  const checked = validateRpcBody(body)
  if (!checked.ok) return fail(checked.status, checked.message)

  try {
    const limit = await consumeRateLimit({
      scope: 'rpc-ip',
      subject: clientIp(request),
      limit: LIMIT_PER_WINDOW,
      windowSeconds: WINDOW_SECONDS,
    })
    if (!limit.allowed) {
      return fail(429, 'Too many requests.', { 'Retry-After': String(limit.retryAfterSeconds) })
    }
  } catch {
    return fail(503, 'Service unavailable.')
  }

  try {
    const upstream = await fetch(serverRpcUrl(), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(checked.payload),
      signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
      cache: 'no-store',
    })
    if (upstream.status === 429) return fail(429, 'Upstream rate limit.', { 'Retry-After': '2' })
    const responseText = await upstream.text()
    if (!upstream.ok && !responseText.startsWith('{') && !responseText.startsWith('[')) {
      return fail(502, 'Upstream error.')
    }
    return new Response(responseText, {
      status: upstream.status,
      headers: { ...HEADERS, 'Content-Type': 'application/json' },
    })
  } catch {
    // Error messages from fetch can include the upstream URL, so none is returned.
    return fail(502, 'Upstream unavailable.')
  }
}
