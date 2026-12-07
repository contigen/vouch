import 'server-only'
import { PublicKey } from '@solana/web3.js'
import { timingSafeEqual } from 'node:crypto'
import { auth } from '@/auth'
import { guardRate } from '@/lib/api-guard'
import { errorCopy } from '@/lib/copy'
import { decrypt, sha256 } from '@/lib/crypto'
import { dbTry } from '@/lib/db'
import { log } from '@/lib/log'
import { fetchClaimReceipt, fetchDropByAddress } from '@/lib/program-client'
import { apiError, errorResponse, newRequestId } from '@/lib/request'
import { getConnection } from '@/lib/solana-server'

const NO_STORE = { 'Cache-Control': 'no-store' } as const

function forbidden(requestId: string): Response {
  return apiError(
    requestId,
    'forbidden',
    403,
    'Claim this drop to unlock its secret.',
    NO_STORE,
  )
}

function unavailable(requestId: string): Response {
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

/**
 * Releases a Gated_Secret (R16). Only a ClaimReceipt read from Devnet grants access:
 * a Bond_Escrow alone does not (DD-6). Every failure path fails closed and carries no secret.
 */
export async function GET(
  _request: Request,
  { params }: { params: Promise<{ id: string }> },
): Promise<Response> {
  const requestId = await newRequestId()
  try {
    const session = await auth()
    const walletAddress = session?.user?.walletAddress
    if (!session?.user?.id || !walletAddress) {
      return apiError(
        requestId,
        'unauthorized',
        401,
        'Sign in with your wallet to continue.',
        NO_STORE,
      )
    }
    {
      const limited = await guardRate(requestId, 'drops-secret-wallet', walletAddress, 60, 3600)
      if (limited) return limited
    }
    const { id } = await params
    if (!id || id.length > 64) return forbidden(requestId)

    let wallet: PublicKey
    try {
      wallet = new PublicKey(walletAddress)
    } catch {
      return forbidden(requestId)
    }

    const rowRes = await dbTry('drops.secret.load', async () => {
      const { prisma } = await import('@/lib/prisma')
      return prisma.drop.findUnique({
        where: { id },
        select: {
          id: true,
          onchainAddress: true,
          deletedAt: true,
          secretCiphertext: true,
          secretIv: true,
          secretTag: true,
        },
      })
    })
    if (!rowRes.ok) return unavailable(requestId)
    const row = rowRes.value
    if (!row || row.deletedAt || !row.onchainAddress)
      return forbidden(requestId)

    const connection = getConnection()
    const chainDrop = await fetchDropByAddress(row.onchainAddress, connection)
    if (!chainDrop) return forbidden(requestId)
    const receipt = await fetchClaimReceipt(
      chainDrop.address,
      wallet,
      connection,
    )
    if (!receipt) return forbidden(requestId)

    if (!row.secretCiphertext || !row.secretIv || !row.secretTag)
      return forbidden(requestId)

    let secret: string
    try {
      secret = decrypt(
        {
          ciphertext: row.secretCiphertext,
          iv: row.secretIv,
          tag: row.secretTag,
        },
        row.id,
      )
    } catch {
      log.error('secret_decrypt_failed', {
        event: 'secret_decrypt_failed',
        requestId,
        dropId: row.id,
      })
      return unavailable(requestId)
    }

    const digest = sha256(secret)
    if (
      chainDrop.gatedContentHash.length !== digest.length ||
      !timingSafeEqual(digest, Buffer.from(chainDrop.gatedContentHash))
    ) {
      log.error('secret_hash_mismatch', {
        event: 'secret_hash_mismatch',
        requestId,
        dropId: row.id,
      })
      return forbidden(requestId)
    }

    log.info('secret_released', {
      event: 'secret_released',
      requestId,
      dropId: row.id,
      walletAddress,
    })
    return Response.json({ requestId, secret }, { headers: NO_STORE })
  } catch (err) {
    return errorResponse(requestId, err)
  }
}
