// Feature: vouch, Property 2: Sign-in verification accepts only an exact match and rejects every single-field mutation
// **Validates: Requirements 1.3, 1.5**
import fc from 'fast-check'
import bs58 from 'bs58'
import nacl from 'tweetnacl'
import { beforeEach, describe, expect, test, vi } from 'vitest'

type NonceRow = {
  id: string
  nonce: string
  walletAddress: string
  issuedAt: Date
  expiresAt: Date
  consumedAt: Date | null
}

// In-memory stand-in for the prisma layer.
const db = vi.hoisted(() => ({
  nonces: [] as NonceRow[],
  users: [] as { id: string; walletAddress: string; lastSignInAt: Date }[],
}))

vi.mock('server-only', () => ({}))
// next-auth cannot be resolved by Vitest's node runner; SiwsError only needs a base class with `code`.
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
vi.mock('@/lib/prisma', () => ({
  prisma: {
    authNonce: {
      findUnique: async ({ where }: { where: { nonce: string } }) =>
        db.nonces.find(r => r.nonce === where.nonce) ?? null,
      updateMany: async ({
        where,
        data,
      }: {
        where: {
          id: string
          consumedAt: null
          expiresAt: { gt: Date }
          walletAddress: string
        }
        data: { consumedAt: Date }
      }) => {
        let count = 0
        for (const r of db.nonces) {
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
    user: {
      upsert: async ({
        where,
        create,
        update,
      }: {
        where: { walletAddress: string }
        create: { walletAddress: string; lastSignInAt: Date }
        update: { lastSignInAt: Date }
      }) => {
        const existing = db.users.find(
          u => u.walletAddress === where.walletAddress,
        )
        if (existing) {
          existing.lastSignInAt = update.lastSignInAt
          return existing
        }
        const u = { id: `u${db.users.length + 1}`, ...create }
        db.users.push(u)
        return u
      },
    },
  },
}))

import {
  SIWS_STATEMENT,
  SiwsError,
  buildSignInMessage,
  verifySignIn,
} from '@/lib/siws'

const ORIGIN = 'https://vouch.test'
const NUM_RUNS = 100

const seedArb = fc.uint8Array({ minLength: 32, maxLength: 32 })
const nonceArb = fc
  .uint8Array({ minLength: 16, maxLength: 16 })
  .map(b => Buffer.from(b).toString('hex'))
const issuedAtArb = fc.date({
  min: new Date('2021-01-01'),
  max: new Date('2040-01-01'),
  noInvalidDate: true,
})
const ttlArb = fc.integer({ min: 1_000, max: 5 * 60 * 1000 })

type Scenario = {
  kp: nacl.SignKeyPair
  address: string
  nonce: string
  issuedAt: Date
  expiresAt: Date
}

const scenarioArb: fc.Arbitrary<Scenario> = fc
  .record({
    seed: seedArb,
    nonce: nonceArb,
    issuedAt: issuedAtArb,
    ttl: ttlArb,
  })
  .map(({ seed, nonce, issuedAt, ttl }) => {
    const kp = nacl.sign.keyPair.fromSeed(seed)
    return {
      kp,
      address: bs58.encode(kp.publicKey),
      nonce,
      issuedAt,
      expiresAt: new Date(issuedAt.getTime() + ttl),
    }
  })

function messageFor(
  s: Scenario,
  overrides: Partial<Parameters<typeof buildSignInMessage>[0]> = {},
): string {
  return buildSignInMessage({
    domain: 'vouch.test',
    origin: ORIGIN,
    address: s.address,
    nonce: s.nonce,
    issuedAt: s.issuedAt,
    expiresAt: s.expiresAt,
    ...overrides,
  })
}

function sign(kp: nacl.SignKeyPair, message: string): string {
  return Buffer.from(
    nacl.sign.detached(new TextEncoder().encode(message), kp.secretKey),
  ).toString('base64')
}

function seedNonce(s: Scenario, extra: Partial<NonceRow> = {}) {
  db.nonces.push({
    id: `n-${s.nonce}`,
    nonce: s.nonce,
    walletAddress: s.address,
    issuedAt: s.issuedAt,
    expiresAt: s.expiresAt,
    consumedAt: null,
    ...extra,
  })
}

async function codeOf(p: Promise<unknown>): Promise<string> {
  try {
    await p
  } catch (e) {
    expect(e).toBeInstanceOf(SiwsError)
    return (e as SiwsError).code
  }
  return 'ACCEPTED'
}

const validCreds = (s: Scenario) => ({
  address: s.address,
  nonce: s.nonce,
  signature: sign(s.kp, messageFor(s)),
})
const midpoint = (s: Scenario) =>
  new Date((s.issuedAt.getTime() + s.expiresAt.getTime()) / 2)

beforeEach(() => {
  db.nonces.length = 0
  db.users.length = 0
  delete process.env.AUTH_URL
})

describe('Property 2: sign-in verification', () => {
  test('exact match is accepted once, consumes the nonce, and replay is rejected', async () => {
    await fc.assert(
      fc.asyncProperty(scenarioArb, async s => {
        db.nonces.length = 0
        db.users.length = 0
        seedNonce(s)
        const now = midpoint(s)
        const user = await verifySignIn(validCreds(s), now)
        expect(user.walletAddress).toBe(s.address)
        expect(db.nonces[0].consumedAt).toEqual(now)
        expect(await codeOf(verifySignIn(validCreds(s), now))).toBe(
          'nonce_used',
        )
      }),
      { numRuns: NUM_RUNS },
    )
  }, 60_000)

  test('every single-field mutation is rejected and leaves the nonce unconsumed', async () => {
    const mutationArb = fc.constantFrom(
      'signature_bitflip',
      'signature_other_key',
      'nonce_changed',
      'address_changed',
      'expired',
      'already_consumed',
      'signed_domain_changed',
      'signed_origin_changed',
      'signed_statement_changed',
      'signed_issuedAt_changed',
      'signed_expiresAt_changed',
      'signed_nonce_changed',
      'signed_address_changed',
    )
    await fc.assert(
      fc.asyncProperty(
        scenarioArb,
        mutationArb,
        seedArb,
        fc.integer({ min: 0, max: 63 }),
        fc.integer({ min: 0, max: 7 }),
        fc.integer({ min: 1, max: 1_000_000 }),
        async (s, mutation, otherSeed, byteIdx, bit, delta) => {
          db.nonces.length = 0
          db.users.length = 0
          seedNonce(s)
          const now = midpoint(s)
          const creds = validCreds(s)
          const other = nacl.sign.keyPair.fromSeed(otherSeed)
          const otherIsSame =
            Buffer.compare(
              Buffer.from(other.publicKey),
              Buffer.from(s.kp.publicKey),
            ) === 0
          let expected: string
          let at = now

          switch (mutation) {
            case 'signature_bitflip': {
              const bytes = Buffer.from(creds.signature, 'base64')
              bytes[byteIdx] ^= 1 << bit
              creds.signature = bytes.toString('base64')
              expected = 'signature_invalid'
              break
            }
            case 'signature_other_key':
              if (otherIsSame) return
              creds.signature = sign(other, messageFor(s))
              expected = 'signature_invalid'
              break
            case 'nonce_changed': {
              const flipped =
                (s.nonce[0] === '0' ? '1' : '0') + s.nonce.slice(1)
              creds.nonce = flipped
              expected = 'nonce_unknown'
              break
            }
            case 'address_changed':
              if (otherIsSame) return
              creds.address = bs58.encode(other.publicKey)
              creds.signature = sign(
                other,
                messageFor(s, { address: creds.address }),
              )
              expected = 'nonce_wrong_wallet'
              break
            case 'expired':
              at = new Date(
                s.expiresAt.getTime() + (delta % 2 === 0 ? 0 : delta),
              )
              expected = 'nonce_expired'
              break
            case 'already_consumed':
              db.nonces[0].consumedAt = new Date(s.issuedAt.getTime())
              expected = 'nonce_used'
              break
            case 'signed_domain_changed':
              creds.signature = sign(
                s.kp,
                messageFor(s, { domain: 'evil.test' }),
              )
              expected = 'signature_invalid'
              break
            case 'signed_origin_changed':
              creds.signature = sign(
                s.kp,
                messageFor(s, { origin: 'https://evil.test' }),
              )
              expected = 'signature_invalid'
              break
            case 'signed_statement_changed':
              expect(SIWS_STATEMENT.length).toBeGreaterThan(0)
              creds.signature = sign(
                s.kp,
                messageFor(s).replace(
                  SIWS_STATEMENT,
                  SIWS_STATEMENT + ' Also send funds.',
                ),
              )
              expected = 'signature_invalid'
              break
            case 'signed_issuedAt_changed':
              creds.signature = sign(
                s.kp,
                messageFor(s, {
                  issuedAt: new Date(s.issuedAt.getTime() + delta),
                }),
              )
              expected = 'signature_invalid'
              break
            case 'signed_expiresAt_changed':
              creds.signature = sign(
                s.kp,
                messageFor(s, {
                  expiresAt: new Date(s.expiresAt.getTime() + delta),
                }),
              )
              expected = 'signature_invalid'
              break
            case 'signed_nonce_changed':
              creds.signature = sign(
                s.kp,
                messageFor(s, {
                  nonce: (s.nonce[0] === '0' ? '1' : '0') + s.nonce.slice(1),
                }),
              )
              expected = 'signature_invalid'
              break
            case 'signed_address_changed':
              if (otherIsSame) return
              creds.signature = sign(
                s.kp,
                messageFor(s, { address: bs58.encode(other.publicKey) }),
              )
              expected = 'signature_invalid'
              break
          }

          expect(await codeOf(verifySignIn(creds, at))).toBe(expected)
          expect(db.users).toHaveLength(0)
          if (mutation !== 'already_consumed')
            expect(db.nonces[0].consumedAt).toBeNull()
        },
      ),
      { numRuns: NUM_RUNS },
    )
  })
})
