/**
 * Shared fast-check generators. See design.md, "Arbitraries".
 *
 * Every scorer generator produces VALID input (integer non-negative
 * timestamps, non-negative amounts, finite numbers). Malformed input for
 * Property 28 is built by tests by mutating a valid value.
 */
import fc from 'fast-check'
import type {
  Holding,
  PnlTokenStat,
  ScorerInput,
  TradeEvent,
  TransferEvent,
} from '@/lib/entropy-scorer'
import { POLICY, type Verdict } from '@/lib/policy'

export type DropType = 'WAITLIST' | 'EVENT_PASS'
export type PriceClass =
  'FACE' | 'SURGE' | 'BOND' | 'FACE_PLUS_BOND' | 'FACE_REFERRED'

/** Mirrors `Offer` in the design's Offer Policy section. */
export interface ArbOffer {
  priceClass: PriceClass
  requiredLamports: bigint
  bondLamports: bigint
  priceLamports: bigint
  referralAllowed: boolean
  instructions: Array<'stake_humanity_bond' | 'claim_verified'>
}

/** Mirrors `CgCall` in the design's CoinGecko client section. */
export interface ArbCgCall {
  seq: number
  endpointTemplate: string
  path: string
  query: Record<string, string>
  requestedAt: string
  httpStatus: number
  durationMs: number
  sha256: string
  bytes: number
  body: Uint8Array
}

export const NATIVE_SOL = '11111111111111111111111111111111'
export const WRAPPED_SOL = 'So11111111111111111111111111111111111111112'

const BASE58 = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz'

function base58Encode(bytes: Uint8Array): string {
  let n = 0n
  for (const b of bytes) n = (n << 8n) | BigInt(b)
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

/** A valid 32-byte base58 Solana address (never all zero bytes). */
export const arbSolanaAddress: fc.Arbitrary<string> = fc
  .uint8Array({ minLength: 32, maxLength: 32 })
  .filter(b => b.some(x => x !== 0))
  .map(base58Encode)

const arbTxHash = fc
  .uint8Array({ minLength: 32, maxLength: 32 })
  .map(base58Encode)

const arbHex64 = fc
  .uint8Array({ minLength: 32, maxLength: 32 })
  .map(b => Array.from(b, x => x.toString(16).padStart(2, '0')).join(''))

/** Non-negative finite double. */
const arbNonNeg = (max: number) =>
  fc.double({ min: 0, max, noNaN: true, noDefaultInfinity: true })

const REFERENCE_MIN = 1_600_000_000
const REFERENCE_MAX = 1_900_000_000

// ---------------------------------------------------------------------------
// Leaf generators
// ---------------------------------------------------------------------------

export interface HoldingOptions {
  /** Bias toward holdings that pass the Liquid_Token test. */
  liquid?: boolean
}

export function arbHolding(opts: HoldingOptions = {}): fc.Arbitrary<Holding> {
  const valueUsd = opts.liquid
    ? arbNonNeg(1e7).map(v => v + POLICY.LIQUID_VALUE_USD)
    : fc.oneof(
        { weight: 1, arbitrary: fc.constant(null) },
        { weight: 3, arbitrary: arbNonNeg(1e6) },
        { weight: 1, arbitrary: fc.constantFrom(0, 0.99, 1, 1.01) },
      )
  const reserve = opts.liquid
    ? arbNonNeg(1e9).map(v => v + POLICY.LIQUID_RESERVE_USD)
    : fc.oneof(
        { weight: 1, arbitrary: fc.constant(null) },
        { weight: 3, arbitrary: arbNonNeg(1e8) },
        { weight: 1, arbitrary: fc.constantFrom(0, 4999.99, 5000, 5000.01) },
      )
  return fc
    .record({
      kind: fc.constantFrom('native', 'spl') as fc.Arbitrary<'native' | 'spl'>,
      address: fc.oneof(
        { weight: 6, arbitrary: arbSolanaAddress },
        { weight: 1, arbitrary: fc.constantFrom(NATIVE_SOL, WRAPPED_SOL) },
      ),
      symbol: fc.stringMatching(/^[A-Z]{2,8}$/),
      balance: arbNonNeg(1e12),
      valueUsd,
      totalReserveUsd: reserve,
    })
    .map(({ kind, address, ...rest }) => ({
      ...rest,
      // keep kind consistent with the well-known SOL addresses
      kind:
        address === NATIVE_SOL
          ? 'native'
          : address === WRAPPED_SOL
            ? 'spl'
            : kind,
      address,
    }))
}

export interface EventOptions {
  /** Inclusive Unix-second range for the timestamp. */
  minTime?: number
  maxTime?: number
}

export function arbTransferEvent(
  opts: EventOptions = {},
): fc.Arbitrary<TransferEvent> {
  return fc.record({
    txHash: arbTxHash,
    timestamp: fc.integer({
      min: opts.minTime ?? 0,
      max: opts.maxTime ?? REFERENCE_MAX,
    }),
    direction: fc.constantFrom('in', 'out') as fc.Arbitrary<'in' | 'out'>,
    tokenAddress: arbSolanaAddress,
    counterparty: arbSolanaAddress,
  })
}

export function arbTradeEvent(
  opts: EventOptions = {},
): fc.Arbitrary<TradeEvent> {
  return fc.record({
    txHash: arbTxHash,
    timestamp: fc.integer({
      min: opts.minTime ?? 0,
      max: opts.maxTime ?? REFERENCE_MAX,
    }),
    poolAddress: arbSolanaAddress,
    kind: fc.constantFrom('buy', 'sell') as fc.Arbitrary<'buy' | 'sell'>,
    fromToken: arbSolanaAddress,
    toToken: arbSolanaAddress,
    isAnomalous: fc.boolean(),
  })
}

export const arbPnlStat: fc.Arbitrary<PnlTokenStat> = fc.record({
  address: arbSolanaAddress,
  realizedUsd: fc.oneof(
    { weight: 1, arbitrary: fc.constantFrom(0, 0.005, -0.005, 0.01, -0.01) },
    {
      weight: 3,
      arbitrary: fc.double({
        min: -1e6,
        max: 1e6,
        noNaN: true,
        noDefaultInfinity: true,
      }),
    },
  ),
  unrealizedUsd: fc.oneof(
    { weight: 1, arbitrary: fc.constant(null) },
    { weight: 1, arbitrary: fc.constant(0) },
    {
      weight: 2,
      arbitrary: fc.double({
        min: -1e6,
        max: 1e6,
        noNaN: true,
        noDefaultInfinity: true,
      }),
    },
  ),
})

// ---------------------------------------------------------------------------
// Scorer input
// ---------------------------------------------------------------------------

export type ScorerShape = 'organic' | 'bot-like' | 'boundary'

const arbTruncation = fc.record({
  holdings: fc.boolean(),
  transfers: fc.boolean(),
  trades: fc.boolean(),
  pnl: fc.boolean(),
})

/**
 * Build a full input from a list of event timestamps. Each timestamp becomes
 * one transfer or one trade (chosen per slot) with a unique tx hash, so the
 * interval sequence seen by Pillar 2 is exactly the one supplied.
 */
function inputFromTimestamps(
  wallet: string,
  referenceTime: number,
  timestamps: number[],
  holdings: Holding[],
  pnl: PnlTokenStat[],
  truncation: ScorerInput['truncation'],
  counterparties: string[],
  tradeFlags: boolean[],
  anomalous: boolean[],
  txHashes: string[],
  pools: string[],
): ScorerInput {
  const transfers: TransferEvent[] = []
  const trades: TradeEvent[] = []
  timestamps.forEach((timestamp, i) => {
    const txHash = txHashes[i % txHashes.length] + `-${i}`
    const party = counterparties[i % counterparties.length] ?? pools[0]
    if (tradeFlags[i % tradeFlags.length]) {
      trades.push({
        txHash,
        timestamp,
        poolAddress: party,
        kind: i % 2 === 0 ? 'buy' : 'sell',
        fromToken: pools[0],
        toToken: pools[1 % pools.length],
        isAnomalous: anomalous[i % anomalous.length],
      })
    } else {
      transfers.push({
        txHash,
        timestamp,
        direction: i % 2 === 0 ? 'in' : 'out',
        tokenAddress: pools[0],
        counterparty: party,
      })
    }
  })
  return {
    walletAddress: wallet,
    referenceTime,
    holdings,
    transfers,
    trades,
    pnl,
    truncation,
  }
}

const arbHoldingList = (
  liquidCount: fc.Arbitrary<number>,
): fc.Arbitrary<Holding[]> =>
  fc
    .tuple(liquidCount, fc.array(arbHolding(), { maxLength: 6 }))
    .chain(([k, noise]) =>
      fc
        .array(arbHolding({ liquid: true }), { minLength: k, maxLength: k })
        .map(liquid => {
          // dedupe addresses so liquid holdings are distinct economic tokens
          const seen = new Set<string>()
          return [...liquid, ...noise].filter(h => {
            if (seen.has(h.address)) return false
            seen.add(h.address)
            return true
          })
        }),
    )

/** Organic: rich holdings, irregular cadence, many counterparties. */
const arbOrganicInput: fc.Arbitrary<ScorerInput> = fc
  .record({
    wallet: arbSolanaAddress,
    referenceTime: fc.integer({ min: REFERENCE_MIN, max: REFERENCE_MAX }),
    n: fc.integer({ min: 5, max: 60 }),
  })
  .chain(({ wallet, referenceTime, n }) =>
    fc
      .record({
        gaps: fc.array(fc.integer({ min: 1, max: 200_000 }), {
          minLength: n,
          maxLength: n,
        }),
        holdings: arbHoldingList(fc.integer({ min: 2, max: 6 })),
        pnl: fc.array(arbPnlStat, { maxLength: 8 }),
        truncation: arbTruncation,
        counterparties: fc.array(arbSolanaAddress, {
          minLength: 3,
          maxLength: 12,
        }),
        tradeFlags: fc.array(fc.boolean(), { minLength: 1, maxLength: 5 }),
        anomalous: fc.array(fc.constant(false), { minLength: 1, maxLength: 1 }),
        txHashes: fc.array(arbTxHash, { minLength: 1, maxLength: 3 }),
        pools: fc.array(arbSolanaAddress, { minLength: 2, maxLength: 4 }),
      })
      .map(r => {
        let t = referenceTime - r.gaps.reduce((a, b) => a + b, 0)
        t = Math.max(0, t)
        const stamps = r.gaps.map(g => (t += g))
        return inputFromTimestamps(
          wallet,
          referenceTime,
          stamps.map(s => Math.min(s, referenceTime)),
          r.holdings,
          r.pnl,
          r.truncation,
          r.counterparties,
          r.tradeFlags,
          r.anomalous,
          r.txHashes,
          r.pools,
        )
      }),
  )

/** Bot-like: metronome cadence, few counterparties, anomalous trades, thin holdings. */
const arbBotLikeInput: fc.Arbitrary<ScorerInput> = fc
  .record({
    wallet: arbSolanaAddress,
    referenceTime: fc.integer({ min: REFERENCE_MIN, max: REFERENCE_MAX }),
    n: fc.integer({ min: 0, max: 40 }),
    period: fc.integer({ min: 1, max: 3600 }),
  })
  .chain(({ wallet, referenceTime, n, period }) =>
    fc
      .record({
        holdings: arbHoldingList(fc.integer({ min: 0, max: 1 })),
        pnl: fc.array(arbPnlStat, { maxLength: 2 }),
        truncation: arbTruncation,
        counterparties: fc.array(arbSolanaAddress, {
          minLength: 1,
          maxLength: 2,
        }),
        tradeFlags: fc.array(fc.boolean(), { minLength: 1, maxLength: 3 }),
        anomalous: fc.array(fc.boolean(), { minLength: 1, maxLength: 4 }),
        txHashes: fc.array(arbTxHash, { minLength: 1, maxLength: 3 }),
        pools: fc.array(arbSolanaAddress, { minLength: 2, maxLength: 3 }),
      })
      .map(r => {
        const start = Math.max(0, referenceTime - n * period)
        const stamps = Array.from({ length: n }, (_, i) => start + i * period)
        return inputFromTimestamps(
          wallet,
          referenceTime,
          stamps,
          r.holdings,
          r.pnl,
          r.truncation,
          r.counterparties,
          r.tradeFlags,
          r.anomalous,
          r.txHashes,
          r.pools,
        )
      }),
  )

/**
 * Exact interval sequences whose coefficient of variation is d/b, where the
 * gaps alternate b+d, b-d. With an even number of gaps the mean is exactly b
 * and the (population) CV is exactly d/b, so the 0.15 boundary is hit with
 * integers only: CV < 0.15 iff 20*d < 3*b.
 */
function arbBoundaryGaps(): fc.Arbitrary<number[]> {
  return fc
    .record({
      b: fc.integer({ min: 200, max: 50_000 }),
      delta: fc.integer({ min: -2, max: 2 }),
      exact: fc.boolean(),
      pairs: fc.integer({ min: 1, max: 15 }),
    })
    .map(({ b, delta, exact, pairs }) => {
      const base = exact ? b - (b % 20) : b // multiple of 20 gives CV exactly 0.15 for d = 3b/20
      const centre = exact ? (3 * base) / 20 : Math.floor(0.15 * base)
      const d = Math.min(base - 1, Math.max(0, centre + (exact ? 0 : delta)))
      const gaps: number[] = []
      for (let i = 0; i < pairs; i++) gaps.push(base + d, base - d)
      return gaps
    })
}

/** Boundary: Pillar 2 stress. Gaps sit on both sides of CV 0.15; 2 or 3 counterparties common. */
export const arbScorerInputNearCvBoundary: fc.Arbitrary<ScorerInput> = fc
  .record({
    wallet: arbSolanaAddress,
    gaps: arbBoundaryGaps(),
    slack: fc.integer({ min: 0, max: 100_000 }),
    cCount: fc.constantFrom(1, 2, 3, 4),
  })
  .chain(({ wallet, gaps, slack, cCount }) =>
    fc
      .record({
        start: fc.integer({ min: 1_000_000_000, max: 1_700_000_000 }),
        holdings: arbHoldingList(fc.integer({ min: 0, max: 5 })),
        pnl: fc.array(arbPnlStat, { maxLength: 3 }),
        truncation: arbTruncation,
        counterparties: fc.array(arbSolanaAddress, {
          minLength: cCount,
          maxLength: cCount,
        }),
        pools: fc.array(arbSolanaAddress, { minLength: 2, maxLength: 3 }),
        txHashes: fc.array(arbTxHash, { minLength: 1, maxLength: 2 }),
      })
      .map(r => {
        const stamps = [r.start]
        for (const g of gaps) stamps.push(stamps[stamps.length - 1] + g)
        const referenceTime = stamps[stamps.length - 1] + slack
        // transfers only: counterparty count is then exactly cCount (cycled), unaffected by pools
        return inputFromTimestamps(
          wallet,
          referenceTime,
          stamps,
          r.holdings,
          r.pnl,
          r.truncation,
          r.counterparties,
          [false],
          [false],
          r.txHashes,
          r.pools,
        )
      }),
  )

/** Edge shapes: empty and minimal inputs. */
const arbBoundaryInput: fc.Arbitrary<ScorerInput> = fc.oneof(
  { weight: 3, arbitrary: arbScorerInputNearCvBoundary },
  {
    weight: 1,
    arbitrary: fc.record({
      walletAddress: arbSolanaAddress,
      referenceTime: fc.integer({ min: REFERENCE_MIN, max: REFERENCE_MAX }),
      holdings: fc.constant<Holding[]>([]),
      transfers: fc.constant<TransferEvent[]>([]),
      trades: fc.constant<TradeEvent[]>([]),
      pnl: fc.constant<PnlTokenStat[]>([]),
      truncation: arbTruncation,
    }),
  },
  {
    weight: 1,
    arbitrary: fc.record({
      walletAddress: arbSolanaAddress,
      referenceTime: fc.integer({ min: REFERENCE_MIN, max: REFERENCE_MAX }),
      holdings: arbHoldingList(fc.integer({ min: 0, max: 5 })),
      transfers: fc.array(arbTransferEvent({ maxTime: REFERENCE_MIN }), {
        maxLength: 1,
      }),
      trades: fc.constant<TradeEvent[]>([]),
      pnl: fc.array(arbPnlStat, { maxLength: 3 }),
      truncation: arbTruncation,
    }),
  },
)

/**
 * A valid scorer input. Without an argument the shape is drawn from a
 * weighted mix of organic, bot-like and boundary inputs.
 */
export function arbScorerInput(shape?: ScorerShape): fc.Arbitrary<ScorerInput> {
  if (shape === 'organic') return arbOrganicInput
  if (shape === 'bot-like') return arbBotLikeInput
  if (shape === 'boundary') return arbBoundaryInput
  return fc.oneof(
    { weight: 4, arbitrary: arbOrganicInput },
    { weight: 3, arbitrary: arbBotLikeInput },
    { weight: 3, arbitrary: arbBoundaryInput },
  )
}

// ---------------------------------------------------------------------------
// CoinGecko calls
// ---------------------------------------------------------------------------

const ENDPOINTS = [
  '/onchain/wallets/{address}/balances',
  '/onchain/networks/solana/wallets/{address}/transfers',
  '/onchain/networks/solana/wallets/{address}/trades',
  '/onchain/wallets/{address}/pnl',
] as const

/** A list of recorded exchanges with sequential `seq` starting at 0. */
export const arbCgCallList: fc.Arbitrary<ArbCgCall[]> = fc
  .tuple(
    arbSolanaAddress,
    fc.array(fc.nat({ max: ENDPOINTS.length - 1 }), { maxLength: 12 }),
  )
  .chain(([wallet, idx]) =>
    fc
      .array(
        fc.record({
          requestedAt: fc
            .date({
              min: new Date('2024-01-01T00:00:00Z'),
              max: new Date('2035-01-01T00:00:00Z'),
              noInvalidDate: true,
            })
            .map(d => d.toISOString()),
          httpStatus: fc.constantFrom(200, 200, 200, 400, 404, 429, 500, 503),
          durationMs: fc.integer({ min: 0, max: 8000 }),
          sha256: arbHex64,
          body: fc.uint8Array({ maxLength: 64 }),
          cursor: fc.stringMatching(/^[a-z0-9]{0,12}$/),
        }),
        { minLength: idx.length, maxLength: idx.length },
      )
      .map(rows =>
        rows.map((r, seq): ArbCgCall => {
          const endpointTemplate = ENDPOINTS[idx[seq]]
          return {
            seq,
            endpointTemplate,
            path: endpointTemplate.replace('{address}', wallet),
            query: r.cursor
              ? { per_page: '300', cursor: r.cursor }
              : { per_page: '300' },
            requestedAt: r.requestedAt,
            httpStatus: r.httpStatus,
            durationMs: r.durationMs,
            sha256: r.sha256,
            bytes: r.body.length,
            body: r.body,
          }
        }),
      ),
  )

// ---------------------------------------------------------------------------
// Verdicts, drop types, offers
// ---------------------------------------------------------------------------

export const arbVerdict: fc.Arbitrary<Verdict> = fc.constantFrom<Verdict>(
  'VERIFIED_HUMAN',
  'NEW_EXPLORER',
  'SUSPECTED_BOT',
)

export const arbDropType: fc.Arbitrary<DropType> = fc.constantFrom<DropType>(
  'WAITLIST',
  'EVENT_PASS',
)

/**
 * An offer built from the verdict x drop-type table in the design (Offer
 * Policy). This is an independent restatement used to generate plausible
 * offers; it does not import `decideOffer`.
 */
export const arbOffer: fc.Arbitrary<ArbOffer> = fc
  .record({
    verdict: arbVerdict,
    dropType: arbDropType,
    base: fc.bigInt({
      min: POLICY.MIN_EVENT_BASE_LAMPORTS,
      max: 100_000_000_000n,
    }),
    referral: fc.boolean(),
  })
  .map(({ verdict, dropType, base, referral }): ArbOffer => {
    const waitlist = dropType === 'WAITLIST'
    const face = waitlist ? 0n : base
    const stake: ArbOffer['instructions'] = [
      'stake_humanity_bond',
      'claim_verified',
    ]
    const claim: ArbOffer['instructions'] = ['claim_verified']
    if (verdict === 'VERIFIED_HUMAN') {
      return offer('FACE', face, 0n, false, claim)
    }
    if (verdict === 'NEW_EXPLORER') {
      if (referral) return offer('FACE_REFERRED', face, 0n, true, claim)
      return waitlist
        ? offer('BOND', 0n, POLICY.BOND_EXPLORER_LAMPORTS, true, stake)
        : offer(
            'FACE_PLUS_BOND',
            face,
            POLICY.BOND_EXPLORER_LAMPORTS,
            true,
            stake,
          )
    }
    return waitlist
      ? offer('BOND', 0n, POLICY.BOND_BOT_LAMPORTS, false, stake)
      : offer('SURGE', base * POLICY.SURGE_MULTIPLIER, 0n, false, claim)
  })

function offer(
  priceClass: PriceClass,
  priceLamports: bigint,
  bondLamports: bigint,
  referralAllowed: boolean,
  instructions: ArbOffer['instructions'],
): ArbOffer {
  return {
    priceClass,
    priceLamports,
    bondLamports,
    requiredLamports: priceLamports + bondLamports,
    referralAllowed,
    instructions,
  }
}
