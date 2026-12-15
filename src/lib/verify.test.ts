import { describe, expect, it, vi } from 'vitest'

vi.mock('server-only', () => ({}))
vi.mock('./prisma', () => ({ prisma: {} }))

import { CgError, type CgCall } from './coingecko'
import { StoreUnavailableError } from './db'
import {
  PIPELINE_DEADLINE_MS,
  isValidWallet,
  retentionMs,
  verifyWallet,
  type NewEvent,
  type NewProof,
  type ProofSummary,
  type VerifyArgs,
  type VerifyDeps,
  type VerifyStore,
} from './verify'

const WALLET = '11111111111111111111111111111112' // 32 bytes: 31 zeros then 1
const OTHER = 'So11111111111111111111111111111111111111112'

const args: VerifyArgs = {
  wallet: WALLET,
  source: 'WEB',
  requestId: 'req-1',
  ipHash: 'iphash',
}

function call(seq: number): CgCall {
  return {
    seq,
    endpointTemplate: '/t',
    path: '/p',
    query: {},
    requestedAt: '2026-12-01T00:00:00.000Z',
    httpStatus: 200,
    durationMs: 5,
    sha256: 'ab'.repeat(32),
    bytes: 2,
    body: new TextEncoder().encode('{}'),
  }
}

const emptyFetch = async () => ({
  balances: [],
  transfers: [],
  trades: [],
  pnl: [],
  calls: [call(0), call(1), call(2), call(3)],
  truncation: { holdings: false, transfers: false, trades: false, pnl: false },
})

function makeStore(overrides: Partial<VerifyStore> = {}) {
  const saved: NewProof[] = []
  const events: NewEvent[] = []
  let leaseHeld = false
  const store: VerifyStore = {
    findFreshProof: vi.fn(async () => null),
    acquireLease: vi.fn(async () => {
      if (leaseHeld) return false
      leaseHeld = true
      return true
    }),
    releaseLease: vi.fn(async () => {
      leaseHeld = false
    }),
    saveProof: vi.fn(async (p: NewProof): Promise<ProofSummary> => {
      saved.push(p)
      return {
        id: 'p1',
        walletAddress: p.walletAddress,
        source: p.source,
        scorerVersion: p.scorerVersion,
        score: p.score,
        verdict: p.verdict,
        plainStatus: 'x',
        referenceTime: p.referenceTime,
        requestedAt: p.requestedAt.toISOString(),
        completedAt: p.completedAt.toISOString(),
        calls: [],
        auditTrail: p.auditTrail,
        notAvailable: p.auditTrail.notAvailable,
      }
    }),
    purgeExpiredSnapshots: vi.fn(async () => undefined),
    recordEvent: vi.fn(async (e: NewEvent) => {
      events.push(e)
    }),
    ...overrides,
  }
  return { store, saved, events }
}

function makeDeps(
  store: VerifyStore,
  over: Partial<VerifyDeps> = {},
): VerifyDeps {
  let t = 1_800_000_000_000
  return {
    store,
    consumeRateLimit: vi.fn(async () => ({ allowed: true as const })),
    verifyFetch: vi.fn(emptyFetch),
    now: () => t,
    sleep: async (ms: number) => {
      t += ms
    },
    freshnessSeconds: () => 600,
    storeSnapshots: () => true,
    newHolderId: () => 'holder',
    ...over,
  }
}

describe('isValidWallet', () => {
  it('accepts a 32-byte base58 key and rejects everything else', () => {
    expect(isValidWallet(WALLET)).toBe(true)
    expect(isValidWallet(OTHER)).toBe(true)
    expect(isValidWallet('')).toBe(false)
    expect(isValidWallet('not-base58-0OIl')).toBe(false)
    expect(isValidWallet('1111')).toBe(false)
  })
})

describe('retention', () => {
  it('keeps SIMULATOR proofs for 24 hours and others for 30 days', () => {
    expect(retentionMs('SIMULATOR')).toBe(24 * 3600 * 1000)
    expect(retentionMs('WEB')).toBe(30 * 24 * 3600 * 1000)
  })
})

describe('verifyWallet', () => {
  it('rejects an invalid wallet before any call', async () => {
    const { store } = makeStore()
    const deps = makeDeps(store)
    const r = await verifyWallet({ ...args, wallet: 'bad' }, deps)
    expect(r.status).toBe('invalid_wallet')
    expect(deps.consumeRateLimit).not.toHaveBeenCalled()
    expect(deps.verifyFetch).not.toHaveBeenCalled()
  })

  it('returns rate_limited with no fetch', async () => {
    const { store } = makeStore()
    const deps = makeDeps(store, {
      consumeRateLimit: vi.fn(async () => ({
        allowed: false as const,
        retryAfterSeconds: 7,
      })),
    })
    expect(await verifyWallet(args, deps)).toEqual({
      status: 'rate_limited',
      retryAfterSeconds: 7,
    })
    expect(deps.verifyFetch).not.toHaveBeenCalled()
  })

  it('fails closed when the rate-limit store is down', async () => {
    const { store } = makeStore()
    const deps = makeDeps(store, {
      consumeRateLimit: vi.fn(async () => {
        throw new StoreUnavailableError('x')
      }),
    })
    expect(await verifyWallet(args, deps)).toMatchObject({
      status: 'unavailable',
      reason: 'store',
    })
  })

  it('reuses a fresh proof without calling CoinGecko', async () => {
    const proof = {
      id: 'old',
      walletAddress: WALLET,
      score: 70,
    } as ProofSummary
    const { store, events } = makeStore({
      findFreshProof: vi.fn(async () => proof),
    })
    const deps = makeDeps(store)
    const r = await verifyWallet(args, deps)
    expect(r).toEqual({ status: 'ok', proof, reused: true })
    expect(deps.verifyFetch).not.toHaveBeenCalled()
    expect(deps.consumeRateLimit).not.toHaveBeenCalled() // a reuse costs no tries
    expect(events[0]).toMatchObject({
      cacheHit: true,
      cgCalls: 0,
      outcome: 'ok',
    })
  })

  it('still serves a fresh proof when the wallet is over its limit', async () => {
    const proof = { id: 'old', walletAddress: WALLET, score: 70 } as ProofSummary
    const { store } = makeStore({ findFreshProof: vi.fn(async () => proof) })
    const deps = makeDeps(store, {
      consumeRateLimit: vi.fn(async () => ({ allowed: false as const, retryAfterSeconds: 7 })),
    })
    expect(await verifyWallet(args, deps)).toEqual({ status: 'ok', proof, reused: true })
  })
  it('fails closed when the proof lookup fails', async () => {
    const { store } = makeStore({
      findFreshProof: vi.fn(async () => {
        throw new StoreUnavailableError('x')
      }),
    })
    const deps = makeDeps(store)
    expect(await verifyWallet(args, deps)).toMatchObject({ status: 'unavailable', reason: 'store' })
    expect(deps.verifyFetch).not.toHaveBeenCalled()
  })
  it('never serves a proof that belongs to another wallet', async () => {
    const foreign = { id: 'x', walletAddress: OTHER, score: 99 } as ProofSummary
    const { store, saved } = makeStore({
      findFreshProof: vi.fn(async () => foreign),
    })
    const r = await verifyWallet(args, makeDeps(store))
    expect(r.status).toBe('ok')
    expect(saved).toHaveLength(1)
    expect(saved[0].walletAddress).toBe(WALLET)
  })

  it('fetches, scores, stores the proof and event, purges snapshots and releases the lease', async () => {
    const { store, saved, events } = makeStore()
    const deps = makeDeps(store)
    const r = await verifyWallet({ ...args, userId: 'u1' }, deps)
    expect(r).toMatchObject({ status: 'ok', reused: false })
    expect(saved[0]).toMatchObject({
      source: 'WEB',
      userId: 'u1',
      walletAddress: WALLET,
    })
    expect(saved[0].calls).toHaveLength(4)
    expect(saved[0].calls[0].bodySnapshot).not.toBeNull()
    expect(saved[0].expiresAt.getTime() - saved[0].completedAt.getTime()).toBe(
      retentionMs('WEB'),
    )
    expect(store.purgeExpiredSnapshots).toHaveBeenCalledOnce()
    expect(store.releaseLease).toHaveBeenCalledWith(WALLET, 'holder')
    expect(events[0]).toMatchObject({
      cgCalls: 4,
      cacheHit: false,
      outcome: 'ok',
      walletTrunc: '1111...1112',
    })
  })

  it('stores SIMULATOR proofs for 24 hours and no snapshot when disabled', async () => {
    const { store, saved } = makeStore()
    await verifyWallet(
      { ...args, source: 'SIMULATOR' },
      makeDeps(store, { storeSnapshots: () => false }),
    )
    expect(saved[0].expiresAt.getTime() - saved[0].completedAt.getTime()).toBe(
      24 * 3600 * 1000,
    )
    expect(saved[0].calls[0].bodySnapshot).toBeNull()
  })

  it.each([
    [new CgError('server', { status: 503 }), 'coingecko'],
    [new CgError('schema'), 'schema'],
    [new CgError('timeout'), 'coingecko'],
  ] as const)(
    'returns unavailable with no score on %s',
    async (error, reason) => {
      const { store, saved } = makeStore()
      const deps = makeDeps(store, {
        verifyFetch: vi.fn(async () => {
          throw error
        }),
      })
      const r = await verifyWallet(args, deps)
      expect(r).toEqual({ status: 'unavailable', reason, requestId: 'req-1' })
      expect(saved).toHaveLength(0)
      expect(store.releaseLease).toHaveBeenCalled()
    },
  )

  it('returns busy when the budget is exhausted', async () => {
    const { store } = makeStore()
    const deps = makeDeps(store, {
      verifyFetch: vi.fn(async () => {
        throw new CgError('budget', { retryAfterSeconds: 12 })
      }),
    })
    expect(await verifyWallet(args, deps)).toEqual({
      status: 'busy',
      retryAfterSeconds: 12,
    })
  })

  it('returns unavailable (store) when saving fails', async () => {
    const { store } = makeStore({
      saveProof: vi.fn(async () => {
        throw new StoreUnavailableError('save')
      }),
    })
    expect(await verifyWallet(args, makeDeps(store))).toMatchObject({
      status: 'unavailable',
      reason: 'store',
    })
  })

  it('returns unavailable (deadline) when the pipeline deadline passes', async () => {
    vi.useFakeTimers()
    try {
      const { store } = makeStore()
      const deps = makeDeps(store, {
        verifyFetch: ((_w, _t, opts) =>
          new Promise((_res, rej) => {
            opts?.signal?.addEventListener('abort', () =>
              rej(new CgError('network')),
            )
          })) as VerifyDeps['verifyFetch'],
      })
      const p = verifyWallet(args, deps)
      await vi.advanceTimersByTimeAsync(PIPELINE_DEADLINE_MS + 100)
      expect(await p).toMatchObject({
        status: 'unavailable',
        reason: 'deadline',
      })
    } finally {
      vi.useRealTimers()
    }
  })

  it('polls while another holder has the lease and returns its proof', async () => {
    const proof = {
      id: 'theirs',
      walletAddress: WALLET,
      score: 55,
    } as ProofSummary
    let lookups = 0
    const { store } = makeStore({
      acquireLease: vi.fn(async () => false),
      findFreshProof: vi.fn(async () => (++lookups >= 4 ? proof : null)),
    })
    const deps = makeDeps(store)
    const r = await verifyWallet(args, deps)
    expect(r).toEqual({ status: 'ok', proof, reused: true })
    expect(deps.verifyFetch).not.toHaveBeenCalled()
  })

  it('returns busy when the lease holder never finishes within 10 seconds', async () => {
    const { store } = makeStore({ acquireLease: vi.fn(async () => false) })
    const deps = makeDeps(store)
    const r = await verifyWallet(args, deps)
    expect(r.status).toBe('busy')
    expect(deps.verifyFetch).not.toHaveBeenCalled()
  })

  it('shares one call set between concurrent callers on one instance', async () => {
    const { store } = makeStore()
    const deps = makeDeps(store)
    const [a, b] = await Promise.all([
      verifyWallet(args, deps),
      verifyWallet({ ...args, requestId: 'req-2' }, deps),
    ])
    expect(deps.verifyFetch).toHaveBeenCalledTimes(1)
    expect(a).toMatchObject({ status: 'ok', reused: false })
    expect(b).toMatchObject({ status: 'ok', reused: true })
  })
})
