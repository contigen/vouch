import 'server-only'

import {
  ComputeBudgetProgram,
  PublicKey,
  Transaction,
  VersionedTransaction,
} from '@solana/web3.js'
import {
  buildEd25519Instruction,
  CLUSTER,
  issueAttestation,
} from './attestation'
import { errorCopy } from './copy'
import { dbTry, StoreUnavailableError } from './db'
import {
  CLAIM_RECEIPT_SPACE,
  formatSol,
  hasSufficientFunds,
  totalRequirement,
  type FundsInput,
} from './funds'
import { log } from './log'
import { decideOffer, type DropType, type Offer } from './offer'
import { POLICY } from './policy'
import { releaseReferral, reserveReferral } from './referrals'
import {
  buildClaimVerifiedInstruction,
  buildStakeHumanityBondInstruction,
  fetchClaimReceipt,
  fetchDropByAddress,
  type ClaimReceiptState,
  type DropState,
} from './program-client'
import {
  getBalanceLamports,
  programId,
  rentExemptLamports,
  withRpcRetry,
  COMMITMENT,
} from './solana'
import { getConnection } from './solana-server'
import {
  isValidWallet,
  verifyWallet,
  type ProofSource,
  type VerifyResult,
} from './verify'

export interface ClaimPipelineArgs {
  wallet: string
  dropSlug: string
  source: Extract<ProofSource, 'WEB' | 'BLINK'>
  requestId: string
  ipHash: string
  userId?: string
  /** Optional referral code. Only used for a NEW_EXPLORER, ignored otherwise. */
  referralCode?: string
}

export interface ClaimPrepared {
  status: 'ok'
  /** Unsigned legacy transaction, base64. The wallet is the fee payer. */
  transactionBase64: string
  /** Plain English explanation of what the wallet will pay and why. */
  message: string
  offer: Offer
  proofId: string
  /** ISO 8601. The attestation, and so the transaction, stops working after this time. */
  expiresAt: string
}

export type ClaimRefusalReason =
  | 'invalid_wallet'
  | 'drop_not_found'
  | 'closed'
  | 'sold_out'
  | 'already_claimed'
  | 'insufficient_funds'
  | 'unsupported_offer'
  | 'invalid_referral'
  | 'busy'
  | 'rate_limited'
  | 'unavailable'

export interface ClaimRefused {
  status: 'refused'
  reason: ClaimRefusalReason
  /** Plain English. Safe to show to the user. */
  message: string
  retryAfterSeconds?: number
}

export type ClaimResult = ClaimPrepared | ClaimRefused

/** The Drop row fields the pipeline needs. */
export interface DropRow {
  id: string
  slug: string
  type: DropType
  status: 'PENDING' | 'PUBLISHED' | 'CLOSED' | string
  onchainAddress: string | null
}

export interface SimulationOutcome {
  err: unknown
  logs: string[] | null
}

export interface ClaimDeps {
  /** Returns null when the Drop is unknown. Throws `StoreUnavailableError` on database failure. */
  loadDrop(slug: string): Promise<DropRow | null>
  fetchDrop(address: string): Promise<DropState | null>
  fetchReceipt(
    drop: PublicKey,
    user: PublicKey,
  ): Promise<ClaimReceiptState | null>
  getBalance(wallet: PublicKey): Promise<bigint>
  rent(dataLength: number): Promise<bigint>
  latestBlockhash(): Promise<string>
  /**
   * Dry run of the unsigned transaction (no signature check, current blockhash substituted).
   * `err` is null when the program would accept it.
   */
  simulate(tx: Transaction): Promise<SimulationOutcome>
  verify: typeof verifyWallet
  issue: typeof issueAttestation
  /** Reserves the code for the wallet until `until`. False when the code is not acceptable. */
  reserveReferral(args: {
    code: string
    dropId: string
    wallet: string
    until: Date
  }): Promise<boolean>
  /** Gives a reserved code back after a failed preparation. */
  releaseReferral(args: {
    code: string
    dropId: string
    wallet: string
  }): Promise<void>
}

/** Priority fee on every server-built claim: 1000 micro-lamports per unit, about 250 lamports at 250k units. */
export const COMPUTE_UNIT_PRICE_MICROLAMPORTS = 1000

export function defaultClaimDeps(): ClaimDeps {
  return {
    loadDrop: async slug => {
      const res = await dbTry('claim.loadDrop', async () => {
        const { prisma } = await import('./prisma')
        return prisma.drop.findUnique({
          where: { slug },
          select: {
            id: true,
            slug: true,
            type: true,
            status: true,
            onchainAddress: true,
            deletedAt: true,
          },
        })
      })
      if (!res.ok) throw res.error
      const row = res.value
      if (!row || row.deletedAt) return null
      return {
        id: row.id,
        slug: row.slug,
        type: row.type,
        status: row.status,
        onchainAddress: row.onchainAddress,
      }
    },
    fetchDrop: address => fetchDropByAddress(address, getConnection()),
    fetchReceipt: (drop, user) =>
      fetchClaimReceipt(drop, user, getConnection()),
    getBalance: async wallet =>
      BigInt(await getBalanceLamports(wallet, getConnection())),
    rent: async len => BigInt(await rentExemptLamports(len, getConnection())),
    latestBlockhash: async () =>
      (await withRpcRetry(() => getConnection().getLatestBlockhash(COMMITMENT)))
        .blockhash,
    simulate: async tx => {
      const { value } = await withRpcRetry(() =>
        getConnection().simulateTransaction(
          new VersionedTransaction(tx.compileMessage()),
          {
            sigVerify: false,
            replaceRecentBlockhash: true,
            commitment: COMMITMENT,
          },
        ),
      )
      return { err: value.err, logs: value.logs }
    },
    verify: verifyWallet,
    issue: issueAttestation,
    reserveReferral: a => reserveReferral(a),
    releaseReferral: a => releaseReferral(a),
  }
}

/** Program error code from a simulation error, for example 6011. Undefined for other errors. */
function simulationErrorCode(err: unknown): number | string | undefined {
  const ie = (err as { InstructionError?: [number, unknown] } | null)
    ?.InstructionError
  const detail = ie?.[1]
  if (detail && typeof detail === 'object' && 'Custom' in detail)
    return (detail as { Custom: number }).Custom
  if (typeof detail === 'string') return detail
  if (typeof err === 'string') return err
  return undefined
}

function refuse(
  reason: ClaimRefusalReason,
  message: string,
  retryAfterSeconds?: number,
): ClaimRefused {
  return retryAfterSeconds === undefined
    ? { status: 'refused', reason, message }
    : { status: 'refused', reason, message, retryAfterSeconds }
}

const unavailableRefusal = (): ClaimRefused =>
  refuse('unavailable', errorCopy('verification_unavailable'))

function verifyRefusal(
  r: Exclude<VerifyResult, { status: 'ok' }>,
): ClaimRefused {
  switch (r.status) {
    case 'invalid_wallet':
      return refuse('invalid_wallet', errorCopy('invalid_wallet'))
    case 'busy':
      return refuse(
        'busy',
        errorCopy('busy', { n: r.retryAfterSeconds }),
        r.retryAfterSeconds,
      )
    case 'rate_limited':
      return refuse(
        'rate_limited',
        errorCopy('rate_limited', { n: r.retryAfterSeconds }),
        r.retryAfterSeconds,
      )
    case 'unavailable':
      return unavailableRefusal()
  }
}

/** Plain English explanation of the offer. No jargon, no scores. */
export function offerMessage(
  offer: Offer,
  verdict: 'VERIFIED_HUMAN' | 'NEW_EXPLORER' | 'SUSPECTED_BOT',
): string {
  if (offer.priceClass === 'SURGE') {
    return `You pay ${formatSol(offer.priceLamports)} SOL of test funds, which is 10 times the usual price. This applies because the wallet looks automated.`
  }
  if (offer.bondLamports > 0n) {
    const why =
      verdict === 'NEW_EXPLORER'
        ? 'the wallet looks new'
        : 'the wallet looks automated'
    const price =
      offer.priceLamports > 0n
        ? `${formatSol(offer.priceLamports)} SOL for the pass plus `
        : ''
    return `You pay ${price}${formatSol(offer.bondLamports)} SOL of test funds as a refundable deposit. You get the deposit back after 7 days. This applies because ${why}.`
  }
  if (offer.priceClass === 'FACE_REFERRED') {
    return offer.priceLamports > 0n
      ? `You pay the listed price of ${formatSol(offer.priceLamports)} SOL of test funds, with no deposit. Your referral code covers it.`
      : 'This claim is free, with no deposit. Your referral code covers it.'
  }
  if (offer.priceLamports > 0n) {
    return `You pay the listed price of ${formatSol(offer.priceLamports)} SOL of test funds. This wallet looks like a real person.`
  }
  return 'This claim is free. Your wallet looks like a real person.'
}

/**
 * The single claim preparation path (web and Blink).
 * Fails closed: if the database, RPC or CoinGecko cannot answer, no attestation is issued
 * and no transaction is returned.
 */
export async function runClaimPipeline(
  args: ClaimPipelineArgs,
  deps: ClaimDeps = defaultClaimDeps(),
): Promise<ClaimResult> {
  if (!isValidWallet(args.wallet))
    return refuse('invalid_wallet', errorCopy('invalid_wallet'))
  const wallet = new PublicKey(args.wallet)
  let reserved: { code: string; dropId: string } | undefined
  let prepared = false

  try {
    // 1. Drop row, then the Drop_Account on chain.
    const row = await deps.loadDrop(args.dropSlug)
    if (!row || row.status === 'PENDING' || !row.onchainAddress) {
      return refuse('drop_not_found', "We couldn't find that drop.")
    }
    const chainDrop = await deps.fetchDrop(row.onchainAddress)
    if (!chainDrop)
      return refuse('drop_not_found', "We couldn't find that drop.")
    if (chainDrop.closedAt !== 0n || row.status === 'CLOSED') {
      return refuse('closed', 'This drop is closed.')
    }
    if (chainDrop.claimedCount >= chainDrop.maxSupply) {
      return refuse('sold_out', errorCopy('sold_out'))
    }

    // 2. Already claimed?
    const receipt = await deps.fetchReceipt(chainDrop.address, wallet)
    if (receipt) return refuse('already_claimed', errorCopy('already_claimed'))

    // 3. Verify the wallet.
    const verified = await deps.verify({
      wallet: args.wallet,
      source: args.source,
      requestId: args.requestId,
      ipHash: args.ipHash,
      userId: args.userId,
    })
    if (verified.status !== 'ok') return verifyRefusal(verified)
    const proof = verified.proof
    if (proof.walletAddress !== args.wallet) return unavailableRefusal()

    // 4. Referral, then the offer from the policy table. A code only matters for a NEW_EXPLORER.
    // It is reserved until the attestation (and so the transaction) stops working, plus a
    // minute for confirmation. `claim/confirm` consumes it; a failed preparation releases it.
    let referralValid = false
    if (args.referralCode && proof.verdict === 'NEW_EXPLORER') {
      const until = new Date(
        Date.now() + (POLICY.ATTESTATION_TTL_SECONDS + 60) * 1000,
      )
      referralValid = await deps.reserveReferral({
        code: args.referralCode,
        dropId: row.id,
        wallet: args.wallet,
        until,
      })
      if (!referralValid) {
        return refuse(
          'invalid_referral',
          "That referral code can't be used here. It may be already used, expired or for another drop.",
        )
      }
      reserved = { code: args.referralCode, dropId: row.id }
    }
    const offer = decideOffer(
      proof.verdict,
      row.type,
      chainDrop.basePriceLamports,
      referralValid,
    )

    // 5. Funds: price, rent, fee buffer. Checked before any attestation is issued.
    const [balance, receiptRent] = await Promise.all([
      deps.getBalance(wallet),
      deps.rent(CLAIM_RECEIPT_SPACE),
    ])
    const funds: FundsInput = {
      requiredLamports: offer.requiredLamports,
      receiptRentLamports: receiptRent,
    }
    if (!hasSufficientFunds(balance, funds)) {
      return refuse(
        'insufficient_funds',
        `${errorCopy('insufficient_funds')} You need about ${formatSol(totalRequirement(funds))} SOL.`,
      )
    }

    // 6. Attestation, then the transaction.
    const attestation = await deps.issue({
      programId: programId(),
      cluster: CLUSTER.DEVNET,
      drop: chainDrop.address,
      wallet,
      score: proof.score,
      verdict: proof.verdict,
      priceClass: offer.priceClass,
      requiredLamports: offer.requiredLamports,
      proofId: proof.id,
    })

    const blockhash = await deps.latestBlockhash()
    const tx = new Transaction({ feePayer: wallet, recentBlockhash: blockhash })
    const staking = offer.instructions.includes('stake_humanity_bond')
    // Compute budget first (limit and price, so wallets have less reason to rewrite them), then
    // the ed25519 instruction immediately before the program instructions. The program finds the
    // ed25519 instruction relative to itself, so wallet-inserted instructions do not break it.
    tx.add(
      ComputeBudgetProgram.setComputeUnitLimit({
        units: staking ? 400_000 : 250_000,
      }),
    )
    tx.add(
      ComputeBudgetProgram.setComputeUnitPrice({
        microLamports: COMPUTE_UNIT_PRICE_MICROLAMPORTS,
      }),
    )
    tx.add(
      buildEd25519Instruction(
        attestation.publicKey,
        attestation.signature,
        attestation.message,
      ),
    )
    // Bond shape: [limit, price, ed25519, stake_humanity_bond, claim_verified]. The index
    // argument (2 here) is ignored by the program.
    if (staking) {
      tx.add(
        buildStakeHumanityBondInstruction({
          user: wallet,
          drop: chainDrop.address,
          ed25519IxIndex: 2,
        }),
      )
    }
    tx.add(
      buildClaimVerifiedInstruction({
        user: wallet,
        drop: chainDrop.address,
        creator: chainDrop.creator,
        ed25519IxIndex: 2, // ignored by the program
      }),
    )

    // Never hand out a transaction the program would reject. The nonce row stays unused.
    const sim = await deps.simulate(tx)
    if (sim.err) {
      log.error('claim_simulation_failed', {
        event: 'claim_simulation_failed',
        requestId: args.requestId,
        priceClass: offer.priceClass,
        errorCode: simulationErrorCode(sim.err),
        err: JSON.stringify(sim.err).slice(0, 200),
        logTail: (sim.logs ?? [])
          .slice(-6)
          .map(l => l.replace(/https?:\/\/\S+/g, '<url>').slice(0, 200)),
      })
      return refuse(
        'unavailable',
        "We couldn't prepare this claim just now. Nothing was charged. Try again.",
      )
    }

    const transactionBase64 = tx
      .serialize({ requireAllSignatures: false, verifySignatures: false })
      .toString('base64')

    prepared = true
    return {
      status: 'ok',
      transactionBase64,
      message: offerMessage(offer, proof.verdict),
      offer,
      proofId: proof.id,
      expiresAt: new Date(
        Number(attestation.fields.expiry) * 1000,
      ).toISOString(),
    }
  } catch (cause) {
    // Database, RPC, key or attestation failure: no result, no transaction.
    log.error('claim_pipeline_failed', {
      event: 'claim_pipeline_failed',
      requestId: args.requestId,
      name: cause instanceof Error ? cause.name : 'unknown',
      // Short diagnostic only: URLs (which can carry RPC keys) are stripped.
      detail:
        cause instanceof Error
          ? cause.message.replace(/https?:\/\/\S+/g, '<url>').slice(0, 120)
          : undefined,
      store: cause instanceof StoreUnavailableError,
    })
    return unavailableRefusal()
  } finally {
    if (reserved && !prepared) {
      // Best effort. If this fails the reservation lapses on its own.
      await deps
        .releaseReferral({ ...reserved, wallet: args.wallet })
        .catch(() => undefined)
    }
  }
}
