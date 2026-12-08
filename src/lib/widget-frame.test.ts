import fc from 'fast-check'
import { describe, expect, it, vi } from 'vitest'

import { buildCsp } from './csp'
import {
  frameAncestorsForSite,
  frameAncestorsValue,
  NO_FRAMING,
} from './widget-frame'

describe('frameAncestorsValue', () => {
  it('lists normalised registered origins', () => {
    expect(
      frameAncestorsValue([
        'https://shop.example/',
        'http://localhost:3000/path',
      ]),
    ).toBe('https://shop.example http://localhost:3000')
  })

  it('fails closed with no usable origin', () => {
    expect(frameAncestorsValue([])).toBe(NO_FRAMING)
    expect(frameAncestorsValue(['javascript:alert(1)', 'not a url', '*'])).toBe(
      NO_FRAMING,
    )
  })

  it('cannot inject another directive or source', () => {
    const v = frameAncestorsValue([
      'https://a.example; script-src *',
      'https://b.example https://evil.example',
    ])
    expect(v).not.toMatch(/[;,]/)
    expect(v).toBe(NO_FRAMING)
  })

  it('only emits http(s) origins for any input', () => {
    fc.assert(
      fc.property(fc.array(fc.string(), { maxLength: 6 }), list => {
        const v = frameAncestorsValue(list)
        return (
          v === NO_FRAMING ||
          v.split(' ').every(s => /^https?:\/\/[^\s;,]+$/.test(s))
        )
      }),
    )
  })
})

describe('frameAncestorsForSite', () => {
  it('returns none for a missing or malformed key without a database call', async () => {
    expect(await frameAncestorsForSite(null)).toBe(NO_FRAMING)
    expect(await frameAncestorsForSite('')).toBe(NO_FRAMING)
    expect(await frameAncestorsForSite('bad key;x')).toBe(NO_FRAMING)
    expect(await frameAncestorsForSite('a'.repeat(65))).toBe(NO_FRAMING)
  })
})

describe('buildCsp', () => {
  it('omits upgrade-insecure-requests for localhost only', () => {
    vi.stubEnv('NODE_ENV', 'production')
    expect(buildCsp("'none'", 'localhost')).not.toContain('upgrade-insecure-requests')
    expect(buildCsp("'none'", 'vouch.example')).toContain('upgrade-insecure-requests')
    vi.unstubAllEnvs()
  })
  it('puts the given frame-ancestors in the policy', () => {
    expect(buildCsp('https://shop.example')).toContain(
      'frame-ancestors https://shop.example',
    )
    expect(buildCsp("'none'")).toContain("frame-ancestors 'none'")
  })
})
