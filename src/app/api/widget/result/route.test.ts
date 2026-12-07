import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'
import bs58 from 'bs58'
import nacl from 'tweetnacl'

vi.mock('server-only', () => ({}))
vi.mock('@/lib/log', () => ({
  log: { info: () => {}, warn: () => {}, error: () => {}, alert: () => {} },
}))
vi.mock('@/lib/request', async orig => ({
  ...(await orig<typeof import('@/lib/request')>()),
  newRequestId: async () => 'req-w',
}))
vi.mock('next-auth', () => ({
  CredentialsSignin: class extends Error {
    code: string
    constructor(code?: string) {
      super(code)
      this.code = code ?? 'credentials'
    }
  },
}))
vi.mock('@/lib/env', () => ({
  resolveSiwsAuthority: () => ({ domain: 'vouch.test', origin: 'https://vouch.test' }),
  siwsHostInput: () => ({}),
}))
vi.mock('@/lib/api-guard', () => ({ guardRate: async () => null }))

type NonceRow = {
  id: string
  nonce: string
  walletAddress: string
  issuedAt: Date
  expiresAt: Date
  consumedAt: Date | null
}
const m = vi.hoisted(() => ({
  nonces: [] as NonceRow[],
  site: null as unknown,
  sites: {} as Record<string, unknown>,
  siteFails: false,
  created: [] as unknown[],
  verify: null as unknown,
  verifyCalls: 0,
}))
vi.mock('@/lib/verify', () => ({
  verifyWallet: async () => {
    m.verifyCalls++
    return m.verify
  },
}))
vi.mock('@/lib/prisma', () => ({
  prisma: {
    reputationSite: {
      findUnique: async ({ where }: { where: { siteKey: string } }) => {
        if (m.siteFails) throw Object.assign(new Error('down'), { code: 'P1001' })
        return where.siteKey in m.sites ? m.sites[where.siteKey] : m.site
      },
    },
    authNonce: {
      findUnique: async ({ where }: { where: { nonce: string } }) =>
        m.nonces.find(r => r.nonce === where.nonce) ?? null,
      updateMany: async ({
        where,
        data,
      }: {
        where: { id: string; expiresAt: { gt: Date }; walletAddress: string }
        data: { consumedAt: Date }
      }) => {
        let count = 0
        for (const r of m.nonces) {
          if (
            r.id === where.id &&
            r.consumedAt === null &&
            r.expiresAt.getTime() > where.expiresAt.gt.getTime() &&
            r.walletAddress === where.walletAddress
          ) {
            r.consumedAt = data.consumedAt
            count++
          }
        }
        return { count }
      },
    },
    widgetResult: {
      create: async (arg: unknown) => {
        m.created.push(arg)
        return arg
      },
    },
  },
}))

import { POST } from './route'

import { buildSignInMessage, widgetResources } from '@/lib/siws'

const kp = nacl.sign.keyPair()
const WALLET = bs58.encode(kp.publicKey)
const OTHER = bs58.encode(nacl.sign.keyPair().publicKey)
const HOST = 'https://host.example'
const SITE = { id: 's1', siteKey: 'site-1', allowedOrigins: [HOST] }
const SITE_B = { id: 's2', siteKey: 'site-2', allowedOrigins: [HOST] }
let counter = 0

/** Seeds a nonce and returns the signed request body. `signedFor` is the site the wallet signed for. */
function signed(
  opts: {
    signedFor?: string
    signedOrigin?: string
    ttlMs?: number
    ageMs?: number
    nonceWallet?: string
    consumed?: boolean
    bodySite?: string
  } = {},
) {
  const nonce = (++counter).toString(16).padStart(32, '0')
  const issuedAt = new Date(Date.now() - (opts.ageMs ?? 1000))
  const expiresAt = new Date(issuedAt.getTime() + (opts.ttlMs ?? 5 * 60 * 1000))
  m.nonces.push({
    id: `n${counter}`,
    nonce,
    walletAddress: opts.nonceWallet ?? WALLET,
    issuedAt,
    expiresAt,
    consumedAt: opts.consumed ? new Date() : null,
  })
  const message = buildSignInMessage({
    domain: 'vouch.test',
    origin: 'https://vouch.test',
    address: WALLET,
    nonce,
    issuedAt,
    expiresAt,
    resources: widgetResources(opts.signedFor ?? 'site-1', opts.signedOrigin ?? HOST),
  })
  const signature = Buffer.from(
    nacl.sign.detached(new TextEncoder().encode(message), kp.secretKey),
  ).toString('base64')
  return {
    site: opts.bodySite ?? 'site-1',
    origin: HOST,
    wallet: WALLET,
    nonce,
    signature,
  }
}

const post = (body: unknown, headers: Record<string, string> = {}) =>
  POST(
    new NextRequest('https://vouch.test/api/widget/result', {
      method: 'POST',
      body: typeof body === 'string' ? body : JSON.stringify(body),
      headers,
    }),
  )

beforeEach(() => {
  process.env.AUTH_SECRET = 'test-secret-test-secret-test-secret'
  m.nonces = []
  m.site = SITE
  m.sites = {}
  m.siteFails = false
  m.created = []
  m.verifyCalls = 0
  m.verify = { status: 'ok', proof: { verdict: 'VERIFIED_HUMAN', score: 72 } }
})

describe('POST /api/widget/result', () => {
  it('issues a signed result for a valid signature, with no session', async () => {
    const res = await post(signed())
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body.state).toBe('ok')
    expect(typeof body.token).toBe('string')
    expect(body.result).toMatchObject({
      site: 'site-1',
      wallet: WALLET,
      verdict: 'VERIFIED_HUMAN',
      band: '60-100',
    })
    expect(body.result.exp - body.result.iat).toBeLessThanOrEqual(600)
    expect(body.result.nonce).toMatch(/^[0-9a-f]{32}$/)
    expect(body.result.score).toBeUndefined()
    expect(m.created).toHaveLength(1)
  })

  it('rejects a bad signature with 401 and does not verify', async () => {
    const body = signed()
    const sig = Buffer.from(body.signature, 'base64')
    sig[0] ^= 0xff
    const res = await post({ ...body, signature: sig.toString('base64') })
    expect(res.status).toBe(401)
    expect((await res.json()).code).toBe('signature_invalid')
    expect(m.verifyCalls).toBe(0)
    expect(m.nonces[0].consumedAt).toBeNull()
  })

  it('rejects a reused nonce', async () => {
    const body = signed()
    expect((await post(body)).status).toBe(200)
    const again = await post(body)
    expect(again.status).toBe(401)
    expect((await again.json()).code).toBe('nonce_used')
    expect(m.verifyCalls).toBe(1)
  })

  it('rejects an expired nonce', async () => {
    const res = await post(signed({ ageMs: 10 * 60 * 1000 }))
    expect(res.status).toBe(401)
    expect((await res.json()).code).toBe('nonce_expired')
    expect(m.verifyCalls).toBe(0)
  })

  it('rejects a wallet that does not match the nonce', async () => {
    const res = await post({ ...signed({ nonceWallet: OTHER }) })
    expect(res.status).toBe(401)
    expect((await res.json()).code).toBe('nonce_wrong_wallet')
    expect(m.verifyCalls).toBe(0)
  })

  it('rejects a signature that was made for a different site in the statement', async () => {
    const res = await post(signed({ signedFor: 'site-other' }))
    expect(res.status).toBe(401)
    expect((await res.json()).code).toBe('signature_invalid')
    expect(m.verifyCalls).toBe(0)
  })

  it('rejects a signature made for another host origin', async () => {
    const res = await post(signed({ signedOrigin: 'https://other.example' }))
    expect(res.status).toBe(401)
    expect((await res.json()).code).toBe('signature_invalid')
  })

  it('rejects a signature produced for site A when it is presented for site B', async () => {
    m.sites = { 'site-1': SITE, 'site-2': SITE_B }
    const forA = signed({ signedFor: 'site-1' })
    const replay = await post({ ...forA, site: 'site-2' })
    expect(replay.status).toBe(401)
    expect((await replay.json()).code).toBe('signature_invalid')
    expect(m.verifyCalls).toBe(0)
    // Site A still accepts it: the failed replay did not burn the nonce.
    expect((await post(forA)).status).toBe(200)
  })

  it('rejects a body with a missing signature', async () => {
    const { signature: _s, ...rest } = signed()
    void _s
    expect((await post(rest)).status).toBe(400)
  })

  it('rejects an unregistered origin with 403 and never verifies', async () => {
    const res = await post({ ...signed(), origin: 'https://evil.example' })
    expect(res.status).toBe(403)
    expect((await res.json()).code).toBe('origin_not_allowed')
    expect(m.verifyCalls).toBe(0)
  })

  it('answers an unknown site the same as an unregistered origin', async () => {
    m.site = null
    const res = await post(signed())
    expect(res.status).toBe(403)
    expect((await res.json()).code).toBe('origin_not_allowed')
  })

  it('rejects a browser Origin header that is neither the host nor Vouch', async () => {
    const res = await post(signed(), { origin: 'https://evil.example' })
    expect(res.status).toBe(403)
    expect(m.verifyCalls).toBe(0)
  })

  it('accepts a browser Origin header from Vouch itself (the iframe)', async () => {
    const res = await post(signed(), { origin: 'https://vouch.test' })
    expect(res.status).toBe(200)
  })

  it('returns the distinct unavailable state with no verdict', async () => {
    m.verify = { status: 'unavailable' }
    const res = await post(signed())
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body).toEqual({ requestId: 'req-w', state: 'unavailable' })
    expect(m.created).toHaveLength(0)
  })

  it('answers 503 (not 500) when the site lookup hits a database outage', async () => {
    m.siteFails = true
    const res = await post(signed())
    expect(res.status).toBe(503)
    expect(res.headers.get('retry-after')).toBe('30')
    expect(m.verifyCalls).toBe(0)
  })
})
