import { BN, BorshAccountsCoder, BorshInstructionCoder, type Idl } from '@coral-xyz/anchor'
import {
  Connection,
  PublicKey,
  SystemProgram,
  SYSVAR_INSTRUCTIONS_PUBKEY,
  TransactionInstruction,
} from '@solana/web3.js'
import idlJson from './idl/vouch.json'
import type { Vouch } from './idl/vouch'
import {
  bondEscrowPda,
  claimReceiptPda,
  configPda,
  dropPda,
  programId,
  readAccount,
  toPublicKey,
  vaultPda,
  COMMITMENT,
} from './solana'

// Typed account fetchers and instruction builders for the Vouch program.
// Built on Anchor's coders, so no wallet or provider is needed.

export type { Vouch }
export const VOUCH_IDL = idlJson as unknown as Idl

const accountsCoder = new BorshAccountsCoder(VOUCH_IDL)
const ixCoder = new BorshInstructionCoder(VOUCH_IDL)

export interface DropState {
  address: PublicKey
  creator: PublicKey
  slug: string
  dropType: number
  basePriceLamports: bigint
  maxSupply: number
  claimedCount: number
  humansVerifiedCount: number
  botsBlockedCount: number
  cashbackPoolLamports: bigint
  gatedContentHash: Uint8Array
  createdAt: bigint
  closedAt: bigint
  cashbackSnapshotLamports: bigint
  snapshotHumans: number
  cashbackPaidLamports: bigint
  creatorWithdrawn: boolean
  bump: number
  vaultBump: number
}

export interface ClaimReceiptState {
  address: PublicKey
  drop: PublicKey
  user: PublicKey
  verdict: number
  score: number
  priceClass: number
  paidLamports: bigint
  isSurge: boolean
  cashbackClaimed: boolean
  claimedAt: bigint
  bump: number
}

export interface ProgramConfigState {
  address: PublicKey
  authority: PublicKey
  attester: PublicKey
  cluster: number
  demoMode: boolean
  bump: number
}

// Anchor decodes u64/i64 as BN and pubkeys as PublicKey.
const big = (v: BN): bigint => BigInt(v.toString())

/* eslint-disable @typescript-eslint/no-explicit-any */
export function decodeDrop(address: PublicKey, data: Buffer): DropState {
  const d: any = accountsCoder.decode('DropAccount', data)
  return {
    address,
    creator: d.creator,
    slug: d.slug,
    dropType: d.drop_type ?? d.dropType,
    basePriceLamports: big(d.base_price_lamports ?? d.basePriceLamports),
    maxSupply: d.max_supply ?? d.maxSupply,
    claimedCount: d.claimed_count ?? d.claimedCount,
    humansVerifiedCount: d.humans_verified_count ?? d.humansVerifiedCount,
    botsBlockedCount: d.bots_blocked_count ?? d.botsBlockedCount,
    cashbackPoolLamports: big(d.cashback_pool_lamports ?? d.cashbackPoolLamports),
    gatedContentHash: Uint8Array.from(d.gated_content_hash ?? d.gatedContentHash),
    createdAt: big(d.created_at ?? d.createdAt),
    closedAt: big(d.closed_at ?? d.closedAt),
    cashbackSnapshotLamports: big(d.cashback_snapshot_lamports ?? d.cashbackSnapshotLamports),
    snapshotHumans: d.snapshot_humans ?? d.snapshotHumans,
    cashbackPaidLamports: big(d.cashback_paid_lamports ?? d.cashbackPaidLamports),
    creatorWithdrawn: d.creator_withdrawn ?? d.creatorWithdrawn,
    bump: d.bump,
    vaultBump: d.vault_bump ?? d.vaultBump,
  }
}

export function decodeClaimReceipt(address: PublicKey, data: Buffer): ClaimReceiptState {
  const d: any = accountsCoder.decode('ClaimReceipt', data)
  return {
    address,
    drop: d.drop,
    user: d.user,
    verdict: d.verdict,
    score: d.score,
    priceClass: d.price_class ?? d.priceClass,
    paidLamports: big(d.paid_lamports ?? d.paidLamports),
    isSurge: d.is_surge ?? d.isSurge,
    cashbackClaimed: d.cashback_claimed ?? d.cashbackClaimed,
    claimedAt: big(d.claimed_at ?? d.claimedAt),
    bump: d.bump,
  }
}

export function decodeConfig(address: PublicKey, data: Buffer): ProgramConfigState {
  const d: any = accountsCoder.decode('ProgramConfig', data)
  return {
    address,
    authority: d.authority,
    attester: d.attester,
    cluster: d.cluster,
    demoMode: d.demo_mode ?? d.demoMode,
    bump: d.bump,
  }
}
/* eslint-enable @typescript-eslint/no-explicit-any */

async function fetchOwned<T>(
  address: PublicKey,
  connection: Connection,
  decode: (address: PublicKey, data: Buffer) => T,
): Promise<T | null> {
  const acc = await readAccount(address, connection)
  if (!acc) return null
  if (!acc.owner.equals(programId())) return null
  return decode(address, acc.data)
}

/** Returns null if the Drop does not exist. RPC failures throw. */
export function fetchDrop(
  creator: PublicKey | string,
  slug: string,
  connection: Connection,
): Promise<DropState | null> {
  return fetchDropByAddress(dropPda(creator, slug)[0], connection)
}

export function fetchDropByAddress(
  address: PublicKey | string,
  connection: Connection,
): Promise<DropState | null> {
  return fetchOwned(toPublicKey(address), connection, decodeDrop)
}

/** Returns null if the wallet has not claimed this Drop. */
export function fetchClaimReceipt(
  drop: PublicKey | string,
  user: PublicKey | string,
  connection: Connection,
): Promise<ClaimReceiptState | null> {
  return fetchOwned(claimReceiptPda(drop, user)[0], connection, decodeClaimReceipt)
}

export function fetchConfig(connection: Connection): Promise<ProgramConfigState | null> {
  return fetchOwned(configPda()[0], connection, decodeConfig)
}

export { COMMITMENT }

// Instruction builders.

export interface CreateDropArgs {
  creator: PublicKey | string
  slug: string
  /** 0 waitlist, 1 event pass. */
  dropType: number
  basePriceLamports: bigint | number
  maxSupply: number
  /** 32 bytes. */
  gatedContentHash: Uint8Array
}

export function buildCreateDropInstruction(args: CreateDropArgs): TransactionInstruction {
  if (args.gatedContentHash.length !== 32) throw new Error('gatedContentHash must be 32 bytes')
  const creator = toPublicKey(args.creator)
  const [drop] = dropPda(creator, args.slug)
  const data = ixCoder.encode('create_drop', {
    slug: args.slug,
    drop_type: args.dropType,
    base_price_lamports: new BN(args.basePriceLamports.toString()),
    max_supply: args.maxSupply,
    gated_content_hash: Array.from(args.gatedContentHash),
  })
  return new TransactionInstruction({
    programId: programId(),
    keys: [
      { pubkey: creator, isSigner: true, isWritable: true },
      { pubkey: drop, isSigner: false, isWritable: true },
      { pubkey: SystemProgram.programId, isSigner: false, isWritable: false },
    ],
    data,
  })
}

export interface ClaimVerifiedArgs {
  user: PublicKey | string
  /** The Drop account address. */
  drop: PublicKey | string
  /** `drop.creator`, receives the price. */
  creator: PublicKey | string
  /** Ignored by the program, which finds the ed25519 instruction itself. Kept for compatibility. */
  ed25519IxIndex: number
}

export function buildClaimVerifiedInstruction(args: ClaimVerifiedArgs): TransactionInstruction {
  if (!Number.isInteger(args.ed25519IxIndex) || args.ed25519IxIndex < 0 || args.ed25519IxIndex > 255) {
    throw new Error('ed25519IxIndex must be an integer from 0 to 255')
  }
  const user = toPublicKey(args.user)
  const drop = toPublicKey(args.drop)
  const creator = toPublicKey(args.creator)
  const data = ixCoder.encode('claim_verified', { ed25519_ix_index: args.ed25519IxIndex })
  return new TransactionInstruction({
    programId: programId(),
    keys: [
      { pubkey: user, isSigner: true, isWritable: true },
      { pubkey: configPda()[0], isSigner: false, isWritable: false },
      { pubkey: drop, isSigner: false, isWritable: true },
      { pubkey: creator, isSigner: false, isWritable: true },
      { pubkey: vaultPda(drop)[0], isSigner: false, isWritable: true },
      { pubkey: claimReceiptPda(drop, user)[0], isSigner: false, isWritable: true },
      { pubkey: bondEscrowPda(drop, user)[0], isSigner: false, isWritable: false },
      { pubkey: SYSVAR_INSTRUCTIONS_PUBKEY, isSigner: false, isWritable: false },
      { pubkey: SystemProgram.programId, isSigner: false, isWritable: false },
    ],
    data,
  })
}

export interface StakeHumanityBondArgs {
  user: PublicKey | string
  /** The Drop account address. */
  drop: PublicKey | string
  /** Ignored by the program, which finds the ed25519 instruction itself. Kept for compatibility. */
  ed25519IxIndex: number
}

export function buildStakeHumanityBondInstruction(args: StakeHumanityBondArgs): TransactionInstruction {
  if (!Number.isInteger(args.ed25519IxIndex) || args.ed25519IxIndex < 0 || args.ed25519IxIndex > 255) {
    throw new Error('ed25519IxIndex must be an integer from 0 to 255')
  }
  const user = toPublicKey(args.user)
  const drop = toPublicKey(args.drop)
  const data = ixCoder.encode('stake_humanity_bond', { ed25519_ix_index: args.ed25519IxIndex })
  return new TransactionInstruction({
    programId: programId(),
    keys: [
      { pubkey: user, isSigner: true, isWritable: true },
      { pubkey: configPda()[0], isSigner: false, isWritable: false },
      { pubkey: drop, isSigner: false, isWritable: false },
      { pubkey: bondEscrowPda(drop, user)[0], isSigner: false, isWritable: true },
      { pubkey: claimReceiptPda(drop, user)[0], isSigner: false, isWritable: false },
      { pubkey: SYSVAR_INSTRUCTIONS_PUBKEY, isSigner: false, isWritable: false },
      { pubkey: SystemProgram.programId, isSigner: false, isWritable: false },
    ],
    data,
  })
}

export interface RefundHumanityBondArgs {
  staker: PublicKey | string
  /** The Drop account address the bond was staked against. */
  drop: PublicKey | string
}

export function buildRefundHumanityBondInstruction(args: RefundHumanityBondArgs): TransactionInstruction {
  const staker = toPublicKey(args.staker)
  const drop = toPublicKey(args.drop)
  const data = ixCoder.encode('refund_humanity_bond', {})
  return new TransactionInstruction({
    programId: programId(),
    keys: [
      { pubkey: staker, isSigner: true, isWritable: true },
      { pubkey: configPda()[0], isSigner: false, isWritable: false },
      { pubkey: bondEscrowPda(drop, staker)[0], isSigner: false, isWritable: true },
    ],
    data,
  })
}

// Cashback builders (R11).
export interface CloseDropArgs {
  creator: PublicKey | string
  /** The Drop account address. */
  drop: PublicKey | string
}

export function buildCloseDropInstruction(args: CloseDropArgs): TransactionInstruction {
  const creator = toPublicKey(args.creator)
  const drop = toPublicKey(args.drop)
  return new TransactionInstruction({
    programId: programId(),
    keys: [
      { pubkey: creator, isSigner: true, isWritable: true },
      { pubkey: drop, isSigner: false, isWritable: true },
      { pubkey: vaultPda(drop)[0], isSigner: false, isWritable: false },
    ],
    data: ixCoder.encode('close_drop', {}),
  })
}

export interface ClaimCashbackArgs {
  user: PublicKey | string
  /** The Drop account address. */
  drop: PublicKey | string
}

export function buildClaimCashbackInstruction(args: ClaimCashbackArgs): TransactionInstruction {
  const user = toPublicKey(args.user)
  const drop = toPublicKey(args.drop)
  return new TransactionInstruction({
    programId: programId(),
    keys: [
      { pubkey: user, isSigner: true, isWritable: true },
      { pubkey: drop, isSigner: false, isWritable: true },
      { pubkey: vaultPda(drop)[0], isSigner: false, isWritable: true },
      { pubkey: claimReceiptPda(drop, user)[0], isSigner: false, isWritable: true },
      { pubkey: SystemProgram.programId, isSigner: false, isWritable: false },
    ],
    data: ixCoder.encode('claim_cashback', {}),
  })
}

export interface WithdrawCashbackArgs {
  creator: PublicKey | string
  /** The Drop account address. */
  drop: PublicKey | string
}

export function buildWithdrawCashbackInstruction(args: WithdrawCashbackArgs): TransactionInstruction {
  const creator = toPublicKey(args.creator)
  const drop = toPublicKey(args.drop)
  return new TransactionInstruction({
    programId: programId(),
    keys: [
      { pubkey: creator, isSigner: true, isWritable: true },
      { pubkey: drop, isSigner: false, isWritable: true },
      { pubkey: vaultPda(drop)[0], isSigner: false, isWritable: true },
      { pubkey: SystemProgram.programId, isSigner: false, isWritable: false },
    ],
    data: ixCoder.encode('withdraw_cashback', {}),
  })
}
