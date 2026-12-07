// Feature: vouch, Property 30: Referral acceptance requires all three conditions and only those three
// **Validates: Requirements 4.8, 4.9**
import { beforeAll, describe, it, expect, vi } from 'vitest'
import fc from 'fast-check'
import bs58 from 'bs58'
import nacl from 'tweetnacl'
import { Keypair } from '@solana/web3.js'

vi.mock('server-only', () => ({}))
vi.mock('@/lib/prisma', () => ({ prisma: {} }))

import { issueAttestation, VERDICT_CODE } from '@/lib/attestation'
import {
  runClaimPipeline,
  type ClaimDeps,
  type DropRow,
} from '@/lib/claim-pipeline'
import {
  consumeReferral,
  issueReferral,
  reserveReferral,
  REFERRAL_TTL_MS,
  type ReferralStore,
} from '@/lib/referrals'
import type { DropState } from '@/lib/program-client'
import type { ProofSummary, VerifyResult } from '@/lib/verify'

type Status = 'UNUSED' | 'RESERVED' | 'CONSUMED'
interface Row {
  code: string
  dropId: string
  issuer: string
  expiresAt: Date
  status: Status
  reservedFor: string | null
  reservedUntil: Date | null
}

/** In-memory store with the same transition rules as the Prisma store. */
function memoryStore(verdict: number | null) {
  const rows: Row[] = []
  const store: ReferralStore = {
    loadDrop: async () => ({
      id: 'drop1',
      onchainAddress: 'addr',
      referralsPerHuman: 100,
      status: 'PUBLISHED',
    }),
    receiptVerdict: async () => verdict,
    createWithinLimit: async i => {
      rows.push({
        code: i.code,
        dropId: i.dropId,
        issuer: i.issuerWallet,
        expiresAt: i.expiresAt,
        status: 'UNUSED',
        reservedFor: null,
        reservedUntil: null,
      })
      return { code: i.code, expiresAt: i.expiresAt }
    },
    reserve: async i => {
      const r = rows.find(x => x.code === i.code && x.dropId === i.dropId)
      if (!r || r.expiresAt.getTime() <= i.now.getTime()) return false
      const ok =
        r.status === 'UNUSED' ||
        (r.status === 'RESERVED' &&
          ((r.reservedUntil as Date).getTime() < i.now.getTime() ||
            r.reservedFor === i.wallet))
      if (!ok) return false
      r.status = 'RESERVED'
      r.reservedFor = i.wallet
      r.reservedUntil = i.until
      return true
    },
    release: async i => {
      const r = rows.find(x => x.code === i.code && x.dropId === i.dropId)
      if (r && r.status === 'RESERVED' && r.reservedFor === i.wallet) {
        r.status = 'UNUSED'
        r.reservedFor = null
        r.reservedUntil = null
      }
    },
    consume: async i => {
      let n = 0
      for (const r of rows)
        if (
          r.dropId === i.dropId &&
          r.status === 'RESERVED' &&
          r.reservedFor === i.wallet
        ) {
          r.status = 'CONSUMED'
          n++
        }
      return n > 0
    },
  }
  return { rows, store }
}

const T0 = new Date('2026-01-01T00:00:00Z')
const HOUR = 3_600_000

const arbVerdictCode = fc.constantFrom<number | null>(
  null,
  VERDICT_CODE.HUMAN,
  VERDICT_CODE.EXPLORER,
  VERDICT_CODE.BOT,
)
const arbUse = fc.constantFrom<
  'unused' | 'reserved_live' | 'reserved_lapsed' | 'consumed'
>('unused', 'reserved_live', 'reserved_lapsed', 'consumed')
// Offset of "now" from issue time, around the 7 day expiry (both sides, including the exact edge).
const arbNowOffset = fc.oneof(
  fc.integer({ min: 0, max: 2 * REFERRAL_TTL_MS }),
  fc.constantFrom(REFERRAL_TTL_MS - 1, REFERRAL_TTL_MS, REFERRAL_TTL_MS + 1),
)

/** Issues a code for the given issuer verdict, then drives it into the requested use state. */
async function setup(verdict: number | null, use: string, nowOffset: number) {
  const { rows, store } = memoryStore(verdict)
  const issued = await issueReferral(
    { wallet: 'issuer', dropSlug: 's', now: T0 },
    store,
  )
  const now = new Date(T0.getTime() + nowOffset)
  if (issued.status !== 'ok') return { rows, store, code: null, now }
  const code = issued.referral.code
  // Use-state transitions happen before the code could expire, at T0.
  if (use !== 'unused') {
    const until = new Date(
      T0.getTime() + (use === 'reserved_lapsed' ? HOUR : 10 * REFERRAL_TTL_MS),
    )
    expect(
      await reserveReferral(
        { code, dropId: 'drop1', wallet: 'other', until, now: T0 },
        store,
      ),
    ).toBe(true)
    if (use === 'consumed')
      expect(
        await consumeReferral(
          { dropId: 'drop1', wallet: 'other', now: T0 },
          store,
        ),
      ).toBe(true)
  }
  return { rows, store, code, now }
}

describe('Property 30: referral acceptance', () => {
  it('library: accepted iff issuer is VERIFIED_HUMAN, code unused and unexpired; acceptance blocks a second one', async () => {
    await fc.assert(
      fc.asyncProperty(
        arbVerdictCode,
        arbUse,
        arbNowOffset,
        fc.boolean(),
        async (verdict, use, off, lower) => {
          const { store, code, now } = await setup(verdict, use, off)
          const issuerHuman = verdict === VERDICT_CODE.HUMAN
          // A code can only exist when the issuer was a verified human.
          expect(code !== null).toBe(issuerHuman)
          if (code === null) return
          const unexpired = off < REFERRAL_TTL_MS
          const unused = use === 'unused' || use === 'reserved_lapsed'
          // Lapsed reservations count as unused only when the lapse is before `now`.
          const lapsedBeforeNow = use !== 'reserved_lapsed' || off > HOUR
          const expected =
            unexpired && (use === 'unused' || (unused && lapsedBeforeNow))
          const typed = lower ? code.toLowerCase() : code
          const until = new Date(now.getTime() + 10 * HOUR)
          const got = await reserveReferral(
            { code: typed, dropId: 'drop1', wallet: 'w1', until, now },
            store,
          )
          expect(got).toBe(expected)
          if (got) {
            // Single use: another wallet cannot take it while it is held.
            expect(
              await reserveReferral(
                { code, dropId: 'drop1', wallet: 'w2', until, now },
                store,
              ),
            ).toBe(false)
            expect(
              await consumeReferral(
                { dropId: 'drop1', wallet: 'w1', now },
                store,
              ),
            ).toBe(true)
            expect(
              await reserveReferral(
                { code, dropId: 'drop1', wallet: 'w2', until, now },
                store,
              ),
            ).toBe(false)
            expect(
              await reserveReferral(
                { code, dropId: 'drop1', wallet: 'w1', until, now },
                store,
              ),
            ).toBe(false)
          }
        },
      ),
      { numRuns: 100 },
    )
  })

  it('library: a code is not accepted for another drop', async () => {
    const { store } = memoryStore(VERDICT_CODE.HUMAN)
    const issued = await issueReferral(
      { wallet: 'issuer', dropSlug: 's', now: T0 },
      store,
    )
    if (issued.status !== 'ok') throw new Error('expected issue')
    const until = new Date(T0.getTime() + HOUR)
    expect(
      await reserveReferral(
        {
          code: issued.referral.code,
          dropId: 'drop2',
          wallet: 'w',
          until,
          now: T0,
        },
        store,
      ),
    ).toBe(false)
  })
})

// ---- The claim pipeline's use of the store ----

const wallet = Keypair.generate().publicKey
const dropKey = Keypair.generate().publicKey
const creator = Keypair.generate().publicKey
const row: DropRow = {
  id: 'drop1',
  slug: 'demo',
  type: 'EVENT_PASS',
  status: 'PUBLISHED',
  onchainAddress: dropKey.toBase58(),
}
const chainDrop = (): DropState =>
  ({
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
  }) as DropState

function explorerProof(): VerifyResult {
  return {
    status: 'ok',
    reused: false,
    proof: {
      id: 'p1',
      walletAddress: wallet.toBase58(),
      verdict: 'NEW_EXPLORER',
      score: 40,
    } as ProofSummary,
  }
}

beforeAll(() => {
  process.env.ATTESTER_SECRET_KEY = bs58.encode(nacl.sign.keyPair().secretKey)
})

describe('Property 30: referral acceptance through the claim pipeline', () => {
  it('a NEW_EXPLORER gets the referred price iff the code is acceptable, and the code is then held', async () => {
    await fc.assert(
      fc.asyncProperty(
        arbVerdictCode,
        arbUse,
        fc.boolean(),
        async (verdict, use, simulateFails) => {
          // Pipeline reads the real clock, so expiry is exercised relative to it.
          const real = Date.now()
          const { rows, store } = memoryStore(verdict)
          const issued = await issueReferral(
            { wallet: 'issuer', dropSlug: 's', now: new Date(real) },
            store,
          )
          const expectedAccept =
            issued.status === 'ok' &&
            use !== 'consumed' &&
            use !== 'reserved_live'
          if (issued.status === 'ok') {
            const r = rows[0]
            if (use === 'reserved_live') {
              r.status = 'RESERVED'
              r.reservedFor = 'other'
              r.reservedUntil = new Date(real + 10 * REFERRAL_TTL_MS)
            } else if (use === 'reserved_lapsed') {
              r.status = 'RESERVED'
              r.reservedFor = 'other'
              r.reservedUntil = new Date(real - HOUR)
            } else if (use === 'consumed') r.status = 'CONSUMED'
          }
          const code =
            issued.status === 'ok' ? issued.referral.code : 'ABCDEFGHJK'
          const d: ClaimDeps = {
            loadDrop: async () => row,
            fetchDrop: async () => chainDrop(),
            fetchReceipt: async () => null,
            getBalance: async () => 1_000_000_000n,
            rent: async () => 1_500_000n,
            latestBlockhash: async () =>
              Keypair.generate().publicKey.toBase58(),
            simulate: async () =>
              simulateFails ? { err: 'x', logs: [] } : { err: null, logs: [] },
            verify: (async () => explorerProof()) as ClaimDeps['verify'],
            issue: (a =>
              issueAttestation(a, {
                insert: async () => undefined,
              })) as ClaimDeps['issue'],
            reserveReferral: a => reserveReferral(a, store),
            releaseReferral: a =>
              (async () => {
                const { releaseReferral } = await import('@/lib/referrals')
                return releaseReferral(a, store)
              })(),
          }
          const res = await runClaimPipeline(
            {
              wallet: wallet.toBase58(),
              dropSlug: 'demo',
              source: 'WEB',
              requestId: 'r',
              ipHash: 'h',
              referralCode: code,
            },
            d,
          )
          if (!expectedAccept) {
            expect(res).toMatchObject({
              status: 'refused',
              reason: 'invalid_referral',
            })
            return
          }
          if (simulateFails) {
            // Preparation failed: the code goes back to UNUSED.
            expect(res.status).toBe('refused')
            expect(rows[0].status).toBe('UNUSED')
            return
          }
          expect(res).toMatchObject({
            status: 'ok',
            offer: { priceClass: 'FACE_REFERRED' },
          })
          expect(rows[0]).toMatchObject({
            status: 'RESERVED',
            reservedFor: wallet.toBase58(),
          })
          // Confirm consumes it, and a second claimant cannot use it.
          expect(
            await consumeReferral(
              { dropId: 'drop1', wallet: wallet.toBase58() },
              store,
            ),
          ).toBe(true)
          expect(rows[0].status).toBe('CONSUMED')
          expect(
            await reserveReferral(
              {
                code,
                dropId: 'drop1',
                wallet: 'second',
                until: new Date(real + HOUR),
              },
              store,
            ),
          ).toBe(false)
        },
      ),
      { numRuns: 100 },
    )
  })
})
