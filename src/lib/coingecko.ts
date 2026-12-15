import 'server-only'

import { createHash } from 'node:crypto'
import {
  CgDataError,
  parseBalances,
  parseKeyUsage,
  parsePnl,
  parseSolPrice,
  parseTokenPrice,
  parseTrades,
  parseTransfers,
  type CgBalanceItem,
  type CgKeyUsage,
  type CgPnlTokenStat,
  type CgTrade,
  type CgTransfer,
} from './coingecko-schemas'
import { rawToDecimal } from './derive-inputs'
import { POLICY } from './policy'
import { reserve } from './budget'
import { env } from './env'
import { log } from './log'

export const CG_BASE_URL = 'https://pro-api.coingecko.com/api/v3'
const API_KEY_HEADER = 'x-cg-pro-api-key'
const REQUEST_TIMEOUT_MS = 12_000
const MAX_RETRIES = 2
const RETRY_AFTER_CAP_MS = 3000
const TIMEOUT_RETRY_MIN_REMAINING_MS = 3000
const BACKOFF_BASE_MS = 400
const BACKOFF_JITTER_MS = 200

const ERROR_RATE_BUCKET_MS = 5 * 60 * 1000
const ERROR_RATE_MIN_CALLS = 10
const ERROR_RATE_THRESHOLD = 0.2
const COUNTER_LIFETIME_MS = 24 * 60 * 60 * 1000
const USAGE_CHECK_INTERVAL_MS = 60 * 60 * 1000
const LOW_CREDIT_FRACTION = 0.2

/** CoinGecko error codes that mean the key or plan is wrong. */
const AUTH_CODES: ReadonlySet<number> = new Set([10002, 10005, 10010, 10011])

/** One HTTP exchange, kept for the proof. Never holds the API key. */
export interface CgCall {
  seq: number
  endpointTemplate: string
  path: string
  query: Record<string, string>
  requestedAt: string
  httpStatus: number
  durationMs: number
  sha256: string
  bytes: number
  body: Uint8Array
}

export interface CgResult<T> {
  data: T
  calls: CgCall[]
  truncated: boolean
}

export type CgErrorKind =
  | 'rate_limited'
  | 'auth'
  | 'server'
  | 'network'
  | 'timeout'
  | 'schema'
  | 'budget'
  | 'not_found'

/** Carries `status`, `cgCode` and the endpoint template. Never the request, URL query or key. */
export class CgError extends Error {
  readonly kind: CgErrorKind
  readonly status?: number
  readonly cgCode?: number
  readonly retryAfterSeconds?: number
  readonly endpointTemplate?: string
  /** Failing schema paths for `schema` errors. Never values. */
  readonly issues?: readonly { path: string; message: string }[]

  constructor(
    kind: CgErrorKind,
    init: {
      status?: number
      cgCode?: number
      retryAfterSeconds?: number
      endpointTemplate?: string
      issues?: readonly { path: string; message: string }[]
    } = {},
  ) {
    super(
      `CoinGecko request failed: ${kind}${init.endpointTemplate ? ` (${init.endpointTemplate})` : ''}`,
    )
    this.name = 'CgError'
    this.kind = kind
    this.status = init.status
    this.cgCode = init.cgCode
    this.retryAfterSeconds = init.retryAfterSeconds
    this.endpointTemplate = init.endpointTemplate
    this.issues = init.issues
  }
}

/** Per-verification context. */
export interface CgContext {
  /** Shared abort signal. Aborting it cancels in-flight and waiting requests. */
  signal?: AbortSignal
  /** Epoch ms after which no further retry may start (the verification deadline). */
  deadlineAt?: number
  /** Sequence counter shared by the calls of one verification. */
  nextSeq?: () => number
}

/** A completed 2xx exchange with its parsed JSON body. */
export interface CgExchange {
  call: CgCall
  json: unknown
}

/** Extracts `error_code` from any envelope. Tolerant of nesting and missing fields (A-4). */
export function extractCgCode(text: string): number | undefined {
  const m = /"error_code"\s*:\s*(\d+)/.exec(text)
  if (!m) return undefined
  const n = Number(m[1])
  return Number.isSafeInteger(n) ? n : undefined
}

/** Parses `Retry-After` (delta seconds or HTTP date) into milliseconds, or undefined. */
export function parseRetryAfterMs(
  value: string | null,
  nowMs: number = Date.now(),
): number | undefined {
  if (!value) return undefined
  const v = value.trim()
  if (/^\d+$/.test(v)) return Number(v) * 1000
  const at = Date.parse(v)
  if (Number.isNaN(at)) return undefined
  return Math.max(0, at - nowMs)
}

/** Wait before retry number `attempt` (0-based): Retry-After capped at 3 s, else 400 ms * 2^attempt plus jitter. */
export function backoffMs(
  attempt: number,
  retryAfterMs: number | undefined,
  random: () => number = Math.random,
): number {
  if (retryAfterMs !== undefined)
    return Math.min(retryAfterMs, RETRY_AFTER_CAP_MS)
  return (
    BACKOFF_BASE_MS * 2 ** attempt +
    Math.floor(random() * (BACKOFF_JITTER_MS + 1))
  )
}

function sleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(new CgError('network'))
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort)
      resolve()
    }, ms)
    const onAbort = () => {
      clearTimeout(timer)
      reject(new CgError('network'))
    }
    signal?.addEventListener('abort', onAbort, { once: true })
  })
}

function alertAuth(
  template: string,
  status: number,
  code: number | undefined,
): void {
  log.alert('coingecko_auth_failure', {
    event: 'coingecko_auth_failure',
    status,
    code,
    endpoint: template,
    note: 'CoinGecko rejected the API key or plan',
  })
}

// ---- Error-rate and monthly-credit monitoring ----

type CounterStore = (args: {
  key: string
  windowStart: Date
  expiresAt: Date
  amount: number
}) => Promise<number>

/** Unlimited atomic increment on the shared counter table. Returns the new count. */
const postgresCounter: CounterStore = async ({
  key,
  windowStart,
  expiresAt,
  amount,
}) => {
  const { prisma } = await import('./prisma')
  const rows = await prisma.$queryRaw<{ count: number }[]>`
    INSERT INTO "RateLimitBucket" ("key","windowStart","count","expiresAt")
    VALUES (${key}, ${windowStart}, ${amount}, ${expiresAt})
    ON CONFLICT ("key","windowStart")
    DO UPDATE SET "count" = "RateLimitBucket"."count" + ${amount}
    RETURNING "count"`
  return Number(rows[0]?.count ?? 0)
}

async function bump(
  key: string,
  startMs: number,
  amount: number,
): Promise<number> {
  return postgresCounter({
    key,
    windowStart: new Date(startMs),
    expiresAt: new Date(startMs + COUNTER_LIFETIME_MS),
    amount,
  })
}

/** Records one exchange outcome and alerts once per 5-minute bucket when errors exceed 20 percent. Best effort. */
async function recordOutcome(
  ok: boolean,
  nowMs: number = Date.now(),
): Promise<void> {
  try {
    const start =
      Math.floor(nowMs / ERROR_RATE_BUCKET_MS) * ERROR_RATE_BUCKET_MS
    const bucket = String(start / ERROR_RATE_BUCKET_MS)
    if (ok) {
      await bump(`cg:ok:${bucket}`, start, 1)
      return
    }
    const errors = await bump(`cg:err:${bucket}`, start, 1)
    const successes = await bump(`cg:ok:${bucket}`, start, 0)
    const total = errors + successes
    if (total < ERROR_RATE_MIN_CALLS || errors / total <= ERROR_RATE_THRESHOLD)
      return
    const first = await bump(`cg:alert:${bucket}`, start, 1)
    if (first === 1) {
      log.alert('coingecko_error_rate', {
        event: 'coingecko_error_rate',
        errors,
        total,
        note: 'CoinGecko error rate above 20 percent over 5 minutes',
      })
    }
  } catch {
    // Monitoring must never fail a verification.
  }
}

let lastUsageCheckMs = 0

/** Pure check used by the usage monitor: true when remaining credits are under 20 percent. */
export function creditsLow(
  usage: Pick<
    CgKeyUsage,
    'monthly_call_credit' | 'current_remaining_monthly_calls'
  >,
): boolean {
  if (usage.monthly_call_credit <= 0) return false
  return (
    usage.current_remaining_monthly_calls / usage.monthly_call_credit <
    LOW_CREDIT_FRACTION
  )
}

/** `GET /key`. Counts against the budget like any other call. */
export async function getApiUsage(ctx: CgContext = {}): Promise<CgKeyUsage> {
  const { json } = await cgGet('/key', '/key', {}, ctx)
  return parseExchange('/key', () => parseKeyUsage(json))
}

/**
 * Checks monthly credits at most once an hour across instances and alerts when
 * under 20 percent remain. Best effort: never throws.
 */
export async function checkMonthlyCredits(
  nowMs: number = Date.now(),
): Promise<void> {
  try {
    if (nowMs - lastUsageCheckMs < USAGE_CHECK_INTERVAL_MS) return
    lastUsageCheckMs = nowMs
    const start =
      Math.floor(nowMs / USAGE_CHECK_INTERVAL_MS) * USAGE_CHECK_INTERVAL_MS
    const claim = await bump(
      `cg:usage:${start / USAGE_CHECK_INTERVAL_MS}`,
      start,
      1,
    )
    if (claim !== 1) return
    const usage = await getApiUsage()
    if (creditsLow(usage)) {
      log.alert('coingecko_credits_low', {
        event: 'coingecko_credits_low',
        remaining: usage.current_remaining_monthly_calls,
        credit: usage.monthly_call_credit,
        note: 'Monthly CoinGecko credits under 20 percent',
      })
    }
  } catch {
    // Monitoring must never fail a verification.
  }
}

/** Runs a schema parse and maps a data error to a typed `schema` CgError. */
export function parseExchange<T>(template: string, run: () => T): T {
  try {
    return run()
  } catch (cause) {
    if (cause instanceof CgDataError) {
      log.error('coingecko_schema_error', {
        event: 'coingecko_schema_error',
        endpoint: template,
        issues: cause.issues.map(i => i.path),
      })
      throw new CgError('schema', {
        endpointTemplate: template,
        issues: cause.issues,
      })
    }
    throw cause
  }
}

type Attempt =
  | { type: 'response'; call: CgCall; text: string; headers: Headers }
  | { type: 'network' }
  | { type: 'timeout' }

/**
 * One GET against CoinGecko. Reserves budget before every attempt, including
 * retries. The body is hashed as raw decoded bytes before it is parsed.
 * Throws `StoreUnavailableError` (from the budget) when the database is down.
 */
export async function cgGet(
  template: string,
  path: string,
  query: Record<string, string>,
  ctx: CgContext = {},
): Promise<CgExchange> {
  let retries = 0
  for (;;) {
    if (ctx.signal?.aborted)
      throw new CgError('network', { endpointTemplate: template })

    const reservation = await reserve(1)
    if (!reservation.ok) {
      throw new CgError('budget', {
        endpointTemplate: template,
        retryAfterSeconds: reservation.retryAfterSeconds,
      })
    }

    const attempt = await once(template, path, query, ctx)
    let failure: CgError
    let retryAfterMs: number | undefined
    let canRetry = true

    if (attempt.type === 'response') {
      const { call, text, headers } = attempt
      const status = call.httpStatus
      if (status >= 200 && status < 300) {
        await recordOutcome(true)
        let json: unknown
        try {
          json = JSON.parse(text)
        } catch {
          throw new CgError('schema', { status, endpointTemplate: template })
        }
        void maybeCheckCredits(template)
        return { call, json }
      }

      await recordOutcome(false)
      const cgCode = extractCgCode(text)
      if (
        status === 401 ||
        status === 403 ||
        (cgCode !== undefined && AUTH_CODES.has(cgCode))
      ) {
        alertAuth(template, status, cgCode)
        throw new CgError('auth', {
          status,
          cgCode,
          endpointTemplate: template,
        })
      }
      if (status === 404)
        throw new CgError('not_found', {
          status,
          cgCode,
          endpointTemplate: template,
        })
      if (status === 429) {
        retryAfterMs = parseRetryAfterMs(headers.get('retry-after'))
        failure = new CgError('rate_limited', {
          status,
          cgCode,
          endpointTemplate: template,
          retryAfterSeconds:
            retryAfterMs === undefined
              ? undefined
              : Math.ceil(retryAfterMs / 1000),
        })
      } else if (status === 502 || status === 503 || status === 504) {
        failure = new CgError('server', {
          status,
          cgCode,
          endpointTemplate: template,
        })
      } else {
        // Other 4xx and 5xx: not retried.
        throw new CgError('server', {
          status,
          cgCode,
          endpointTemplate: template,
        })
      }
    } else if (attempt.type === 'timeout') {
      await recordOutcome(false)
      failure = new CgError('timeout', { endpointTemplate: template })
      // One retry only, and only with at least 3 s of the deadline left.
      const remaining =
        ctx.deadlineAt === undefined ? Infinity : ctx.deadlineAt - Date.now()
      canRetry = retries === 0 && remaining >= TIMEOUT_RETRY_MIN_REMAINING_MS
    } else {
      await recordOutcome(false)
      failure = new CgError('network', { endpointTemplate: template })
    }

    if (!canRetry || retries >= MAX_RETRIES || ctx.signal?.aborted)
      throw failure
    const wait = backoffMs(retries, retryAfterMs)
    if (ctx.deadlineAt !== undefined && Date.now() + wait >= ctx.deadlineAt)
      throw failure
    await sleep(wait, ctx.signal)
    retries++
  }
}

function maybeCheckCredits(template: string): Promise<void> {
  // The usage call itself must not trigger another check.
  if (template === '/key') return Promise.resolve()
  return checkMonthlyCredits()
}

async function once(
  template: string,
  path: string,
  query: Record<string, string>,
  ctx: CgContext,
): Promise<Attempt> {
  const url = new URL(CG_BASE_URL + path)
  for (const [k, v] of Object.entries(query)) url.searchParams.set(k, v)

  const timeout = AbortSignal.timeout(REQUEST_TIMEOUT_MS)
  const signal = ctx.signal ? AbortSignal.any([timeout, ctx.signal]) : timeout
  const requestedAt = new Date()
  const started = performance.now()
  try {
    const res = await fetch(url, {
      headers: {
        [API_KEY_HEADER]: env().COINGECKO_API_KEY,
        accept: 'application/json',
      },
      signal,
      cache: 'no-store',
    })
    // arrayBuffer() yields the decoded bytes. Hash them before any parsing.
    const body = new Uint8Array(await res.arrayBuffer())
    const sha256 = createHash('sha256').update(body).digest('hex')
    const call: CgCall = {
      seq: ctx.nextSeq ? ctx.nextSeq() : 0,
      endpointTemplate: template,
      path,
      query: { ...query },
      requestedAt: requestedAt.toISOString(),
      httpStatus: res.status,
      durationMs: Math.round(performance.now() - started),
      sha256,
      bytes: body.byteLength,
      body,
    }
    return {
      type: 'response',
      call,
      text: new TextDecoder().decode(body),
      headers: res.headers,
    }
  } catch {
    if (timeout.aborted && !ctx.signal?.aborted) return { type: 'timeout' }
    return { type: 'network' }
  }
}

// ---- Wallet endpoint methods (Task 7.5) ----

const BALANCES_PER_PAGE = '50'
const EVENTS_PER_PAGE = '300'

/** `YYYY-MM-DDTHH:MM` in UTC from Unix seconds (A-5). */
export function formatCgMinute(unixSeconds: number): string {
  return new Date(unixSeconds * 1000).toISOString().slice(0, 16)
}

/** Window for transfers and trades. `to` is the reference time floored to the minute. */
export function historyWindow(referenceTimeSeconds: number): {
  from: string
  to: string
} {
  const to = Math.floor(referenceTimeSeconds / 60) * 60
  return {
    from: formatCgMinute(to - POLICY.HISTORY_WINDOW_SECONDS),
    to: formatCgMinute(to),
  }
}

export interface BalancesResult {
  data: CgBalanceItem[]
  calls: CgCall[]
  truncated: boolean
}

/** Top holdings page. A null `balance` is recomputed from `balance_raw` and `decimals` (R2.7). */
export async function getBalances(
  addr: string,
  ctx: CgContext = {},
): Promise<BalancesResult> {
  const template = '/onchain/wallets/{addr}/balances'
  const { call, json } = await cgGet(
    template,
    `/onchain/wallets/${encodeURIComponent(addr)}/balances`,
    {
      networks: 'solana',
      reserve_in_usd_min: '5000',
      value_usd_min: '1',
      per_page: BALANCES_PER_PAGE,
      page: '1',
      sort: 'value_usd_desc',
    },
    ctx,
  )
  const parsed = parseExchange(template, () => parseBalances(json))
  const rows = parsed.data.attributes.balances.map(b => {
    if (b.balance !== null && b.balance !== undefined) return b
    const n = rawToDecimal(b.balance_raw, b.decimals)
    return n === null ? b : { ...b, balance: String(n) }
  })
  const total = parsed.data.attributes.total_holdings
  return {
    data: rows,
    calls: [call],
    truncated: total !== undefined && total > rows.length,
  }
}

async function paged<T>(
  template: string,
  path: string,
  query: Record<string, string>,
  parse: (json: unknown) => {
    data: T[]
    meta?: { next_cursor?: string | null } | undefined
  },
  ctx: CgContext,
): Promise<CgResult<T[]>> {
  const maxPages = env().COINGECKO_MAX_PAGES
  const calls: CgCall[] = []
  const data: T[] = []
  let cursor: string | undefined
  for (let page = 0; page < maxPages; page++) {
    const q = cursor === undefined ? query : { ...query, cursor }
    const { call, json } = await cgGet(template, path, q, ctx)
    calls.push(call)
    const parsed = parseExchange(template, () => parse(json))
    data.push(...parsed.data)
    const next = parsed.meta?.next_cursor ?? null
    if (next === null || next === '') return { data, calls, truncated: false }
    cursor = next
  }
  return { data, calls, truncated: true }
}

export function getTransfers(
  addr: string,
  referenceTimeSeconds: number,
  ctx: CgContext = {},
): Promise<CgResult<CgTransfer[]>> {
  const { from, to } = historyWindow(referenceTimeSeconds)
  return paged(
    '/onchain/networks/solana/wallets/{addr}/transfers',
    `/onchain/networks/solana/wallets/${encodeURIComponent(addr)}/transfers`,
    { from, to, per_page: EVENTS_PER_PAGE },
    parseTransfers,
    ctx,
  )
}

export function getTrades(
  addr: string,
  referenceTimeSeconds: number,
  ctx: CgContext = {},
): Promise<CgResult<CgTrade[]>> {
  const { from, to } = historyWindow(referenceTimeSeconds)
  return paged(
    '/onchain/networks/solana/wallets/{addr}/trades',
    `/onchain/networks/solana/wallets/${encodeURIComponent(addr)}/trades`,
    { from, to, include_anomalous: 'true', per_page: EVENTS_PER_PAGE },
    parseTrades,
    ctx,
  )
}

/** PnL page. `truncated` when `total_tokens` exceeds the rows returned. */
export async function getPnl(
  addr: string,
  ctx: CgContext = {},
): Promise<CgResult<CgPnlTokenStat[]>> {
  const template = '/onchain/wallets/{addr}/pnl'
  const { call, json } = await cgGet(
    template,
    `/onchain/wallets/${encodeURIComponent(addr)}/pnl`,
    { networks: 'solana', per_page: EVENTS_PER_PAGE, page: '1' },
    ctx,
  )
  const parsed = parseExchange(template, () => parsePnl(json))
  const stats = parsed.data.attributes.token_stats
  const total = parsed.data.attributes.total_tokens
  return {
    data: stats,
    calls: [call],
    truncated: total !== undefined && total > stats.length,
  }
}

export interface SolUsd {
  usd: number
  /** Unix seconds from CoinGecko, or null when it did not send one. */
  updatedAt: number | null
}

export async function getSolUsd(ctx: CgContext = {}): Promise<SolUsd> {
  const template = '/simple/price'
  const { json } = await cgGet(
    template,
    '/simple/price',
    { ids: 'solana', vs_currencies: 'usd', include_last_updated_at: 'true' },
    ctx,
  )
  const parsed = parseExchange(template, () => parseSolPrice(json))
  return {
    usd: parsed.solana.usd,
    updatedAt: parsed.solana.last_updated_at ?? null,
  }
}

export interface VerifyFetchResult {
  balances: CgBalanceItem[]
  transfers: CgTransfer[]
  trades: CgTrade[]
  pnl: CgPnlTokenStat[]
  /** All exchanges in sequence order. */
  calls: CgCall[]
  truncation: {
    holdings: boolean
    transfers: boolean
    trades: boolean
    pnl: boolean
  }
}

/**
 * Runs the four wallet requests concurrently (R2.10). The first failure aborts
 * the others through a shared AbortController and is rethrown.
 */
export async function verifyFetch(
  addr: string,
  referenceTimeSeconds: number,
  opts: { deadlineAt?: number; signal?: AbortSignal } = {},
): Promise<VerifyFetchResult> {
  const controller = new AbortController()
  const signal = opts.signal
    ? AbortSignal.any([controller.signal, opts.signal])
    : controller.signal
  let seq = 0
  const ctx: CgContext = {
    signal,
    deadlineAt: opts.deadlineAt,
    nextSeq: () => seq++,
  }
  const guard = <T>(p: Promise<T>) =>
    p.catch((e: unknown) => {
      controller.abort()
      throw e
    })
  const [balances, transfers, trades, pnl] = await Promise.all([
    guard(getBalances(addr, ctx)),
    guard(getTransfers(addr, referenceTimeSeconds, ctx)),
    guard(getTrades(addr, referenceTimeSeconds, ctx)),
    guard(getPnl(addr, ctx)),
  ])
  return {
    balances: balances.data,
    transfers: transfers.data,
    trades: trades.data,
    pnl: pnl.data,
    calls: [
      ...balances.calls,
      ...transfers.calls,
      ...trades.calls,
      ...pnl.calls,
    ].sort((a, b) => a.seq - b.seq),
    truncation: {
      holdings: balances.truncated,
      transfers: transfers.truncated,
      trades: trades.truncated,
      pnl: pnl.truncated,
    },
  }
}

// ---- Token prices (Task 24.1) ----

export const TOKEN_PRICE_MAX_ADDRESSES = 100

export interface TokenPrice {
  priceUsd: number
  /** Pool liquidity in USD, or null when CoinGecko did not report it. */
  totalReserveUsd: number | null
}

function positiveFinite(v: string | null | undefined): number | null {
  if (v === null || v === undefined) return null
  const n = Number(v)
  return Number.isFinite(n) && n > 0 ? n : null
}

/**
 * Prices and pool reserves for up to 100 Solana token addresses in one call.
 * Addresses without a usable price are left out of the map.
 */
export async function getTokenPrices(
  addresses: readonly string[],
  ctx: CgContext = {},
): Promise<Map<string, TokenPrice>> {
  const unique = [...new Set(addresses)]
  if (unique.length > TOKEN_PRICE_MAX_ADDRESSES) {
    throw new RangeError(
      `getTokenPrices accepts at most ${TOKEN_PRICE_MAX_ADDRESSES} addresses`,
    )
  }
  const out = new Map<string, TokenPrice>()
  if (unique.length === 0) return out

  const template = '/onchain/simple/networks/solana/token_price/{addresses}'
  const { json } = await cgGet(
    template,
    `/onchain/simple/networks/solana/token_price/${unique.map(encodeURIComponent).join(',')}`,
    { include_total_reserve_in_usd: 'true' },
    ctx,
  )
  const { attributes } = parseExchange(template, () =>
    parseTokenPrice(json),
  ).data
  for (const address of unique) {
    const priceUsd = positiveFinite(attributes.token_prices[address])
    if (priceUsd === null) continue
    out.set(address, {
      priceUsd,
      totalReserveUsd: positiveFinite(
        attributes.total_reserve_in_usd?.[address],
      ),
    })
  }
  return out
}
