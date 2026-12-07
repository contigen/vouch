/**
 * Browser-side helpers for the claim flow. These talk to /api/verify,
 * /api/claim/prepare and /api/claim/confirm. Protocol terms stay in this file so
 * the primary components can keep to plain English (R26.1).
 */
import {
  isUserRejection,
  sendFailureCopy,
  signFailureCopy,
  toBase64,
} from './wallet-errors'
import { getSession, signIn } from 'next-auth/react'
import {
  Connection,
  SendTransactionError,
  Transaction,
  VersionedTransaction,
} from '@solana/web3.js'
import { siwsCopy } from './copy'
import type { Verdict } from './policy'
import type { ProofSummary } from './verify'

export interface ApiFailure {
  ok: false
  code: string
  message: string
  requestId?: string
}

export type ApiResult<T> = ({ ok: true } & T) | ApiFailure

export interface ClaimOffer {
  priceClass: string
  requiredLamports: string
  priceLamports: string
  bondLamports: string
}

export interface PreparedClaim {
  transactionBase64: string
  /** Plain English explanation of what the wallet pays and why. */
  message: string
  offer: ClaimOffer
}

export interface ConfirmedClaim {
  receiptAddress: string
  verdict: Verdict
  isSurge: boolean
  paidLamports: string
  /** ISO 8601, read from the on-chain receipt. */
  claimedAt: string
  txId: string
}

const GENERIC = 'Something went wrong. Try again.'

async function postJson<T>(
  url: string,
  body: unknown,
): Promise<ApiResult<{ data: T }>> {
  let res: Response
  try {
    res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    })
  } catch {
    return {
      ok: false,
      code: 'network',
      message: "We couldn't reach Vouch. Check your connection and try again.",
    }
  }
  const json = (await res.json().catch(() => null)) as Record<
    string,
    unknown
  > | null
  if (!res.ok || !json) {
    return {
      ok: false,
      code: typeof json?.code === 'string' ? json.code : 'unknown',
      message: typeof json?.message === 'string' ? json.message : GENERIC,
      requestId:
        typeof json?.requestId === 'string' ? json.requestId : undefined,
    }
  }
  return { ok: true, data: json as T }
}

/** Wallet address of the current session, or null when signed out. */
export async function sessionWallet(): Promise<string | null> {
  const session = await getSession()
  return session?.user?.walletAddress ?? null
}

/** Gasless message sign-in (R1). Returns an error message, or null on success. */
export async function signInWithWallet(
  address: string,
  signMessage: (message: Uint8Array) => Promise<Uint8Array>,
): Promise<string | null> {
  const issued = await postJson<{ nonce?: string; message?: string }>(
    '/api/siws/nonce',
    { address },
  )
  if (!issued.ok || !issued.data.nonce || !issued.data.message) {
    return issued.ok ? "We couldn't sign you in. Try again." : issued.message
  }
  let proof: Uint8Array
  try {
    proof = await signMessage(new TextEncoder().encode(issued.data.message))
  } catch (err) {
    return signFailureCopy(err)
  }
  const result = await signIn('credentials', {
    address,
    nonce: issued.data.nonce,
    signature: toBase64(proof),
    redirect: false,
  })
  if (!result || result.error || !result.ok) {
    return result?.code
      ? siwsCopy(result.code)
      : "We couldn't sign you in. Try again."
  }
  return null
}

export async function runVerification(
  wallet: string,
  dropSlug: string,
): Promise<
  ApiResult<{
    verdict: Verdict
    plainStatus: string
    proof: ProofSummary
    reused: boolean
  }>
> {
  const res = await postJson<{
    proof: ProofSummary
    plainStatus: string
    reused?: boolean
  }>('/api/verify', {
    wallet,
    dropSlug,
    consent: true,
  })
  if (!res.ok) return res
  return {
    ok: true,
    verdict: res.data.proof.verdict,
    plainStatus: res.data.plainStatus,
    proof: res.data.proof,
    reused: res.data.reused === true,
  }
}

export async function prepareClaim(
  dropSlug: string,
  referral?: string,
): Promise<ApiResult<{ prepared: PreparedClaim; verdict?: Verdict }>> {
  // The server ignores any client proof id and looks the proof up for the signed-in wallet.
  const res = await postJson<PreparedClaim & { proofId: string }>(
    '/api/claim/prepare',
    {
      proofId: 'session',
      dropSlug,
      ...(referral ? { referral } : {}),
    },
  )
  if (!res.ok) return res
  const { transactionBase64, message, offer } = res.data
  return { ok: true, prepared: { transactionBase64, message, offer } }
}

/**
 * Decodes the server-built legacy transaction. It already has the fee payer and the
 * server's recent blockhash, so the wallet adapter does not fetch a blockhash.
 */
export function decodeTransaction(base64: string): Transaction {
  return Transaction.from(Uint8Array.from(atob(base64), c => c.charCodeAt(0)))
}

/** Polls until the network reports the transaction as confirmed. Returns false on failure or timeout. */
export async function waitForNetwork(
  connection: Connection,
  txId: string,
): Promise<boolean> {
  for (let i = 0; i < 30; i += 1) {
    const { value } = await connection.getSignatureStatuses([txId])
    const status = value[0]
    if (status?.err) return false
    if (
      status?.confirmationStatus === 'confirmed' ||
      status?.confirmationStatus === 'finalized'
    ) {
      return true
    }
    await new Promise(r => setTimeout(r, 1000))
  }
  return false
}

/** Reads the result from the chain through the server (R9.9). Retries while the receipt is not visible yet. */
export async function confirmClaim(
  dropSlug: string,
  txId: string,
): Promise<ApiResult<{ claim: ConfirmedClaim }>> {
  let last: ApiFailure | null = null
  for (let i = 0; i < 5; i += 1) {
    const res = await postJson<{
      claim: Omit<ConfirmedClaim, 'txId'> & { txSignature: string }
    }>('/api/claim/confirm', { dropSlug, signature: txId })
    if (res.ok) {
      const c = res.data.claim
      return {
        ok: true,
        claim: {
          receiptAddress: c.receiptAddress,
          verdict: c.verdict,
          isSurge: c.isSurge,
          paidLamports: c.paidLamports,
          claimedAt: c.claimedAt,
          txId: c.txSignature,
        },
      }
    }
    last = res
    if (res.code !== 'not_confirmed') break
    await new Promise(r => setTimeout(r, 2000))
  }
  return last ?? { ok: false, code: 'unknown', message: GENERIC }
}

/** Program ids of a legacy or versioned transaction, in instruction order. Public data only. */
export function programIdsOf(tx: Transaction | VersionedTransaction): string[] {
  if ('version' in tx) {
    const keys = tx.message.staticAccountKeys
    return tx.message.compiledInstructions.map(
      ix => keys[ix.programIdIndex]?.toBase58() ?? '?',
    )
  }
  return tx.instructions.map(ix => ix.programId.toBase58())
}

export interface ClaimWallet {
  signTransaction?:
    | (<T extends Transaction | VersionedTransaction>(tx: T) => Promise<T>)
    | undefined
  sendTransaction: (tx: Transaction, connection: Connection) => Promise<string>
}

/** Thrown by `sendClaimTransaction` with ready-to-show copy. */
export class ClaimSendError extends Error {
  constructor(
    message: string,
    readonly declined: boolean,
  ) {
    super(message)
    this.name = 'ClaimSendError'
  }
}

/**
 * Signs with the wallet and sends through our own RPC proxy, so preflight failures come back with
 * program logs instead of the wallet's generic "Unexpected error". Falls back to the wallet's own
 * send only when it cannot sign alone. Logs the signed instruction order under a reference id.
 */
export async function sendClaimTransaction(
  tx: Transaction,
  wallet: ClaimWallet,
  connection: Connection,
): Promise<string> {
  const ref = crypto.randomUUID().slice(0, 8)
  if (!wallet.signTransaction) {
    console.info(
      `[vouch send ${ref}] wallet has no signTransaction; using wallet sendTransaction`,
    )
    try {
      return await wallet.sendTransaction(tx, connection)
    } catch (err) {
      throw new ClaimSendError(sendFailureCopy(err, ref), isUserRejection(err))
    }
  }

  let signed: Transaction | VersionedTransaction
  try {
    signed = await wallet.signTransaction(tx)
  } catch (err) {
    throw new ClaimSendError(sendFailureCopy(err, ref), isUserRejection(err))
  }
  console.info(
    `[vouch send ${ref}] instructions as signed:`,
    programIdsOf(signed),
  )

  try {
    return await connection.sendRawTransaction(signed.serialize(), {
      skipPreflight: false,
      preflightCommitment: 'confirmed',
      maxRetries: 3,
    })
  } catch (err) {
    let logs: string[] | undefined
    if (err instanceof SendTransactionError) {
      logs = err.logs ?? (await err.getLogs(connection).catch(() => undefined))
    }
    console.error(
      `[vouch send ${ref}] preflight/send failed:`,
      err instanceof Error ? err.message : err,
    )
    if (logs)
      console.error(`[vouch send ${ref}] program logs:\n${logs.join('\n')}`)
    throw new ClaimSendError(
      `Your wallet could not send this transaction. Nothing was charged. Try again. Reference ${ref}.`,
      false,
    )
  }
}
