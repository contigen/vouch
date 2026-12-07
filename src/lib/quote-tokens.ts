/**
 * Tokens a priced offer is quoted in when a drop turns on `tokenQuotingEnabled`.
 * Addresses are Solana mainnet mints, because that is where CoinGecko has market data (R21.2).
 * The quotes are for information only. Payment always uses Devnet SOL (R21.6).
 */
export const QUOTE_TOKENS = [
  { address: 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v', symbol: 'USDC' },
  { address: 'Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB', symbol: 'USDT' },
  { address: 'JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN', symbol: 'JUP' },
] as const
