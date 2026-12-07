// Feature: vouch, Property 59: A Blink claim transaction's instructions exactly match the offer table, for every verdict and drop type
// **Validates: Requirements 13.5, 13.6, 13.7, 13.8**
import bs58 from 'bs58'
import fc from 'fast-check'
import nacl from 'tweetnacl'
import {
  ComputeBudgetProgram,
  Keypair,
  PublicKey,
  Transaction,
} from '@solana/web3.js'
import { NextRequest } from 'next/server'
import { beforeAll, describe, expect, test, vi } from 'vitest'
import idl from '@/lib/idl/vouch.json'

vi.mock('server-only', () => ({}))
vi.mock('@/lib/log', () => ({
  log: {
    info: () => undefined,
    warn: () => undefined,
    error: () => undefined,
    alert: () => undefined,
  },
}))
vi.mock('@/lib/db', () => ({
  StoreUnavailableError: class extends Error {},
  dbTry: async (_n: string, fn: () => Promise<unknown>) => ({
    ok: true,
    value: await fn(),
  }),
}))
vi.mock('@/lib/prisma', () => ({ prisma: {} }))
vi.mock('@/lib/env', () => ({}))
vi.mock('@/lib/request', () => ({ newRequestId: async () => 'req-p59' }))
vi.mock('@/lib/rate-limit', () => ({
  consumeRateLimit: async () => ({ allowed: true, retryAfterSeconds: 0 }),
}))
vi.mock('@/lib/verify', async () => {
  const { PublicKey: PK } = await import('@solana/web3.js')
  return {
    verifyWallet: async () => {
      throw new Error('verifyWallet must be injected')
    },
    isValidWallet: (w: string) => {
      try {
        return new PK(w).toBase58() === w
      } catch {
        return false
      }
    },
  }
})

// The scenario under test is injected as pipeline dependencies. The route and the pipeline are real.
type Scenario = {
  wallet: string
  creator: PublicKey
  drop: PublicKey
  dropType: 'WAITLIST' | 'EVENT_PASS'
  base: bigint
  verdict: 'VERIFIED_HUMAN' | 'NEW_EXPLORER' | 'SUSPECTED_BOT'
  score: number
  blockhash: string
}
const state: { s: Scenario | null } = { s: null }

vi.mock('@/lib/claim-pipeline', async importOriginal => {
  const actual = await importOriginal<typeof import('@/lib/claim-pipeline')>()
  return {
    ...actual,
    runClaimPipeline: (args: Parameters<typeof actual.runClaimPipeline>[0]) => {
      const s = state.s!
      return actual.runClaimPipeline(args, {
        loadDrop: async () => ({
          id: 'drop-p59',
          slug: args.dropSlug,
          type: s.dropType,
          status: 'PUBLISHED',
          onchainAddress: s.drop.toBase58(),
        }),
        fetchDrop: async () =>
          ({
            address: s.drop,
            creator: s.creator,
            basePriceLamports: s.base,
            maxSupply: 100,
            claimedCount: 0,
            closedAt: 0n,
          }) as never,
        fetchReceipt: async () => null,
        getBalance: async () => 1_000_000_000_000_000n,
        rent: async () => 1_000_000n,
        latestBlockhash: async () => s.blockhash,
        simulate: async () => ({ err: null, logs: [] }),
        verify: async () =>
          ({
            status: 'ok',
            proof: {
              id: 'proof-p59',
              walletAddress: args.wallet,
              score: s.score,
              verdict: s.verdict,
            },
          }) as never,
        issue: a =>
          actual.defaultClaimDeps().issue(a, { insert: async () => undefined }),
        reserveReferral: async () => false,
        releaseReferral: async () => undefined,
      })
    },
  }
})

import { POST } from '@/app/api/actions/drop/[slug]/route'
import {
  decodeAttestation,
  ED25519_PROGRAM_ID,
  PRICE_CLASS_CODE,
} from '@/lib/attestation'
import { programId } from '@/lib/solana'

beforeAll(() => {
  process.env.ATTESTER_SECRET_KEY = bs58.encode(nacl.sign.keyPair().secretKey)
})

const SOL = 1_000_000_000n
const key = () =>
  fc
    .uint8Array({ minLength: 32, maxLength: 32 })
    .map(b => Keypair.fromSeed(b).publicKey)

const verdictScore = fc.oneof(
  fc.record({
    verdict: fc.constant('VERIFIED_HUMAN' as const),
    score: fc.integer({ min: 60, max: 100 }),
  }),
  fc.record({
    verdict: fc.constant('NEW_EXPLORER' as const),
    score: fc.integer({ min: 30, max: 59 }),
  }),
  fc.record({
    verdict: fc.constant('SUSPECTED_BOT' as const),
    score: fc.integer({ min: 0, max: 29 }),
  }),
)
const dropArb = fc.oneof(
  fc.record({
    dropType: fc.constant('WAITLIST' as const),
    base: fc.constant(0n),
  }),
  fc.record({
    dropType: fc.constant('EVENT_PASS' as const),
    base: fc.bigInt({ min: 1_000_000n, max: 1_000n * SOL }),
  }),
)

/** Independent restatement of the offer table. */
function expected(s: Scenario) {
  const event = s.dropType === 'EVENT_PASS'
  if (s.verdict === 'VERIFIED_HUMAN') {
    return {
      names: ['claim_verified'],
      cls: 'FACE',
      required: event ? s.base : 0n,
    }
  }
  if (s.verdict === 'NEW_EXPLORER') {
    return {
      names: ['stake_humanity_bond', 'claim_verified'],
      cls: event ? 'FACE_PLUS_BOND' : 'BOND',
      required: (event ? s.base : 0n) + SOL / 50n,
    }
  }
  return event
    ? { names: ['claim_verified'], cls: 'SURGE', required: s.base * 10n }
    : {
        names: ['stake_humanity_bond', 'claim_verified'],
        cls: 'BOND',
        required: SOL / 20n,
      }
}

const disc = Object.fromEntries(
  (
    idl as { instructions: { name: string; discriminator: number[] }[] }
  ).instructions.map(i => [i.name, Buffer.from(i.discriminator)]),
)
const nameOf = (data: Buffer) =>
  Object.keys(disc).find(n => disc[n].equals(data.subarray(0, 8))) ?? 'unknown'

describe('Property 59: Blink transaction shape matches the offer table', () => {
  test('instruction order, signers, fee payer, blockhash and attestation for every verdict and drop type', async () => {
    await fc.assert(
      fc.asyncProperty(
        key(),
        key(),
        key(),
        verdictScore,
        dropArb,
        fc.uint8Array({ minLength: 32, maxLength: 32 }),
        async (account, creator, drop, vs, d, bh) => {
          const s: Scenario = {
            wallet: account.toBase58(),
            creator,
            drop,
            ...vs,
            ...d,
            blockhash: bs58.encode(bh),
          }
          state.s = s
          const req = new NextRequest('https://vouch.test/api/actions/drop/x', {
            method: 'POST',
            headers: {
              'content-type': 'application/json',
              'x-forwarded-for': '203.0.113.9',
            },
            body: JSON.stringify({ account: s.wallet }),
          })
          const res = await POST(req, {
            params: Promise.resolve({ slug: 'x' }),
          })
          expect(res.status).toBe(200)
          const body = (await res.json()) as {
            type: string
            transaction: string
          }
          expect(body.type).toBe('transaction')

          const tx = Transaction.from(Buffer.from(body.transaction, 'base64'))
          const exp = expected(s)

          // Fee payer and blockhash.
          expect(tx.feePayer?.toBase58()).toBe(s.wallet)
          expect(tx.recentBlockhash).toBe(s.blockhash)

          // Instruction order: compute unit limit, compute unit price, ed25519 immediately before
          // the program sequence, then exactly the program instructions.
          const ixs = tx.instructions
          expect(ixs[0].programId.equals(ComputeBudgetProgram.programId)).toBe(
            true,
          )
          expect(ixs[0].data[0]).toBe(2) // SetComputeUnitLimit
          expect(ixs[1].programId.equals(ComputeBudgetProgram.programId)).toBe(
            true,
          )
          expect(ixs[1].data[0]).toBe(3) // SetComputeUnitPrice
          expect(ixs[2].programId.equals(ED25519_PROGRAM_ID)).toBe(true)
          const programIxs = ixs.slice(3)
          expect(programIxs.map(i => nameOf(i.data))).toEqual(exp.names)
          for (const ix of programIxs) {
            expect(ix.programId.equals(programId())).toBe(true)
            expect(ix.data[8]).toBe(2) // ed25519_ix_index (ignored by the program) names the ed25519 instruction
            expect(ix.keys[0].pubkey.toBase58()).toBe(s.wallet)
            expect(ix.keys[0].isSigner).toBe(true)
            expect(ix.keys.slice(1).some(k => k.isSigner)).toBe(false)
          }
          expect(ixs[2].keys).toHaveLength(0)
          expect(ixs).toHaveLength(3 + exp.names.length)

          // The wallet is the only required signer, and it has not signed.
          const msg = tx.compileMessage()
          expect(msg.header.numRequiredSignatures).toBe(1)
          expect(tx.signatures).toHaveLength(1)
          expect(tx.signatures[0].signature).toBeNull()

          // The signed attestation carries the same price class and amount as the table.
          const att = decodeAttestation(ixs[2].data.subarray(112, 112 + 148))
          expect(att.priceClass).toBe(
            PRICE_CLASS_CODE[exp.cls as keyof typeof PRICE_CLASS_CODE],
          )
          expect(att.requiredLamports).toBe(exp.required)
          expect(new PublicKey(att.wallet).toBase58()).toBe(s.wallet)
          expect(new PublicKey(att.drop).toBase58()).toBe(s.drop.toBase58())
        },
      ),
      { numRuns: 100 },
    )
  })
})
