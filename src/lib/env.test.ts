import fc from 'fast-check'
import { describe, expect, it } from 'vitest'
import { assertEnv, type EnvKey } from './env'

const REQUIRED: EnvKey[] = [
  'DATABASE_URL',
  'AUTH_SECRET',
  'COINGECKO_API_KEY',
  'ATTESTER_SECRET_KEY',
  'GATED_SECRET_KEY',
  'HEALTH_TOKEN',
  'CRON_SECRET',
  'NEXT_PUBLIC_SOLANA_RPC_URL',
  'NEXT_PUBLIC_VOUCH_PROGRAM_ID',
]

const token = fc.stringMatching(/^[a-z0-9]{12,24}$/).map((s) => `zq${s}`)

/** A fully valid environment where every value is a distinctive random token. */
const validEnv = fc
  .record({
    DATABASE_URL: token,
    AUTH_SECRET: token,
    COINGECKO_API_KEY: token,
    HEALTH_TOKEN: token,
    CRON_SECRET: token,
    NEXT_PUBLIC_VOUCH_PROGRAM_ID: token,
    rpc: token,
    gated: fc.uint8Array({ minLength: 32, maxLength: 32 }),
  })
  .map(({ rpc, gated, ...rest }) => ({
    ...rest,
    NEXT_PUBLIC_SOLANA_RPC_URL: `https://${rpc}.example.com`,
    ATTESTER_SECRET_KEY: '1'.repeat(64), // base58 for 64 zero bytes
    GATED_SECRET_KEY: Buffer.from(gated).toString('base64'),
  }))

describe('assertEnv', () => {
  it('accepts a complete environment', () => {
    fc.assert(
      fc.property(validEnv, (e) => {
        expect(() => assertEnv(e)).not.toThrow()
      }),
    )
  })

  // **Validates: Requirements 1.15, 25.4**
  it('Property 7: names every missing key and never leaks any configured value', () => {
    fc.assert(
      fc.property(
        validEnv,
        fc.subarray(REQUIRED, { minLength: 1 }),
        fc.boolean(),
        (e, missing, useEmpty) => {
          const source: Record<string, string | undefined> = { ...e }
          for (const k of missing) {
            if (useEmpty) source[k] = ''
            else delete source[k]
          }
          let message = ''
          try {
            assertEnv(source)
          } catch (err) {
            message = (err as Error).message
          }
          expect(message).not.toBe('')
          for (const k of missing) expect(message).toContain(k)
          for (const [k, v] of Object.entries(source)) {
            if (v) expect(message, `value of ${k} leaked`).not.toContain(v)
          }
          // Values of the removed keys must not leak either.
          for (const k of missing) {
            const original = (e as Record<string, string>)[k]
            expect(message).not.toContain(original)
          }
        },
      ),
    )
  })

  it('does not echo a malformed value', () => {
    const bad = 'not-a-valid-key-zq9f8e7d6c'
    const source = {
      DATABASE_URL: 'postgres://x',
      AUTH_SECRET: 's',
      COINGECKO_API_KEY: 'k',
      HEALTH_TOKEN: 'h',
      CRON_SECRET: 'c',
      NEXT_PUBLIC_VOUCH_PROGRAM_ID: 'p',
      NEXT_PUBLIC_SOLANA_RPC_URL: 'https://api.devnet.solana.com',
      ATTESTER_SECRET_KEY: bad,
      GATED_SECRET_KEY: '1'.repeat(10),
    }
    expect(() => assertEnv(source)).toThrow(/ATTESTER_SECRET_KEY/)
    try {
      assertEnv(source)
    } catch (err) {
      expect((err as Error).message).not.toContain(bad)
    }
  })

  it('limits the check to the given keys', () => {
    expect(() => assertEnv({}, ['AUTH_SECRET'])).toThrow('AUTH_SECRET')
    expect(() => assertEnv({ AUTH_SECRET: 'x' }, ['AUTH_SECRET'])).not.toThrow()
  })
})
