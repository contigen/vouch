import { BorshAccountsCoder } from '@coral-xyz/anchor'
import type { PublicKey } from '@solana/web3.js'
import {
  decodeClaimReceipt,
  decodeDrop,
  VOUCH_IDL,
  type ClaimReceiptState,
  type DropState,
} from './program-client'
import { COMMITMENT, programId, toPublicKey, withRpcRetry } from './solana'
import { getConnection, getProgramAccountsConnection } from './solana-server'
import type { Verdict } from './policy'

/** Passes and bonds for one wallet, read from accounts owned by the Vouch program (R19.7). */

export interface PassportBond {
  address: string
  drop: string
  lamports: bigint
  stakedAt: number
  unlockTimestamp: number
}

export interface PassportPass {
  receipt: ClaimReceiptState
  drop: DropState | null
  verdict: Verdict
}

export interface PassportChainData {
  passes: PassportPass[]
  bonds: PassportBond[]
}

const coder = new BorshAccountsCoder(VOUCH_IDL)

const CODE_TO_VERDICT: Record<number, Verdict> = {
  0: 'SUSPECTED_BOT',
  1: 'NEW_EXPLORER',
  2: 'VERIFIED_HUMAN',
}

export function verdictFromCode(code: number): Verdict {
  return CODE_TO_VERDICT[code] ?? 'SUSPECTED_BOT'
}

/** Reads every ClaimReceipt and active BondEscrow whose owner field is `wallet`. RPC failures throw. */
export async function fetchPassportChain(
  wallet: PublicKey | string,
): Promise<PassportChainData> {
  const connection = getConnection()
  // Alchemy's free tier rejects getProgramAccounts, so the scans use a separate endpoint.
  const scanConnection = getProgramAccountsConnection()
  const user = toPublicKey(wallet)
  const pid = programId()

  const [receiptAccounts, bondAccounts] = await Promise.all([
    // ClaimReceipt: 8 byte discriminator, drop (32), user (32). `user` starts at byte 40.
    withRpcRetry(() =>
      scanConnection.getProgramAccounts(pid, {
        commitment: COMMITMENT,
        filters: [
          { dataSize: coder.size('ClaimReceipt') },
          { memcmp: { offset: 40, bytes: user.toBase58() } },
        ],
      }),
    ),
    // BondEscrow: 8 byte discriminator, staker (32). `staker` starts at byte 8.
    withRpcRetry(() =>
      scanConnection.getProgramAccounts(pid, {
        commitment: COMMITMENT,
        filters: [
          { dataSize: coder.size('BondEscrow') },
          { memcmp: { offset: 8, bytes: user.toBase58() } },
        ],
      }),
    ),
  ])

  const receipts = receiptAccounts.map(a =>
    decodeClaimReceipt(a.pubkey, Buffer.from(a.account.data)),
  )

  /* eslint-disable @typescript-eslint/no-explicit-any */
  const bonds: PassportBond[] = bondAccounts
    .map(a => {
      const d: any = coder.decode('BondEscrow', Buffer.from(a.account.data))
      return {
        address: a.pubkey.toBase58(),
        drop: (d.drop as PublicKey).toBase58(),
        lamports: BigInt(d.lamports.toString()),
        stakedAt: Number(d.staked_at ?? d.stakedAt),
        unlockTimestamp: Number(d.unlock_timestamp ?? d.unlockTimestamp),
        refunded: Boolean(d.refunded),
      }
    })
    .filter(b => !b.refunded)
    .map(({ refunded: _refunded, ...b }) => {
      void _refunded
      return b
    })
  /* eslint-enable @typescript-eslint/no-explicit-any */

  const dropKeys = receipts.map(r => r.drop)
  const infos =
    dropKeys.length > 0
      ? await connection.getMultipleAccountsInfo(dropKeys, COMMITMENT)
      : []
  const passes: PassportPass[] = receipts
    .map((receipt, i) => {
      const info = infos[i]
      const drop =
        info && info.owner.equals(pid)
          ? decodeDrop(receipt.drop, Buffer.from(info.data))
          : null
      return { receipt, drop, verdict: verdictFromCode(receipt.verdict) }
    })
    .sort((a, b) => Number(b.receipt.claimedAt - a.receipt.claimedAt))

  bonds.sort((a, b) => a.unlockTimestamp - b.unlockTimestamp)
  return { passes, bonds }
}
