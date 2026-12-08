import 'server-only'
import { readBodyText } from '@/lib/body'
import { revalidateTag } from 'next/cache'
import type { NextRequest } from 'next/server'
import { z } from 'zod'
import { auth } from '@/auth'
import { guardRate } from '@/lib/api-guard'
import { dbTry, StoreUnavailableError } from '@/lib/db'
import { isPendingExpired, publishMatches } from '@/lib/drops'
import { log } from '@/lib/log'
import { emitMcpEvent } from '@/lib/mcp-events'
import { fetchDrop } from '@/lib/program-client'
import { apiError, errorResponse, newRequestId } from '@/lib/request'
import { getConnection } from '@/lib/solana-server'

const MAX_BODY_BYTES = 8192
const NO_STORE = { 'Cache-Control': 'no-store' } as const
const bodySchema = z.object({ signature: z.string().min(64).max(100) }).strict()

/** Publishes a PENDING Drop once the on-chain Drop_Account matches the stored metadata (R14.4). */
export async function POST(request: NextRequest, ctx: { params: Promise<{ id: string }> }): Promise<Response> {
  const requestId = await newRequestId()
  try {
    const { id } = await ctx.params
    const session = await auth()
    const wallet = session?.user?.walletAddress
    if (!session?.user?.id || !wallet) {
      return apiError(requestId, 'unauthorized', 401, 'Sign in with your wallet to continue.', NO_STORE)
    }
    {
      const limited = await guardRate(requestId, 'drops-confirm-wallet', wallet, 30, 3600)
      if (limited) return limited
    }

    const text = await readBodyText(request, MAX_BODY_BYTES)
    if (text === null) return apiError(requestId, 'body_too_large', 413, 'Request body is too large.')
    let json: unknown
    try {
      json = JSON.parse(text)
    } catch {
      return apiError(requestId, 'invalid_body', 400, 'Request body must be valid JSON.', NO_STORE)
    }
    const parsed = bodySchema.safeParse(json)
    if (!parsed.success) {
      return apiError(requestId, 'invalid_body', 400, 'Request body must be { "signature": string }.', NO_STORE)
    }

    const found = await dbTry('drops.confirm.find', async () => {
      const { prisma } = await import('@/lib/prisma')
      return prisma.drop.findUnique({ where: { id } })
    })
    if (!found.ok) throw found.error
    const drop = found.value
    // Same response for missing and not-yours, so ids cannot be probed.
    if (!drop || drop.creatorWallet !== wallet || drop.status === 'DELETED') {
      return apiError(requestId, 'not_found', 404, 'Drop not found.', NO_STORE)
    }
    if (drop.status === 'PUBLISHED') {
      return Response.json({ requestId, id, slug: drop.slug, status: 'PUBLISHED' }, { headers: NO_STORE })
    }
    if (drop.status !== 'PENDING' || isPendingExpired(drop, new Date())) {
      return apiError(requestId, 'not_pending', 409, 'This drop can no longer be published. Create it again.', NO_STORE)
    }

    let onchain
    try {
      onchain = await fetchDrop(wallet, drop.slug, getConnection())
    } catch (err) {
      log.error('drop_confirm_rpc', { event: 'drop_confirm_rpc', requestId, dropId: id, err })
      return apiError(requestId, 'chain_unavailable', 503, 'Could not read the network. Try again shortly.', {
        ...NO_STORE,
        'Retry-After': '10',
      })
    }
    if (!onchain) {
      return apiError(requestId, 'not_on_chain', 409, 'The transaction is not confirmed yet. Try again in a moment.', {
        ...NO_STORE,
        'Retry-After': '5',
      })
    }

    const check = publishMatches(onchain, {
      creatorWallet: drop.creatorWallet,
      slug: drop.slug,
      type: drop.type,
      basePriceLamports: drop.basePriceLamports,
      maxSupply: drop.maxSupply,
      gatedContentHash: drop.gatedContentHash,
    })
    if (!check.ok) {
      log.warn('drop_publish_mismatch', { event: 'drop_publish_mismatch', requestId, dropId: id, mismatches: check.mismatches })
      return apiError(requestId, 'chain_mismatch', 409, 'The on-chain drop does not match what you entered.', NO_STORE)
    }

    const publishedAt = new Date()
    const updated = await dbTry('drops.confirm.publish', async () => {
      const { prisma } = await import('@/lib/prisma')
      return prisma.drop.updateMany({
        where: { id, status: 'PENDING' },
        data: {
          status: 'PUBLISHED',
          publishedAt,
          pendingExpiresAt: null,
          onchainAddress: onchain.address.toBase58(),
          createTx: parsed.data.signature,
        },
      })
    })
    if (!updated.ok) {
      const code = (updated.error.cause as { code?: string } | undefined)?.code
      if (code === 'P2002') {
        return apiError(requestId, 'conflict', 409, 'That transaction is already linked to another drop.', NO_STORE)
      }
      throw updated.error
    }

    if (updated.value.count === 1) {
      emitMcpEvent('drop.published', {
        dropSlug: drop.slug,
        title: drop.title,
        type: drop.type,
        creatorWallet: drop.creatorWallet,
        maxSupply: drop.maxSupply,
        basePriceLamports: drop.basePriceLamports.toString(),
        onchainAddress: onchain.address.toBase58(),
        publishedAt: publishedAt.toISOString(),
      })
    }

    revalidateTag(`drop:${drop.slug}`, 'max')
    revalidateTag('drops', 'max')
    log.info('drop_published', { event: 'drop_published', requestId, dropId: id, wallet })
    return Response.json({ requestId, id, slug: drop.slug, status: 'PUBLISHED' }, { headers: NO_STORE })
  } catch (err) {
    if (err instanceof StoreUnavailableError) {
      return apiError(requestId, 'service_unavailable', 503, 'The service is unavailable. Try again shortly.', {
        ...NO_STORE,
        'Retry-After': '30',
      })
    }
    return errorResponse(requestId, err)
  }
}
