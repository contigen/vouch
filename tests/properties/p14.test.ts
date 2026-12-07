// Feature: vouch, Property 14: The API key never appears in any observable output
// **Validates: Requirements 2.12, 7.10, 13.14, 16.2, 29.6**
import { readFileSync } from 'node:fs'
import { gunzipSync } from 'node:zlib'
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import fc from 'fast-check'

let currentKey = 'unset'
let budgetOk = true

vi.mock('server-only', () => ({}))
vi.mock('@/lib/env', () => ({
  env: () => ({ COINGECKO_API_KEY: currentKey, COINGECKO_MAX_PAGES: 2 }),
}))
vi.mock('@/lib/budget', () => ({
  reserve: async () =>
    budgetOk
      ? { ok: true, used: 1, limit: 300 }
      : { ok: false, used: 300, limit: 300, retryAfterSeconds: 7 },
}))
vi.mock('@/lib/prisma', () => ({
  prisma: { $queryRaw: async () => [{ count: 1 }] },
}))

import { CgError, cgGet, verifyFetch } from '@/lib/coingecko'
import {
  verifyWallet,
  type NewEvent,
  type NewProof,
  type ProofSummary,
  type VerifyArgs,
  type VerifyDeps,
  type VerifyStore,
} from '@/lib/verify'

const WALLET = '7xKXtg2CW87d97TXJSDpbD5jBkheTqA83TZRuJosgAsU'
const fx = (file: string) =>
  readFileSync(
    new URL(`../fixtures/cg/organic/${file}.json`, import.meta.url),
    'utf8',
  )

const arbKey = fc.stringMatching(/^[A-Za-z0-9_-]{20,40}$/).map(s => `CG-${s}`)

/** Every way a verification can end. `fetch` serves the CoinGecko side. */
interface Scenario {
  name: string
  wallet?: string
  budgetOk?: boolean
  rateLimited?: boolean
  storeDown?: boolean
  fetch: (url: URL, key: string) => Response | Promise<Response>
}

const okFetch = (url: URL): Response => {
  const p = url.pathname
  const file = p.endsWith('/balances')
    ? 'balances'
    : p.endsWith('/transfers')
      ? 'transfers'
      : p.endsWith('/trades')
        ? 'trades'
        : 'pnl'
  const body = JSON.parse(fx(file))
  if (body.meta) body.meta.next_cursor = null
  return new Response(JSON.stringify(body), { status: 200 })
}
const status =
  (code: number, body = '{}', headers: Record<string, string> = {}) =>
  () =>
    new Response(body, { status: code, headers })

const SCENARIOS: Scenario[] = [
  { name: 'success', fetch: okFetch },
  { name: '401', fetch: status(401) },
  { name: '403', fetch: status(403) },
  {
    name: 'auth code 10002 on 400',
    fetch: status(400, '{"error_code":10002}'),
  },
  { name: '404', fetch: status(404) },
  { name: '429', fetch: status(429, '{}', { 'retry-after': '1' }) },
  { name: '500', fetch: status(500, 'boom') },
  { name: '503 retried', fetch: status(503) },
  {
    name: 'network error carrying the key',
    fetch: (_u, key) => Promise.reject(new TypeError(`fetch failed ${key}`)),
  },
  { name: 'schema failure', fetch: status(200, '{"data":{}}') },
  { name: 'invalid JSON', fetch: status(200, 'not json') },
  { name: 'invalid wallet', wallet: 'not-a-wallet', fetch: okFetch },
  { name: 'budget exhausted', budgetOk: false, fetch: okFetch },
  { name: 'rate limited', rateLimited: true, fetch: okFetch },
  { name: 'store down', storeDown: true, fetch: okFetch },
]

let lines: string[] = []

beforeEach(() => {
  vi.useFakeTimers()
  lines = []
  const sink = (...a: unknown[]) => void lines.push(a.map(String).join(' '))
  vi.spyOn(console, 'log').mockImplementation(sink)
  vi.spyOn(console, 'info').mockImplementation(sink)
  vi.spyOn(console, 'warn').mockImplementation(sink)
  vi.spyOn(console, 'error').mockImplementation(sink)
})

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  budgetOk = true
})

/** Plain text of anything observable, plus URL-encoded and unwrapped forms of the key are checked by the caller. */
function dump(value: unknown): string {
  return (
    JSON.stringify(value, (_k, v) =>
      v instanceof Uint8Array ? Buffer.from(v).toString('latin1') : v,
    ) ?? ''
  )
}

function errorText(e: unknown): string {
  const err = e as Error
  return [
    String(e),
    err?.message,
    err?.stack,
    dump(e),
    dump(Object.fromEntries(Object.entries(err ?? {}))),
  ].join('\n')
}

function makeStore(
  saved: NewProof[],
  events: NewEvent[],
  down: boolean,
): VerifyStore {
  return {
    findFreshProof: async () => null,
    acquireLease: async () => true,
    releaseLease: async () => undefined,
    saveProof: async p => {
      if (down) throw new Error('db down')
      saved.push(p)
      const summary: ProofSummary = {
        id: 'proof-1',
        walletAddress: p.walletAddress,
        source: p.source,
        scorerVersion: p.scorerVersion,
        score: p.score,
        verdict: p.verdict,
        plainStatus: 'x',
        referenceTime: p.referenceTime,
        requestedAt: p.requestedAt.toISOString(),
        completedAt: p.completedAt.toISOString(),
        calls: p.calls.map(c => ({
          seq: c.seq,
          endpointTemplate: c.endpointTemplate,
          path: c.path,
          query: c.query,
          requestedAt: c.requestedAt.toISOString(),
          httpStatus: c.httpStatus,
          durationMs: c.durationMs,
          sha256: c.sha256,
          bytes: c.bytes,
        })),
        auditTrail: p.auditTrail,
        notAvailable: p.auditTrail.notAvailable,
      }
      return summary
    },
    purgeExpiredSnapshots: async () => undefined,
    recordEvent: async e => {
      events.push(e)
    },
  }
}

async function run(scenario: Scenario, key: string) {
  currentKey = key
  budgetOk = scenario.budgetOk ?? true
  const sent: { url: string; header: string | null }[] = []
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: URL, init: RequestInit) => {
      sent.push({
        url: String(url),
        header: new Headers(init.headers).get('x-cg-pro-api-key'),
      })
      return scenario.fetch(url, key)
    }),
  )
  const saved: NewProof[] = []
  const events: NewEvent[] = []
  const deps: VerifyDeps = {
    store: makeStore(saved, events, scenario.storeDown ?? false),
    consumeRateLimit: async () =>
      scenario.rateLimited
        ? { allowed: false as const, retryAfterSeconds: 5 }
        : { allowed: true as const },
    verifyFetch,
    now: () => Date.now(),
    sleep: async () => undefined,
    freshnessSeconds: () => 600,
    storeSnapshots: () => true,
    newHolderId: () => 'holder',
  }
  const args: VerifyArgs = {
    wallet: scenario.wallet ?? WALLET,
    source: 'WEB',
    requestId: 'req-p14',
    ipHash: 'ip',
  }
  const pending = verifyWallet(args, deps)
  await vi.advanceTimersByTimeAsync(15_000)
  const result = await pending
  return { result, saved, events, sent }
}

describe('Property 14: the API key never appears in any observable output', () => {
  it('is absent from responses, stored proofs, events and log lines for every outcome', async () => {
    await fc.assert(
      fc.asyncProperty(
        arbKey,
        fc.constantFrom(...SCENARIOS),
        async (key, scenario) => {
          const { result, saved, events, sent } = await run(scenario, key)

          // Sanity: the key is used on the wire, in the header only.
          for (const s of sent) {
            expect(s.header).toBe(key)
            expect(s.url).not.toContain(key)
            expect(s.url).not.toContain(encodeURIComponent(key))
          }

          const stored = saved.map(p => ({
            ...p,
            calls: p.calls.map(c => ({
              ...c,
              bodySnapshot: null,
              snapshotText: c.bodySnapshot
                ? Buffer.from(gunzipSync(c.bodySnapshot)).toString('utf8')
                : null,
              snapshotRaw: c.bodySnapshot
                ? Buffer.from(c.bodySnapshot).toString('latin1')
                : null,
            })),
          }))
          const surfaces = [
            dump(result),
            dump(stored),
            dump(events),
            lines.join('\n'),
          ]
          for (const text of surfaces) {
            expect(text).not.toContain(key)
            expect(text).not.toContain(encodeURIComponent(key))
            expect(text).not.toContain(Buffer.from(key).toString('base64'))
          }
          if (scenario.name === 'success') expect(result.status).toBe('ok')
        },
      ),
      { numRuns: 100 },
    )
  })

  it('is absent from thrown CgError messages, stacks and fields for every failure kind', async () => {
    const failing = SCENARIOS.filter(
      s =>
        ![
          'success',
          'invalid wallet',
          'rate limited',
          'store down',
          'schema failure',
        ].includes(s.name),
    )
    await fc.assert(
      fc.asyncProperty(
        arbKey,
        fc.constantFrom(...failing),
        async (key, scenario) => {
          currentKey = key
          budgetOk = scenario.budgetOk ?? true
          vi.stubGlobal(
            'fetch',
            vi.fn(async (url: URL) => scenario.fetch(url, key)),
          )
          const settled = cgGet('/t/{addr}', `/t/${WALLET}`, {
            networks: 'solana',
          }).then(
            () => undefined,
            (e: unknown) => e,
          )
          await vi.advanceTimersByTimeAsync(15_000)
          const thrown = await settled
          expect(thrown).toBeInstanceOf(CgError)
          expect(errorText(thrown)).not.toContain(key)
          expect(lines.join('\n')).not.toContain(key)
        },
      ),
      { numRuns: 100 },
    )
  })
})
