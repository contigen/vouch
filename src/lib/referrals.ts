import 'server-only'

import { randomInt } from 'node:crypto'
import { PublicKey } from '@solana/web3.js'
import { VERDICT_CODE } from './attestation'
import { dbTry, StoreUnavailableError } from './db'
import { fetchClaimReceipt } from './program-client'
import { getConnection } from './solana-server'

/** Referral rules (R4.8 to R4.10, design "Referrals"). */
export const REFERRAL_CODE_LENGTH = 10
/** Crockford base 32: no I, L, O or U, so codes survive being read aloud or retyped. */
export const REFERRAL_ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ'
export const REFERRAL_TTL_MS = 7 * 24 * 60 * 60 * 1000
export const DEFAULT_REFERRALS_PER_HUMAN = 2

export function generateReferralCode(): string {
  let out = ''
  for (let i = 0; i < REFERRAL_CODE_LENGTH; i++)
    out += REFERRAL_ALPHABET[randomInt(REFERRAL_ALPHABET.length)]
  return out
}

/** Upper-cases, strips spaces and dashes, and returns null unless the result is a well formed code. */
export function normalizeReferralCode(input: string): string | null {
  const code = input.toUpperCase().replace(/[\s-]/g, '')
  if (code.length !== REFERRAL_CODE_LENGTH) return null
  for (const ch of code) if (!REFERRAL_ALPHABET.includes(ch)) return null
  return code
}

export interface ReferralDropRow {
  id: string
  onchainAddress: string | null
  referralsPerHuman: number
  status: string
}

export interface IssuedReferral {
  code: string
  expiresAt: Date
}

export type IssueReferralResult =
  | { status: 'ok'; referral: IssuedReferral }
  | { status: 'drop_not_found' }
  | { status: 'not_eligible' }
  | { status: 'limit_reached'; limit: number }

export interface ReferralStore {
  loadDrop(slug: string): Promise<ReferralDropRow | null>
  /** Verdict code of the wallet's on-chain Claim_Receipt for the Drop, or null when there is none. */
  receiptVerdict(dropAddress: string, wallet: string): Promise<number | null>
  /** Creates the code only if the issuer has fewer than `limit` codes for the Drop. Atomic. Null when at the limit. */
  createWithinLimit(input: {
    dropId: string
    issuerWallet: string
    code: string
    expiresAt: Date
    limit: number
  }): Promise<IssuedReferral | null>
  /**
   * Atomically moves an unexpired code of this Drop from UNUSED (or a lapsed or own reservation)
   * to RESERVED for the wallet. True when exactly one row changed.
   */
  reserve(input: {
    code: string
    dropId: string
    wallet: string
    until: Date
    now: Date
  }): Promise<boolean>
  /** Returns this wallet's reservation to UNUSED. */
  release(input: {
    code: string
    dropId: string
    wallet: string
  }): Promise<void>
  /** Marks the wallet's reserved code CONSUMED. True when a code was consumed. */
  consume(input: {
    dropId: string
    wallet: string
    now: Date
  }): Promise<boolean>
}

/** Issues a code. Only a wallet with a VERIFIED_HUMAN receipt on the Drop (read from chain) may issue (R4.8, R4.10). */
export async function issueReferral(
  args: { wallet: string; dropSlug: string; now?: Date },
  store: ReferralStore = defaultReferralStore(),
): Promise<IssueReferralResult> {
  const drop = await store.loadDrop(args.dropSlug)
  if (!drop || !drop.onchainAddress || drop.status === 'PENDING')
    return { status: 'drop_not_found' }

  const verdict = await store.receiptVerdict(drop.onchainAddress, args.wallet)
  if (verdict !== VERDICT_CODE.HUMAN) return { status: 'not_eligible' }

  const limit = drop.referralsPerHuman
  const now = args.now ?? new Date()
  const referral = await store.createWithinLimit({
    dropId: drop.id,
    issuerWallet: args.wallet,
    code: generateReferralCode(),
    expiresAt: new Date(now.getTime() + REFERRAL_TTL_MS),
    limit,
  })
  return referral
    ? { status: 'ok', referral }
    : { status: 'limit_reached', limit }
}

/**
 * A code is accepted only if it is unused (or its reservation lapsed), unexpired, and belongs to
 * this Drop. The issuer's VERIFIED_HUMAN receipt was checked when the code was issued (R4.8).
 */
export async function reserveReferral(
  args: {
    code: string
    dropId: string
    wallet: string
    until: Date
    now?: Date
  },
  store: ReferralStore = defaultReferralStore(),
): Promise<boolean> {
  const code = normalizeReferralCode(args.code)
  if (!code) return false
  return store.reserve({
    code,
    dropId: args.dropId,
    wallet: args.wallet,
    until: args.until,
    now: args.now ?? new Date(),
  })
}

export async function releaseReferral(
  args: { code: string; dropId: string; wallet: string },
  store: ReferralStore = defaultReferralStore(),
): Promise<void> {
  const code = normalizeReferralCode(args.code)
  if (code)
    await store.release({ code, dropId: args.dropId, wallet: args.wallet })
}

export async function consumeReferral(
  args: { dropId: string; wallet: string; now?: Date },
  store: ReferralStore = defaultReferralStore(),
): Promise<boolean> {
  return store.consume({
    dropId: args.dropId,
    wallet: args.wallet,
    now: args.now ?? new Date(),
  })
}

async function run<T>(
  op: string,
  fn: (prisma: typeof import('./prisma').prisma) => Promise<T>,
): Promise<T> {
  const res = await dbTry(op, async () => fn((await import('./prisma')).prisma))
  if (!res.ok) throw res.error
  return res.value
}

const SERIALIZATION_FAILURE = 'P2034'

export function defaultReferralStore(): ReferralStore {
  return {
    loadDrop: slug =>
      run('referrals.loadDrop', async prisma => {
        const row = await prisma.drop.findUnique({
          where: { slug },
          select: {
            id: true,
            onchainAddress: true,
            referralsPerHuman: true,
            status: true,
            deletedAt: true,
          },
        })
        if (!row || row.deletedAt) return null
        return {
          id: row.id,
          onchainAddress: row.onchainAddress,
          referralsPerHuman: row.referralsPerHuman,
          status: row.status,
        }
      }),

    receiptVerdict: async (dropAddress, wallet) => {
      const connection = getConnection()
      const receipt = await fetchClaimReceipt(
        new PublicKey(dropAddress),
        new PublicKey(wallet),
        connection,
      )
      return receipt ? receipt.verdict : null
    },

    createWithinLimit: async input => {
      // Serializable so two concurrent requests cannot both pass the count check.
      for (let attempt = 0; ; attempt++) {
        try {
          return await run('referrals.create', prisma =>
            prisma.$transaction(
              async tx => {
                const issued = await tx.referral.count({
                  where: {
                    dropId: input.dropId,
                    issuerWallet: input.issuerWallet,
                  },
                })
                if (issued >= input.limit) return null
                const row = await tx.referral.create({
                  data: {
                    code: input.code,
                    dropId: input.dropId,
                    issuerWallet: input.issuerWallet,
                    expiresAt: input.expiresAt,
                  },
                  select: { code: true, expiresAt: true },
                })
                return row
              },
              { isolationLevel: 'Serializable' },
            ),
          )
        } catch (err) {
          const code =
            err instanceof StoreUnavailableError
              ? (err.cause as { code?: string } | undefined)?.code
              : undefined
          if (code === SERIALIZATION_FAILURE && attempt < 2) continue
          throw err
        }
      }
    },

    reserve: input =>
      run('referrals.reserve', async prisma => {
        const res = await prisma.referral.updateMany({
          where: {
            code: input.code,
            dropId: input.dropId,
            expiresAt: { gt: input.now },
            OR: [
              { status: 'UNUSED' },
              { status: 'RESERVED', reservedUntil: { lt: input.now } },
              // The same wallet retrying its own prepare call.
              { status: 'RESERVED', reservedFor: input.wallet },
            ],
          },
          data: {
            status: 'RESERVED',
            reservedFor: input.wallet,
            reservedUntil: input.until,
          },
        })
        return res.count === 1
      }),

    release: input =>
      run('referrals.release', async prisma => {
        await prisma.referral.updateMany({
          where: {
            code: input.code,
            dropId: input.dropId,
            status: 'RESERVED',
            reservedFor: input.wallet,
          },
          data: { status: 'UNUSED', reservedFor: null, reservedUntil: null },
        })
      }),

    consume: input =>
      run('referrals.consume', async prisma => {
        const res = await prisma.referral.updateMany({
          where: {
            dropId: input.dropId,
            status: 'RESERVED',
            reservedFor: input.wallet,
          },
          data: {
            status: 'CONSUMED',
            consumedByWallet: input.wallet,
            consumedAt: input.now,
          },
        })
        return res.count > 0
      }),
  }
}
