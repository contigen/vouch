// Feature: vouch, Property 1: Sign-in message contains every required field
import fc from 'fast-check'
import { describe, expect, test, vi } from 'vitest'

// Stub modules that only matter for I/O. buildSignInMessage is pure.
vi.mock('server-only', () => ({}))
vi.mock('next-auth', () => ({
  CredentialsSignin: class extends Error {
    code = ''
  },
}))
vi.mock('@/lib/prisma', () => ({ prisma: {} }))
vi.mock('@/lib/env', () => ({
  resolveSiwsAuthority: () => ({ domain: 'example.com', origin: 'https://example.com' }),
}))

import { buildSignInMessage, SIWS_STATEMENT } from '@/lib/siws'

const BASE58 = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz'
const base58 = fc
  .array(fc.constantFrom(...BASE58), { minLength: 1, maxLength: 40 })
  .map(chars => chars.join(''))

const domain = fc.domain()
const origin = domain.map(d => `https://${d}`)
const address = base58
const nonce = fc.stringMatching(/^[0-9a-f]{32}$/)
const date = fc.date({
  min: new Date('2000-01-01'),
  max: new Date('2100-01-01'),
  noInvalidDate: true,
})

describe('Property 1: sign-in message contains every required field', () => {
  test('contains domain, address, statement, URI, version, nonce, issued-at and expiry', () => {
    fc.assert(
      fc.property(
        domain,
        origin,
        address,
        nonce,
        date,
        date,
        (d, o, a, n, issuedAt, expiresAt) => {
          const msg = buildSignInMessage({
            domain: d,
            origin: o,
            address: a,
            nonce: n,
            issuedAt,
            expiresAt,
          })
          const lines = msg.split('\n')
          expect(lines[0]).toBe(
            `${d} wants you to sign in with your Solana account:`,
          )
          expect(lines[1]).toBe(a)
          expect(msg).toContain(SIWS_STATEMENT)
          expect(lines).toContain(`URI: ${o}`)
          expect(lines).toContain('Version: 1')
          expect(lines).toContain(`Nonce: ${n}`)
          expect(lines).toContain(`Issued At: ${issuedAt.toISOString()}`)
          expect(lines).toContain(`Expiration Time: ${expiresAt.toISOString()}`)
        },
      ),
      { numRuns: 100 },
    )
  })

  test('is deterministic for the same inputs', () => {
    fc.assert(
      fc.property(
        domain,
        origin,
        address,
        nonce,
        date,
        date,
        (d, o, a, n, i, e) => {
          const p = {
            domain: d,
            origin: o,
            address: a,
            nonce: n,
            issuedAt: i,
            expiresAt: e,
          }
          expect(buildSignInMessage(p)).toBe(buildSignInMessage({ ...p }))
        },
      ),
      { numRuns: 100 },
    )
  })
})
