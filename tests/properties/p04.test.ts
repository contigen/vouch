// Feature: vouch, Property 4: For any string passed as `callbackUrl`, `safeCallbackPath` returns either `null` or a value that starts with a single `/`, contains no `//` prefix, no backslash, and no scheme or host component, so following it can never leave the app's origin.
import fc from 'fast-check'
import { describe, expect, test } from 'vitest'
import { safeCallbackPath } from '@/lib/safe-redirect'

const ORIGIN = 'https://app.example'

// Adversarial pieces: slashes, backslashes, dots, schemes, whitespace, controls, encodings.
const piece = fc.constantFrom(
  '/',
  '//',
  '\\',
  '.',
  '..',
  '/.',
  '/./',
  '/../',
  '?',
  '#',
  '@',
  ':',
  'http:',
  'https://evil.com',
  '//evil.com',
  '/\\evil.com',
  'javascript:',
  '\t',
  '\n',
  '\r',
  ' ',
  '\u0000',
  '%2f',
  '%5c',
  '%09',
  'a',
  'evil.com',
)
const adversarial = fc
  .array(fc.oneof(piece, fc.string({ maxLength: 4 })), { maxLength: 8 })
  .map((parts) => parts.join(''))
const candidate = fc.oneof(
  fc.string({ unit: 'binary', maxLength: 40 }),
  adversarial,
  adversarial.map((s) => '/' + s),
  fc.webUrl(),
  fc.webUrl().map((u) => '/' + u),
)

describe('Property 4: Safe callback paths are a closed set', () => {
  test('result is null or a single-slash same-origin path', () => {
    fc.assert(
      fc.property(candidate, (raw) => {
        const out = safeCallbackPath(raw)
        if (out === null) return
        expect(out.startsWith('/')).toBe(true)
        expect(out.startsWith('//')).toBe(false)
        expect(out.includes('\\')).toBe(false)
        // No scheme or host: resolving against our origin stays on it.
        expect(new URL(out, ORIGIN).origin).toBe(ORIGIN)
        expect(out).not.toMatch(/^[a-zA-Z][a-zA-Z0-9+.-]*:/)
      }),
      { numRuns: 100 },
    )
  })

  test('null and empty input return null', () => {
    expect(safeCallbackPath(null)).toBeNull()
    expect(safeCallbackPath('')).toBeNull()
  })

  test.each([
    '//evil.com',
    '/\\evil.com',
    'https://evil.com',
    'javascript:alert(1)',
    'evil.com',
    '/.//evil.com',
  ])('rejects %s', (raw) => {
    expect(safeCallbackPath(raw)).toBeNull()
  })

  test('keeps a plain path with a query', () => {
    expect(safeCallbackPath('/drop/abc?x=1')).toBe('/drop/abc?x=1')
  })
})
