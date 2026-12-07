// Feature: vouch, Property 44: Issued attestations never exceed the 120-second time-to-live
// **Validates: Requirements 7.2**
import { describe, it, expect, vi, beforeAll } from 'vitest'
import fc from 'fast-check'
import bs58 from 'bs58'
import nacl from 'tweetnacl'
import { Keypair } from '@solana/web3.js'

vi.mock('server-only', () => ({}))
vi.mock('@/lib/log', () => ({
  log: { info: () => undefined, warn: () => undefined, error: () => undefined, alert: () => undefined },
}))
vi.mock('@/lib/db', () => ({
  StoreUnavailableError: class StoreUnavailableError extends Error {},
}))

import {
  issueAttestation,
  decodeAttestation,
  encodeAttestation,
  AttestationError,
  type AttestationFields,
  type NonceStore,
} from '@/lib/attestation'

const noopStore: NonceStore = { insert: async () => undefined }
const programId = Keypair.generate().publicKey
const drop = Keypair.generate().publicKey
const wallet = Keypair.generate().publicKey

beforeAll(() => {
  const kp = nacl.sign.keyPair()
  process.env.ATTESTER_SECRET_KEY = bs58.encode(kp.secretKey)
})

// Unix seconds well inside i64 and JS Date range.
const arbSeconds = fc.integer({ min: 0, max: 8_000_000_000 })

describe('Property 44: attestation time-to-live', () => {
  it('issued expiry - issued_at is in (0, 120] for any issuance time', async () => {
    await fc.assert(
      fc.asyncProperty(arbSeconds, fc.integer({ min: 0, max: 999 }), async (secs, ms) => {
        const issued = await issueAttestation(
          {
            programId,
            cluster: 1,
            drop,
            wallet,
            score: 70,
            verdict: 'VERIFIED_HUMAN',
            priceClass: 'FACE',
            requiredLamports: 0n,
            proofId: 'p44',
            now: new Date(secs * 1000 + ms),
          },
          noopStore,
        )
        const decoded = decodeAttestation(issued.message)
        const ttl = decoded.expiry - decoded.issuedAt
        expect(ttl).toBeLessThanOrEqual(120n)
        expect(ttl).toBeGreaterThan(0n)
        expect(decoded.issuedAt).toBe(BigInt(secs))
      }),
      { numRuns: 100 },
    )
  })

  it('the encoder refuses any lifetime above 120 seconds', () => {
    fc.assert(
      fc.property(arbSeconds, fc.integer({ min: 121, max: 1_000_000 }), (secs, ttl) => {
        const f: AttestationFields = {
          programId: programId.toBytes(),
          cluster: 1,
          drop: drop.toBytes(),
          wallet: wallet.toBytes(),
          score: 70,
          verdict: 2,
          priceClass: 0,
          requiredLamports: 0n,
          issuedAt: BigInt(secs),
          expiry: BigInt(secs + ttl),
          nonce: new Uint8Array(16),
        }
        expect(() => encodeAttestation(f)).toThrow(AttestationError)
      }),
      { numRuns: 100 },
    )
  })
})
