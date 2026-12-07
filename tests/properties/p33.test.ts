// Feature: vouch, Property 33: Every displayed metric traces to the stored proof or is marked unavailable
// **Validates: Requirements 5.4, 5.5**
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, it, expect } from 'vitest'
import fc from 'fast-check'

import { ProofDrawer } from '@/components/primary/ProofDrawer'
import { ScoreBadge } from '@/components/primary/ScoreBadge'
import type { ProofSummary } from '@/lib/verify'

const NA = 'Not available'

const word = fc.stringMatching(/^[a-z][a-z0-9]{0,7}$/)
const hex = fc.stringMatching(/^[0-9a-f]{64}$/)
const num = fc.oneof(
  fc.integer({ min: 0, max: 1_000_000 }),
  fc.double({ min: 0, max: 1e9, noNaN: true, noDefaultInfinity: true }),
  fc.double({ min: 1e-9, max: 1e-6, noNaN: true }),
)
const pillarArb = fc
  .tuple(num, num, fc.integer({ min: 0, max: 50 }), fc.integer({ min: 50, max: 100 }))
  .map(([raw, applied, lo, hi]) => ({ raw, applied, range: [lo, hi] as [number, number] }))

const callArb = fc.record({
  seq: fc.integer({ min: 0, max: 99 }),
  endpointTemplate: fc.constant('/onchain/{wallet}/balances'),
  path: word.map((w) => `/onchain/${w}`),
  query: fc.dictionary(word.filter((k) => !/key|token|secret|auth/i.test(k)), fc.integer({ min: 0, max: 5000 }).map(String), { maxKeys: 3 }),
  requestedAt: fc.date({ min: new Date('2020-01-01'), max: new Date('2030-01-01'), noInvalidDate: true }).map((d) => d.toISOString()),
  httpStatus: fc.constantFrom(200, 429, 500),
  durationMs: fc.integer({ min: 0, max: 9999 }),
  sha256: hex,
  bytes: fc.integer({ min: 0, max: 1_000_000 }),
})

const proofArb = fc.record({
  score: fc.integer({ min: 0, max: 100 }),
  scorerVersion: fc.integer({ min: 1, max: 99 }).map(String),
  referenceTime: fc.integer({ min: 1_500_000_000, max: 1_900_000_000 }),
  requestedAt: fc.date({ min: new Date('2020-01-01'), max: new Date('2030-01-01'), noInvalidDate: true }).map((d) => d.toISOString()),
  completedAt: fc.date({ min: new Date('2020-01-01'), max: new Date('2030-01-01'), noInvalidDate: true }).map((d) => d.toISOString()),
  p1: pillarArb,
  p2: fc.option(pillarArb, { nil: undefined }),
  p3: pillarArb,
  liquid: fc.array(word, { maxLength: 12 }),
  calls: fc.array(callArb, { maxLength: 4 }),
  missing: fc.uniqueArray(
    fc.tuple(word, fc.constantFrom('valueUsd', 'priceUsd', 'amount')).map(([a, f]) => `holdings[${a}].${f}`),
    { maxLength: 5 },
  ),
})

type Gen = typeof proofArb extends fc.Arbitrary<infer T> ? T : never

function build(g: Gen): ProofSummary {
  return {
    id: 'p',
    walletAddress: 'w',
    source: 'WEB',
    scorerVersion: g.scorerVersion,
    score: g.score,
    verdict: 'PASS',
    plainStatus: 'Looks human',
    referenceTime: g.referenceTime,
    requestedAt: g.requestedAt,
    completedAt: g.completedAt,
    calls: g.calls,
    auditTrail: {
      scorerVersion: g.scorerVersion,
      referenceTime: g.referenceTime,
      inputs: { holdings: { liquid: g.liquid } },
      pillars: { p1: g.p1, p2: g.p2, p3: g.p3 },
    },
    notAvailable: g.missing.map((metric) => ({ metric, reason: 'x' })),
  } as unknown as ProofSummary
}

const utc = (iso: string) => new Date(iso).toISOString().replace('T', ' ').replace(/\.\d+Z$/, ' UTC')
const NUM = /\d+(?:\.\d+)?(?:e[+-]?\d+)?/gi
const tokens = (s: string) => s.match(NUM) ?? []
const textOf = (html: string) =>
  html.replace(/<[^>]*>/g, ' ').replace(/&#?\w+;/g, ' ').replace(/\s+/g, ' ')

describe('Property 33: displayed metrics trace to the stored proof', () => {
  it('every number the drawer renders is in the proof JSON, and missing metrics read "Not available"', () => {
    fc.assert(
      fc.property(proofArb, (g) => {
        const proof = build(g)
        const text = textOf(renderToStaticMarkup(createElement(ProofDrawer, { proof })))

        // Remove derived renderings: UTC formatting of stored timestamps, and fixed labels.
        let stripped = text
        const stamps = [g.requestedAt, g.completedAt, ...g.calls.map((c) => c.requestedAt), new Date(g.referenceTime * 1000).toISOString()]
        for (const s of stamps) stripped = stripped.split(utc(s)).join(' ')
        stripped = stripped.replace(/SHA-256/g, ' ').replace(/Pillar [123]/g, ' ')

        const allowed = new Set(tokens(JSON.stringify(proof)))
        // The Liquid_Token count is the length of the stored liquid list.
        allowed.add(String(g.liquid.length))
        for (const t of tokens(stripped)) expect(allowed.has(t), `rendered "${t}" is not in the proof`).toBe(true)

        // Every stored timestamp is rendered from the stored value.
        for (const s of stamps) expect(text).toContain(utc(s))
        expect(text).toContain(`Score ${g.score}`)

        // Not-derivable metrics are literal "Not available".
        for (const metric of g.missing) expect(text).toContain(`${metric}: ${NA}`)
        if (g.missing.length === 0) expect(text).not.toContain('could not be derived')
        // A pillar absent from the proof reads "Not available", never a fabricated number.
        if (g.p2 === undefined) expect(text).toMatch(/Pillar 2\s+Not available/)
        else expect(text).toContain(`Pillar 2 ${g.p2.applied} (range ${g.p2.range.join(' to ')})`)
      }),
      { numRuns: 100 },
    )
  })

  it('ScoreBadge shows the stored score verbatim and adds no other number', () => {
    fc.assert(
      fc.property(fc.integer({ min: 0, max: 100 }), fc.constantFrom('VERIFIED_HUMAN', 'NEW_EXPLORER', 'SUSPECTED_BOT'), (score, verdict) => {
        const withScore = textOf(renderToStaticMarkup(createElement(ScoreBadge, { verdict: verdict as never, score })))
        const without = textOf(renderToStaticMarkup(createElement(ScoreBadge, { verdict: verdict as never })))
        expect(withScore).toContain(`Vouch Score: ${score}`)
        expect(without).not.toContain('Vouch Score:')
        expect(tokens(withScore)).toEqual([...tokens(without), String(score)])
      }),
      { numRuns: 50 },
    )
  })
})
