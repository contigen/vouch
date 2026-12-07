// Feature: vouch, Property 43: The attestation codec round-trips and the signature verifies only for the signed bytes
// **Validates: Requirements 7.1**
import { describe, it, expect, vi } from 'vitest'
import fc from 'fast-check'
import nacl from 'tweetnacl'

vi.mock('server-only', () => ({}))
vi.mock('@/lib/db', () => ({ StoreUnavailableError: class extends Error {} }))
vi.mock('@/lib/log', () => ({
  log: { info: () => undefined, warn: () => undefined, error: () => undefined, alert: () => undefined },
}))

import {
  ATTESTATION_LEN,
  ATTESTATION_MAGIC,
  AttestationError,
  decodeAttestation,
  encodeAttestation,
  type AttestationFields,
} from '@/lib/attestation'

const bytes = (n: number) => fc.uint8Array({ minLength: n, maxLength: n })

const fieldsArb: fc.Arbitrary<AttestationFields> = fc
  .record({
    programId: bytes(32),
    cluster: fc.integer({ min: 1, max: 3 }),
    drop: bytes(32),
    wallet: bytes(32),
    score: fc.integer({ min: 0, max: 100 }),
    verdict: fc.integer({ min: 0, max: 2 }),
    priceClass: fc.integer({ min: 0, max: 4 }),
    requiredLamports: fc.bigInt({ min: 0n, max: (1n << 64n) - 1n }),
    issuedAt: fc.bigInt({ min: -(1n << 62n), max: 1n << 62n }),
    ttl: fc.bigInt({ min: 1n, max: 120n }),
    nonce: bytes(16),
  })
  .map(({ ttl, issuedAt, ...rest }) => ({ ...rest, issuedAt, expiry: issuedAt + ttl }))

describe('Property 43: attestation codec', () => {
  it('round-trips, is exactly 148 bytes, with the magic prefix', () => {
    fc.assert(
      fc.property(fieldsArb, (f) => {
        const msg = encodeAttestation(f)
        expect(msg.length).toBe(148)
        expect(ATTESTATION_LEN).toBe(148)
        expect(Array.from(msg.slice(0, 8))).toEqual(Array.from(ATTESTATION_MAGIC))
        expect(decodeAttestation(msg)).toEqual(f)
      }),
      { numRuns: 100 },
    )
  })

  it('places each field at its fixed little-endian offset', () => {
    fc.assert(
      fc.property(fieldsArb, (f) => {
        const m = encodeAttestation(f)
        const v = new DataView(m.buffer)
        expect(Array.from(m.slice(8, 40))).toEqual(Array.from(f.programId))
        expect(m[40]).toBe(f.cluster)
        expect(Array.from(m.slice(41, 73))).toEqual(Array.from(f.drop))
        expect(Array.from(m.slice(73, 105))).toEqual(Array.from(f.wallet))
        expect(m[105]).toBe(f.score)
        expect(m[106]).toBe(f.verdict)
        expect(m[107]).toBe(f.priceClass)
        expect(v.getBigUint64(108, true)).toBe(f.requiredLamports)
        expect(v.getBigInt64(116, true)).toBe(f.issuedAt)
        expect(v.getBigInt64(124, true)).toBe(f.expiry)
        expect(Array.from(m.slice(132, 148))).toEqual(Array.from(f.nonce))
      }),
      { numRuns: 100 },
    )
  })

  it('verifies for the signed bytes and fails for any single-byte mutation', () => {
    const kp = nacl.sign.keyPair()
    fc.assert(
      fc.property(
        fieldsArb,
        fc.nat({ max: ATTESTATION_LEN - 1 }),
        fc.integer({ min: 1, max: 255 }),
        (f, idx, delta) => {
          const msg = encodeAttestation(f)
          const sig = nacl.sign.detached(msg, kp.secretKey)
          expect(nacl.sign.detached.verify(msg, sig, kp.publicKey)).toBe(true)
          const mutated = msg.slice()
          mutated[idx] = (mutated[idx] + delta) & 0xff
          expect(nacl.sign.detached.verify(mutated, sig, kp.publicKey)).toBe(false)
        },
      ),
      { numRuns: 100 },
    )
  })

  it('rejects any length other than 148 and a wrong magic on decode', () => {
    const f = fc.sample(fieldsArb, 1)[0]
    const msg = encodeAttestation(f)
    expect(() => decodeAttestation(msg.slice(0, 147))).toThrow(AttestationError)
    expect(() => decodeAttestation(new Uint8Array(149))).toThrow(AttestationError)
    const bad = msg.slice()
    bad[0] ^= 1
    expect(() => decodeAttestation(bad)).toThrow(AttestationError)
  })
})
