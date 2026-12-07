/**
 * Entropy scorer: pure core. No clock, no randomness, no I/O.
 * Tasks 6.1, 6.3, 6.4: types, validation, the three pillars, clamping,
 * verdict and the audit trail.
 */
import { canonicalJson } from './canonical-json'
import { POLICY, verdictFor, type Verdict } from './policy'

export type { Verdict }

export const NATIVE_SOL_ADDRESS = '11111111111111111111111111111111'
export const WRAPPED_SOL_ADDRESS = 'So11111111111111111111111111111111111111112'

export interface Holding {
  address: string
  kind: 'native' | 'spl'
  symbol: string
  balance: number
  valueUsd: number | null
  totalReserveUsd: number | null
}
export interface TransferEvent {
  txHash: string
  timestamp: number // Unix seconds, integer
  direction: 'in' | 'out'
  tokenAddress: string
  counterparty: string
}
export interface TradeEvent {
  txHash: string
  timestamp: number
  poolAddress: string
  kind: 'buy' | 'sell'
  fromToken: string
  toToken: string
  isAnomalous: boolean
}
export interface PnlTokenStat {
  address: string
  realizedUsd: number
  unrealizedUsd: number | null
}
export interface ScorerInput {
  walletAddress: string
  referenceTime: number // Unix seconds; the proof's `to`
  holdings: Holding[]
  transfers: TransferEvent[]
  trades: TradeEvent[]
  pnl: PnlTokenStat[]
  truncation: {
    holdings: boolean
    transfers: boolean
    trades: boolean
    pnl: boolean
  }
}

export interface AuditThreshold {
  name: string
  value: number
  met: boolean
}
export interface AuditPillar {
  raw: number
  applied: number
  range: [number, number]
  rule?: string
  components?: Record<string, number>
}
export interface AuditTrail {
  scorerVersion: string
  referenceTime: number
  windowSeconds: number
  inputs: {
    holdings: {
      count: number
      liquid: string[]
      unvalued: string[]
      solMerged: boolean
    }
    events: {
      transfers: number
      trades: number
      uniqueTransactions: number
      counterparties: number
    }
    intervals: {
      count: number
      sum: number | string
      sumSquares: number | string
      cv: number | null
    }
    pnl: { nonZeroTokens: number; distinctPools: number }
    anomalousTrades: number
    earliestHeldTokenAgeSeconds: number | null
  }
  thresholds: AuditThreshold[]
  pillars: { p1: AuditPillar; p2: AuditPillar; p3: AuditPillar }
  truncation: ScorerInput['truncation']
  limits: string[]
  total: number
  clamped: boolean
  score: number
  verdict: Verdict
}
export interface ScorerOutput {
  score: number
  verdict: Verdict
  audit: AuditTrail
}
export type ScorerError = {
  code: 'MALFORMED_TIMESTAMP' | 'NEGATIVE_AMOUNT' | 'NON_FINITE'
  field: string
}
export type ScorerResult =
  { ok: true; value: ScorerOutput } | { ok: false; error: ScorerError }

// ---------------------------------------------------------------------------
// Input validation (R3.19)
// ---------------------------------------------------------------------------

function checkTimestamp(v: unknown, field: string): ScorerError | null {
  if (typeof v !== 'number') return { code: 'MALFORMED_TIMESTAMP', field }
  if (!Number.isFinite(v)) return { code: 'NON_FINITE', field }
  if (!Number.isSafeInteger(v) || v < 0) {
    return { code: 'MALFORMED_TIMESTAMP', field }
  }
  return null
}

/** Amounts that must be finite and non-negative. */
function checkAmount(v: unknown, field: string): ScorerError | null {
  if (typeof v !== 'number' || !Number.isFinite(v)) {
    return { code: 'NON_FINITE', field }
  }
  if (v < 0) return { code: 'NEGATIVE_AMOUNT', field }
  return null
}

/** Amounts that must be finite but may be negative (losses). */
function checkFinite(v: unknown, field: string): ScorerError | null {
  if (typeof v !== 'number' || !Number.isFinite(v)) {
    return { code: 'NON_FINITE', field }
  }
  return null
}

/**
 * Returns the first offending field path, or null when the input is valid.
 * Fields are checked in input order: referenceTime, holdings, transfers,
 * trades, pnl.
 */
export function validateScorerInput(input: ScorerInput): ScorerError | null {
  let err = checkTimestamp(input.referenceTime, 'referenceTime')
  if (err) return err

  for (let i = 0; i < input.holdings.length; i++) {
    const h = input.holdings[i]
    const p = `holdings[${i}]`
    err = checkAmount(h.balance, `${p}.balance`)
    if (err) return err
    if (h.valueUsd !== null) {
      err = checkAmount(h.valueUsd, `${p}.valueUsd`)
      if (err) return err
    }
    if (h.totalReserveUsd !== null) {
      err = checkAmount(h.totalReserveUsd, `${p}.totalReserveUsd`)
      if (err) return err
    }
  }
  for (let i = 0; i < input.transfers.length; i++) {
    err = checkTimestamp(
      input.transfers[i].timestamp,
      `transfers[${i}].timestamp`,
    )
    if (err) return err
  }
  for (let i = 0; i < input.trades.length; i++) {
    err = checkTimestamp(input.trades[i].timestamp, `trades[${i}].timestamp`)
    if (err) return err
  }
  for (let i = 0; i < input.pnl.length; i++) {
    const s = input.pnl[i]
    err = checkFinite(s.realizedUsd, `pnl[${i}].realizedUsd`)
    if (err) return err
    if (s.unrealizedUsd !== null) {
      err = checkFinite(s.unrealizedUsd, `pnl[${i}].unrealizedUsd`)
      if (err) return err
    }
  }
  return null
}

// ---------------------------------------------------------------------------
// Pillar 1: Verified Liquid Holdings (0 to 35)
// ---------------------------------------------------------------------------

export interface MergedHolding {
  /** For the merged SOL holding this is the wrapped SOL mint address. */
  address: string
  valueUsd: number | null
  totalReserveUsd: number | null
}

export interface Pillar1Result {
  /** Distinct Liquid_Token addresses, in first-seen order. */
  liquid: string[]
  /** Addresses with a null value or reserve that are not liquid. */
  unvalued: string[]
  solMerged: boolean
  count: number
  points: number
  rule: 'NO_TOKENS' | '1_TOKEN' | '2_OR_3_TOKENS' | '4_OR_MORE_TOKENS'
}

function mergeValue(a: number | null, b: number | null): number | null {
  if (a === null && b === null) return null
  return (a ?? 0) + (b ?? 0)
}

function mergeReserve(a: number | null, b: number | null): number | null {
  if (a === null) return b
  if (b === null) return a
  return Math.max(a, b)
}

/**
 * Merges native SOL and wrapped SOL into one economic holding (summed value,
 * larger reserve) so they count at most once. Rows sharing any other address
 * are merged the same way. Order follows first appearance.
 */
export function mergeHoldings(holdings: readonly Holding[]): {
  merged: MergedHolding[]
  solMerged: boolean
} {
  const byAddress = new Map<string, MergedHolding>()
  let sawNative = false
  let sawWrapped = false
  for (const h of holdings) {
    let address = h.address
    if (address === NATIVE_SOL_ADDRESS) {
      sawNative = true
      address = WRAPPED_SOL_ADDRESS
    } else if (address === WRAPPED_SOL_ADDRESS) {
      sawWrapped = true
    }
    const prev = byAddress.get(address)
    if (!prev) {
      byAddress.set(address, {
        address,
        valueUsd: h.valueUsd,
        totalReserveUsd: h.totalReserveUsd,
      })
    } else {
      prev.valueUsd = mergeValue(prev.valueUsd, h.valueUsd)
      prev.totalReserveUsd = mergeReserve(
        prev.totalReserveUsd,
        h.totalReserveUsd,
      )
    }
  }
  return {
    merged: [...byAddress.values()],
    solMerged: sawNative && sawWrapped,
  }
}

export function isLiquidToken(h: MergedHolding): boolean {
  return (
    h.valueUsd !== null &&
    h.totalReserveUsd !== null &&
    h.valueUsd >= POLICY.LIQUID_VALUE_USD &&
    h.totalReserveUsd >= POLICY.LIQUID_RESERVE_USD
  )
}

export function pillar1Points(n: number): number {
  if (n <= 0) return 0
  if (n === 1) return 15
  if (n <= 3) return 25
  return 35
}

export function computePillar1(holdings: readonly Holding[]): Pillar1Result {
  const { merged, solMerged } = mergeHoldings(holdings)
  const liquid: string[] = []
  const unvalued: string[] = []
  for (const h of merged) {
    if (isLiquidToken(h)) liquid.push(h.address)
    else if (h.valueUsd === null || h.totalReserveUsd === null) {
      unvalued.push(h.address)
    }
  }
  const count = liquid.length
  const rule =
    count === 0
      ? 'NO_TOKENS'
      : count === 1
        ? '1_TOKEN'
        : count <= 3
          ? '2_OR_3_TOKENS'
          : '4_OR_MORE_TOKENS'
  return {
    liquid,
    unvalued,
    solMerged,
    count,
    points: pillar1Points(count),
    rule,
  }
}

// ---------------------------------------------------------------------------
// Pillar 2: Temporal Entropy and Cadence (0 to 35)
// ---------------------------------------------------------------------------
export interface Pillar2Result {
  /** Number of distinct transactions (events). */
  events: number
  /** Distinct non-empty counterparties and pool addresses. */
  counterparties: number
  /** Number of inter-event intervals (events - 1, or 0). */
  intervalCount: number
  sum: bigint
  sumSquares: bigint
  /** Float CV for display only. Null when it was not computed. */
  cv: number | null
  points: number
  rule:
    | 'FEWER_THAN_2_EVENTS'
    | 'ZERO_MEAN_INTERVAL'
    | 'CV_BELOW_THRESHOLD'
    | 'SCALED'
  /** Inclusive range this rule can produce. */
  range: [number, number]
}

/**
 * Exact test for CV < 0.15 with no floating point:
 * CV^2 = (m*Q - S^2) / S^2 < 9/400  <=>  400 * (m*Q - S^2) < 9 * S^2.
 * Requires S > 0.
 */
export function cvBelowThreshold(m: bigint, S: bigint, Q: bigint): boolean {
  return (
    POLICY.CV_THRESHOLD_DEN * (m * Q - S * S) < POLICY.CV_THRESHOLD_NUM * S * S
  )
}

/**
 * Pillar 2 points for the scaled case (CV >= 0.15), in [5, 35], capped at 20
 * when fewer than 3 counterparties exist (assumption A3). Monotone in cv, c, n.
 */
export function pillar2Scaled(cv: number, c: number, n: number): number {
  const g = Math.min(1, (cv - 0.15) / 0.85)
  const h = Math.min(1, c / 10)
  const k = Math.min(1, n / 20)
  const raw = 5 + 10 * g + 10 * h + 10 * k
  const cap = c >= 3 ? 35 : 20
  return Math.max(5, Math.min(cap, raw))
}

export function computePillar2(input: {
  walletAddress: string
  transfers: readonly TransferEvent[]
  trades: readonly TradeEvent[]
}): Pillar2Result {
  // One event per transaction, at its earliest timestamp.
  const byTx = new Map<string, number>()
  const note = (txHash: string, ts: number) => {
    const prev = byTx.get(txHash)
    if (prev === undefined || ts < prev) byTx.set(txHash, ts)
  }
  const counterparties = new Set<string>()
  for (const t of input.transfers) {
    note(t.txHash, t.timestamp)
    if (t.counterparty !== '' && t.counterparty !== input.walletAddress) {
      counterparties.add(t.counterparty)
    }
  }
  for (const t of input.trades) {
    note(t.txHash, t.timestamp)
    if (t.poolAddress !== '') counterparties.add(t.poolAddress)
  }
  const n = byTx.size
  const c = counterparties.size
  const base = {
    events: n,
    counterparties: c,
    intervalCount: Math.max(0, n - 1),
    cv: null as number | null,
  }
  if (n < 2) {
    return {
      ...base,
      sum: 0n,
      sumSquares: 0n,
      points: 5,
      rule: 'FEWER_THAN_2_EVENTS',
      range: [5, 5],
    }
  }
  const times = [...byTx.values()].sort((a, b) => a - b)
  let S = 0n
  let Q = 0n
  for (let i = 0; i + 1 < times.length; i++) {
    const x = BigInt(times[i + 1] - times[i])
    S += x
    Q += x * x
  }
  const m = BigInt(n - 1)
  if (S === 0n) {
    return {
      ...base,
      sum: S,
      sumSquares: Q,
      points: 5,
      rule: 'ZERO_MEAN_INTERVAL',
      range: [5, 5],
    }
  }
  const variance = m * Q - S * S // >= 0 by Cauchy-Schwarz
  const cv = Math.sqrt(Number(variance)) / Number(S)
  if (cvBelowThreshold(m, S, Q)) {
    return {
      ...base,
      sum: S,
      sumSquares: Q,
      cv,
      points: 5,
      rule: 'CV_BELOW_THRESHOLD',
      range: [5, 5],
    }
  }
  return {
    ...base,
    sum: S,
    sumSquares: Q,
    cv,
    points: pillar2Scaled(cv, c, n),
    rule: 'SCALED',
    range: [5, c >= 3 ? 35 : 20],
  }
}

// ---------------------------------------------------------------------------
// Pillar 3: Organic Trading and Drawdown Resilience (-20 to +30)
// ---------------------------------------------------------------------------

export const SCORER_VERSION = '1.0.0'

export interface Pillar3Result {
  anomalousTrades: number
  /** Age in seconds of the oldest-held liquid token, or null if none seen. */
  earliestHeldTokenAgeSeconds: number | null
  nonZeroTokens: number
  distinctPools: number
  components: { anomaly: number; holding: number; pools: number }
  points: number
}

/** Native SOL and wrapped SOL are one economic token. */
function normalizeToken(address: string): string {
  return address === NATIVE_SOL_ADDRESS ? WRAPPED_SOL_ADDRESS : address
}

export function computePillar3(
  input: Pick<ScorerInput, 'referenceTime' | 'transfers' | 'trades' | 'pnl'>,
  liquid: readonly string[],
): Pillar3Result {
  const anomalousTrades = input.trades.filter((t) => t.isAnomalous).length
  const anomaly = anomalousTrades > 0 ? -20 : 0

  // Earliest inbound transfer or buy trade per currently held liquid token.
  const liquidSet = new Set(liquid)
  const earliest = new Map<string, number>()
  const note = (token: string, ts: number) => {
    if (!liquidSet.has(token)) return
    const prev = earliest.get(token)
    if (prev === undefined || ts < prev) earliest.set(token, ts)
  }
  for (const t of input.transfers) {
    if (t.direction === 'in') note(normalizeToken(t.tokenAddress), t.timestamp)
  }
  for (const t of input.trades) {
    if (t.kind === 'buy') note(normalizeToken(t.toToken), t.timestamp)
  }
  let earliestHeldTokenAgeSeconds: number | null = null
  for (const ts of earliest.values()) {
    const age = input.referenceTime - ts
    if (
      earliestHeldTokenAgeSeconds === null ||
      age > earliestHeldTokenAgeSeconds
    ) {
      earliestHeldTokenAgeSeconds = age
    }
  }
  const holding =
    earliestHeldTokenAgeSeconds !== null &&
    earliestHeldTokenAgeSeconds >= POLICY.HOLDING_DURATION_SECONDS
      ? 15
      : 0

  // Tokens with non-zero PnL (null counts as 0), then pools touching them.
  const eps = POLICY.PNL_NONZERO_EPSILON_USD
  const nonZero = new Set<string>()
  for (const s of input.pnl) {
    if (
      Math.abs(s.realizedUsd) >= eps ||
      Math.abs(s.unrealizedUsd ?? 0) >= eps
    ) {
      nonZero.add(normalizeToken(s.address))
    }
  }
  const pools = new Set<string>()
  for (const t of input.trades) {
    if (t.poolAddress === '') continue
    if (
      nonZero.has(normalizeToken(t.fromToken)) ||
      nonZero.has(normalizeToken(t.toToken))
    ) {
      pools.add(t.poolAddress)
    }
  }
  const poolPoints = pools.size >= 2 ? 15 : 0

  return {
    anomalousTrades,
    earliestHeldTokenAgeSeconds,
    nonZeroTokens: nonZero.size,
    distinctPools: pools.size,
    components: { anomaly, holding, pools: poolPoints },
    points: anomaly + holding + poolPoints,
  }
}

// ---------------------------------------------------------------------------
// Total, clamp, verdict, audit trail
// ---------------------------------------------------------------------------

export function finalScore(total: number): { score: number; clamped: boolean } {
  const rounded = Math.floor(total + 0.5)
  const score = Math.max(0, Math.min(100, rounded))
  return { score, clamped: score !== rounded }
}

function clampTo(v: number, [lo, hi]: [number, number]): number {
  return Math.max(lo, Math.min(hi, v))
}

export function scoreWallet(input: ScorerInput): ScorerResult {
  const error = validateScorerInput(input)
  if (error) return { ok: false, error }

  const p1 = computePillar1(input.holdings)
  const p2 = computePillar2(input)
  const p3 = computePillar3(input, p1.liquid)

  const p1Range: [number, number] = [0, 35]
  const p3Range: [number, number] = [-20, 30]
  const p1Applied = clampTo(p1.points, p1Range)
  const p2Applied = clampTo(p2.points, p2.range)
  const p3Applied = clampTo(p3.points, p3Range)

  const total = p1Applied + p2Applied + p3Applied
  const { score, clamped } = finalScore(total)
  const verdict = verdictFor(score)

  const txHashes = new Set<string>()
  for (const t of input.transfers) txHashes.add(t.txHash)
  for (const t of input.trades) txHashes.add(t.txHash)

  const limits = [
    'no native SOL transfers',
    '30 day window',
    'holding duration is observed only inside the window',
    'pools are derived from trades, not from PnL data',
  ]

  const audit: AuditTrail = {
    scorerVersion: SCORER_VERSION,
    referenceTime: input.referenceTime,
    windowSeconds: POLICY.HISTORY_WINDOW_SECONDS,
    inputs: {
      holdings: {
        count: p1.count,
        // Sorted so the trail does not depend on input list order (R3.17).
        liquid: [...p1.liquid].sort(),
        unvalued: [...p1.unvalued].sort(),
        solMerged: p1.solMerged,
      },
      events: {
        transfers: input.transfers.length,
        trades: input.trades.length,
        uniqueTransactions: p2.events,
        counterparties: p2.counterparties,
      },
      intervals: {
        count: p2.intervalCount,
        sum: p2.sum.toString(),
        sumSquares: p2.sumSquares.toString(),
        cv: p2.cv,
      },
      pnl: {
        nonZeroTokens: p3.nonZeroTokens,
        distinctPools: p3.distinctPools,
      },
      anomalousTrades: p3.anomalousTrades,
      earliestHeldTokenAgeSeconds: p3.earliestHeldTokenAgeSeconds,
    },
    thresholds: [
      {
        name: 'liquidReserveUsd',
        value: POLICY.LIQUID_RESERVE_USD,
        met: p1.count > 0,
      },
      { name: 'cvMin', value: 0.15, met: p2.rule === 'SCALED' },
      {
        name: 'counterpartiesForFullRange',
        value: 3,
        met: p2.counterparties >= 3,
      },
      {
        name: 'holdingDurationSeconds',
        value: POLICY.HOLDING_DURATION_SECONDS,
        met: p3.components.holding > 0,
      },
      { name: 'pnlPoolsMin', value: 2, met: p3.components.pools > 0 },
    ],
    pillars: {
      p1: { raw: p1.points, applied: p1Applied, range: p1Range, rule: p1.rule },
      p2: {
        raw: p2.points,
        applied: p2Applied,
        range: p2.range,
        rule: p2.rule,
      },
      p3: {
        raw: p3.points,
        applied: p3Applied,
        range: p3Range,
        components: p3.components,
      },
    },
    truncation: { ...input.truncation },
    limits,
    total,
    clamped,
    score,
    verdict,
  }
  return { ok: true, value: { score, verdict, audit } }
}

/** Canonical serialization of an audit trail (keys sorted, 6 decimals). */
export function serializeAudit(audit: AuditTrail): string {
  return canonicalJson(audit)
}
