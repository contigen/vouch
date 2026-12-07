// Feature: vouch, Property 67: Decrypting an encrypted Gated_Secret always recovers the original, and any tampering is detected
// **Validates: Requirements 16.1**
import { randomBytes } from 'node:crypto'
import { describe, it, expect, vi, beforeAll } from 'vitest'
import fc from 'fast-check'

vi.mock('server-only', () => ({}))

import { encrypt, decrypt } from '@/lib/crypto'

const KEY = randomBytes(32).toString('base64')
beforeAll(() => {
  process.env.GATED_SECRET_KEY = KEY
})

const arbSecret = fc.string({ unit: 'binary', minLength: 0, maxLength: 200 })
const arbDropId = fc.string({ minLength: 1, maxLength: 40 })

function flip(b: Uint8Array, index: number, bit: number): Uint8Array {
  const out = Uint8Array.from(b)
  out[index % out.length] ^= 1 << bit
  return out
}

describe('Property 67: secret cipher round trip and tamper detection', () => {
  it('round trips any secret for its drop id', () => {
    fc.assert(
      fc.property(arbSecret, arbDropId, (secret, dropId) => {
        const enc = encrypt(secret, dropId)
        expect(decrypt(enc, dropId)).toBe(secret)
      }),
      { numRuns: 100 },
    )
  })

  it('rejects a flipped bit in the ciphertext, iv or tag', () => {
    fc.assert(
      fc.property(
        arbSecret.filter((s) => s.length > 0),
        arbDropId,
        fc.constantFrom('ciphertext', 'iv', 'tag'),
        fc.nat(),
        fc.integer({ min: 0, max: 7 }),
        (secret, dropId, field, index, bit) => {
          const enc = encrypt(secret, dropId)
          const parts = { ciphertext: enc.ciphertext, iv: enc.iv, tag: enc.tag }
          parts[field] = Buffer.from(flip(parts[field], index, bit))
          expect(() => decrypt(parts, dropId)).toThrow()
        },
      ),
      { numRuns: 100 },
    )
  })

  it('rejects a different drop id', () => {
    fc.assert(
      fc.property(arbSecret, arbDropId, arbDropId, (secret, dropId, other) => {
        fc.pre(dropId !== other)
        const enc = encrypt(secret, dropId)
        expect(() => decrypt(enc, other)).toThrow()
      }),
      { numRuns: 100 },
    )
  })

  it('rejects a different key', () => {
    fc.assert(
      fc.property(arbSecret, arbDropId, (secret, dropId) => {
        const enc = encrypt(secret, dropId)
        process.env.GATED_SECRET_KEY = randomBytes(32).toString('base64')
        try {
          expect(() => decrypt(enc, dropId)).toThrow()
        } finally {
          process.env.GATED_SECRET_KEY = KEY
        }
      }),
      { numRuns: 100 },
    )
  })

  it('rejects truncated iv or tag', () => {
    const enc = encrypt('s3cret', 'drop-1')
    expect(() => decrypt({ ...enc, iv: enc.iv.subarray(0, 11) }, 'drop-1')).toThrow()
    expect(() => decrypt({ ...enc, tag: enc.tag.subarray(0, 15) }, 'drop-1')).toThrow()
  })
})
