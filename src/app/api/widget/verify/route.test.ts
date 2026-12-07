import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'

vi.mock('server-only', () => ({}))
vi.mock('@/lib/log', () => ({
  log: { info: () => {}, warn: () => {}, error: () => {}, alert: () => {} },
}))
vi.mock('@/lib/request', async orig => ({
  ...(await orig<typeof import('@/lib/request')>()),
  newRequestId: async () => 'req-v',
}))
vi.mock('@/lib/api-guard', () => ({ guardRate: async () => null }))

interface Row {
  id: string
  siteId: string
  consumedAt: Date | null
  expiresAt: Date
}
const m = vi.hoisted(() => ({
  site: null as unknown,
  rows: new Map<string, unknown>(),
  failOn: null as null | 'site' | 'consume' | 'lookup',
}))

function down(): never {
  throw Object.assign(new Error('down'), { code: 'P1001' })
}
vi.mock('@/lib/prisma', () => ({
  prisma: {
    reputationSite: {
      findUnique: async () => {
        if (m.failOn === 'site') down()
        return m.site
      },
    },
    widgetResult: {
      // Mirrors the route's atomic conditional update.
      updateMany: async ({ where, data }: { where: Row & { expiresAt: { gt: Date } }; data: { consumedAt: Date } }) => {
        if (m.failOn === 'consume') down()
        const row = m.rows.get(where.id) as Row | undefined
        if (!row || row.siteId !== where.siteId || row.consumedAt !== null || !(row.expiresAt > where.expiresAt.gt)) {
          return { count: 0 }
        }
        row.consumedAt = data.consumedAt
        return { count: 1 }
      },
      findFirst: async ({ where }: { where: { id: string; siteId: string } }) => {
        if (m.failOn === 'lookup') down()
        const row = m.rows.get(where.id) as Row | undefined
        return row && row.siteId === where.siteId ? row : null
      },
    },
  },
}))

import { POST } from './route'
import { sha256Hex } from '@/lib/crypto'
import { buildPayload, signPayload } from '@/lib/widget'

const WALLET = 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v'
const SECRET = 'site-secret'
const SITE = { id: 's1', siteKey: 'site-1', secretHash: sha256Hex(SECRET) }

function issue(nowSeconds = Math.floor(Date.now() / 1000)) {
  const payload = buildPayload({ site: 'site-1', wallet: WALLET, verdict: 'VERIFIED_HUMAN', score: 80, nowSeconds })
  const { token, id } = signPayload(payload)
  m.rows.set(id, { id, siteId: 's1', consumedAt: null, expiresAt: new Date(payload.exp * 1000) })
  return { token, payload }
}

const confirm = (token: unknown, secret: string | null = SECRET) =>
  POST(
    new NextRequest('https://vouch.test/api/widget/verify', {
      method: 'POST',
      body: JSON.stringify({ token }),
      headers: secret === null ? {} : { authorization: `Bearer ${secret}` },
    }),
  )

beforeEach(() => {
  process.env.AUTH_SECRET = 'test-secret-test-secret-test-secret'
  m.site = SITE
  m.rows = new Map()
  m.failOn = null
})

describe('POST /api/widget/verify', () => {
  it('confirms a fresh token once and returns the signed result', async () => {
    const { token, payload } = issue()
    const res = await confirm(token)
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ requestId: 'req-v', valid: true, result: payload })
  })

  it('rejects a second confirmation of the same token as consumed', async () => {
    const { token } = issue()
    await confirm(token)
    const res = await confirm(token)
    expect((await res.json())).toMatchObject({ valid: false, reason: 'consumed' })
  })

  it('rejects an expired token as expired', async () => {
    const { token } = issue(Math.floor(Date.now() / 1000) - 3600)
    const res = await confirm(token)
    expect(await res.json()).toMatchObject({ valid: false, reason: 'expired' })
  })

  it('rejects a forged token as invalid', async () => {
    const { token } = issue()
    const forged = `${token.split('.')[0]}.AAAA`
    expect(await (await confirm(forged)).json()).toMatchObject({ valid: false, reason: 'invalid' })
  })

  it('rejects a valid signature that was never stored as invalid', async () => {
    const { token } = issue()
    m.rows.clear()
    expect(await (await confirm(token)).json()).toMatchObject({ valid: false, reason: 'invalid' })
  })

  it('requires the site secret', async () => {
    const { token } = issue()
    expect((await confirm(token, null)).status).toBe(401)
    expect((await confirm(token, 'wrong')).status).toBe(401)
  })

  it.each(['site', 'consume', 'lookup'] as const)('answers 503 on a database outage at %s', async step => {
    // 'lookup' only runs after a failed consume, so use a consumed token for it.
    const { token } = issue()
    if (step === 'lookup') await confirm(token)
    m.failOn = step
    const res = await confirm(token)
    expect(res.status).toBe(503)
    expect(res.headers.get('retry-after')).toBe('30')
  })
})
