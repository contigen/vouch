// Feature: vouch, Property 6: Public-route matching is segment-bounded
// **Validates: Requirements 1.13**
import { describe, it, expect } from 'vitest'
import fc from 'fast-check'
import { isPublicPath } from '@/auth.config'

const EXACT = ['/', '/connect', '/privacy', '/actions.json']
const PREFIX = ['/drop', '/check', '/widget']
const seg = fc.stringMatching(/^[a-zA-Z0-9_.-]{1,12}$/)

describe('Property 6: public-route matching is segment-bounded', () => {
  it('exact public paths and prefixes with a segment boundary are public', () => {
    fc.assert(
      fc.property(fc.constantFrom(...PREFIX), fc.array(seg, { maxLength: 3 }), (p, rest) => {
        expect(isPublicPath(p)).toBe(true)
        expect(isPublicPath([p, ...rest].join('/'))).toBe(true)
      }),
      { numRuns: 100 },
    )
    for (const e of EXACT) expect(isPublicPath(e)).toBe(true)
  })

  it('a prefix followed by extra characters in the same segment is not public', () => {
    fc.assert(
      fc.property(fc.constantFrom(...PREFIX), seg, fc.array(seg, { maxLength: 2 }), (p, extra, rest) => {
        expect(isPublicPath([p + extra, ...rest].join('/'))).toBe(false)
      }),
      { numRuns: 100 },
    )
  })

  it('any path outside the public set is not public', () => {
    fc.assert(
      fc.property(fc.array(seg, { minLength: 1, maxLength: 4 }), (segs) => {
        const path = '/' + segs.join('/')
        const expected =
          EXACT.includes(path) || PREFIX.some((p) => path === p || path.startsWith(p + '/'))
        expect(isPublicPath(path)).toBe(expected)
      }),
      { numRuns: 100 },
    )
  })
})
