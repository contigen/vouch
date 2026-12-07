import { beforeAll, describe, expect, it, vi } from 'vitest'
import bs58 from 'bs58'
import nacl from 'tweetnacl'
import { Keypair, Transaction } from '@solana/web3.js'

vi.mock('server-only', () => ({}))
vi.mock('./prisma', () => ({ prisma: {} }))

import { issueAttestation, type AttestationRecord } from './attestation'
import {
  runClaimPipeline,
  type ClaimDeps,
  type DropRow,
} from './claim-pipeline'
import { StoreUnavailableError } from './db'
import { hasSufficientFunds, totalRequirement } from './funds'
import type { DropState } from './program-client'
import type { ProofSummary, VerifyResult } from './verify'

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

function chainDrop(over: Partial<DropState> = {}): DropState {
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

function proof(verdict: ProofSummary['verdict'], score: number): VerifyResult {
  return {
    status: 'ok',
    reused: false,
    proof: {
      id: 'p1',
      walletAddress: wallet.toBase58(),
      verdict,
      score,
    } as ProofSummary,
  }
}

const records: AttestationRecord[] = []

function deps(over: Partial<ClaimDeps> = {}): ClaimDeps {
  return {
    loadDrop: async () => row,
    fetchDrop: async () => chainDrop(),
    fetchReceipt: async () => null,
    getBalance: async () => 1_000_000_000n,
    rent: async () => 1_500_000n,
    latestBlockhash: async () => Keypair.generate().publicKey.toBase58(),
    simulate: async () => ({ err: null, logs: [] }),
    verify: (async () => proof('VERIFIED_HUMAN', 80)) as ClaimDeps['verify'],
    issue: (a =>
      issueAttestation(a, {
        insert: async r => void records.push(r),
      })) as ClaimDeps['issue'],
    reserveReferral: async () => false,
    releaseReferral: async () => undefined,
    ...over,
  }
}

const args = {
  wallet: wallet.toBase58(),
  dropSlug: 'demo',
  source: 'WEB' as const,
  requestId: 'r1',
  ipHash: 'h',
}

beforeAll(() => {
  process.env.ATTESTER_SECRET_KEY = bs58.encode(nacl.sign.keyPair().secretKey)
})

describe('funds', () => {
  it('requires balance >= price + rent + fee buffer', () => {
    const f = { requiredLamports: 100n, receiptRentLamports: 50n }
    const need = totalRequirement(f)
    expect(hasSufficientFunds(need, f)).toBe(true)
    expect(hasSufficientFunds(need - 1n, f)).toBe(false)
  })
})

describe('runClaimPipeline', () => {
  it('builds [limit, price, ed25519, claim_verified] for a human', async () => {
    const r = await runClaimPipeline(args, deps())
    expect(r.status).toBe('ok')
    if (r.status !== 'ok') return
    const tx = Transaction.from(Buffer.from(r.transactionBase64, 'base64'))
    expect(tx.feePayer?.equals(wallet)).toBe(true)
    expect(tx.instructions).toHaveLength(4)
    expect(tx.instructions[2].programId.toBase58()).toBe(
      'Ed25519SigVerify111111111111111111111111111',
    )
    expect(r.offer.priceClass).toBe('FACE')
    expect(r.offer.requiredLamports).toBe(5_000_000n)
    expect(r.proofId).toBe('p1')
    expect(r.message).toContain('0.005 SOL')
    expect(records.at(-1)?.priceClass).toBe('FACE')
  })

  it('refuses sold out, already claimed and closed drops without issuing', async () => {
    const before = records.length
    const sold = await runClaimPipeline(
      args,
      deps({ fetchDrop: async () => chainDrop({ claimedCount: 10 }) }),
    )
    expect(sold).toMatchObject({ status: 'refused', reason: 'sold_out' })
    const closed = await runClaimPipeline(
      args,
      deps({ fetchDrop: async () => chainDrop({ closedAt: 5n }) }),
    )
    expect(closed).toMatchObject({ reason: 'closed' })
    const claimed = await runClaimPipeline(
      args,
      deps({ fetchReceipt: async () => ({}) as never }),
    )
    expect(claimed).toMatchObject({ reason: 'already_claimed' })
    expect(records.length).toBe(before)
  })

  it('refuses when the balance is too low', async () => {
    const r = await runClaimPipeline(
      args,
      deps({ getBalance: async () => 1_000n }),
    )
    expect(r).toMatchObject({ status: 'refused', reason: 'insufficient_funds' })
  })

  it('fails closed when the database or RPC is unavailable', async () => {
    const db = await runClaimPipeline(
      args,
      deps({
        loadDrop: async () => {
          throw new StoreUnavailableError('x')
        },
      }),
    )
    expect(db).toMatchObject({ status: 'refused', reason: 'unavailable' })
    const rpc = await runClaimPipeline(
      args,
      deps({
        fetchDrop: async () => {
          throw new Error('rpc')
        },
      }),
    )
    expect(rpc).toMatchObject({ reason: 'unavailable' })
  })

  it('propagates verification unavailable and busy without a score', async () => {
    const u = await runClaimPipeline(
      args,
      deps({
        verify: (async () => ({
          status: 'unavailable',
          reason: 'coingecko',
          requestId: 'r',
        })) as ClaimDeps['verify'],
      }),
    )
    expect(u).toMatchObject({ reason: 'unavailable' })
    const b = await runClaimPipeline(
      args,
      deps({
        verify: (async () => ({
          status: 'busy',
          retryAfterSeconds: 3,
        })) as ClaimDeps['verify'],
      }),
    )
    expect(b).toMatchObject({ reason: 'busy', retryAfterSeconds: 3 })
  })

  it('builds a bond transaction with stake and claim in one transaction', async () => {
    const r = await runClaimPipeline(
      args,
      deps({
        verify: (async () => proof('NEW_EXPLORER', 40)) as ClaimDeps['verify'],
      }),
    )
    expect(r.status).toBe('ok')
    if (r.status !== 'ok') return
    const tx = Transaction.from(Buffer.from(r.transactionBase64, 'base64'))
    // limit, price, ed25519, stake_humanity_bond, claim_verified
    expect(tx.instructions).toHaveLength(5)
    expect(tx.instructions[2].programId.toBase58()).toBe(
      'Ed25519SigVerify111111111111111111111111111',
    )
    expect(
      tx.instructions[3].programId.equals(tx.instructions[4].programId),
    ).toBe(true)
    expect(tx.instructions[3].data.equals(tx.instructions[4].data)).toBe(false)
    expect(r.message).toContain('refundable deposit')
  })

  it('builds a surge claim for a bot on an event pass', async () => {
    const r = await runClaimPipeline(
      args,
      deps({
        verify: (async () => proof('SUSPECTED_BOT', 5)) as ClaimDeps['verify'],
      }),
    )
    expect(r.status).toBe('ok')
    if (r.status === 'ok') {
      expect(r.offer.priceClass).toBe('SURGE')
      expect(r.offer.requiredLamports).toBe(50_000_000n)
    }
  })
  it('refuses and returns no transaction when the simulation fails', async () => {
    const seen: unknown[] = []
    const r = await runClaimPipeline(
      args,
      deps({
        simulate: async tx => {
          seen.push(tx)
          return {
            err: { InstructionError: [2, { Custom: 6011 }] },
            logs: ['Program log: AnchorError ... Expired'],
          }
        },
      }),
    )
    expect(seen).toHaveLength(1)
    expect(r).toMatchObject({ status: 'refused', reason: 'unavailable' })
    expect(r).not.toHaveProperty('transactionBase64')
  })
  it('refuses when the simulation call itself throws', async () => {
    const r = await runClaimPipeline(
      args,
      deps({
        simulate: async () => {
          throw new Error('rpc down')
        },
      }),
    )
    expect(r).toMatchObject({ status: 'refused', reason: 'unavailable' })
  })

  it('gives a NEW_EXPLORER with a valid referral the FACE_REFERRED class', async () => {
    const reserve = vi.fn(async () => true)
    const release = vi.fn(async () => undefined)
    const r = await runClaimPipeline(
      { ...args, referralCode: 'ABCDEFGHJK' },
      deps({
        verify: (async () => proof('NEW_EXPLORER', 40)) as ClaimDeps['verify'],
        reserveReferral: reserve,
        releaseReferral: release,
      }),
    )
    expect(r).toMatchObject({
      status: 'ok',
      offer: { priceClass: 'FACE_REFERRED', bondLamports: 0n },
    })
    expect(reserve).toHaveBeenCalledWith(
      expect.objectContaining({ dropId: 'drop1', wallet: args.wallet }),
    )
    expect(release).not.toHaveBeenCalled()
  })

  it('refuses an unusable referral and ignores a referral for other verdicts', async () => {
    const explorer = {
      verify: (async () => proof('NEW_EXPLORER', 40)) as ClaimDeps['verify'],
    }
    const bad = await runClaimPipeline(
      { ...args, referralCode: 'ABCDEFGHJK' },
      deps(explorer),
    )
    expect(bad).toMatchObject({ status: 'refused', reason: 'invalid_referral' })
    const reserve = vi.fn(async () => true)
    const human = await runClaimPipeline(
      { ...args, referralCode: 'ABCDEFGHJK' },
      deps({ reserveReferral: reserve }),
    )
    expect(human.status).toBe('ok')
    expect(reserve).not.toHaveBeenCalled()
  })

  it('releases the reserved referral when preparation fails', async () => {
    const release = vi.fn(async () => undefined)
    const r = await runClaimPipeline(
      { ...args, referralCode: 'ABCDEFGHJK' },
      deps({
        verify: (async () => proof('NEW_EXPLORER', 40)) as ClaimDeps['verify'],
        reserveReferral: async () => true,
        releaseReferral: release,
        simulate: async () => ({ err: 'x', logs: [] }),
      }),
    )
    expect(r).toMatchObject({ status: 'refused', reason: 'unavailable' })
    expect(release).toHaveBeenCalledOnce()
  })
})
