import { Connection, PublicKey, LAMPORTS_PER_SOL, type Commitment } from '@solana/web3.js'
import idl from './idl/vouch.json'

// Shared, client-safe Solana helpers: cluster constants, PDA derivation and raw readers.
// It never reads ALCHEMY_API_KEY. The server connection lives in ./solana-server.

export const DEVNET_RPC_FALLBACK = 'https://api.devnet.solana.com'
export const COMMITMENT: Commitment = 'confirmed'

// Seeds. Must match programs/vouch/src/constants.rs.
const CONFIG_SEED = new TextEncoder().encode('config')
const DROP_SEED = new TextEncoder().encode('drop')
const VAULT_SEED = new TextEncoder().encode('vault')
const CLAIM_SEED = new TextEncoder().encode('claim')
const BOND_SEED = new TextEncoder().encode('bond')

/** Program id from NEXT_PUBLIC_VOUCH_PROGRAM_ID, falling back to the IDL address. */
export function programId(): PublicKey {
  const raw = process.env.NEXT_PUBLIC_VOUCH_PROGRAM_ID
  return new PublicKey(raw && raw.length > 0 ? raw : (idl as { address: string }).address)
}

export function toPublicKey(value: PublicKey | string): PublicKey {
  return typeof value === 'string' ? new PublicKey(value) : value
}

// PDA derivation. Each returns [address, bump].

export function configPda(pid: PublicKey = programId()): [PublicKey, number] {
  return PublicKey.findProgramAddressSync([CONFIG_SEED], pid)
}

export function dropPda(
  creator: PublicKey | string,
  slug: string,
  pid: PublicKey = programId(),
): [PublicKey, number] {
  return PublicKey.findProgramAddressSync(
    [DROP_SEED, toPublicKey(creator).toBuffer(), new TextEncoder().encode(slug)],
    pid,
  )
}

export function vaultPda(drop: PublicKey | string, pid: PublicKey = programId()): [PublicKey, number] {
  return PublicKey.findProgramAddressSync([VAULT_SEED, toPublicKey(drop).toBuffer()], pid)
}

export function claimReceiptPda(
  drop: PublicKey | string,
  user: PublicKey | string,
  pid: PublicKey = programId(),
): [PublicKey, number] {
  return PublicKey.findProgramAddressSync(
    [CLAIM_SEED, toPublicKey(drop).toBuffer(), toPublicKey(user).toBuffer()],
    pid,
  )
}

export function bondEscrowPda(
  drop: PublicKey | string,
  user: PublicKey | string,
  pid: PublicKey = programId(),
): [PublicKey, number] {
  return PublicKey.findProgramAddressSync(
    [BOND_SEED, toPublicKey(drop).toBuffer(), toPublicKey(user).toBuffer()],
    pid,
  )
}

/** Backoff before the single retry of a failed read. */
export const RPC_RETRY_DELAY_MS = 400

/**
 * Runs an RPC read and retries once after a short backoff. The public Devnet endpoint
 * answers bursts with 429 or drops connections, and web3.js retry on 429 is disabled.
 */
export async function withRpcRetry<T>(fn: () => Promise<T>, delayMs: number = RPC_RETRY_DELAY_MS): Promise<T> {
  try {
    return await fn()
  } catch {
    await new Promise((resolve) => setTimeout(resolve, delayMs))
    return fn()
  }
}

// Raw readers.

export interface RawAccount {
  address: PublicKey
  lamports: number
  owner: PublicKey
  data: Buffer
}

/** Returns the account, or null if it does not exist. RPC failures throw. Pass the server connection from ./solana-server. */
export async function readAccount(
  address: PublicKey | string,
  connection: Connection,
): Promise<RawAccount | null> {
  const key = toPublicKey(address)
  const info = await withRpcRetry(() => connection.getAccountInfo(key, COMMITMENT))
  if (!info) return null
  return { address: key, lamports: info.lamports, owner: info.owner, data: Buffer.from(info.data) }
}

/** True when the account exists and is owned by the Vouch program. */
export async function accountExists(
  address: PublicKey | string,
  connection: Connection,
): Promise<boolean> {
  const acc = await readAccount(address, connection)
  return acc !== null && acc.owner.equals(programId())
}

/** Wallet balance in lamports on Devnet. */
export async function getBalanceLamports(
  wallet: PublicKey | string,
  connection: Connection,
): Promise<number> {
  return withRpcRetry(() => connection.getBalance(toPublicKey(wallet), COMMITMENT))
}

/** Minimum balance for a rent-exempt account of the given data length. */
export async function rentExemptLamports(
  dataLength: number,
  connection: Connection,
): Promise<number> {
  return withRpcRetry(() => connection.getMinimumBalanceForRentExemption(dataLength, COMMITMENT))
}

export function lamportsToSol(lamports: number | bigint): number {
  return Number(lamports) / LAMPORTS_PER_SOL
}
