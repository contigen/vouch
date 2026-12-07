// Feature: vouch, Property 68: A decrypted secret is released only when its hash matches the on-chain commitment
// **Validates: Requirements 16.6**
import fc from 'fast-check'
import { Keypair, type PublicKey } from '@solana/web3.js'
import { describe, expect, test, vi } from 'vitest'

const state = vi.hoisted(() => {
  // Test-only AES-256 key (32 bytes, base64). Read lazily by the real crypto.ts.
  process.env.GATED_SECRET_KEY = Buffer.alloc(32, 9).toString('base64')
  return {
    row: null as null | Record<string, unknown>,
    chain: null as null | Record<string, unknown>,
  }
})

vi.mock('server-only', () => ({}))
vi.mock('@/lib/rate-limit', () => ({ consumeRateLimit: async () => ({ allowed: true }) }))
vi.mock('next/server', () => ({ connection: async () => undefined }))
vi.mock('@/auth', () => ({
  auth: async () => ({ user: { id: 'u1', walletAddress: claimer } }),
}))
vi.mock('@/lib/prisma', () => ({
  prisma: { drop: { findUnique: async () => state.row } },
}))
vi.mock('@/lib/solana-server', () => ({ getConnection: () => ({}) }))
vi.mock('@/lib/program-client', async importOriginal => ({
  ...(await importOriginal<typeof import('@/lib/program-client')>()),
  fetchDropByAddress: async () => state.chain,
  fetchClaimReceipt: async (drop: PublicKey, user: PublicKey) => ({ drop, user }),
}))
vi.mock('@/lib/log', () => ({
  log: {
    info: () => undefined,
    warn: () => undefined,
    error: () => undefined,
    alert: () => undefined,
  },
}))
// The form is imported only for its client hash helpers.
vi.mock('@/components/WalletButton', () => ({ WalletButton: () => null }))
vi.mock('@solana/wallet-adapter-react', () => ({
  useConnection: () => ({}),
  useWallet: () => ({}),
}))

import { GET } from '@/app/api/drops/[id]/secret/route'
import { sha256, sha256Hex, encrypt } from '@/lib/crypto'
import { sha256Bytes, toHex } from '@/components/primary/CreateDropForm'

const claimer = Keypair.generate().publicKey.toBase58()
const dropKey = Keypair.generate().publicKey

async function release(secret: string, committed: Uint8Array) {
  const id = 'drop-1'
  const enc = encrypt(secret, id)
  state.row = {
    id,
    onchainAddress: dropKey.toBase58(),
    deletedAt: null,
    secretCiphertext: enc.ciphertext,
    secretIv: enc.iv,
    secretTag: enc.tag,
  }
  state.chain = { address: dropKey, gatedContentHash: committed }
  const res = await GET(new Request('http://x/'), {
    params: Promise.resolve({ id }),
  })
  return { status: res.status, text: await res.text() }
}

// Includes lone surrogates, which both sides must encode identically (U+FFFD).
const anySecret = fc.oneof(
  fc.string({ minLength: 1, maxLength: 300 }),
  fc.string({ unit: 'binary', minLength: 1, maxLength: 300 }),
)

describe('Property 68: release requires sha256(secret) to equal the on-chain hash', () => {
  test('server sha256Hex and the client SHA-256 agree for every secret, including the empty pass commitment', async () => {
    await fc.assert(
      fc.asyncProperty(fc.oneof(anySecret, fc.constant('')), async s => {
        expect(toHex(await sha256Bytes(s))).toBe(sha256Hex(s))
      }),
      { numRuns: 100 },
    )
  })

  test('released if and only if the committed hash equals sha256(secret)', async () => {
    const mutation = fc.oneof(
      fc.constant<'exact'>('exact'),
      fc.record({
        kind: fc.constant<'flip'>('flip'),
        byte: fc.nat(31),
        bit: fc.nat(7),
      }),
      fc.record({ kind: fc.constant<'random'>('random'), bytes: fc.uint8Array({ minLength: 32, maxLength: 32 }) }),
      fc.record({ kind: fc.constant<'short'>('short'), n: fc.nat(31) }),
      fc.constant<'long'>('long'),
    )
    await fc.assert(
      fc.asyncProperty(anySecret, mutation, async (secret, m) => {
        const good = new Uint8Array(sha256(secret))
        let committed: Uint8Array = good
        if (m !== 'exact' && m !== 'long') {
          if (m.kind === 'flip') {
            committed = good.slice()
            committed[m.byte] ^= 1 << m.bit
          } else if (m.kind === 'random') committed = m.bytes
          else committed = good.slice(0, m.n)
        } else if (m === 'long') committed = new Uint8Array([...good, 0])

        const { status, text } = await release(secret, committed)
        const matches =
          committed.length === good.length &&
          committed.every((b, i) => b === good[i])
        if (matches) {
          expect(status).toBe(200)
          expect(JSON.parse(text).secret).toBe(secret)
        } else {
          expect(status).toBe(403)
          expect(JSON.parse(text)).not.toHaveProperty('secret')
        }
      }),
      { numRuns: 100 },
    )
  })

  test('a hash committed from the client bytes releases the secret end to end', async () => {
    await fc.assert(
      fc.asyncProperty(anySecret, async secret => {
        const { status, text } = await release(secret, await sha256Bytes(secret))
        expect(status).toBe(200)
        expect(JSON.parse(text).secret).toBe(secret)
      }),
      { numRuns: 100 },
    )
  })
})
