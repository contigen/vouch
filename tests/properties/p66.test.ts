// Feature: vouch, Property 66: Gated-secret release is authorized only when a session and a matching on-chain receipt both exist
// **Validates: Requirements 16.3, 16.4**
import fc from 'fast-check'
import { Keypair, type PublicKey } from '@solana/web3.js'
import { beforeEach, describe, expect, test, vi } from 'vitest'

const state = vi.hoisted(() => {
  // Test-only AES-256 key (32 bytes, base64). Read lazily by the real crypto.ts.
  process.env.GATED_SECRET_KEY = Buffer.alloc(32, 7).toString('base64')
  return {
    session: null as unknown,
    row: null as null | Record<string, unknown>,
    chain: null as null | Record<string, unknown>,
    receipts: new Set<string>(),
  }
})

vi.mock('server-only', () => ({}))
vi.mock('@/lib/rate-limit', () => ({ consumeRateLimit: async () => ({ allowed: true }) }))
vi.mock('next/server', () => ({ connection: async () => undefined }))
vi.mock('@/auth', () => ({ auth: async () => state.session }))
vi.mock('@/lib/prisma', () => ({
  prisma: { drop: { findUnique: async () => state.row } },
}))
vi.mock('@/lib/solana-server', () => ({ getConnection: () => ({}) }))
vi.mock('@/lib/program-client', () => ({
  fetchDropByAddress: async () => state.chain,
  fetchClaimReceipt: async (drop: PublicKey, user: PublicKey) =>
    state.chain &&
    drop.equals(state.chain.address as PublicKey) &&
    state.receipts.has(user.toBase58())
      ? { drop, user }
      : null,
}))
vi.mock('@/lib/log', () => ({
  log: {
    info: () => undefined,
    warn: () => undefined,
    error: () => undefined,
    alert: () => undefined,
  },
}))

import { GET } from '@/app/api/drops/[id]/secret/route'
import { encrypt, sha256 } from '@/lib/crypto'

const dropKey = Keypair.generate().publicKey
const claimer = Keypair.generate().publicKey.toBase58()
const stranger = Keypair.generate().publicKey.toBase58()

const sessionKind = fc.constantFrom(
  'none',
  'no-wallet',
  'no-id',
  'claimer',
  'stranger',
  'bad-wallet',
)

function build(kind: string): unknown {
  switch (kind) {
    case 'none':
      return null
    case 'no-wallet':
      return { user: { id: 'u1' } }
    case 'no-id':
      return { user: { walletAddress: claimer } }
    case 'claimer':
      return { user: { id: 'u1', walletAddress: claimer } }
    case 'stranger':
      return { user: { id: 'u2', walletAddress: stranger } }
    default:
      return { user: { id: 'u3', walletAddress: 'not-a-wallet' } }
  }
}

describe('Property 66: secret release needs a session and a matching receipt', () => {
  beforeEach(() => {
    state.receipts = new Set([claimer])
  })

  test('200 with the exact secret only for a signed-in wallet holding a receipt; every other case is 401/403 with no secret', async () => {
    await fc.assert(
      fc.asyncProperty(
        sessionKind,
        fc.string({ minLength: 1, maxLength: 200 }),
        fc
          .string({ minLength: 1, maxLength: 32 })
          .filter(s => !/[^\x20-\x7e]/.test(s)),
        fc.boolean(),
        async (kind, secret, id, chainExists) => {
          const enc = encrypt(secret, id)
          state.session = build(kind)
          state.row = {
            id,
            onchainAddress: dropKey.toBase58(),
            deletedAt: null,
            secretCiphertext: enc.ciphertext,
            secretIv: enc.iv,
            secretTag: enc.tag,
          }
          state.chain = chainExists
            ? {
                address: dropKey,
                gatedContentHash: new Uint8Array(sha256(secret)),
              }
            : null

          const res = await GET(new Request('http://x/'), {
            params: Promise.resolve({ id }),
          })
          const text = await res.text()
          const authorized = kind === 'claimer' && chainExists

          if (authorized) {
            expect(res.status).toBe(200)
            expect(JSON.parse(text).secret).toBe(secret)
          } else {
            expect([401, 403]).toContain(res.status)
            expect(JSON.parse(text)).not.toHaveProperty('secret')
          }
          expect(res.headers.get('Cache-Control')).toBe('no-store')
        },
      ),
      { numRuns: 100 },
    )
  })

  test('a bond escrow without a receipt never releases the secret', async () => {
    state.receipts = new Set()
    state.session = build('claimer')
    const enc = encrypt('top secret', 'd1')
    state.row = {
      id: 'd1',
      onchainAddress: dropKey.toBase58(),
      deletedAt: null,
      secretCiphertext: enc.ciphertext,
      secretIv: enc.iv,
      secretTag: enc.tag,
    }
    state.chain = {
      address: dropKey,
      gatedContentHash: new Uint8Array(sha256('top secret')),
    }
    const res = await GET(new Request('http://x/'), {
      params: Promise.resolve({ id: 'd1' }),
    })
    expect(res.status).toBe(403)
    expect(await res.text()).not.toContain('top secret')
  })
})
