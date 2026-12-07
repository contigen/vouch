/**
 * Task 7.6: convert parsed CoinGecko data into a ScorerInput.
 * Pure: no clock, no I/O. A value that cannot be derived is never defaulted.
 * It is left out (or null where the scorer allows null) and listed in
 * `notAvailable`, which the proof stores and the Proof_Drawer shows as
 * "Not available" (R5.5).
 */
import type {
  CgBalanceItem,
  CgPnlTokenStat,
  CgTrade,
  CgTransfer,
} from './coingecko-schemas'
import type {
  Holding,
  PnlTokenStat,
  ScorerInput,
  TradeEvent,
  TransferEvent,
} from './entropy-scorer'

export interface NotAvailableMetric {
  /** Stable metric path, for example `holdings[So11...].valueUsd`. */
  metric: string
  reason: string
}

export interface DeriveParams {
  walletAddress: string
  /** Unix seconds; the proof's `to`. */
  referenceTime: number
  balances: readonly CgBalanceItem[]
  transfers: readonly CgTransfer[]
  trades: readonly CgTrade[]
  pnl: readonly CgPnlTokenStat[]
  truncation: ScorerInput['truncation']
}

export interface DeriveResult {
  input: ScorerInput
  notAvailable: NotAvailableMetric[]
}

const DECIMAL = /^-?\d+(\.\d+)?$/

/** Parses a CoinGecko decimal string. Null for null, empty or malformed input. */
function parseDecimal(v: string | null | undefined): number | null {
  if (v === null || v === undefined) return null
  const s = v.trim()
  if (!DECIMAL.test(s)) return null
  const n = Number(s)
  return Number.isFinite(n) ? n : null
}

/** Converts an integer base-unit string to a decimal number without float division. */
export function rawToDecimal(raw: string, decimals: number): number | null {
  if (!/^\d+$/.test(raw)) return null
  const padded = raw.padStart(decimals + 1, '0')
  const cut = padded.length - decimals
  const text =
    decimals === 0 ? padded : `${padded.slice(0, cut)}.${padded.slice(cut)}`
  const n = Number(text)
  return Number.isFinite(n) ? n : null
}

function toUnixSeconds(iso: string): number | null {
  const ms = Date.parse(iso)
  if (Number.isNaN(ms)) return null
  const s = Math.floor(ms / 1000)
  return s >= 0 ? s : null
}

export function deriveScorerInput(p: DeriveParams): DeriveResult {
  const notAvailable: NotAvailableMetric[] = []
  const miss = (metric: string, reason: string) =>
    notAvailable.push({ metric, reason })

  // ---- Holdings ----
  const holdings: Holding[] = []
  for (const b of p.balances) {
    const id = `holdings[${b.address}]`
    let balance = parseDecimal(b.balance)
    if (balance === null) balance = rawToDecimal(b.balance_raw, b.decimals)
    if (balance === null || balance < 0) {
      miss(`${id}.balance`, 'balance and balance_raw could not be read')
      continue
    }
    const valueUsd = parseDecimal(b.value_usd)
    const totalReserveUsd = parseDecimal(b.total_reserve_in_usd)
    if (valueUsd === null) miss(`${id}.valueUsd`, 'value_usd missing')
    if (totalReserveUsd === null) {
      miss(`${id}.totalReserveUsd`, 'total_reserve_in_usd missing')
    }
    holdings.push({
      address: b.address,
      kind: b.token_type === 'native' ? 'native' : 'spl',
      symbol: b.symbol ?? '',
      balance,
      valueUsd,
      totalReserveUsd,
    })
  }

  // ---- Transfers ----
  const transfers: TransferEvent[] = []
  for (const t of p.transfers) {
    const a = t.attributes
    const timestamp = toUnixSeconds(a.block_timestamp)
    if (timestamp === null) {
      miss(`transfers[${a.tx_hash}].timestamp`, 'timestamp not readable')
      continue
    }
    transfers.push({
      txHash: a.tx_hash,
      timestamp,
      direction: a.direction,
      tokenAddress: a.token_address,
      // The other side of the transfer, relative to the wallet.
      counterparty: a.direction === 'in' ? a.from_address : a.to_address,
    })
  }

  // ---- Trades ----
  const trades: TradeEvent[] = []
  for (const t of p.trades) {
    const a = t.attributes
    const timestamp = toUnixSeconds(a.block_timestamp)
    if (timestamp === null) {
      miss(`trades[${a.tx_hash}].timestamp`, 'timestamp not readable')
      continue
    }
    const kind = a.kind.toLowerCase()
    if (kind !== 'buy' && kind !== 'sell') {
      miss(`trades[${a.tx_hash}].kind`, 'trade kind is neither buy nor sell')
      continue
    }
    trades.push({
      txHash: a.tx_hash,
      timestamp,
      poolAddress: a.pool_address,
      kind,
      fromToken: a.from_token_address,
      toToken: a.to_token_address,
      isAnomalous: a.is_anomalous,
    })
  }

  // ---- PnL ----
  const pnl: PnlTokenStat[] = []
  for (const s of p.pnl) {
    const realized = parseDecimal(s.realized_pnl_usd)
    if (realized === null) {
      miss(`pnl[${s.address}].realizedUsd`, 'realized_pnl_usd missing')
      continue
    }
    const unrealized = parseDecimal(s.unrealized_pnl_usd)
    if (unrealized === null) {
      miss(`pnl[${s.address}].unrealizedUsd`, 'unrealized_pnl_usd missing')
    }
    pnl.push({ address: s.address, realizedUsd: realized, unrealizedUsd: unrealized })
  }

  return {
    input: {
      walletAddress: p.walletAddress,
      referenceTime: p.referenceTime,
      holdings,
      transfers,
      trades,
      pnl,
      truncation: { ...p.truncation },
    },
    notAvailable,
  }
}
