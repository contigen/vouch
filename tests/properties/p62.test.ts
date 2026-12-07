// Feature: vouch, Property 62: `gated_content_hash` is always the SHA-256 of the exact secret, and only the hash is ever submitted on chain
// **Validates: Requirements 14.6**
import { createHash } from 'node:crypto'
import fc from 'fast-check'
import { Keypair } from '@solana/web3.js'
import { beforeEach, describe, expect, test, vi } from 'vitest'

const h = vi.hoisted(() => {
  // Test-only AES-256 key (32 bytes, base64). Read lazily by the real crypto.ts.
  process.env.GATED_SECRET_KEY = Buffer.alloc(32, 7).toString('base64')
  return {
    created: [] as Array<Record<string, unknown>>,
    onchainArgs: [] as Array<Record<string, unknown>>,
    onchainState: null as null | { gatedContentHash: Uint8Array },
    creator: null as unknown,
  }
})

vi.mock('server-only', () => ({}))
vi.mock('next/server', () => ({ connection: async () => undefined }))
vi.mock('@/auth', () => ({
  auth: async () => ({
    user: { id: 'u1', walletAddress: Keypair.generate().publicKey.toBase58() },
  }),
}))
vi.mock('@/lib/db', () => ({
  StoreUnavailableError: class extends Error {},
  dbTry: async (_op: string, fn: () => Promise<unknown>) => ({
    ok: true,
    value: await fn(),
  }),
}))
vi.mock('@/lib/rate-limit', () => ({
  consumeRateLimit: async () => ({ allowed: true, retryAfterSeconds: 0 }),
}))
vi.mock('@/lib/drops', async importOriginal => ({
  ...(await importOriginal<typeof import('@/lib/drops')>()),
  countRecentDrops: async () => 0,
  isSlugAvailable: async () => true,
}))
vi.mock('@/lib/log', () => ({
  log: {
    info: () => undefined,
    warn: () => undefined,
    error: () => undefined,
    alert: () => undefined,
  },
}))
vi.mock('@/lib/prisma', () => ({
  prisma: {
    drop: {
      create: async (args: { data: Record<string, unknown> }) => {
        h.created.push(args.data)
        return { id: args.data.id }
      },
      findUnique: async () => null,
    },
    user: { upsert: async () => ({ id: 'u1' }) },
    $disconnect: async () => undefined,
  },
}))
// Seed script collaborators.
vi.mock('@/lib/program-client', () => ({
  buildCreateDropInstruction: (args: Record<string, unknown>) => {
    h.onchainArgs.push(args)
    h.onchainState = { gatedContentHash: args.gatedContentHash as Uint8Array }
    return {
      keys: [],
      programId: Keypair.generate().publicKey,
      data: Buffer.alloc(0),
    }
  },
  fetchDropByAddress: async () => h.onchainState,
}))
vi.mock('@/lib/solana', () => ({
  dropPda: () => [Keypair.generate().publicKey, 255],
  getBalanceLamports: async () => 1_000_000_000,
  programId: () => Keypair.generate().publicKey,
}))
vi.mock('@/lib/solana-server', () => ({ getConnection: () => ({}) }))
vi.mock('@solana/web3.js', async importOriginal => ({
  ...(await importOriginal<typeof import('@solana/web3.js')>()),
  sendAndConfirmTransaction: async () => 'sig',
}))

import { POST } from '@/app/api/drops/route'

const sha = (s: string) => createHash('sha256').update(s, 'utf8').digest('hex')

// Any text up to the limit, including whitespace, unicode and embedded newlines.
const arbSecret = fc
  .string({ unit: 'binary', minLength: 1, maxLength: 200 })
  .filter(s => s.trim().length > 0)
const arbSlug = fc.stringMatching(/^[a-z0-9-]{1,32}$/)

function post(body: unknown) {
  return POST(
    new Request('http://localhost/api/drops', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    }) as never,
  )
}

const base = { title: 't', description: 'd', maxSupply: 10 }

beforeEach(() => {
  h.created.length = 0
  h.onchainArgs.length = 0
  h.onchainState = null
})

describe('Property 62: gated content hash is the SHA-256 of the exact secret', () => {
  test('POST /api/drops stores and returns sha256 of the exact waitlist secret', async () => {
    await fc.assert(
      fc.asyncProperty(arbSlug, arbSecret, async (slug, secret) => {
        h.created.length = 0
        const res = await post({ ...base, type: 'WAITLIST', slug, secret })
        expect(res.status).toBe(201)
        const json = (await res.json()) as { gatedContentHash: string }
        expect(h.created).toHaveLength(1)
        expect(h.created[0].gatedContentHash).toBe(sha(secret))
        expect(json.gatedContentHash).toBe(sha(secret))
      }),
      { numRuns: 100 },
    )
  })

  test('POST /api/drops hashes the empty string for event passes and stores no secret', async () => {
    await fc.assert(
      fc.asyncProperty(arbSlug, async slug => {
        h.created.length = 0
        const res = await post({
          ...base,
          type: 'EVENT_PASS',
          slug,
          basePriceSol: '0.05',
        })
        expect(res.status).toBe(201)
        const json = (await res.json()) as { gatedContentHash: string }
        expect(h.created[0].gatedContentHash).toBe(sha(''))
        expect(json.gatedContentHash).toBe(sha(''))
        expect(h.created[0].secretCiphertext).toBeUndefined()
      }),
      { numRuns: 100 },
    )
  })

  test('seed script submits only the hash on chain and stores the same hash', async () => {
    const creator = Keypair.generate()
    process.env.SEED_CREATOR_SECRET_KEY = JSON.stringify(
      Array.from(creator.secretKey),
    )
    vi.spyOn(console, 'log').mockImplementation(() => undefined)
    const exit = vi.spyOn(process, 'exit').mockImplementation(((
      code?: number,
    ) => {
      throw new Error(`exit ${code}`)
    }) as never)

    const cases = fc.sample(
      fc.record({
        isPass: fc.boolean(),
        secret: arbSecret.filter(s => !s.startsWith('-')),
      }),
      25,
    )
    for (const c of cases) {
      h.created.length = 0
      h.onchainArgs.length = 0
      h.onchainState = null
      const argv = [
        'bun',
        'seed-drop.ts',
        '--slug',
        'seed-x',
        '--type',
        c.isPass ? 'event-pass' : 'waitlist',
      ]
      if (!c.isPass) argv.push(`--secret=${c.secret}`)
      process.argv = argv
      vi.resetModules()
      await import('../../scripts/seed-drop')
      await vi.waitFor(() =>
        expect(h.created.length + exit.mock.calls.length).toBeGreaterThan(0),
      )
      expect(exit).not.toHaveBeenCalled()
      const expected = sha(c.isPass ? '' : c.secret)
      expect(h.onchainArgs).toHaveLength(1)
      expect(
        Buffer.from(h.onchainArgs[0].gatedContentHash as Uint8Array).toString(
          'hex',
        ),
      ).toBe(expected)
      expect(h.created[0].gatedContentHash).toBe(expected)
      if (c.isPass) expect(h.created[0].secretCiphertext).toBeUndefined()
    }
  })
})
