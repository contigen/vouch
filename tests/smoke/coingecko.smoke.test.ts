/**
 * Live CoinGecko smoke test (Task 7.9). Run with `VITEST_SMOKE=1 bunx vitest run`.
 * Excluded from `bun run check`. Confirms:
 *  - A-1: ISO `YYYY-MM-DDTHH:MM` `from`/`to` are accepted by transfers and trades.
 *  - A-3: what the wallet endpoints return for a never-seen wallet (empty or 404).
 * Findings are written to .tmp/coingecko-smoke.json. The API key is never logged.
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import nacl from 'tweetnacl'
import { describe, expect, it, vi } from 'vitest'

// Read COINGECKO_API_KEY from the environment or .env without printing it.
function loadKey(): string | undefined {
  if (process.env.COINGECKO_API_KEY) return process.env.COINGECKO_API_KEY
  try {
    const text = readFileSync(path.resolve(__dirname, '../../.env'), 'utf8')
    const m = /^COINGECKO_API_KEY=(.*)$/m.exec(text)
    return m?.[1]?.trim().replace(/^["']|["']$/g, '') || undefined
  } catch {
    return undefined
  }
}

const KEY = loadKey()

vi.mock('server-only', () => ({}))
vi.mock('@/lib/env', () => ({
  env: () => ({ COINGECKO_API_KEY: loadKey() ?? '', COINGECKO_MAX_PAGES: 1 }),
}))
// The request budget is database-backed; the smoke test makes only a handful of calls.
vi.mock('@/lib/budget', () => ({ reserve: async () => ({ ok: true }) }))
vi.mock('@/lib/log', () => ({
  log: {
    alert: () => undefined,
    info: () => undefined,
    warn: () => undefined,
    error: () => undefined,
  },
}))

// Binance hot wallet on Solana: continuously active. Override with SMOKE_ACTIVE_WALLET.
const ACTIVE_WALLET =
  process.env.SMOKE_ACTIVE_WALLET ??
  '5tzFkiKscXHK5ZXCGbXZxdw7gTjjD1mBwuoFbhUvuAi9'

const BASE58 = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz'
function toBase58(bytes: Uint8Array): string {
  let n = 0n
  for (const b of bytes) n = n * 256n + BigInt(b)
  let out = ''
  while (n > 0n) {
    out = BASE58[Number(n % 58n)] + out
    n /= 58n
  }
  for (const b of bytes) {
    if (b !== 0) break
    out = '1' + out
  }
  return out
}

const results: Record<string, unknown> = {}
function record(key: string, value: unknown) {
  results[key] = value
  mkdirSync(path.resolve(__dirname, '../../.tmp'), { recursive: true })
  writeFileSync(
    path.resolve(__dirname, '../../.tmp/coingecko-smoke.json'),
    JSON.stringify(results, null, 2),
  )
}

if (!KEY) console.warn('COINGECKO_API_KEY not set, skipping smoke test')

describe.skipIf(!KEY)('CoinGecko live smoke', () => {
  it('active wallet: all four endpoints parse and the score is not SUSPECTED_BOT (A-1)', async () => {
    const { verifyFetch } = await import('@/lib/coingecko')
    const { deriveScorerInput } = await import('@/lib/derive-inputs')
    const { scoreWallet } = await import('@/lib/entropy-scorer')

    const now = Math.floor(Date.now() / 1000)
    const fetched = await verifyFetch(ACTIVE_WALLET, now)

    // Every call succeeded with ISO from/to (A-1) and the body hash is recorded.
    expect(fetched.calls.length).toBeGreaterThanOrEqual(4)
    for (const c of fetched.calls) {
      expect(c.httpStatus).toBe(200)
      expect(c.sha256).toMatch(/^[0-9a-f]{64}$/)
    }
    const history = fetched.calls.filter(c => c.query.from !== undefined)
    expect(history.length).toBeGreaterThanOrEqual(2)

    const { input } = deriveScorerInput({
      walletAddress: ACTIVE_WALLET,
      referenceTime: now,
      balances: fetched.balances,
      transfers: fetched.transfers,
      trades: fetched.trades,
      pnl: fetched.pnl,
      truncation: fetched.truncation,
    })
    const scored = scoreWallet(input)
    expect(scored.ok).toBe(true)
    if (!scored.ok) return
    record('A-1', {
      outcome: 'ISO from/to accepted (HTTP 200 on transfers and trades)',
      from: history[0]?.query.from,
      to: history[0]?.query.to,
    })
    record('activeWallet', {
      balances: fetched.balances.length,
      transfers: fetched.transfers.length,
      trades: fetched.trades.length,
      pnl: fetched.pnl.length,
      score: scored.value.score,
      verdict: scored.value.verdict,
    })
    expect(scored.value.verdict).not.toBe('SUSPECTED_BOT')
  }, 60_000)

  it('fresh wallet: records whether never-seen wallets return empty data or 404 (A-3)', async () => {
    const { getBalances, getTransfers, getTrades, getPnl, CgError } =
      await import('@/lib/coingecko')
    const fresh = toBase58(nacl.sign.keyPair().publicKey)
    const now = Math.floor(Date.now() / 1000)
    // Each endpoint separately so the record shows exactly which one differs.
    const endpoints = {
      balances: () => getBalances(fresh),
      transfers: () => getTransfers(fresh, now),
      trades: () => getTrades(fresh, now),
      pnl: () => getPnl(fresh),
    }
    const outcomes: Record<string, unknown> = {}
    for (const [name, run] of Object.entries(endpoints)) {
      try {
        const r = await run()
        outcomes[name] = {
          outcome: 'empty',
          rows: r.data.length,
          status: r.calls[0]?.httpStatus,
        }
      } catch (e) {
        if (!(e instanceof CgError)) throw e
        outcomes[name] = {
          outcome: 'error',
          kind: e.kind,
          status: e.status,
          issues: (e as { issues?: unknown }).issues,
        }
      }
    }
    record('A-3', outcomes)
    // Never-seen wallets must not produce an auth, rate-limit or server failure.
    for (const o of Object.values(outcomes) as {
      outcome: string
      kind?: string
      rows?: number
    }[]) {
      if (o.outcome === 'error')
        expect(['not_found', 'schema']).toContain(o.kind)
      else expect(o.rows).toBe(0)
    }
  }, 60_000)
})
