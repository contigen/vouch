/**
 * Browser-side sender for the cashback actions (close, claim, withdraw). Builds one
 * transaction around a single program instruction, signs it with the wallet and sends it
 * through the same-origin RPC proxy, like the claim flow does. Protocol terms stay here so the
 * primary components can keep to plain English (R26.1).
 */
import {
  Transaction,
  type Connection,
  type PublicKey,
  type TransactionInstruction,
} from '@solana/web3.js'
import {
  ClaimSendError,
  sendClaimTransaction,
  waitForNetwork,
  type ClaimWallet,
} from './claim-client'
import { sendFailureCopy } from './wallet-errors'

export type CashbackSendResult =
  | { ok: true; txId: string }
  | { ok: false; declined: boolean; message: string }

const NOT_CONFIRMED =
  "The network didn't confirm this yet. Nothing is lost. Reload the page to see where things stand."

export async function sendCashbackInstruction(
  instruction: TransactionInstruction,
  payer: PublicKey,
  wallet: ClaimWallet,
  connection: Connection,
): Promise<CashbackSendResult> {
  let txId: string
  try {
    const { blockhash } = await connection.getLatestBlockhash('confirmed')
    const tx = new Transaction({ feePayer: payer, recentBlockhash: blockhash }).add(instruction)
    txId = await sendClaimTransaction(tx, wallet, connection)
  } catch (err) {
    if (err instanceof ClaimSendError) {
      return { ok: false, declined: err.declined, message: err.message }
    }
    return { ok: false, declined: false, message: sendFailureCopy(err) }
  }
  if (!(await waitForNetwork(connection, txId))) {
    return { ok: false, declined: false, message: NOT_CONFIRMED }
  }
  return { ok: true, txId }
}
