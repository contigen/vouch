import { getSolUsd, getTokenPrices, type CgContext, type TokenPrice } from './coingecko'

/** A token is offered only when pool reserves are at least this multiple of the ticket USD price (R21.3). */
export const MIN_DEPTH_MULTIPLE = 20
/** A quote older than this is stale (R21.7). */
export const QUOTE_STALE_SECONDS = 60

const LAMPORTS_PER_SOL = 1_000_000_000

export type TokenQuote =
  | { address: string; status: 'quoted'; tokenAmount: number; priceUsd: number; reserveUsd: number }
  | { address: string; status: 'no_depth' }

export interface QuoteSet {
  /** Ticket price in USD at quote time, from the live SOL price (R21.5). */
  ticketUsd: number
  solUsd: number
  /** ISO time the quote was computed. */
  quotedAt: string
  quotes: TokenQuote[]
}

export function lamportsToUsd(lamports: bigint, solUsd: number): number {
  return (Number(lamports) / LAMPORTS_PER_SOL) * solUsd
}

/**
 * Pure quote rule. Quoted only when `reserve >= 20 * ticketUsd`; otherwise
 * `no_depth` with no amount (R21.3, R21.4). A missing price or reserve is `no_depth`.
 */
export function buildQuote(address: string, ticketUsd: number, price: TokenPrice | undefined): TokenQuote {
  if (
    !price ||
    price.totalReserveUsd === null ||
    !(ticketUsd > 0) ||
    price.totalReserveUsd < MIN_DEPTH_MULTIPLE * ticketUsd
  ) {
    return { address, status: 'no_depth' }
  }
  return {
    address,
    status: 'quoted',
    tokenAmount: ticketUsd / price.priceUsd,
    priceUsd: price.priceUsd,
    reserveUsd: price.totalReserveUsd,
  }
}

/** True when the quote is older than 60 seconds (R21.7). */
export function isQuoteStale(quotedAt: string, now: number = Date.now()): boolean {
  const t = Date.parse(quotedAt)
  return Number.isNaN(t) || now - t > QUOTE_STALE_SECONDS * 1000
}

/**
 * Quotes the ticket in each token. Throws when CoinGecko fails; callers show
 * "Quotes unavailable" (R21.8). A free ticket yields no quotes and no calls.
 */
export async function quoteTicket(
  ticketLamports: bigint,
  tokenAddresses: readonly string[],
  ctx: CgContext = {},
  now: () => number = Date.now,
): Promise<QuoteSet> {
  const addresses = [...new Set(tokenAddresses)].slice(0, 100)
  const [sol, prices] = await Promise.all([
    getSolUsd(ctx),
    ticketLamports > 0n ? getTokenPrices(addresses, ctx) : Promise.resolve(new Map<string, TokenPrice>()),
  ])
  const ticketUsd = lamportsToUsd(ticketLamports, sol.usd)
  return {
    ticketUsd,
    solUsd: sol.usd,
    quotedAt: new Date(now()).toISOString(),
    quotes: ticketLamports > 0n ? addresses.map((a) => buildQuote(a, ticketUsd, prices.get(a))) : [],
  }
}
