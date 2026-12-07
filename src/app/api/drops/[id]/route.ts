import 'server-only'
import { revalidateTag } from 'next/cache'
import type { NextRequest } from 'next/server'
import { auth } from '@/auth'
import { guardRate } from '@/lib/api-guard'
import { dbTry, StoreUnavailableError } from '@/lib/db'
import { log } from '@/lib/log'
import { apiError, errorResponse, newRequestId } from '@/lib/request'

const NO_STORE = { 'Cache-Control': 'no-store' } as const

/** Creator-only delete: removes the stored secret and marks the Drop DELETED (R16.8). */
export async function DELETE(_request: NextRequest, ctx: { params: Promise<{ id: string }> }): Promise<Response> {
  const requestId = await newRequestId()
  try {
    const { id } = await ctx.params
    const session = await auth()
    const wallet = session?.user?.walletAddress
    if (!session?.user?.id || !wallet) {
      return apiError(requestId, 'unauthorized', 401, 'Sign in with your wallet to continue.', NO_STORE)
    }
    {
      const limited = await guardRate(requestId, 'drops-delete-wallet', wallet, 30, 3600)
      if (limited) return limited
    }

    const res = await dbTry('drops.delete', async () => {
      const { prisma } = await import('@/lib/prisma')
      const drop = await prisma.drop.findUnique({ where: { id }, select: { creatorWallet: true, slug: true, status: true } })
      if (!drop || drop.creatorWallet !== wallet) return null
      if (drop.status !== 'DELETED') {
        await prisma.drop.update({
          where: { id },
          data: {
            status: 'DELETED',
            deletedAt: new Date(),
            pendingExpiresAt: null,
            secretCiphertext: null,
            secretIv: null,
            secretTag: null,
            secretKeyVersion: null,
          },
        })
      }
      return drop.slug
    })
    if (!res.ok) throw res.error
    if (res.value === null) {
      return apiError(requestId, 'not_found', 404, 'Drop not found.', NO_STORE)
    }

    revalidateTag(`drop:${res.value}`, 'max')
    revalidateTag('drops', 'max')
    log.info('drop_deleted', { event: 'drop_deleted', requestId, dropId: id, wallet })
    return Response.json({ requestId, id, status: 'DELETED' }, { headers: NO_STORE })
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
