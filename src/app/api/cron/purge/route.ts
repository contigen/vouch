import { timingSafeEqual } from 'node:crypto'
import { dbTry } from '@/lib/db'
import { log } from '@/lib/log'
import { apiError, errorResponse, newRequestId } from '@/lib/request'

export const maxDuration = 60

const NO_STORE = { 'Cache-Control': 'no-store' }

/** Constant-time check of `Authorization: Bearer <CRON_SECRET>`. Fails closed when unset. */
function authorized(request: Request): boolean {
  const secret = process.env.CRON_SECRET
  if (!secret) return false
  const header = request.headers.get('authorization') ?? ''
  const expected = Buffer.from(`Bearer ${secret}`)
  const given = Buffer.from(header)
  return given.length === expected.length && timingSafeEqual(given, expected)
}

/**
 * Daily purge (R14.9, R23.3, R23.4, G-9). Vercel Cron sends `CRON_SECRET` as a bearer
 * token. Each step runs on its own so one failure does not block the others.
 */
export async function GET(request: Request) {
  const requestId = await newRequestId()
  try {
    return await run(request, requestId)
  } catch (err) {
    return errorResponse(requestId, err)
  }
}

async function run(request: Request, requestId: string): Promise<Response> {
  if (!authorized(request)) {
    return apiError(requestId, 'unauthorized', 401, 'Unauthorized.')
  }

  const now = new Date()
  const { prisma } = await import('@/lib/prisma')

  const steps = {
    // Pending Drops past their 24-hour expiry. The row holds the encrypted secret.
    pendingDrops: () =>
      prisma.drop
        .deleteMany({
          where: { status: 'PENDING', pendingExpiresAt: { lte: now } },
        })
        .then((r) => r.count),
    // Proofs carry their own expiry: 30 days, or 24 hours for simulator proofs.
    // ProofCall and Attestation rows cascade.
    proofs: () =>
      prisma.verificationProof
        .deleteMany({ where: { expiresAt: { lte: now } } })
        .then((r) => r.count),
    // Raw response snapshots past the freshness window (G-9).
    snapshots: () =>
      prisma.proofCall
        .updateMany({
          where: {
            bodySnapshot: { not: null },
            snapshotExpiresAt: { lte: now },
          },
          data: { bodySnapshot: null },
        })
        .then((r) => r.count),
    rateLimits: () =>
      prisma.rateLimitBucket
        .deleteMany({ where: { expiresAt: { lte: now } } })
        .then((r) => r.count),
    nonces: () =>
      prisma.authNonce
        .deleteMany({ where: { expiresAt: { lte: now } } })
        .then((r) => r.count),
  }

  const counts: Record<string, number | null> = {}
  for (const [name, run] of Object.entries(steps)) {
    const res = await dbTry(`cron.purge.${name}`, run)
    counts[name] = res.ok ? res.value : null
  }

  const failed = Object.entries(counts)
    .filter(([, v]) => v === null)
    .map(([k]) => k)
  log.info('purge_done', { event: 'purge_done', counts, failed })

  return Response.json(
    { ok: failed.length === 0, counts, failed, requestId },
    { status: failed.length === 0 ? 200 : 500, headers: NO_STORE },
  )
}
