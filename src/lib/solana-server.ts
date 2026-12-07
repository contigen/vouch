import 'server-only'
import { Connection } from '@solana/web3.js'
import { COMMITMENT, DEVNET_RPC_FALLBACK } from './solana'

// Server-side Solana connection. This is the only module that reads ALCHEMY_API_KEY, and
// `server-only` makes the build fail if a client component imports it. The browser reaches
// the same endpoint through the /api/rpc proxy instead.

const ALCHEMY_DEVNET_BASE = 'https://solana-devnet.g.alchemy.com/v2/'

/**
 * Upstream RPC URL: Alchemy Devnet when ALCHEMY_API_KEY is set, else
 * NEXT_PUBLIC_SOLANA_RPC_URL, else public Devnet. Never log or return this value.
 */
export function serverRpcUrl(): string {
  const key = process.env.ALCHEMY_API_KEY?.trim()
  if (key) return `${ALCHEMY_DEVNET_BASE}${encodeURIComponent(key)}`
  return process.env.NEXT_PUBLIC_SOLANA_RPC_URL || DEVNET_RPC_FALLBACK
}

let cachedConnection: Connection | undefined
let cachedUrl: string | undefined

/** Shared server connection. Rebuilt if the configured RPC URL changes. */
export function getConnection(): Connection {
  const url = serverRpcUrl()
  if (!cachedConnection || cachedUrl !== url) {
    cachedConnection = new Connection(url, {
      commitment: COMMITMENT,
      disableRetryOnRateLimit: true,
    })
    cachedUrl = url
  }
  return cachedConnection
}

/**
 * RPC URL for `getProgramAccounts` only. Alchemy's free tier rejects that method, so this never
 * uses ALCHEMY_API_KEY: NEXT_PUBLIC_SOLANA_RPC_URL, else public Devnet.
 */
export function programAccountsRpcUrl(): string {
  return process.env.NEXT_PUBLIC_SOLANA_RPC_URL?.trim() || DEVNET_RPC_FALLBACK
}

let cachedProgramConnection: Connection | undefined
let cachedProgramUrl: string | undefined

/** Connection for `getProgramAccounts` calls. Everything else uses `getConnection()`. */
export function getProgramAccountsConnection(): Connection {
  const url = programAccountsRpcUrl()
  if (!cachedProgramConnection || cachedProgramUrl !== url) {
    cachedProgramConnection = new Connection(url, {
      commitment: COMMITMENT,
      disableRetryOnRateLimit: true,
    })
    cachedProgramUrl = url
  }
  return cachedProgramConnection
}

/** For tests. */
export function resetConnectionCache(): void {
  cachedConnection = undefined
  cachedUrl = undefined
  cachedProgramConnection = undefined
  cachedProgramUrl = undefined
}
