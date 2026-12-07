// Feature: vouch, Property 63: Drop publication is authorized only for the matching session wallet
// **Validates: Requirements 14.7**
import fc from 'fast-check'
import { Keypair } from '@solana/web3.js'
import { beforeEach, describe, expect, test, vi } from 'vitest'

const h = vi.hoisted(() => ({
  sessionWallet: '' as string,
  row: null as null | Record<string, unknown>,
  chain: null as null | Record<string, unknown>,
  fetchDrop: vi.fn(),
  update: vi.fn(),
  updateMany: vi.fn(),
}))

vi.mock('server-only', () => ({}))
vi.mock('@/lib/rate-limit', () => ({ consumeRateLimit: async () => ({ allowed: true }) }))
vi.mock('next/server', () => ({ connection: async () => undefined }))
vi.mock('next/cache', () => ({ revalidateTag: () => undefined }))
vi.mock('@/auth', () => ({
  auth: async () => ({ user: { id: 'u1', walletAddress: h.sessionWallet } }),
}))
vi.mock('@/lib/prisma', () => ({
  prisma: {
    drop: {
      findUnique: async () => h.row,
      update: (...a: unknown[]) => h.update(...a),
      updateMany: (...a: unknown[]) => h.updateMany(...a),
    },
  },
}))
vi.mock('@/lib/solana-server', () => ({ getConnection: () => ({}) }))
vi.mock('@/lib/program-client', () => ({
  fetchDrop: (...a: unknown[]) => h.fetchDrop(...a),
}))
vi.mock('@/lib/log', () => ({
  log: { info: () => undefined, warn: () => undefined, error: () => undefined, alert: () => undefined },
}))

import { POST } from '@/app/api/drops/[id]/confirm/route'
import { DELETE } from '@/app/api/drops/[id]/route'

const wallet = fc
  .uint8Array({ minLength: 32, maxLength: 32 })
  .map(s => Keypair.fromSeed(s).publicKey)

/** Pairs of (session wallet, creator wallet), equal about half of the time. */
const pair = fc
  .tuple(wallet, wallet, fc.boolean())
  .map(([a, b, same]) => ({ session: a, creator: same ? a : b }))

const hash = '00'.repeat(32)
const ctx = { params: Promise.resolve({ id: 'drop-1' }) }
const sig = 'a'.repeat(88)

function req(): never {
  return new Request('http://localhost/api/drops/drop-1/confirm', {
    method: 'POST',
    body: JSON.stringify({ signature: sig }),
  }) as never
}

function setup(session: { toBase58(): string }, creator: { toBase58(): string }) {
  h.sessionWallet = session.toBase58()
  h.row = {
    id: 'drop-1',
    slug: 'demo',
    status: 'PENDING',
    pendingExpiresAt: new Date(Date.now() + 3_600_000),
    creatorWallet: creator.toBase58(),
    type: 'WAITLIST',
    basePriceLamports: 5_000_000n,
    maxSupply: 10,
    gatedContentHash: hash,
  }
  h.fetchDrop.mockResolvedValue({
    address: Keypair.generate().publicKey,
    creator,
    slug: 'demo',
    dropType: 0,
    basePriceLamports: 5_000_000n,
    maxSupply: 10,
    gatedContentHash: new Uint8Array(32),
  })
}

describe('Property 63: publication is authorized only for the matching session wallet', () => {
  beforeEach(() => {
    h.fetchDrop.mockReset()
    h.update.mockReset()
    h.updateMany.mockReset()
    h.updateMany.mockResolvedValue({ count: 1 })
    h.update.mockResolvedValue({})
  })

  test('confirm succeeds if and only if the session wallet equals the creator wallet', async () => {
    await fc.assert(
      fc.asyncProperty(pair, async ({ session, creator }) => {
        h.fetchDrop.mockReset()
        h.updateMany.mockClear()
        setup(session, creator)
        const res = await POST(req(), ctx)
        if (session.equals(creator)) {
          expect(res.status).toBe(200)
          expect((await res.json()).status).toBe('PUBLISHED')
          expect(h.updateMany).toHaveBeenCalledTimes(1)
        } else {
          expect(res.status).toBe(404)
          expect(h.updateMany).not.toHaveBeenCalled()
          expect(h.fetchDrop).not.toHaveBeenCalled()
        }
      }),
      { numRuns: 100 },
    )
  })

  test('delete succeeds if and only if the session wallet equals the creator wallet', async () => {
    await fc.assert(
      fc.asyncProperty(pair, async ({ session, creator }) => {
        h.update.mockClear()
        setup(session, creator)
        const res = await DELETE(req(), ctx)
        if (session.equals(creator)) {
          expect(res.status).toBe(200)
          expect(h.update).toHaveBeenCalledTimes(1)
        } else {
          expect(res.status).toBe(404)
          expect(h.update).not.toHaveBeenCalled()
        }
      }),
      { numRuns: 100 },
    )
  })
})
