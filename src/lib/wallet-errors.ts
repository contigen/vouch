/** Helpers that tell a real wallet rejection apart from other wallet failures. */

export const DECLINED_COPY =
  'You declined the request. Nothing was sent. Try again when you are ready.'

type Maybe = { code?: unknown; name?: unknown; message?: unknown; error?: unknown }

/** True only for a user rejection: EIP-1193 style code 4001, or the standard "User rejected" text. */
export function isUserRejection(err: unknown, depth = 0): boolean {
  if (!err || typeof err !== 'object' || depth > 3) return false
  const e = err as Maybe
  if (e.code === 4001 || e.code === '4001') return true
  if (typeof e.message === 'string' && /user rejected|rejected the request|user denied/i.test(e.message)) {
    return true
  }
  return isUserRejection(e.error, depth + 1)
}

/** Wallet-signing failure copy. Includes a short reference so a report can be traced. */
export function signFailureCopy(err: unknown): string {
  if (isUserRejection(err)) return DECLINED_COPY
  const ref = crypto.randomUUID().slice(0, 8)
  const name = err && typeof err === 'object' && typeof (err as Maybe).name === 'string' ? (err as Maybe).name : 'Error'
  console.error(`[vouch sign-in ${ref}] wallet signMessage failed:`, err)
  return `Your wallet could not sign the message (${name}). If Phantom is in Testnet Mode, turn it off and try again. Reference ${ref}.`
}

/**
 * Copy for a failed wallet send. Only a real rejection (code 4001 / "User rejected") is called
 * declined. Anything else, such as "WalletSendTransactionError: Unexpected error", is a send failure.
 */
export function sendFailureCopy(err: unknown, ref: string = crypto.randomUUID().slice(0, 8)): string {
  if (isUserRejection(err)) return DECLINED_COPY
  console.error(`[vouch send ${ref}] wallet sendTransaction failed:`, err)
  return `Your wallet could not send this transaction. Nothing was charged. Try again. Reference ${ref}.`
}

/** Base64 for the sign-in credential, as the server expects. */
export function toBase64(bytes: Uint8Array): string {
  let s = ''
  for (const b of bytes) s += String.fromCharCode(b)
  return btoa(s)
}
