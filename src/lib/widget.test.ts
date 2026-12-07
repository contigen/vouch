import { beforeAll, describe, expect, it, vi } from 'vitest'
import fc from 'fast-check'

vi.mock('server-only', () => ({}))

import {
  bandFor,
  buildPayload,
  openToken,
  originAllowed,
  secretMatches,
  signPayload,
  WIDGET_MAX_TTL_SECONDS,
} from './widget'
import { sha256Hex } from './crypto'

beforeAll(() => {
  process.env.AUTH_SECRET = 'test-secret'
})

const base = { site: 'site_1', wallet: 'W'.repeat(44), verdict: 'VERIFIED_HUMAN' as const, score: 80, nowSeconds: 1_700_000_000 }

describe('widget tokens', () => {
  it('round-trips a signed payload without audit data', () => {
    const p = buildPayload(base)
    const { token, id } = signPayload(p)
    expect(openToken(token)).toEqual(p)
    expect(id).toBe(sha256Hex(token))
    expect(Object.keys(p).sort()).toEqual(['band', 'exp', 'iat', 'nonce', 'site', 'v', 'verdict', 'wallet'])
  })

  it('rejects a tampered token', () => {
    const { token } = signPayload(buildPayload(base))
    const [body, sig] = token.split('.')
    const forged = Buffer.from(JSON.stringify({ ...buildPayload({ ...base, verdict: 'SUSPECTED_BOT' }) })).toString('base64url')
    expect(openToken(`${forged}.${sig}`)).toBeNull()
    expect(openToken(`${body}.x${sig}`)).toBeNull()
    expect(openToken('garbage')).toBeNull()
  })

  it('caps expiry at 10 minutes and uses unique nonces', () => {
    fc.assert(
      fc.property(fc.integer({ min: 1, max: 100_000 }), (ttl) => {
        const p = buildPayload({ ...base, ttlSeconds: ttl })
        return p.exp - p.iat <= WIDGET_MAX_TTL_SECONDS && p.exp > p.iat
      }),
    )
    expect(buildPayload(base).nonce).not.toBe(buildPayload(base).nonce)
  })

  it('maps scores to bands', () => {
    expect(bandFor(60)).toBe('60-100')
    expect(bandFor(59)).toBe('30-59')
    expect(bandFor(30)).toBe('30-59')
    expect(bandFor(29)).toBe('0-29')
  })
})

describe('widget site checks', () => {
  it('matches origins exactly after normalisation', () => {
    const allowed = ['https://shop.example', 'http://localhost:3000/']
    expect(originAllowed('https://shop.example', allowed)).toBe(true)
    expect(originAllowed('http://localhost:3000', allowed)).toBe(true)
    expect(originAllowed('https://evil.example', allowed)).toBe(false)
    expect(originAllowed('https://shop.example.evil.com', allowed)).toBe(false)
    expect(originAllowed('javascript:alert(1)', allowed)).toBe(false)
  })

  it('compares the site secret against its hash', () => {
    const hash = sha256Hex('s3cret')
    expect(secretMatches('s3cret', hash)).toBe(true)
    expect(secretMatches('other', hash)).toBe(false)
  })
})
