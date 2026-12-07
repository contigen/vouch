// Feature: vouch, Property 32: A Verification_Proof's listed calls never leak the key and always carry the required fields
// **Validates: Requirements 5.1**
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, it, expect } from 'vitest'
import fc from 'fast-check'

import { ProofDrawer } from '@/components/primary/ProofDrawer'
import type { ProofSummary } from '@/lib/verify'

const KEY = 'CGKEYSECRET0123456789abcdef'
const EXTRA = 'NOTDERIVABLEMARKER'

const word = fc.stringMatching(/^[a-z][a-z0-9]{0,9}$/)
const hex = fc.stringMatching(/^[0-9a-f]{64}$/)
const secretName = fc.constantFrom(
  'x_cg_pro_api_key',
  'api_key',
  'token',
  'secret',
  'auth',
  'apiKey',
)

const callArb = fc.record({
  endpointTemplate: fc.constantFrom(
    '/onchain/{wallet}/balances',
    '/onchain/{wallet}/transfers',
    '/key',
  ),
  path: word.map(w => `/onchain/${w}`),
  query: fc.dictionary(
    word.filter(k => !/key|token|secret|auth/i.test(k)),
    word,
    { maxKeys: 4 },
  ),
  secretParam: fc.option(secretName, { nil: undefined }),
  requestedAt: fc.date({
    min: new Date('2020-01-01'),
    max: new Date('2030-01-01'),
    noInvalidDate: true,
  }),
  httpStatus: fc.constantFrom(200, 200, 429, 500),
  sha256: hex,
})

type CallSample = typeof callArb extends fc.Arbitrary<infer T> ? T : never

function build(calls: CallSample[]): ProofSummary {
  const pillar = { raw: 1, applied: 1, range: [0, 40] as [number, number] }
  return {
    id: 'p',
    walletAddress: 'w',
    source: 'WEB',
    scorerVersion: '1',
    score: 50,
    verdict: 'PASS',
    plainStatus: 'ok',
    referenceTime: 1_700_000_000,
    requestedAt: '2024-01-02T03:04:05.000Z',
    completedAt: '2024-01-02T03:04:06.000Z',
    calls: calls.map((c, seq) => ({
      seq,
      endpointTemplate: c.endpointTemplate,
      path: c.path,
      // Defensive: even if a key were stored under a credential-like name, it must not render.
      query: c.secretParam ? { ...c.query, [c.secretParam]: KEY } : c.query,
      requestedAt: c.requestedAt.toISOString(),
      httpStatus: c.httpStatus,
      durationMs: 1,
      sha256: c.sha256,
      bytes: 1,
      body: EXTRA,
      extraField: EXTRA,
    })),
    auditTrail: {
      scorerVersion: '1',
      referenceTime: 1_700_000_000,
      inputs: { holdings: { liquid: [] } },
      pillars: { p1: pillar, p2: pillar, p3: pillar },
    },
    notAvailable: [],
  } as unknown as ProofSummary
}

const utc = (d: Date) =>
  d
    .toISOString()
    .replace('T', ' ')
    .replace(/\.\d+Z$/, ' UTC')

describe('Property 32: proof call lists', () => {
  it('never leaks the key and renders every required field of every call', () => {
    fc.assert(
      fc.property(fc.array(callArb, { minLength: 1, maxLength: 6 }), calls => {
        const html = renderToStaticMarkup(
          createElement(ProofDrawer, { proof: build(calls) }),
        )
        const text = html.replace(/<[^>]*>/g, ' ')

        expect(html).not.toContain(KEY)
        expect(html).not.toContain(EXTRA)
        for (const c of calls) {
          expect(text).toContain(c.endpointTemplate)
          expect(text).toContain(c.path)
          for (const [k, v] of Object.entries(c.query))
            expect(html).toContain(`${k}=${v}`)
          expect(text).toContain(utc(c.requestedAt))
          expect(text).toContain(String(c.httpStatus))
          expect(text).toContain(c.sha256)
        }
        // One list item per call.
        expect((html.match(/Query parameters/g) ?? []).length).toBe(
          calls.length,
        )
      }),
      { numRuns: 100 },
    )
  })
})
