import { z } from 'zod'

/**
 * Zod schemas for the CoinGecko responses Vouch reads.
 * Nullable fields mirror the CoinGecko docs. Unknown fields are stripped.
 * A failed parse is a typed CgDataError, never a defaulted value.
 */

/** Decimal values arrive as strings. */
const decimalString = z.string()
const nullableDecimal = z.string().nullable()

/**
 * Wallet-level PnL totals. The live API returns a string for most wallets
 * but a JSON number (for example 0) for wallets with no PnL rows, so both are
 * accepted. Normalised to a finite number or null; derive-inputs does not read
 * these totals (it uses the per-token strings), so the type is informational.
 */
const decimalOrNumber = z
  .union([z.string(), z.number()])
  .nullable()
  .transform((v, ctx) => {
    if (v === null) return null
    const n = typeof v === 'number' ? v : /^\s*-?\d+(\.\d+)?\s*$/.test(v) ? Number(v) : NaN
    if (!Number.isFinite(n)) {
      ctx.addIssue({ code: 'custom', message: 'not a numeric value' })
      return z.NEVER
    }
    return n
  })

const isoTimestamp = z.string().refine((s) => !Number.isNaN(Date.parse(s)), {
  message: 'invalid timestamp',
})

const cursorMeta = z
  .object({ next_cursor: z.string().nullable().optional() })
  .optional()

// ---- Balances: GET /onchain/wallets/{address}/balances ----

export const balanceItemSchema = z.object({
  network: z.string(),
  address: z.string(),
  token_type: z.string(),
  name: z.string().nullable().optional(),
  symbol: z.string().nullable().optional(),
  decimals: z.number().int().nonnegative(),
  coingecko_coin_id: z.string().nullable().optional(),
  balance_raw: z.string(),
  balance: nullableDecimal.optional(),
  price_usd: nullableDecimal.optional(),
  value_usd: nullableDecimal.optional(),
  h24_price_change_percentage: nullableDecimal.optional(),
  total_reserve_in_usd: nullableDecimal.optional(),
})

export const balancesResponseSchema = z.object({
  data: z.object({
    id: z.string().optional(),
    type: z.string().optional(),
    attributes: z.object({
      wallet_address: z.string(),
      total_value_usd: nullableDecimal.optional(),
      total_holdings: z.number().int().nonnegative().optional(),
      balances: z.array(balanceItemSchema),
    }),
  }),
  meta: z.unknown().optional(),
})

// ---- Transfers: GET /onchain/networks/{network}/wallets/{address}/transfers ----

export const transferItemSchema = z.object({
  id: z.string().optional(),
  type: z.string().optional(),
  attributes: z.object({
    block_number: z.number().int().optional(),
    tx_hash: z.string(),
    direction: z.enum(['in', 'out']),
    token_address: z.string(),
    amount_raw: z.string(),
    amount: nullableDecimal.optional(),
    block_timestamp: isoTimestamp,
    from_address: z.string(),
    to_address: z.string(),
    name: z.string().nullable().optional(),
    symbol: z.string().nullable().optional(),
    decimals: z.number().int().nonnegative().nullable().optional(),
  }),
})

export const transfersResponseSchema = z.object({
  data: z.array(transferItemSchema),
  meta: cursorMeta,
})

// ---- Trades: GET /onchain/networks/{network}/wallets/{address}/trades ----

export const tradeItemSchema = z.object({
  id: z.string().optional(),
  type: z.string().optional(),
  attributes: z.object({
    pool_address: z.string(),
    pool_dex: z.string().nullable().optional(),
    block_number: z.number().int().optional(),
    block_timestamp: isoTimestamp,
    tx_hash: z.string(),
    tx_from_address: z.string().nullable().optional(),
    kind: z.string(),
    from_token_address: z.string(),
    to_token_address: z.string(),
    from_token_amount: nullableDecimal.optional(),
    to_token_amount: nullableDecimal.optional(),
    price_from_in_usd: nullableDecimal.optional(),
    price_to_in_usd: nullableDecimal.optional(),
    volume_in_usd: nullableDecimal.optional(),
    is_anomalous: z.boolean(),
  }),
})

export const tradesResponseSchema = z.object({
  data: z.array(tradeItemSchema),
  meta: cursorMeta,
})

// ---- PnL: GET /onchain/wallets/{address}/pnl ----

export const pnlTokenStatSchema = z.object({
  network: z.string().optional(),
  address: z.string(),
  name: z.string().nullable().optional(),
  symbol: z.string().nullable().optional(),
  decimals: z.number().int().nonnegative().nullable().optional(),
  realized_pnl_usd: nullableDecimal.optional(),
  unrealized_pnl_usd: nullableDecimal.optional(),
  average_buy_price_usd: nullableDecimal.optional(),
  average_sell_price_usd: nullableDecimal.optional(),
  total_buy_count: z.number().int().nonnegative().optional(),
  total_sell_count: z.number().int().nonnegative().optional(),
  total_buy_token_amount: nullableDecimal.optional(),
  total_sell_token_amount: nullableDecimal.optional(),
  total_buy_usd: nullableDecimal.optional(),
  total_sell_usd: nullableDecimal.optional(),
})

export const pnlResponseSchema = z.object({
  data: z.object({
    id: z.string().optional(),
    type: z.string().optional(),
    attributes: z.object({
      wallet_address: z.string(),
      total_realized_pnl_usd: decimalOrNumber.optional(),
      total_unrealized_pnl_usd: decimalOrNumber.optional(),
      total_tokens: z.number().int().nonnegative().optional(),
      token_stats: z.array(pnlTokenStatSchema),
    }),
  }),
  meta: z.unknown().optional(),
})

// ---- Token price: GET /onchain/simple/networks/{network}/token_price/{addresses} ----

export const tokenPriceResponseSchema = z.object({
  data: z.object({
    id: z.string().optional(),
    type: z.string().optional(),
    attributes: z.object({
      token_prices: z.record(z.string(), nullableDecimal),
      total_reserve_in_usd: z.record(z.string(), nullableDecimal).optional(),
    }),
  }),
})

// ---- Key usage: GET /key ----

export const keyUsageResponseSchema = z.object({
  plan: z.string().optional(),
  rate_limit_request_per_minute: z.number().optional(),
  monthly_call_credit: z.number().nonnegative(),
  current_total_monthly_calls: z.number().nonnegative().optional(),
  current_remaining_monthly_calls: z.number().nonnegative(),
})

// ---- SOL price: GET /simple/price?ids=solana&vs_currencies=usd ----

export const solPriceResponseSchema = z.object({
  solana: z.object({
    usd: z.number().positive(),
    last_updated_at: z.number().optional(),
  }),
})

// ---- Typed data error ----

export type CgSchemaName =
  | 'balances'
  | 'transfers'
  | 'trades'
  | 'pnl'
  | 'tokenPrice'
  | 'keyUsage'
  | 'solPrice'

/** Raised when a CoinGecko body does not match its schema. Carries paths only, never values. */
export class CgDataError extends Error {
  readonly kind = 'data' as const
  readonly schema: CgSchemaName
  readonly issues: readonly { path: string; message: string }[]

  constructor(schema: CgSchemaName, error: z.ZodError) {
    const issues = error.issues.map((i) => ({
      path: i.path.join('.'),
      message: i.message,
    }))
    super(`CoinGecko ${schema} response failed schema validation`)
    this.name = 'CgDataError'
    this.schema = schema
    this.issues = issues
  }
}

function parseWith<S extends z.ZodType>(
  schema: S,
  name: CgSchemaName,
  body: unknown,
): z.infer<S> {
  const result = schema.safeParse(body)
  if (!result.success) throw new CgDataError(name, result.error)
  return result.data
}

export const parseBalances = (body: unknown) =>
  parseWith(balancesResponseSchema, 'balances', body)
export const parseTransfers = (body: unknown) =>
  parseWith(transfersResponseSchema, 'transfers', body)
export const parseTrades = (body: unknown) =>
  parseWith(tradesResponseSchema, 'trades', body)
export const parsePnl = (body: unknown) => parseWith(pnlResponseSchema, 'pnl', body)
export const parseTokenPrice = (body: unknown) =>
  parseWith(tokenPriceResponseSchema, 'tokenPrice', body)
export const parseKeyUsage = (body: unknown) =>
  parseWith(keyUsageResponseSchema, 'keyUsage', body)
export const parseSolPrice = (body: unknown) =>
  parseWith(solPriceResponseSchema, 'solPrice', body)

export type CgBalanceItem = z.infer<typeof balanceItemSchema>
export type CgTransfer = z.infer<typeof transferItemSchema>
export type CgTrade = z.infer<typeof tradeItemSchema>
export type CgPnlTokenStat = z.infer<typeof pnlTokenStatSchema>
export type CgKeyUsage = z.infer<typeof keyUsageResponseSchema>
