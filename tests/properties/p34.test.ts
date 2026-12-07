// Feature: vouch, Property 34: The response hash is computed over the exact bytes, before parsing
// **Validates: Requirements 5.6**
import { createHash } from 'node:crypto'
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import fc from 'fast-check'

vi.mock('server-only', () => ({}))
vi.mock('@/lib/env', () => ({
  env: () => ({ COINGECKO_API_KEY: 'test-key-p34', COINGECKO_MAX_PAGES: 3 }),
}))
vi.mock('@/lib/budget', () => ({
  reserve: async () => ({ ok: true, used: 1, limit: 300 }),
}))
vi.mock('@/lib/prisma', () => ({
  prisma: { $queryRaw: async () => [{ count: 0 }] },
}))

import { cgGet } from '@/lib/coingecko'

const sha256 = (b: Uint8Array) => createHash('sha256').update(b).digest('hex')

let served: Uint8Array = new Uint8Array()

beforeEach(() => {
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => new Response(served.slice(), { status: 200 })),
  )
})

afterEach(() => {
  vi.unstubAllGlobals()
})

const arbWs = fc.stringMatching(/^[ \t\r\n]{0,8}$/)

// Valid JSON text with arbitrary layout: whitespace padding, non-ASCII text and key order,
// none of which survive a parse and re-serialise round trip.
const arbJsonBytes = fc
  .tuple(fc.jsonValue(), fc.string({ unit: 'binary' }), arbWs, arbWs, fc.boolean())
  .map(([value, text, pre, post, spaced]) => {
    const body = JSON.stringify({ z: text, a: value }, null, spaced ? 3 : undefined)
    return new TextEncoder().encode(pre + body + post)
  })

describe('Property 34: response hash covers the exact bytes', () => {
  it('sha256, byte count and stored body equal the bytes the server sent', async () => {
    await fc.assert(
      fc.asyncProperty(arbJsonBytes, async (bytes) => {
        served = bytes
        const { call, json } = await cgGet('/t', '/t', {})
        expect(call.sha256).toBe(sha256(bytes))
        expect(call.bytes).toBe(bytes.byteLength)
        expect(Buffer.from(call.body).equals(Buffer.from(bytes))).toBe(true)
        // The hash is not of the parsed value re-serialised.
        expect(json).toEqual(JSON.parse(new TextDecoder().decode(bytes)))
      }),
      { numRuns: 100 },
    )
  })
})
