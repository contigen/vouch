import { log } from './log'

export class StoreUnavailableError extends Error {
  readonly kind = 'store_unavailable'
  readonly op: string
  constructor(op: string, options?: { cause?: unknown }) {
    super(`store unavailable: ${op}`, options)
    this.name = 'StoreUnavailableError'
    this.op = op
  }
}

export type DbResult<T> =
  | { ok: true; value: T }
  | { ok: false; error: StoreUnavailableError }

/** Extract a short error code only. Never the message, query text or values. */
function errorCode(cause: unknown): string | undefined {
  if (cause && typeof cause === 'object' && 'code' in cause) {
    const code = (cause as { code?: unknown }).code
    if (typeof code === 'string') return code
  }
  return undefined
}

/** Run a database operation. A failure is never the same as "not found". */
export async function dbTry<T>(op: string, fn: () => Promise<T>): Promise<DbResult<T>> {
  try {
    return { ok: true, value: await fn() }
  } catch (cause) {
    log.error('db_error', { event: 'db_error', op, code: errorCode(cause) })
    return { ok: false, error: new StoreUnavailableError(op, { cause }) }
  }
}
