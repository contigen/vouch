// Feature: vouch, Property 12: A response that fails schema validation is never silently defaulted
// **Validates: Requirements 2.9**
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import fc from 'fast-check'
import { arbSolanaAddress } from '../arbitraries'

vi.mock('server-only', () => ({}))
vi.mock('@/lib/env', () => ({
  env: () => ({ COINGECKO_API_KEY: 'test-key-p12', COINGECKO_MAX_PAGES: 3 }),
}))
vi.mock('@/lib/budget', () => ({
  reserve: async () => ({ ok: true, used: 1, limit: 300 }),
}))
vi.mock('@/lib/prisma', () => ({
  prisma: { $queryRaw: async () => [{ count: 0 }] },
}))

import {
  CgError,
  getBalances,
  getPnl,
  getTrades,
  getTransfers,
} from '@/lib/coingecko'

type Json = Record<string, unknown>
type Path = (string | number)[]

const validBalances = (addr: string): Json => ({
  data: {
    attributes: {
      wallet_address: addr,
      total_holdings: 1,
      balances: [
        {
          network: 'solana',
          address: 'So11111111111111111111111111111111111111112',
          token_type: 'spl',
          decimals: 9,
          balance_raw: '1000000000',
          balance: '1',
        },
      ],
    },
  },
})

const validTransfers = (addr: string): Json => ({
  data: [
    {
      attributes: {
        tx_hash: 'sig1',
        direction: 'in',
        token_address: 'So11111111111111111111111111111111111111112',
        amount_raw: '5',
        block_timestamp: '2025-01-01T00:00:00Z',
        from_address: 'someone',
        to_address: addr,
      },
    },
  ],
  meta: { next_cursor: null },
})

const validTrades = (): Json => ({
  data: [
    {
      attributes: {
        pool_address: 'pool1',
        block_timestamp: '2025-01-01T00:00:00Z',
        tx_hash: 'sig2',
        kind: 'buy',
        from_token_address: 'a',
        to_token_address: 'b',
        is_anomalous: false,
      },
    },
  ],
  meta: { next_cursor: null },
})

const validPnl = (addr: string): Json => ({
  data: {
    attributes: {
      wallet_address: addr,
      total_tokens: 1,
      token_stats: [{ address: 'tok1' }],
    },
  },
})

interface Endpoint {
  name: string
  valid: (addr: string) => Json
  /** Required fields: deleting or type-mismatching any of these must be a schema error. */
  required: Path[]
  call: (addr: string) => Promise<unknown>
}

const endpoints: Endpoint[] = [
  {
    name: 'balances',
    valid: validBalances,
    required: [
      ['data'],
      ['data', 'attributes'],
      ['data', 'attributes', 'wallet_address'],
      ['data', 'attributes', 'balances'],
      ...['network', 'address', 'token_type', 'decimals', 'balance_raw'].map(
        (k): Path => ['data', 'attributes', 'balances', 0, k],
      ),
    ],
    call: a => getBalances(a),
  },
  {
    name: 'transfers',
    valid: validTransfers,
    required: [
      ['data'],
      ...[
        'tx_hash',
        'direction',
        'token_address',
        'amount_raw',
        'block_timestamp',
        'from_address',
        'to_address',
      ].map((k): Path => ['data', 0, 'attributes', k]),
    ],
    call: a => getTransfers(a, 1_750_000_000),
  },
  {
    name: 'trades',
    valid: validTrades,
    required: [
      ['data'],
      ...[
        'pool_address',
        'block_timestamp',
        'tx_hash',
        'kind',
        'from_token_address',
        'to_token_address',
        'is_anomalous',
      ].map((k): Path => ['data', 0, 'attributes', k]),
    ],
    call: a => getTrades(a, 1_750_000_000),
  },
  {
    name: 'pnl',
    valid: validPnl,
    required: [
      ['data'],
      ['data', 'attributes', 'wallet_address'],
      ['data', 'attributes', 'token_stats'],
      ['data', 'attributes', 'token_stats', 0, 'address'],
    ],
    call: a => getPnl(a),
  },
]

/** Deep-clones `body` and deletes (`replacement` undefined) or replaces the value at `path`. */
function mutate(
  body: Json,
  path: Path,
  replacement: unknown,
  remove: boolean,
): Json {
  const copy = structuredClone(body)
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let node: any = copy
  for (const key of path.slice(0, -1)) node = node[key]
  const last = path[path.length - 1]
  if (remove) delete node[last]
  else node[last] = replacement
  return copy
}

let nextBody: Json = {}

beforeEach(() => {
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => new Response(JSON.stringify(nextBody), { status: 200 })),
  )
})

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('Property 12: schema failures are typed errors, never defaults', () => {
  it('a valid body parses (control)', async () => {
    for (const ep of endpoints) {
      nextBody = ep.valid('ControlAddr1111111111111111111111111111111111')
      await expect(
        ep.call('ControlAddr1111111111111111111111111111111111'),
      ).resolves.toBeDefined()
    }
  })

  it('deleting or type-mismatching a required field yields a CgError of kind schema', async () => {
    await fc.assert(
      fc.asyncProperty(
        arbSolanaAddress,
        fc.integer({ min: 0, max: endpoints.length - 1 }),
        fc.nat(),
        fc.boolean(),
        // `[]` is excluded: it is a valid value for the array-typed fields.
        fc.constantFrom<unknown>(null, {}),
        async (addr, epIdx, fieldSeed, remove, wrong) => {
          const ep = endpoints[epIdx]
          const path = ep.required[fieldSeed % ep.required.length]
          nextBody = mutate(ep.valid(addr), path, wrong, remove)

          let result: unknown
          let error: unknown
          try {
            result = await ep.call(addr)
          } catch (e) {
            error = e
          }

          // No data is returned, so nothing was defaulted in place of the bad field.
          expect(result).toBeUndefined()
          expect(error).toBeInstanceOf(CgError)
          const err = error as CgError
          expect(err.kind).toBe('schema')
          expect(err.issues?.length ?? 0).toBeGreaterThan(0)
          // Issues name paths only. The mismatched value is never echoed.
          for (const issue of err.issues ?? [])
            expect(typeof issue.path).toBe('string')
        },
      ),
      { numRuns: 100 },
    )
  })
})
