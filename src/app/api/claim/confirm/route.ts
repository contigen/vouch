import 'server-only'
import type { NextRequest } from 'next/server'
import { readBodyText } from '@/lib/body'
import { PublicKey } from '@solana/web3.js'
import { z } from 'zod'
import { auth } from '@/auth'
import { PRICE_CLASS_CODE, VERDICT_CODE } from '@/lib/attestation'
import { errorCopy } from '@/lib/copy'
import { dbTry } from '@/lib/db'
import { log } from '@/lib/log'
import { emitMcpEvent } from '@/lib/mcp-events'
import { fetchClaimReceipt, fetchDropByAddress } from '@/lib/program-client'
import { consumeReferral } from '@/lib/referrals'
import { apiError, errorResponse, newRequestId } from '@/lib/request'
import { programId } from '@/lib/solana'
import { getConnection } from '@/lib/solana-server'

const MAX_BODY_BYTES = 4096
const NO_STORE = { 'Cache-Control': 'no-store' } as const

/** A base58 Solana signature is 64 bytes, 86 to 88 characters. */
const bodySchema = z
  .object({
    dropSlug: z.string().min(1).max(64),
    signature: z.string().regex(/^[1-9A-HJ-NP-Za-km-z]{80,90}$/),
  })
  .strict()

const verdictFromCode = (code: number) =>
  code === VERDICT_CODE.BOT
    ? ('SUSPECTED_BOT' as const)
    : code === VERDICT_CODE.EXPLORER
      ? ('NEW_EXPLORER' as const)
      : code === VERDICT_CODE.HUMAN
        ? ('VERIFIED_HUMAN' as const)
        : undefined
const priceClassFromCode = (code: number) =>
  (Object.keys(PRICE_CLASS_CODE) as (keyof typeof PRICE_CLASS_CODE)[]).find(
    k => PRICE_CLASS_CODE[k] === code,
  )

/**
 * Confirms a claim. The client only supplies the transaction signature. Everything
 * returned and stored comes from the chain: the receipt account and the transaction itself.
 */
export async function POST(request: NextRequest): Promise<Response> {
  const requestId = await newRequestId()
  try {
    const session = await auth()
    const userId = session?.user?.id
    const walletAddress = session?.user?.walletAddress
    if (!userId || !walletAddress) {
      return apiError(
        requestId,
        'unauthorized',
        401,
        'Sign in with your wallet to continue.',
        NO_STORE,
      )
    }

    const text = await readBodyText(request, MAX_BODY_BYTES)
    if (text === null)
      return apiError(
        requestId,
        'body_too_large',
        413,
        'Request body is too large.',
      )
    let json: unknown
    try {
      json = JSON.parse(text)
    } catch {
      return apiError(
        requestId,
        'invalid_body',
        400,
        'Request body must be valid JSON.',
        NO_STORE,
      )
    }
    const parsed = bodySchema.safeParse(json)
    if (!parsed.success) {
      return apiError(
        requestId,
        'invalid_body',
        400,
        'Request body must be { "dropSlug": string, "signature": string }.',
        NO_STORE,
      )
    }
    const { dropSlug, signature } = parsed.data
    const wallet = new PublicKey(walletAddress)

    const rowRes = await dbTry('claim.confirm.loadDrop', async () => {
      const { prisma } = await import('@/lib/prisma')
      return prisma.drop.findUnique({
        where: { slug: dropSlug },
        select: {
          id: true,
          slug: true,
          title: true,
          onchainAddress: true,
          deletedAt: true,
        },
      })
    })
    if (!rowRes.ok) {
      return apiError(
        requestId,
        'service_unavailable',
        503,
        errorCopy('service_unavailable'),
        {
          ...NO_STORE,
          'Retry-After': '30',
        },
      )
    }
    const row = rowRes.value
    if (!row || row.deletedAt || !row.onchainAddress) {
      return apiError(
        requestId,
        'drop_not_found',
        404,
        "We couldn't find that drop.",
        NO_STORE,
      )
    }

    // Chain is the source of truth.
    const connection = getConnection()
    const chainDrop = await fetchDropByAddress(row.onchainAddress, connection)
    if (!chainDrop) {
      return apiError(
        requestId,
        'drop_not_found',
        404,
        "We couldn't find that drop.",
        NO_STORE,
      )
    }
    const receipt = await fetchClaimReceipt(
      chainDrop.address,
      wallet,
      connection,
    )
    if (!receipt) {
      return apiError(
        requestId,
        'not_confirmed',
        409,
        "We can't see your claim on the network yet. Wait a few seconds and try again.",
        { ...NO_STORE, 'Retry-After': '3' },
      )
    }

    // The signature must be a successful transaction paid for by this wallet that called Vouch.
    const tx = await connection.getTransaction(signature, {
      commitment: 'confirmed',
      maxSupportedTransactionVersion: 0,
    })
    if (!tx || tx.meta?.err) {
      return apiError(
        requestId,
        'not_confirmed',
        409,
        "We can't see your claim on the network yet. Wait a few seconds and try again.",
        { ...NO_STORE, 'Retry-After': '3' },
      )
    }
    const keys = tx.transaction.message.getAccountKeys().staticAccountKeys
    if (!keys[0]?.equals(wallet) || !keys.some(k => k.equals(programId()))) {
      return apiError(
        requestId,
        'signature_mismatch',
        400,
        "That transaction isn't your claim.",
        NO_STORE,
      )
    }

    const verdict = verdictFromCode(receipt.verdict)
    const priceClass = priceClassFromCode(receipt.priceClass)
    if (!verdict || !priceClass) {
      log.error('claim_confirm_bad_receipt', {
        event: 'claim_confirm_bad_receipt',
        requestId,
      })
      return apiError(
        requestId,
        'service_unavailable',
        503,
        errorCopy('service_unavailable'),
        NO_STORE,
      )
    }
    const confirmedAt = new Date(Number(receipt.claimedAt) * 1000)

    const saved = await dbTry('claim.confirm.store', async () => {
      const { prisma } = await import('@/lib/prisma')
      const existing = await prisma.claimRecord.findUnique({
        where: { dropId_walletAddress: { dropId: row.id, walletAddress } },
      })
      if (existing) return existing
      const attestation = await prisma.attestation.findFirst({
        where: {
          walletAddress,
          dropAddress: chainDrop.address.toBase58(),
          claim: null,
          issuedAt: { lte: new Date(confirmedAt.getTime() + 60_000) },
        },
        orderBy: { issuedAt: 'desc' },
        select: { id: true },
      })
      return prisma.claimRecord.create({
        data: {
          dropId: row.id,
          walletAddress,
          attestationId: attestation?.id ?? null,
          verdict,
          priceClass,
          receiptAddress: receipt.address.toBase58(),
          txSignature: signature,
          paidLamports: receipt.paidLamports,
          confirmedAt,
        },
      })
    })
    // A referred claim uses up the code reserved for this wallet. Idempotent, and a failure here
    // must not hide a claim that already happened on chain.
    if (saved.ok && priceClass === 'FACE_REFERRED') {
      try {
        await consumeReferral({ dropId: row.id, wallet: walletAddress })
      } catch {
        log.error('referral_consume_failed', {
          event: 'referral_consume_failed',
          requestId,
        })
      }
    }
    if (!saved.ok) {
      return apiError(
        requestId,
        'service_unavailable',
        503,
        errorCopy('service_unavailable'),
        {
          ...NO_STORE,
          'Retry-After': '30',
        },
      )
    }

    const claimPayload = {
      dropSlug: row.slug,
      title: row.title,
      receiptAddress: receipt.address.toBase58(),
      wallet: walletAddress,
      verdict,
      priceClass,
      isSurge: receipt.isSurge,
      paidLamports: receipt.paidLamports.toString(),
      claimedAt: confirmedAt.toISOString(),
      txSignature: saved.value.txSignature,
    }

    emitMcpEvent('drop.claimed', claimPayload)
    if (receipt.isSurge || verdict === 'SUSPECTED_BOT') {
      emitMcpEvent('bot.surged', {
        dropSlug: claimPayload.dropSlug,
        title: claimPayload.title,
        wallet: claimPayload.wallet,
        priceClass: claimPayload.priceClass,
        paidLamports: claimPayload.paidLamports,
        receiptAddress: claimPayload.receiptAddress,
        txSignature: claimPayload.txSignature,
        claimedAt: claimPayload.claimedAt,
      })
    }

    return Response.json(
      {
        requestId,
        claim: claimPayload,
      },
      { headers: NO_STORE },
    )
  } catch (err) {
    return errorResponse(requestId, err)
  }
}
