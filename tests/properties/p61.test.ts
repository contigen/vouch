// Feature: vouch, Property 61: Image acceptance is exactly the size-and-type predicate
// **Validates: Requirements 14.11**
import { describe, it, expect, vi } from 'vitest'
import fc from 'fast-check'

// images.ts imports the Prisma client for storage; validation itself is pure.
vi.mock('@/lib/prisma', () => ({ prisma: {} }))

import { validateImage, MAX_IMAGE_BYTES } from '@/lib/images'

const PNG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]
const JPEG = [0xff, 0xd8, 0xff]
const riff = (tail: number[]) => [0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0, ...tail]
const WEBP = [0x57, 0x45, 0x42, 0x50]

/** Independent restatement of the predicate from the design. */
function startsWith(b: Uint8Array, p: number[]): boolean {
  return b.length >= p.length && p.every((v, i) => b[i] === v)
}
function isAccepted(b: Uint8Array): boolean {
  const typeOk =
    startsWith(b, PNG) ||
    startsWith(b, JPEG) ||
    (b.length >= 12 && startsWith(b, [0x52, 0x49, 0x46, 0x46]) && WEBP.every((v, i) => b[8 + i] === v))
  return b.length >= 1 && b.length <= MAX_IMAGE_BYTES && typeOk
}

const arbBody = fc.uint8Array({ minLength: 0, maxLength: 64 })
const arbHeader = fc.oneof(
  fc.constant(PNG),
  fc.constant(JPEG),
  fc.constant(riff(WEBP)),
  // near misses: one corrupted header byte
  fc.constant([...PNG.slice(0, 7), 0x0b]),
  fc.constant([0xff, 0xd8, 0xfe]),
  fc.constant(riff([0x57, 0x45, 0x42, 0x51])),
  fc.constant([0x47, 0x49, 0x46, 0x38, 0x39, 0x61]),
)
/** Either a (possibly corrupted) known header plus body, or arbitrary bytes. */
const arbSmall = fc.oneof(
  fc.tuple(arbHeader, arbBody).map(([h, b]) => Uint8Array.from([...h, ...b])),
  arbBody,
)

describe('Property 61: image acceptance is exactly the size-and-type predicate', () => {
  it('accepts a small buffer iff its magic bytes are PNG, JPEG or WebP', () => {
    fc.assert(
      fc.property(arbSmall, (bytes) => {
        expect(validateImage(bytes).ok).toBe(isAccepted(bytes))
      }),
      { numRuns: 500 },
    )
  })

  it('applies the size limit exactly at the 1,048,576-byte boundary', () => {
    fc.assert(
      fc.property(
        fc.constantFrom(PNG, JPEG, riff(WEBP)),
        fc.integer({ min: -2, max: 2 }),
        (header, delta) => {
          const size = MAX_IMAGE_BYTES + delta
          const bytes = new Uint8Array(size)
          bytes.set(header)
          const r = validateImage(bytes)
          expect(r.ok).toBe(size <= MAX_IMAGE_BYTES)
          expect(r.ok).toBe(isAccepted(bytes))
        },
      ),
      { numRuns: 30 },
    )
  })

  it('rejects an empty buffer', () => {
    expect(validateImage(new Uint8Array(0)).ok).toBe(false)
  })
})
