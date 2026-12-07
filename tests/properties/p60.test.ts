// Feature: vouch, Property 60: A disqualifying drop state always refuses without building a transaction
// **Validates: Requirements 13.13**
import fc from 'fast-check'
import { Keypair } from '@solana/web3.js'
import { beforeEach, describe, expect, test, vi } from 'vitest'

const state = vi.hoisted(() => ({
  row: null as null | Record<string, unknown>,
  chain: null as null | Record<string, unknown>,
  receipt: null as null | Record<string, unknown>,
  verify: vi.fn(),
  issue: vi.fn(),
}))

vi.mock('server-only', () => ({}))
vi.mock('@/lib/prisma', () => ({
  prisma: { drop: { findUnique: async () => state.row } },
}))
vi.mock('@/lib/program-client', async () => {
  const actual = await vi.importActual<typeof import('@/lib/program-client')>(
    '@/lib/program-client',
  )
  return {
    ...actual,
    fetchDropByAddress: async () => state.chain,
    fetchClaimReceipt: async () => state.receipt,
  }
})
vi.mock('@/lib/verify', async () => {
  const actual =
    await vi.importActual<typeof import('@/lib/verify')>('@/lib/verify')
  return { ...actual, verifyWallet: (...a: unknown[]) => state.verify(...a) }
})
vi.mock('@/lib/attestation', async () => {
  const actual =
    await vi.importActual<typeof import('@/lib/attestation')>(
      '@/lib/attestation',
    )
  return { ...actual, issueAttestation: (...a: unknown[]) => state.issue(...a) }
})
vi.mock('@/lib/rate-limit', () => ({
  consumeRateLimit: async () => ({ allowed: true, retryAfterSeconds: 0 }),
}))
vi.mock('@/lib/request', () => ({ newRequestId: async () => 'req-p60' }))
vi.mock('@/lib/log', () => ({
  log: {
    info: () => undefined,
    warn: () => undefined,
    error: () => undefined,
    alert: () => undefined,
  },
}))

import { POST } from '@/app/api/actions/drop/[slug]/route'
import { ACTIONS_HEADERS } from '@/lib/actions-headers'

const dropKey = Keypair.generate().publicKey
const creator = Keypair.generate().publicKey

function chainDrop(over: Record<string, unknown>) {
  return {
    address: dropKey,
    creator,
    slug: 'demo',
    dropType: 1,
    basePriceLamports: 5_000_000n,
    maxSupply: 10,
    claimedCount: 0,
    humansVerifiedCount: 0,
    botsBlockedCount: 0,
    cashbackPoolLamports: 0n,
    gatedContentHash: new Uint8Array(32),
    createdAt: 0n,
    closedAt: 0n,
    cashbackSnapshotLamports: 0n,
    snapshotHumans: 0,
    cashbackPaidLamports: 0n,
    creatorWithdrawn: false,
    bump: 1,
    vaultBump: 1,
    ...over,
  }
}

const dropType = fc.constantFrom('WAITLIST', 'EVENT_PASS')

/** A drop state with at least one disqualifier: sold out, closed (on chain or in the database), or already claimed. */
const disqualified = fc
  .record({
    type: dropType,
    maxSupply: fc.integer({ min: 1, max: 10_000 }),
    over: fc.nat(100),
    soldOut: fc.boolean(),
    chainClosed: fc.boolean(),
    rowClosed: fc.boolean(),
    claimed: fc.boolean(),
    closedAt: fc.bigInt({ min: 1n, max: 4_000_000_000n }),
    price: fc.bigInt({ min: 0n, max: 10_000_000_000n }),
    claimedCountBelow: fc.nat(),
  })
  .filter(s => s.soldOut || s.chainClosed || s.rowClosed || s.claimed)

describe('Property 60: a disqualifying drop state refuses without a transaction', () => {
  beforeEach(() => {
    state.verify.mockReset()
    state.issue.mockReset()
    state.verify.mockRejectedValue(new Error('verify must not run'))
    state.issue.mockRejectedValue(new Error('issue must not run'))
  })

  test('sold out, closed or already claimed yields an ActionError with no transaction', async () => {
    await fc.assert(
      fc.asyncProperty(disqualified, async s => {
        const account = Keypair.generate().publicKey
        state.row = {
          slug: 'demo',
          type: s.type,
          status: s.rowClosed ? 'CLOSED' : 'PUBLISHED',
          onchainAddress: dropKey.toBase58(),
          deletedAt: null,
        }
        state.chain = chainDrop({
          maxSupply: s.maxSupply,
          claimedCount: s.soldOut
            ? s.maxSupply + s.over
            : s.claimedCountBelow % s.maxSupply,
          closedAt: s.chainClosed ? s.closedAt : 0n,
          basePriceLamports: s.price,
        })
        state.receipt = s.claimed
          ? { address: Keypair.generate().publicKey }
          : null

        const res = await POST(
          new Request('http://localhost/api/actions/drop/demo', {
            method: 'POST',
            body: JSON.stringify({ account: account.toBase58() }),
          }) as never,
          { params: Promise.resolve({ slug: 'demo' }) },
        )
        const body = (await res.json()) as Record<string, unknown>

        expect(res.status).toBeGreaterThanOrEqual(400)
        expect(typeof body.message).toBe('string')
        expect(body.message).not.toBe('')
        expect(body).not.toHaveProperty('transaction')
        expect(body).not.toHaveProperty('type', 'transaction')
        expect(state.verify).not.toHaveBeenCalled()
        expect(state.issue).not.toHaveBeenCalled()
        for (const [k, v] of Object.entries(ACTIONS_HEADERS))
          expect(res.headers.get(k)).toBe(v)
      }),
      { numRuns: 100 },
    )
  })
})
