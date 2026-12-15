import 'server-only'

import { gzipSync } from 'node:zlib'
import bs58 from 'bs58'
import type { Prisma } from '@/generated/prisma/client'
import { CgError, verifyFetch, type CgCall } from './coingecko'
import { deriveScorerInput, type NotAvailableMetric } from './derive-inputs'
import { dbTry, StoreUnavailableError } from './db'
import {
  scoreWallet,
  type AuditTrail,
  type ScorerInput,
  type Verdict,
} from './entropy-scorer'
import { env } from './env'
import { log, truncateWallet } from './log'
import { plainStatus } from './plain-status'
import { prisma } from './prisma'
import { consumeRateLimit } from './rate-limit'

export type ProofSource = 'WEB' | 'BLINK' | 'SIMULATOR' | 'WIDGET'

export interface ProofCallSummary {
  seq: number
  endpointTemplate: string
  path: string
  query: Record<string, string>
  requestedAt: string
  httpStatus: number
  durationMs: number
  sha256: string
  bytes: number
}

export interface ProofSummary {
  id: string
  walletAddress: string
  source: ProofSource
  scorerVersion: string
  score: number
  verdict: Verdict
  plainStatus: string
  /** Unix seconds. */
  referenceTime: number
  /** Time of the first CoinGecko call. Reused proofs keep their original value (R5.7). */
  requestedAt: string
  completedAt: string
  calls: ProofCallSummary[]
  auditTrail: AuditTrail
  /** Metrics that could not be derived. Shown as "Not available" (R5.5). */
  notAvailable: NotAvailableMetric[]
}

export type VerifyResult =
  | { status: 'ok'; proof: ProofSummary; reused: boolean }
  | {
      status: 'unavailable'
      reason: 'coingecko' | 'schema' | 'store' | 'deadline'
      requestId: string
    }
  | { status: 'busy'; retryAfterSeconds: number }
  | { status: 'rate_limited'; retryAfterSeconds: number }
  /** The wallet is not a 32-byte base58 key. No CoinGecko call was made. */
  | { status: 'invalid_wallet'; requestId: string }

export interface VerifyArgs {
  wallet: string
  source: ProofSource
  requestId: string
  ipHash: string
  userId?: string
}

/** Everything persisted for one completed verification. */
export interface NewProof {
  walletAddress: string
  userId?: string
  source: ProofSource
  scorerVersion: string
  score: number
  verdict: Verdict
  auditTrail: AuditTrail & { notAvailable: NotAvailableMetric[] }
  derivedInputs: ScorerInput
  referenceTime: number
  requestedAt: Date
  completedAt: Date
  expiresAt: Date
  calls: (Omit<ProofCallSummary, 'requestedAt'> & {
    requestedAt: Date
    bodySnapshot: Uint8Array | null
    snapshotExpiresAt: Date | null
  })[]
}

export interface NewEvent {
  requestId: string
  walletTrunc: string
  source: ProofSource
  score: number | null
  verdict: Verdict | null
  cacheHit: boolean
  cgCalls: number
  durationMs: number
  outcome: 'ok' | 'unavailable' | 'busy' | 'rate_limited'
}

/** Persistence used by the pipeline. Methods throw `StoreUnavailableError` on database failure. */
export interface VerifyStore {
  findFreshProof(
    wallet: string,
    notBefore: Date,
    now: Date,
  ): Promise<ProofSummary | null>
  /** True when this holder now owns the lease for the wallet. */
  acquireLease(
    wallet: string,
    holderId: string,
    now: Date,
    ttlMs: number,
  ): Promise<boolean>
  releaseLease(wallet: string, holderId: string): Promise<void>
  saveProof(proof: NewProof): Promise<ProofSummary>
  /** Nulls snapshot bytes past their expiry. */
  purgeExpiredSnapshots(now: Date): Promise<void>
  recordEvent(event: NewEvent): Promise<void>
}

export interface VerifyDeps {
  store: VerifyStore
  consumeRateLimit: typeof consumeRateLimit
  verifyFetch: typeof verifyFetch
  now: () => number
  sleep: (ms: number) => Promise<void>
  freshnessSeconds: () => number
  storeSnapshots: () => boolean
  newHolderId: () => string
}

export const PIPELINE_DEADLINE_MS = 18_000
export const LEASE_TTL_MS = 25_000
export const LEASE_POLL_MAX_MS = 18_500
export const LEASE_POLL_INTERVAL_MS = 250
export const IP_LIMIT = { limit: 10, windowSeconds: 60 } as const
export const WALLET_LIMIT = { limit: 5, windowSeconds: 3600 } as const
export const PROOF_RETENTION_MS = 30 * 24 * 60 * 60 * 1000
export const SIMULATOR_RETENTION_MS = 24 * 60 * 60 * 1000
const BUSY_RETRY_SECONDS = 2

/** True for a base58 string that decodes to exactly 32 bytes. */
export function isValidWallet(value: string): boolean {
  if (typeof value !== 'string' || value.length < 32 || value.length > 44)
    return false
  try {
    return bs58.decode(value).length === 32
  } catch {
    return false
  }
}

export function retentionMs(source: ProofSource): number {
  return source === 'SIMULATOR' ? SIMULATOR_RETENTION_MS : PROOF_RETENTION_MS
}

// ---- Prisma store ----

type CallRow = {
  seq: number
  endpointTemplate: string
  path: string
  query: Prisma.JsonValue
  requestedAt: Date
  httpStatus: number
  durationMs: number
  sha256: string
  bytes: number
}

export const CALL_SELECT = {
  seq: true,
  endpointTemplate: true,
  path: true,
  query: true,
  requestedAt: true,
  httpStatus: true,
  durationMs: true,
  sha256: true,
  bytes: true,
} as const

export function toSummary(row: {
  id: string
  walletAddress: string
  source: ProofSource
  scorerVersion: string
  score: number
  verdict: Verdict
  auditTrail: Prisma.JsonValue
  referenceTime: number
  requestedAt: Date
  completedAt: Date
  calls: CallRow[]
}): ProofSummary {
  const { notAvailable, ...audit } = row.auditTrail as unknown as AuditTrail & {
    notAvailable?: NotAvailableMetric[]
  }
  return {
    id: row.id,
    walletAddress: row.walletAddress,
    source: row.source,
    scorerVersion: row.scorerVersion,
    score: row.score,
    verdict: row.verdict,
    plainStatus: plainStatus(row.verdict),
    referenceTime: row.referenceTime,
    requestedAt: row.requestedAt.toISOString(),
    completedAt: row.completedAt.toISOString(),
    calls: [...row.calls]
      .sort((a, b) => a.seq - b.seq)
      .map(c => ({
        seq: c.seq,
        endpointTemplate: c.endpointTemplate,
        path: c.path,
        query: c.query as Record<string, string>,
        requestedAt: c.requestedAt.toISOString(),
        httpStatus: c.httpStatus,
        durationMs: c.durationMs,
        sha256: c.sha256,
        bytes: c.bytes,
      })),
    auditTrail: audit,
    notAvailable: notAvailable ?? [],
  }
}

async function run<T>(op: string, fn: () => Promise<T>): Promise<T> {
  const res = await dbTry(op, fn)
  if (!res.ok) throw res.error
  return res.value
}

export const prismaVerifyStore: VerifyStore = {
  findFreshProof: (wallet, notBefore, now) =>
    run('verify.findFreshProof', async () => {
      const row = await prisma.verificationProof.findFirst({
        where: {
          walletAddress: wallet,
          completedAt: { gte: notBefore },
          expiresAt: { gt: now },
        },
        orderBy: { completedAt: 'desc' },
        include: { calls: { select: CALL_SELECT } },
      })
      return row ? toSummary(row) : null
    }),

  acquireLease: (wallet, holderId, now, ttlMs) =>
    run('verify.acquireLease', async () => {
      const expiresAt = new Date(now.getTime() + ttlMs)
      // Take over an expired lease atomically.
      const taken = await prisma.verificationLease.updateMany({
        where: { walletAddress: wallet, expiresAt: { lt: now } },
        data: { holderId, expiresAt },
      })
      if (taken.count > 0) return true
      try {
        await prisma.verificationLease.create({
          data: { walletAddress: wallet, holderId, expiresAt },
        })
        return true
      } catch (cause) {
        if ((cause as { code?: string } | null)?.code === 'P2002') return false
        throw cause
      }
    }),

  releaseLease: (wallet, holderId) =>
    run('verify.releaseLease', async () => {
      await prisma.verificationLease.deleteMany({
        where: { walletAddress: wallet, holderId },
      })
    }),

  saveProof: p =>
    run('verify.saveProof', async () => {
      const row = await prisma.verificationProof.create({
        data: {
          walletAddress: p.walletAddress,
          userId: p.userId,
          source: p.source,
          scorerVersion: p.scorerVersion,
          score: p.score,
          verdict: p.verdict,
          auditTrail: p.auditTrail as unknown as Prisma.InputJsonValue,
          derivedInputs: p.derivedInputs as unknown as Prisma.InputJsonValue,
          referenceTime: p.referenceTime,
          requestedAt: p.requestedAt,
          completedAt: p.completedAt,
          expiresAt: p.expiresAt,
          calls: {
            create: p.calls.map(c => ({
              seq: c.seq,
              endpointTemplate: c.endpointTemplate,
              path: c.path,
              query: c.query as Prisma.InputJsonValue,
              requestedAt: c.requestedAt,
              httpStatus: c.httpStatus,
              durationMs: c.durationMs,
              sha256: c.sha256,
              bytes: c.bytes,
              bodySnapshot: c.bodySnapshot
                ? Buffer.from(c.bodySnapshot)
                : undefined,
              snapshotExpiresAt: c.snapshotExpiresAt,
            })),
          },
        },
        include: { calls: { select: CALL_SELECT } },
      })
      return toSummary(row)
    }),

  purgeExpiredSnapshots: now =>
    run('verify.purgeSnapshots', async () => {
      await prisma.proofCall.updateMany({
        where: { snapshotExpiresAt: { lt: now }, bodySnapshot: { not: null } },
        data: { bodySnapshot: null },
      })
    }),

  recordEvent: e =>
    run('verify.recordEvent', async () => {
      await prisma.verificationEvent.create({ data: e })
    }),
}

export function defaultDeps(): VerifyDeps {
  return {
    store: prismaVerifyStore,
    consumeRateLimit,
    verifyFetch,
    now: () => Date.now(),
    sleep: ms => new Promise(r => setTimeout(r, ms)),
    freshnessSeconds: () => env().PROOF_FRESHNESS_SECONDS,
    storeSnapshots: () => env().PROOF_STORE_SNAPSHOT,
    newHolderId: () => crypto.randomUUID(),
  }
}

// ---- Pipeline ----

interface Outcome {
  result: VerifyResult
  /** CoinGecko HTTP exchanges made by this call. Zero when a proof was reused. */
  cgCalls: number
}

/** Collapses concurrent calls for one wallet inside this instance. */
const inflight = new Map<string, Promise<Outcome>>()

function unavailable(
  reason: 'coingecko' | 'schema' | 'store' | 'deadline',
  requestId: string,
): Outcome {
  return { result: { status: 'unavailable', reason, requestId }, cgCalls: 0 }
}

function reused(proof: ProofSummary): Outcome {
  return { result: { status: 'ok', proof, reused: true }, cgCalls: 0 }
}

/**
 * The single verification path (web, Blink, simulator and widget).
 * On any failure it returns `unavailable`, `busy` or `rate_limited` with no
 * score. A proof is only ever returned for the wallet that was asked about.
 */
export async function verifyWallet(
  args: VerifyArgs,
  deps: VerifyDeps = defaultDeps(),
): Promise<VerifyResult> {
  const startedMs = deps.now()
  const finish = async (
    outcome: Outcome,
    cacheHit: boolean,
  ): Promise<VerifyResult> => {
    const r = outcome.result
    if (r.status !== 'invalid_wallet') {
      await recordEvent(
        deps,
        args,
        r,
        outcome.cgCalls,
        cacheHit,
        deps.now() - startedMs,
      )
    }
    return r
  }

  // 1. Validate before any call.
  if (!isValidWallet(args.wallet)) {
    return finish(
      {
        result: { status: 'invalid_wallet', requestId: args.requestId },
        cgCalls: 0,
      },
      false,
    )
  }

  // 2. A fresh proof is reused before any limit is consumed. Only a new CoinGecko
  //    fetch costs a try. A database failure fails closed.
  try {
    const fresh = await findFresh(args, deps)
    if (fresh) return finish(reused(fresh), true)
  } catch (cause) {
    if (!(cause instanceof StoreUnavailableError))
      log.error('verify_lookup_error', { event: 'verify_lookup_error' })
    return finish(unavailable('store', args.requestId), false)
  }

  // 3. Rate limits. A database failure fails closed.
  try {
    const ip = await deps.consumeRateLimit({
      scope: 'verify-ip',
      subject: args.ipHash,
      ...IP_LIMIT,
    })
    if (!ip.allowed) {
      return finish(
        {
          result: {
            status: 'rate_limited',
            retryAfterSeconds: ip.retryAfterSeconds,
          },
          cgCalls: 0,
        },
        false,
      )
    }
    const wallet = await deps.consumeRateLimit({
      scope: 'verify-wallet',
      subject: args.wallet,
      ...WALLET_LIMIT,
    })
    if (!wallet.allowed) {
      return finish(
        {
          result: {
            status: 'rate_limited',
            retryAfterSeconds: wallet.retryAfterSeconds,
          },
          cgCalls: 0,
        },
        false,
      )
    }
  } catch (cause) {
    if (!(cause instanceof StoreUnavailableError))
      log.error('verify_rate_limit_error', { event: 'verify_rate_limit_error' })
    return finish(unavailable('store', args.requestId), false)
  }

  // 4. One call set per wallet per instance.
  const existing = inflight.get(args.wallet)
  if (existing) {
    const o = await existing
    if (o.result.status === 'ok')
      return finish({ result: { ...o.result, reused: true }, cgCalls: 0 }, true)
    return finish({ result: o.result, cgCalls: 0 }, false)
  }
  const promise = obtainProof(args, deps).catch((cause: unknown): Outcome => {
    log.error('verify_unexpected_error', {
      event: 'verify_unexpected_error',
      name: (cause as Error)?.name,
    })
    return unavailable(
      cause instanceof StoreUnavailableError ? 'store' : 'coingecko',
      args.requestId,
    )
  })
  inflight.set(args.wallet, promise)
  try {
    const o = await promise
    return finish(o, o.result.status === 'ok' && o.result.reused)
  } finally {
    inflight.delete(args.wallet)
  }
}

/** The newest proof inside the freshness window for this wallet, or null. */
async function findFresh(
  args: VerifyArgs,
  deps: VerifyDeps,
): Promise<ProofSummary | null> {
  const now = deps.now()
  const proof = await deps.store.findFreshProof(
    args.wallet,
    new Date(now - deps.freshnessSeconds() * 1000),
    new Date(now),
  )
  // Never serve a proof for another wallet.
  return proof && proof.walletAddress === args.wallet ? proof : null
}

async function obtainProof(
  args: VerifyArgs,
  deps: VerifyDeps,
): Promise<Outcome> {
  const pollDeadline = deps.now() + LEASE_POLL_MAX_MS
  const holderId = deps.newHolderId()

  for (;;) {
    const fresh = await findFresh(args, deps)
    if (fresh) return reused(fresh)

    if (
      await deps.store.acquireLease(
        args.wallet,
        holderId,
        new Date(deps.now()),
        LEASE_TTL_MS,
      )
    ) {
      try {
        // Another instance may have finished between the lookup and the lease.
        const again = await findFresh(args, deps)
        if (again) return reused(again)
        return await fetchAndStore(args, deps)
      } finally {
        await deps.store.releaseLease(args.wallet, holderId).catch(() => {
          // The lease expires on its own after 20 s.
        })
      }
    }

    if (deps.now() >= pollDeadline) {
      return {
        result: { status: 'busy', retryAfterSeconds: BUSY_RETRY_SECONDS },
        cgCalls: 0,
      }
    }
    await deps.sleep(LEASE_POLL_INTERVAL_MS)
  }
}

async function fetchAndStore(
  args: VerifyArgs,
  deps: VerifyDeps,
): Promise<Outcome> {
  const startMs = deps.now()
  const deadlineAt = startMs + PIPELINE_DEADLINE_MS
  const referenceTime = Math.floor(startMs / 1000)

  const controller = new AbortController()
  let timedOut = false
  const timer = setTimeout(() => {
    timedOut = true
    controller.abort()
  }, PIPELINE_DEADLINE_MS)

  let fetched: Awaited<ReturnType<typeof verifyFetch>>
  try {
    // Budget is reserved by the request core before every attempt, retries included.
    fetched = await deps.verifyFetch(args.wallet, referenceTime, {
      deadlineAt,
      signal: controller.signal,
    })
  } catch (cause) {
    if (timedOut) return unavailable('deadline', args.requestId)
    if (cause instanceof StoreUnavailableError)
      return unavailable('store', args.requestId)
    if (cause instanceof CgError) {
      if (cause.kind === 'budget') {
        return {
          result: {
            status: 'busy',
            retryAfterSeconds: cause.retryAfterSeconds ?? BUSY_RETRY_SECONDS,
          },
          cgCalls: 0,
        }
      }
      return unavailable(
        cause.kind === 'schema' ? 'schema' : 'coingecko',
        args.requestId,
      )
    }
    throw cause
  } finally {
    clearTimeout(timer)
  }

  const cgCalls = fetched.calls.length
  const derived = deriveScorerInput({
    walletAddress: args.wallet,
    referenceTime,
    balances: fetched.balances,
    transfers: fetched.transfers,
    trades: fetched.trades,
    pnl: fetched.pnl,
    truncation: fetched.truncation,
  })
  const scored = scoreWallet(derived.input)
  if (!scored.ok) {
    log.error('verify_score_rejected', {
      event: 'verify_score_rejected',
      code: scored.error.code,
    })
    return { ...unavailable('schema', args.requestId), cgCalls }
  }

  const completedAt = new Date(deps.now())
  const snapshotExpiresAt = new Date(
    completedAt.getTime() + deps.freshnessSeconds() * 1000,
  )
  const keepBodies = deps.storeSnapshots()
  const first = fetched.calls[0]
  const proof: NewProof = {
    walletAddress: args.wallet,
    userId: args.userId,
    source: args.source,
    scorerVersion: scored.value.audit.scorerVersion,
    score: scored.value.score,
    verdict: scored.value.verdict,
    auditTrail: { ...scored.value.audit, notAvailable: derived.notAvailable },
    derivedInputs: derived.input,
    referenceTime,
    requestedAt: first ? new Date(first.requestedAt) : new Date(startMs),
    completedAt,
    expiresAt: new Date(completedAt.getTime() + retentionMs(args.source)),
    calls: fetched.calls.map((c: CgCall) => ({
      seq: c.seq,
      endpointTemplate: c.endpointTemplate,
      path: c.path,
      query: c.query,
      requestedAt: new Date(c.requestedAt),
      httpStatus: c.httpStatus,
      durationMs: c.durationMs,
      sha256: c.sha256,
      bytes: c.bytes,
      bodySnapshot: keepBodies ? new Uint8Array(gzipSync(c.body)) : null,
      snapshotExpiresAt: keepBodies ? snapshotExpiresAt : null,
    })),
  }

  let saved: ProofSummary
  try {
    saved = await deps.store.saveProof(proof)
  } catch {
    return { ...unavailable('store', args.requestId), cgCalls }
  }
  // Expired snapshots go on every write. A failure here never fails the verification.
  await deps.store
    .purgeExpiredSnapshots(new Date(deps.now()))
    .catch(() => undefined)

  return { result: { status: 'ok', proof: saved, reused: false }, cgCalls }
}

async function recordEvent(
  deps: VerifyDeps,
  args: VerifyArgs,
  r: Exclude<VerifyResult, { status: 'invalid_wallet' }>,
  cgCalls: number,
  cacheHit: boolean,
  durationMs: number,
): Promise<void> {
  try {
    await deps.store.recordEvent({
      requestId: args.requestId,
      walletTrunc: truncateWallet(args.wallet),
      source: args.source,
      score: r.status === 'ok' ? r.proof.score : null,
      verdict: r.status === 'ok' ? r.proof.verdict : null,
      cacheHit,
      cgCalls,
      durationMs,
      outcome: r.status === 'ok' ? 'ok' : r.status,
    })
  } catch {
    // The event log must never change the verification outcome.
  }
}
