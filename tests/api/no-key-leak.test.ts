// Task 19.5: route-wide key-leak sweep. Extends Property 14.
// Feature: vouch, Property 14: The API key never appears in any observable output
// **Validates: Requirements 29.6, 2.12**
//
// Every API route runs on its success path and on failure paths where each dependency
// (database, upstream fetch, session) throws an error whose message embeds every secret.
// Nothing in a response body, response header, log line or thrown error may contain a secret.
import { Keypair } from '@solana/web3.js'
import fc from 'fast-check'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

// fail: everything throws. db: only the database throws. upstream: only fetch throws.
type Mode = 'ok' | 'fail' | 'db' | 'upstream'
const state = vi.hoisted(() => ({ mode: 'ok' as 'ok' | 'fail' | 'db' | 'upstream', leak: '', wallet: '' }))

vi.mock('server-only', () => ({}))
vi.mock('next/server', () => {
  class NextRequest extends Request {
    nextUrl: URL
    constructor(input: string, init?: RequestInit) {
      super(input, init)
      this.nextUrl = new URL(input)
    }
  }
  return { NextRequest, connection: async () => undefined }
})
vi.mock('next-auth', () => ({ CredentialsSignin: class CredentialsSignin extends Error {} }))
// The program client reaches the RPC through web3.js, which does not use the stubbed fetch.
// In upstream mode it fails the way a transport error can: with the full URL in the message.
vi.mock('@/lib/program-client', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/program-client')>()
  const wrap =
    <A extends unknown[], R>(fn: (...a: A) => Promise<R>) =>
    async (...a: A): Promise<R> => {
      if (state.mode === 'upstream' || state.mode === 'fail') throw new Error(`rpc failed ${state.leak}`)
      return fn(...a)
    }
  return {
    ...actual,
    fetchDrop: wrap(actual.fetchDrop),
    fetchDropByAddress: wrap(actual.fetchDropByAddress),
    fetchClaimReceipt: wrap(actual.fetchClaimReceipt),
    fetchConfig: wrap(actual.fetchConfig),
  }
})
vi.mock('next/cache', () => ({ revalidateTag: () => undefined, revalidatePath: () => undefined }))
vi.mock('@/auth', () => ({
  handlers: { GET: async () => new Response('ok'), POST: async () => new Response('ok') },
  auth: async () => {
    if (state.mode === 'fail') throw new Error(`auth failed ${state.leak}`)
    return { user: { id: 'user1', walletAddress: state.wallet } }
  },
}))
vi.mock('@/lib/prisma', () => {
  const op = (name: string) => async () => {
    if (state.mode === 'fail' || state.mode === 'db') throw Object.assign(new Error(`db down ${state.leak}`), { code: 'P1001' })
    if (name === 'findMany') return []
    // With a healthy database and failing upstreams, routes reach their RPC and CoinGecko calls.
    if (name === 'findUnique' && state.mode === 'upstream') {
      return {
        id: 'd1',
        slug: 'demo',
        status: 'PENDING',
        creatorWallet: state.wallet,
        pendingExpiresAt: new Date(Date.now() + 3_600_000),
      }
    }
    if (name.startsWith('find')) return null
    if (name === 'create' || name === 'upsert') return { id: 'x', count: 1n }
    return { count: 0 }
  }
  const model = () => new Proxy({}, { get: (_t, name: string) => op(name) })
  const prisma: Record<string, unknown> = new Proxy(
    {},
    {
      get: (_t, name: string) => {
        if (name === '$queryRaw' || name === '$executeRaw') {
          return async () => {
            if (state.mode === 'fail' || state.mode === 'db') throw new Error(`db down ${state.leak}`)
            return [{ count: 1 }]
          }
        }
        if (name === '$transaction') {
          return async (arg: unknown) => {
            // Settle the queued operations so their rejections are not left unhandled.
            if (Array.isArray(arg)) await Promise.allSettled(arg)
            if (state.mode === 'fail' || state.mode === 'db') throw new Error(`db down ${state.leak}`)
            return Array.isArray(arg) ? arg.map(() => ({ count: 0 })) : []
          }
        }
        return model()
      },
    },
  )
  return { prisma }
})

const SECRET_NAMES = [
  'COINGECKO_API_KEY',
  'ALCHEMY_API_KEY',
  'ATTESTER_SECRET_KEY',
  'GATED_SECRET_KEY',
  'AUTH_SECRET',
  'HEALTH_TOKEN',
  'CRON_SECRET',
  'DATABASE_URL',
] as const

type Secrets = Record<(typeof SECRET_NAMES)[number], string>

const fixedSecrets = (): Secrets => ({
  COINGECKO_API_KEY: 'CG-sentinelCoinGeckoKey0001',
  ALCHEMY_API_KEY: 'sentinelAlchemyKey0002',
  ATTESTER_SECRET_KEY: 'sentinelAttesterSecret0003',
  GATED_SECRET_KEY: 'sentinelGatedSecret0004',
  AUTH_SECRET: 'sentinelAuthSecret0005',
  HEALTH_TOKEN: 'sentinelHealthToken0006',
  CRON_SECRET: 'sentinelCronSecret0007',
  DATABASE_URL: 'postgres://user:sentinelDbPassword0008@db.example.test:5432/vouch',
})

const BASE = 'http://localhost:3000'

type Call = { name: string; run: (mods: Mods, secrets: Secrets) => Promise<Response> }
type Mods = Awaited<ReturnType<typeof loadRoutes>>

async function loadRoutes() {
  return {
    nonce: await import('@/app/api/siws/nonce/route'),
    verify: await import('@/app/api/verify/route'),
    images: await import('@/app/api/images/[sha256]/route'),
    health: await import('@/app/api/health/route'),
    simulate: await import('@/app/api/simulate/route'),
    drops: await import('@/app/api/drops/route'),
    dropConfirm: await import('@/app/api/drops/[id]/confirm/route'),
    dropId: await import('@/app/api/drops/[id]/route'),
    dropSecret: await import('@/app/api/drops/[id]/secret/route'),
    proofs: await import('@/app/api/proofs/[id]/route'),
    meData: await import('@/app/api/me/data/route'),
    actions: await import('@/app/api/actions/drop/[slug]/route'),
    rpc: await import('@/app/api/rpc/route'),
    claimPrepare: await import('@/app/api/claim/prepare/route'),
    claimConfirm: await import('@/app/api/claim/confirm/route'),
    cron: await import('@/app/api/cron/purge/route'),
  }
}

async function nextReq(method: string, path: string, body?: string, headers: Record<string, string> = {}) {
  const { NextRequest } = await import('next/server')
  return new NextRequest(`${BASE}${path}`, {
    method,
    body,
    headers: { 'content-type': 'application/json', 'x-forwarded-for': '203.0.113.9', host: 'localhost:3000', ...headers },
  })
}

const idCtx = (id: string) => ({ params: Promise.resolve({ id }) })
const slugCtx = (slug: string) => ({ params: Promise.resolve({ slug }) })

function calls(): Call[] {
  const w = state.wallet
  const json = (o: unknown) => JSON.stringify(o)
  const out: Call[] = []
  const add = (name: string, run: Call['run']) => out.push({ name, run })

  add('siws/nonce valid', async (m) => m.nonce.POST(await nextReq('POST', '/api/siws/nonce', json({ address: w }))))
  add('siws/nonce bad json', async (m) => m.nonce.POST(await nextReq('POST', '/api/siws/nonce', '{')))
  add('verify valid', async (m) => m.verify.POST(await nextReq('POST', '/api/verify', json({ wallet: w }))))
  add('verify bad wallet', async (m) => m.verify.POST(await nextReq('POST', '/api/verify', json({ wallet: 'nope' }))))
  add('verify bad json', async (m) => m.verify.POST(await nextReq('POST', '/api/verify', '{')))
  add('simulate wallets', async (m) => m.simulate.POST(await nextReq('POST', '/api/simulate', json({ wallets: [w] }))))
  add('simulate generated', async (m) => m.simulate.POST(await nextReq('POST', '/api/simulate', '')))
  add('images valid hash', async (m) =>
    m.images.GET(new Request(`${BASE}/api/images/x`), { params: Promise.resolve({ sha256: 'a'.repeat(64) }) }),
  )
  add('images bad hash', async (m) =>
    m.images.GET(new Request(`${BASE}/api/images/x`), { params: Promise.resolve({ sha256: 'zz' }) }),
  )
  add('health authorized', async (m, s) =>
    m.health.GET(new Request(`${BASE}/api/health`, { headers: { authorization: `Bearer ${s.HEALTH_TOKEN}` } })),
  )
  add('health unauthorized', async (m) =>
    m.health.GET(new Request(`${BASE}/api/health`, { headers: { authorization: 'Bearer wrong' } })),
  )
  add('cron authorized', async (m, s) =>
    m.cron.GET(new Request(`${BASE}/api/cron/purge`, { headers: { authorization: `Bearer ${s.CRON_SECRET}` } })),
  )
  add('cron unauthorized', async (m) => m.cron.GET(new Request(`${BASE}/api/cron/purge`)))
  add('rpc valid', async (m) =>
    m.rpc.POST(await nextReq('POST', '/api/rpc', json({ jsonrpc: '2.0', id: 1, method: 'getLatestBlockhash', params: [] }))),
  )
  add('rpc bad json', async (m) => m.rpc.POST(await nextReq('POST', '/api/rpc', '{')))
  add('rpc cross origin', async (m) =>
    m.rpc.POST(await nextReq('POST', '/api/rpc', '{}', { origin: 'https://evil.example' })),
  )
  const pid = 'cabcdefghij0123456789'
  add('proofs/[id] found-or-missing', async (m) => m.proofs.GET(await nextReq('GET', `/api/proofs/${pid}`), idCtx(pid)))
  add('proofs/[id] bad id', async (m) => m.proofs.GET(await nextReq('GET', '/api/proofs/X'), idCtx('X')))
  add('me/data delete', async (m) => m.meData.DELETE(await nextReq('DELETE', '/api/me/data')))
  add('me/data cross origin', async (m) =>
    m.meData.DELETE(await nextReq('DELETE', '/api/me/data', undefined, { origin: 'https://evil.example' })),
  )
  add('drops create', async (m) =>
    m.drops.POST(
      await nextReq('POST', '/api/drops', json({ title: 't', name: 't', secret: 'hello', maxSupply: 1, basePriceLamports: '0' })),
    ),
  )
  add('drops create bad json', async (m) => m.drops.POST(await nextReq('POST', '/api/drops', '{')))
  add('drops/[id]/confirm', async (m) =>
    m.dropConfirm.POST(await nextReq('POST', '/api/drops/d1/confirm', json({ signature: '1'.repeat(88) })), idCtx('d1')),
  )
  add('drops/[id] delete', async (m) => m.dropId.DELETE(await nextReq('DELETE', '/api/drops/d1'), idCtx('d1')))
  add('drops/[id]/secret', async (m) => m.dropSecret.GET(await nextReq('GET', `/api/drops/d1/secret?wallet=${w}`), idCtx('d1')))
  add('actions GET', async (m) => m.actions.GET(await nextReq('GET', '/api/actions/drop/demo'), slugCtx('demo')))
  add('actions POST', async (m) =>
    m.actions.POST(await nextReq('POST', '/api/actions/drop/demo', json({ account: w })), slugCtx('demo')),
  )
  add('actions OPTIONS', async (m) => m.actions.OPTIONS())
  add('claim/prepare', async (m) =>
    m.claimPrepare.POST(await nextReq('POST', '/api/claim/prepare', json({ dropSlug: 'demo', wallet: w }))),
  )
  add('claim/prepare bad json', async (m) => m.claimPrepare.POST(await nextReq('POST', '/api/claim/prepare', '{')))
  add('claim/confirm', async (m) =>
    m.claimConfirm.POST(await nextReq('POST', '/api/claim/confirm', json({ signature: '1'.repeat(88), dropSlug: 'demo' }))),
  )
  add('claim/confirm bad json', async (m) => m.claimConfirm.POST(await nextReq('POST', '/api/claim/confirm', '{')))
  return out
}

function headerText(h: Headers): string {
  return [...h.entries()].map(([k, v]) => `${k}: ${v}`).join('\n')
}

/** Runs every route in `mode` and returns every observable string. */
async function sweep(secrets: Secrets, mode: Mode): Promise<{ name: string; text: string }[]> {
  state.mode = mode
  state.leak = Object.values(secrets).join(' | ')
  state.wallet = Keypair.generate().publicKey.toBase58()
  for (const n of SECRET_NAMES) process.env[n] = secrets[n]
  process.env.NEXT_PUBLIC_SOLANA_RPC_URL = 'https://api.devnet.solana.com'
  process.env.NEXT_PUBLIC_VOUCH_PROGRAM_ID = Keypair.generate().publicKey.toBase58()
  const { resetEnvCache } = await import('@/lib/env')
  resetEnvCache()
  const { resetConnectionCache } = await import('@/lib/solana-server')
  resetConnectionCache()

  const logs: string[] = []
  const capture = (...a: unknown[]) => void logs.push(a.map((x) => (typeof x === 'string' ? x : safe(x))).join(' '))
  vi.spyOn(console, 'log').mockImplementation(capture)
  vi.spyOn(console, 'info').mockImplementation(capture)
  vi.spyOn(console, 'warn').mockImplementation(capture)
  vi.spyOn(console, 'error').mockImplementation(capture)
  // Every upstream call (CoinGecko, RPC) either succeeds with an empty body or fails with an
  // error that names the full URL and key, as undici and node-fetch errors can.
  vi.stubGlobal('fetch', async (input: unknown) => {
    const url = typeof input === 'string' ? input : String((input as { url?: string }).url ?? input)
    if (mode === 'fail' || mode === 'upstream') throw new Error(`fetch failed for ${url} ${state.leak}`)
    return new Response(JSON.stringify({ jsonrpc: '2.0', id: 1, result: { value: null } }), {
      status: 200,
      headers: { 'content-type': 'application/json' },
    })
  })

  const mods = await loadRoutes()
  const seen: { name: string; text: string }[] = []
  for (const call of calls()) {
    logs.length = 0
    let text: string
    try {
      const res = await call.run(mods, secrets)
      text = `${res.status}\n${headerText(res.headers)}\n${await res.text()}`
    } catch (err) {
      // A handler that throws would surface its message and stack to the runtime.
      text = `THROWN ${err instanceof Error ? `${err.message}\n${err.stack ?? ''}` : String(err)}`
    }
    seen.push({ name: `${mode}: ${call.name}`, text: `${text}\nLOGS\n${logs.join('\n')}` })
  }
  return seen
}

function safe(x: unknown): string {
  try {
    return x instanceof Error ? `${x.message}\n${x.stack ?? ''}` : JSON.stringify(x)
  } catch {
    return String(x)
  }
}

/** Parts of a secret that identify it: the whole value and its password or key portion. */
function needles(secrets: Secrets): string[] {
  return [...Object.values(secrets), 'sentinelDbPassword0008']
}

function assertNoLeak(seen: { name: string; text: string }[], secrets: Secrets) {
  for (const { name, text } of seen) {
    for (const needle of needles(secrets)) {
      expect(text.includes(needle), `${name} leaked ${needle}`).toBe(false)
      expect(text.includes(encodeURIComponent(needle)), `${name} leaked encoded ${needle}`).toBe(false)
    }
  }
}

describe('route-wide key-leak sweep (Property 14)', () => {
  beforeEach(() => vi.resetModules())
  afterEach(() => {
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
  })

  for (const mode of ['ok', 'fail', 'db', 'upstream'] as const) {
    it(`no secret in any response, header or log line (${mode} paths)`, async () => {
      const secrets = fixedSecrets()
      const seen = await sweep(secrets, mode)
      if (process.env.SWEEP_DEBUG) for (const x of seen) process.stdout.write(`${x.name} ${x.text.split('\n')[0]} ${(x.text.split('LOGS\n')[1] ?? '').slice(0, 900).replace(/\n/g, ' ')}\n`)
      expect(seen.length).toBeGreaterThan(25)
      assertNoLeak(seen, secrets)
    })
  }

  it('holds for arbitrary secret values', async () => {
    const arbSecret = fc.stringMatching(/^[A-Za-z0-9_-]{16,32}$/)
    await fc.assert(
      fc.asyncProperty(fc.array(arbSecret, { minLength: 8, maxLength: 8 }), fc.constantFrom<Mode>('ok', 'fail', 'db', 'upstream'), async (vals, mode) => {
        vi.resetModules()
        const secrets = Object.fromEntries(SECRET_NAMES.map((n, i) => [n, `${n.slice(0, 3)}-${vals[i]}`])) as Secrets
        secrets.DATABASE_URL = `postgres://u:${vals[7]}@db.test:5432/x`
        const seen = await sweep(secrets, mode)
        assertNoLeak(seen, secrets)
        vi.restoreAllMocks()
        vi.unstubAllGlobals()
      }),
      { numRuns: 3 },
    )
  })
})
