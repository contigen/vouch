// Task 13.7: example tests for /api/actions/drop/[slug].
// **Validates: Requirements 29.5, 6.4, 13.12**
import { Keypair } from '@solana/web3.js'
import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('server-only', () => ({}))
vi.mock('next/server', () => ({ connection: async () => undefined }))

const { findUnique, consumeRateLimit, verify, loadDrop } = vi.hoisted(() => ({
  loadDrop: vi.fn<(slug: string) => Promise<unknown>>(),
  findUnique: vi.fn(),
  consumeRateLimit: vi.fn(),
  verify: vi.fn<(...a: unknown[]) => Promise<unknown>>(),
}))
vi.mock('@/lib/prisma', () => ({ prisma: { drop: { findUnique } } }))

vi.mock('@/lib/rate-limit', () => ({ consumeRateLimit }))

// CoinGecko is mocked at the verify step: the real claim pipeline runs, with a
// verifier that reports what verifyWallet returns for a CoinGecko 429 or 5xx.
vi.mock('@/lib/claim-pipeline', async () => {
  const actual = await vi.importActual<typeof import('@/lib/claim-pipeline')>(
    '@/lib/claim-pipeline',
  )
  return {
    ...actual,
    runClaimPipeline: (args: Parameters<typeof actual.runClaimPipeline>[0]) =>
      actual.runClaimPipeline(args, {
        loadDrop: loadDrop as never,
        fetchDrop: async () =>
          ({
            address: Keypair.generate().publicKey,
            creator: Keypair.generate().publicKey,
            closedAt: 0n,
            claimedCount: 0n,
            maxSupply: 10n,
            basePriceLamports: 0n,
          }) as never,
        fetchReceipt: async () => null,
        getBalance: async () => 10n ** 12n,
        rent: async () => 2_000_000n,
        latestBlockhash: async () => Keypair.generate().publicKey.toBase58(),
        simulate: async () => ({ err: null, logs: [] }),
        verify: verify as never,
        issue: (async () => {
          throw new Error('issue must not be reached')
        }) as never,
        reserveReferral: async () => false,
        releaseReferral: async () => undefined,
      }),
  }
})

import { GET, OPTIONS, POST } from '@/app/api/actions/drop/[slug]/route'
import { ACTIONS_HEADERS } from '@/lib/actions-headers'

const ctx = (slug: string) => ({ params: Promise.resolve({ slug }) })
const url = 'http://localhost:3000/api/actions/drop/demo'
const wallet = Keypair.generate().publicKey.toBase58()

function req(
  method: string,
  body?: string,
  headers: Record<string, string> = {},
) {
  const r = new Request(url, { method, body, headers }) as Request & {
    nextUrl: URL
  }
  r.nextUrl = new URL(url)
  return r as never
}
const post = (body: unknown) =>
  POST(req('POST', JSON.stringify(body)), ctx('demo'))

function expectHeaders(res: Response) {
  for (const [k, v] of Object.entries(ACTIONS_HEADERS))
    expect(res.headers.get(k)).toBe(v)
}

beforeEach(() => {
  vi.clearAllMocks()
  consumeRateLimit.mockResolvedValue({ allowed: true })
  loadDrop.mockImplementation(async slug => ({
    slug,
    type: 'PRICED',
    status: 'PUBLISHED',
    onchainAddress: 'x',
  }))
  findUnique.mockResolvedValue({
    title: 'Demo drop',
    description: 'A demo.',
    type: 'PRICED',
    status: 'PUBLISHED',
    basePriceLamports: 0n,
    deletedAt: null,
  })
})

describe('OPTIONS', () => {
  it('returns 204 with the full header set', async () => {
    const res = await OPTIONS()
    expect(res.status).toBe(204)
    expectHeaders(res)
  })
})

describe('GET', () => {
  it('returns an action with the attribution text last', async () => {
    const res = await GET(req('GET'), ctx('demo'))
    const body = await res.json()
    expect(res.status).toBe(200)
    expectHeaders(res)
    expect(body.type).toBe('action')
    expect(body.label).toBe('Verify Humanity & Claim')
    expect(
      body.description.endsWith(
        'Onchain & market data powered by CoinGecko API',
      ),
    ).toBe(true)
  })

  it('uses the uploaded drop image as the Blink icon when present', async () => {
    const sha = 'a'.repeat(64)
    findUnique.mockResolvedValue({
      title: 'Demo drop',
      description: 'A demo.',
      type: 'PRICED',
      status: 'PUBLISHED',
      basePriceLamports: 0n,
      imageSha256: sha,
      deletedAt: null,
    })
    const res = await GET(req('GET'), ctx('demo'))
    const body = await res.json()
    expect(res.status).toBe(200)
    expect(body.icon).toBe(`http://localhost:3000/api/images/${sha}`)
  })

  it('returns 404 ActionError for an unknown slug', async () => {
    findUnique.mockResolvedValue(null)
    const res = await GET(req('GET'), ctx('nope'))
    expect(res.status).toBe(404)
    expectHeaders(res)
    expect(await res.json()).toEqual({
      message: "We couldn't find that drop.",
      requestId: expect.any(String),
    })
  })

  it('returns 404 without touching the database for an invalid slug', async () => {
    const res = await GET(req('GET'), ctx('Bad Slug!'))
    expect(res.status).toBe(404)
    expect(findUnique).not.toHaveBeenCalled()
  })

  it('returns 503 when the database is down', async () => {
    findUnique.mockRejectedValue(new Error('down'))
    const res = await GET(req('GET'), ctx('demo'))
    expect(res.status).toBe(503)
    expectHeaders(res)
  })
})

describe('POST', () => {
  it('returns 429 ActionError with no transaction when CoinGecko rate limits', async () => {
    verify.mockResolvedValue({ status: 'rate_limited', retryAfterSeconds: 7 })
    const res = await post({ account: wallet })
    const body = await res.json()
    expect(res.status).toBe(429)
    expect(res.headers.get('Retry-After')).toBe('7')
    expectHeaders(res)
    expect(body.transaction).toBeUndefined()
    expect(typeof body.message).toBe('string')
  })

  it('returns 503 ActionError with no transaction when CoinGecko returns 5xx', async () => {
    verify.mockResolvedValue({
      status: 'unavailable',
      reason: 'coingecko',
      requestId: 'r',
    })
    const res = await post({ account: wallet })
    const body = await res.json()
    expect(res.status).toBe(503)
    expect(res.headers.get('Retry-After')).toBe('30')
    expectHeaders(res)
    expect(body.transaction).toBeUndefined()
    expect(typeof body.message).toBe('string')
  })

  it('returns 503 with no transaction when the verifier throws', async () => {
    verify.mockRejectedValue(new Error('CoinGecko 502'))
    const res = await post({ account: wallet })
    expect(res.status).toBe(503)
    expect((await res.json()).transaction).toBeUndefined()
  })

  it('returns 404 ActionError for an unknown slug without calling CoinGecko', async () => {
    loadDrop.mockResolvedValue(null)
    const res = await POST(
      req('POST', JSON.stringify({ account: wallet })),
      ctx('nope'),
    )
    expect(res.status).toBe(404)
    expectHeaders(res)
    expect((await res.json()).transaction).toBeUndefined()
    expect(verify).not.toHaveBeenCalled()
  })

  it('rejects a missing or invalid account with 400', async () => {
    for (const body of [{}, { account: 'not-a-wallet' }, { account: 5 }]) {
      const res = await post(body)
      expect(res.status).toBe(400)
      expectHeaders(res)
    }
    expect(verify).not.toHaveBeenCalled()
  })

  it('rejects malformed JSON with 400', async () => {
    const res = await POST(req('POST', '{nope'), ctx('demo'))
    expect(res.status).toBe(400)
    expectHeaders(res)
  })

  it('rejects an oversized body with 413', async () => {
    const res = await POST(
      req('POST', JSON.stringify({ account: wallet, pad: 'x'.repeat(3000) })),
      ctx('demo'),
    )
    expect(res.status).toBe(413)
    expectHeaders(res)
  })

  it('returns 429 with Retry-After when the IP limit is hit', async () => {
    consumeRateLimit.mockResolvedValueOnce({
      allowed: false,
      retryAfterSeconds: 12,
    })
    const res = await post({ account: wallet })
    expect(res.status).toBe(429)
    expect(res.headers.get('Retry-After')).toBe('12')
    expect(verify).not.toHaveBeenCalled()
  })

  it('fails closed with 503 when the rate limiter is down', async () => {
    consumeRateLimit.mockRejectedValue(new Error('db down'))
    const res = await post({ account: wallet })
    expect(res.status).toBe(503)
    expectHeaders(res)
    expect((await res.json()).transaction).toBeUndefined()
  })
})
