/* eslint-disable @typescript-eslint/no-explicit-any */
// Feature: vouch, Property 3: A bare wallet address is never a valid credential
// **Validates: Requirements 1.9**
import fc from 'fast-check'
import bs58 from 'bs58'
import { beforeEach, describe, expect, test, vi } from 'vitest'

const h = vi.hoisted(() => ({
  config: null as null | { providers: any[] },
  writes: 0,
}))

vi.mock('server-only', () => ({}))
// Capture the config passed to NextAuth so the real `authorize` can be called directly.
vi.mock('next-auth', () => ({
  default: (config: { providers: any[] }) => {
    h.config = config
    return { handlers: {}, signIn: vi.fn(), signOut: vi.fn(), auth: vi.fn() }
  },
  CredentialsSignin: class extends Error {
    code: string
    constructor(code?: string) {
      super(code)
      this.code = code ?? 'credentials'
    }
  },
}))
vi.mock('next-auth/providers/credentials', () => ({
  default: (options: unknown) => options,
}))
vi.mock('@/lib/env', () => ({
  resolveSiwsAuthority: () => ({ domain: 'vouch.test', origin: 'https://vouch.test' }),
}))
// Empty store: no nonce exists, so nothing can legitimately verify. Count any write.
vi.mock('@/lib/prisma', () => ({
  prisma: {
    authNonce: {
      findUnique: async () => null,
      updateMany: async () => {
        h.writes++
        return { count: 0 }
      },
    },
    user: {
      upsert: async () => {
        h.writes++
        return { id: 'u1', walletAddress: 'x' }
      },
    },
  },
}))

await import('@/auth')

const authorize = (): ((c: unknown) => Promise<unknown>) =>
  h.config!.providers[0].authorize

const addressArb = fc
  .uint8Array({ minLength: 32, maxLength: 32 })
  .map((b) => bs58.encode(b))
const nonceArb = fc
  .uint8Array({ minLength: 16, maxLength: 16 })
  .map((b) => Buffer.from(b).toString('hex'))
const sigArb = fc
  .uint8Array({ minLength: 64, maxLength: 64 })
  .map((b) => Buffer.from(b).toString('base64'))

async function outcome(creds: unknown): Promise<unknown> {
  try {
    return await authorize()(creds)
  } catch {
    return null
  }
}

beforeEach(() => {
  h.writes = 0
})

describe('Property 3: bare wallet address is never a valid credential', () => {
  test('address alone, or with a malformed address, yields no user and no writes', async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.oneof(addressArb, fc.string(), fc.anything()),
        fc.constantFrom('address', 'walletAddress'),
        async (address, key) => {
          const result = await outcome({ [key]: address })
          expect(result).toBeNull()
          expect(h.writes).toBe(0)
        },
      ),
      { numRuns: 100 },
    )
  })

  test('address with an unissued nonce and arbitrary signature yields no user and no writes', async () => {
    await fc.assert(
      fc.asyncProperty(
        addressArb,
        fc.option(nonceArb, { nil: undefined }),
        fc.option(sigArb, { nil: undefined }),
        async (address, nonce, signature) => {
          const result = await outcome({ address, nonce, signature })
          expect(result).toBeNull()
          expect(h.writes).toBe(0)
        },
      ),
      { numRuns: 100 },
    )
  })

  test('missing or non-object credentials yield no user', async () => {
    for (const creds of [undefined, null, {}, 'abc', 42, []]) {
      expect(await outcome(creds)).toBeNull()
    }
    expect(h.writes).toBe(0)
  })
})
