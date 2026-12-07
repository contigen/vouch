// Feature: vouch, Property 47: The slug validator agrees between TypeScript and Rust and accepts exactly the valid set
// **Validates: Requirements 8.3**
// The Rust side lives in programs/vouch/tests/p47_slug.rs and uses the same vectors.
import fc from 'fast-check'
import { describe, expect, test } from 'vitest'
import { isValidSlug } from '@/lib/slug'

/** Independent restatement over UTF-8 bytes, matching the Rust definition. */
function oracle(s: string): boolean {
  const bytes = new TextEncoder().encode(s)
  return (
    bytes.length >= 1 &&
    bytes.length <= 32 &&
    bytes.every(
      (b) => (b >= 97 && b <= 122) || (b >= 48 && b <= 57) || b === 45,
    )
  )
}

const vectors = {
  valid: ['a', '0', '-', 'a-b-0', 'abcdefghijklmnopqrstuvwxyz012345', '-'.repeat(32)],
  invalid: ['', 'A', 'a b', 'a_b', 'a\n', '\na', 'a.b', 'é', '日本', 'abcdefghijklmnopqrstuvwxyz0123456', 'a\u0000', 'a/b', 'ａ'],
}

const slugChar = fc.constantFrom(...'abcxyz059-'.split(''))
const noise = fc.oneof(
  fc.string({ maxLength: 40 }),
  fc.string({ unit: 'binary', maxLength: 40 }),
  fc.array(slugChar, { maxLength: 40 }).map((a) => a.join('')),
  fc
    .tuple(fc.array(slugChar, { maxLength: 34 }), fc.constantFrom('A', ' ', '_', '\n', 'é', '日', '\0'), fc.nat(34))
    .map(([a, c, i]) => {
      const s = a.join('')
      const k = Math.min(i, s.length)
      return s.slice(0, k) + c + s.slice(k)
    }),
)

describe('Property 47: slug validator', () => {
  test('accepts exactly the valid set', () => {
    fc.assert(
      fc.property(noise, (s) => {
        expect(isValidSlug(s)).toBe(oracle(s))
      }),
      { numRuns: 500 },
    )
  })

  test('shared vectors', () => {
    for (const s of vectors.valid) expect(isValidSlug(s)).toBe(true)
    for (const s of vectors.invalid) expect(isValidSlug(s)).toBe(false)
  })
})
