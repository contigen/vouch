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
  newRequestId: async () => 'req-n',
}))
vi.mock('@/lib/api-guard', () => ({ guardRate: async () => null }))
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

const m = vi.hoisted(() => ({ site: null as unknown, created: [] as unknown[] }))
vi.mock('@/lib/prisma', () => ({
  prisma: {
    reputationSite: { findUnique: async () => m.site },
    authNonce: {
      create: async (arg: unknown) => {
        m.created.push(arg)
        return arg
      },
    },
  },
}))

import { POST } from './route'

const ADDRESS = bs58.encode(nacl.sign.keyPair().publicKey)
const post = (body: unknown) =>
  POST(
    new NextRequest('https://vouch.test/api/widget/nonce', {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  )

beforeEach(() => {
  m.site = { id: 's1', siteKey: 'site-1', allowedOrigins: ['https://host.example'] }
  m.created = []
})

describe('POST /api/widget/nonce', () => {
  it('issues a message for the Vouch host that names the site and host origin', async () => {
    const res = await post({ address: ADDRESS, site: 'site-1', origin: 'https://host.example' })
    expect(res.status).toBe(200)
    const { message, nonce } = await res.json()
    expect(nonce).toMatch(/^[0-9a-f]{32}$/)
    expect(message.startsWith('vouch.test wants you to sign in')).toBe(true)
    expect(message).toContain('- vouch-widget-site: site-1')
    expect(message).toContain('- vouch-widget-origin: https://host.example')
    expect(m.created).toHaveLength(1)
  })

  it('refuses an origin that is not registered for the site', async () => {
    const res = await post({ address: ADDRESS, site: 'site-1', origin: 'https://evil.example' })
    expect(res.status).toBe(403)
    expect(m.created).toHaveLength(0)
  })

  it('refuses an unknown site', async () => {
    m.site = null
    const res = await post({ address: ADDRESS, site: 'nope', origin: 'https://host.example' })
    expect(res.status).toBe(403)
  })

  it('refuses an invalid address', async () => {
    const res = await post({ address: 'abc', site: 'site-1', origin: 'https://host.example' })
    expect(res.status).toBe(400)
  })
})
