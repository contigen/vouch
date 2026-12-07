import { timingSafeEqual } from 'node:crypto'
import { budgetLimit, windowStartMs } from '@/lib/budget'
import { dbTry } from '@/lib/db'
import { log } from '@/lib/log'
import { apiError, errorResponse, newRequestId } from '@/lib/request'
import { fetchConfig } from '@/lib/program-client'
import { getConnection } from '@/lib/solana-server'

export const maxDuration = 30

const NO_STORE = { 'Cache-Control': 'no-store' }
const CHECK_TIMEOUT_MS = 8000

/** Constant-time check of `Authorization: Bearer <HEALTH_TOKEN>`. Fails closed when unset. */
function authorized(request: Request): boolean {
  const secret = process.env.HEALTH_TOKEN
  if (!secret) return false
  const header = request.headers.get('authorization') ?? ''
  const expected = Buffer.from(`Bearer ${secret}`)
  const given = Buffer.from(header)
  return given.length === expected.length && timingSafeEqual(given, expected)
}

function withTimeout<T>(p: Promise<T>): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const t = setTimeout(() => reject(new Error('timeout')), CHECK_TIMEOUT_MS)
    p.then(
      v => (clearTimeout(t), resolve(v)),
      e => (clearTimeout(t), reject(e)),
    )
  })
}

type Store = { ok: boolean }
type CoinGecko = { keyConfigured: boolean; lastSuccessAt: string | null }
type Budget = {
  limitPerMinute: number
  usedThisWindow: number | null
  remaining: number | null
}
type Rpc = { ok: boolean; programConfig: 'found' | 'missing' | 'unknown' }

async function checkStore(): Promise<{
  store: Store
  coingecko: CoinGecko
  budget: Budget
}> {
  const limit = budgetLimit()
  const coingecko: CoinGecko = {
    keyConfigured: Boolean(process.env.COINGECKO_API_KEY),
    lastSuccessAt: null,
  }
  const budget: Budget = {
    limitPerMinute: limit,
    usedThisWindow: null,
    remaining: null,
  }

  const { prisma } = await import('@/lib/prisma')
  const ping = await dbTry('health.ping', () =>
    withTimeout(prisma.$queryRaw`SELECT 1`),
  )
  if (!ping.ok) return { store: { ok: false }, coingecko, budget }

  const last = await dbTry('health.coingecko_last', () =>
    prisma.proofCall.findFirst({
      where: { httpStatus: { gte: 200, lt: 300 } },
      orderBy: { requestedAt: 'desc' },
      select: { requestedAt: true },
    }),
  )
  if (last.ok && last.value)
    coingecko.lastSuccessAt = last.value.requestedAt.toISOString()

  const bucket = await dbTry('health.budget', () =>
    prisma.rateLimitBucket.findFirst({
      where: {
        key: 'cg:budget',
        windowStart: new Date(windowStartMs(Date.now())),
      },
      select: { count: true },
    }),
  )
  if (bucket.ok) {
    const used = bucket.value ? Number(bucket.value.count) : 0
    budget.usedThisWindow = used
    budget.remaining = Math.max(0, limit - used)
  }
  return { store: { ok: true }, coingecko, budget }
}

async function checkRpc(): Promise<Rpc> {
  try {
    const connection = getConnection()
    await withTimeout(connection.getSlot())
    try {
      const config = await withTimeout(fetchConfig(connection))
      return { ok: true, programConfig: config ? 'found' : 'missing' }
    } catch {
      return { ok: true, programConfig: 'unknown' }
    }
  } catch {
    return { ok: false, programConfig: 'unknown' }
  }
}

/**
 * Operator health check (R28.3). Bearer `HEALTH_TOKEN`. The body holds only status
 * values and counts: no keys, URLs, or error text from upstream services.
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

  const [db, rpc] = await Promise.all([
    checkStore().catch(() => ({
      store: { ok: false } as Store,
      coingecko: {
        keyConfigured: Boolean(process.env.COINGECKO_API_KEY),
        lastSuccessAt: null,
      } as CoinGecko,
      budget: {
        limitPerMinute: budgetLimit(),
        usedThisWindow: null,
        remaining: null,
      } as Budget,
    })),
    checkRpc(),
  ])

  const ok =
    db.store.ok &&
    rpc.ok &&
    db.coingecko.keyConfigured &&
    rpc.programConfig !== 'missing'
  log.info('health_check', {
    event: 'health_check',
    ok,
    store: db.store.ok,
    rpc: rpc.ok,
  })

  return Response.json(
    {
      ok,
      requestId,
      store: db.store,
      rpc,
      coingecko: db.coingecko,
      budget: db.budget,
      checkedAt: new Date().toISOString(),
    },
    { status: ok ? 200 : 503, headers: NO_STORE },
  )
}
