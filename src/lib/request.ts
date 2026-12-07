import { connection } from 'next/server'
import { StoreUnavailableError } from './db'

export const NO_STORE = { 'Cache-Control': 'no-store' } as const

/** First hop of x-forwarded-for, else x-real-ip, else 'unknown'. */
export function clientIp(request: Request): string {
  const forwarded = request.headers.get('x-forwarded-for')?.split(',')[0]?.trim()
  return forwarded || request.headers.get('x-real-ip')?.trim() || 'unknown'
}

/** Generates a request id. Waits for a real request so it is never prerendered. */
export async function newRequestId(): Promise<string> {
  await connection()
  return crypto.randomUUID()
}
export class ApiError extends Error {
  readonly code: string
  readonly status: number
  readonly requestId: string

  constructor(code: string, status: number, requestId: string, message?: string) {
    super(message ?? code)
    this.name = 'ApiError'
    this.code = code
    this.status = status
    this.requestId = requestId
  }
}

/** JSON error response whose body carries the request id. */
export function apiError(
  requestId: string,
  code: string,
  status: number,
  message?: string,
  headers?: HeadersInit,
): Response {
  return Response.json(
    { code, message: message ?? code, requestId },
    { status, headers: { ...NO_STORE, ...(headers as Record<string, string> | undefined) } },
  )
}

/** Turns any thrown value into an error response. Unknown errors become a generic 500. */
export function errorResponse(requestId: string, err: unknown): Response {
  if (err instanceof ApiError) {
    return apiError(err.requestId || requestId, err.code, err.status, err.message)
  }
  if (err instanceof StoreUnavailableError) {
    return apiError(requestId, 'service_unavailable', 503, 'The service is unavailable. Try again shortly.', {
      'Retry-After': '30',
    })
  }
  return apiError(requestId, 'service_unavailable', 500, 'Something went wrong. Try again shortly.')
}
