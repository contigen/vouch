import 'server-only'
import type { NextRequest } from 'next/server'
import { auth } from '@/auth'
import { encrypt, gatedContentHash as commitment } from '@/lib/crypto'
import { dbTry, StoreUnavailableError } from '@/lib/db'
import {
  countRecentDrops,
  dailyDropLimit,
  dropInputSchema,
  isSlugAvailable,
  pendingExpiry,
  validateDropInput,
  withinDailyLimit,
} from '@/lib/drops'
import { storeImage, type ImageRejection } from '@/lib/images'
import { log } from '@/lib/log'
import { consumeRateLimit } from '@/lib/rate-limit'
import { readBodyBytes, readBodyText } from '@/lib/body'
import { apiError, errorResponse, newRequestId } from '@/lib/request'
import { dropPda } from '@/lib/solana'

const MAX_JSON_BYTES = 8192
/** Multipart carries the 1 MiB image plus the JSON metadata part. */
const MAX_MULTIPART_BYTES = 1_048_576 + 16 * 1024
const RATE_LIMIT = 30
const RATE_WINDOW_SECONDS = 60 * 60
const NO_STORE = { 'Cache-Control': 'no-store' } as const

const IMAGE_MESSAGE: Record<ImageRejection, string> = {
  empty: 'The image file is empty.',
  too_large: 'The image must be 1 MB or smaller.',
  unsupported_type: 'Use a PNG, JPEG or WebP image.',
}

/**
 * Creates a PENDING Drop. Accepts JSON (8 KB limit) or multipart/form-data with a
 * `meta` JSON field and an optional `image` file. The creator is always the session wallet.
 */
export async function POST(request: NextRequest): Promise<Response> {
  const requestId = await newRequestId()
  try {
    const session = await auth()
    const userId = session?.user?.id
    const wallet = session?.user?.walletAddress
    if (!userId || !wallet) {
      return apiError(
        requestId,
        'unauthorized',
        401,
        'Sign in with your wallet to create a drop.',
        NO_STORE,
      )
    }

    const isMultipart = (request.headers.get('content-type') ?? '').startsWith(
      'multipart/form-data',
    )
    const maxBytes = isMultipart ? MAX_MULTIPART_BYTES : MAX_JSON_BYTES
    let metaText: string
    let imageBytes: Uint8Array | null = null
    if (isMultipart) {
      // Capped while streaming, so a body without Content-Length cannot be buffered whole.
      const bytes = await readBodyBytes(request, maxBytes)
      if (bytes === null) {
        return apiError(requestId, 'body_too_large', 413, 'Request body is too large.', NO_STORE)
      }
      let form: FormData
      try {
        form = await new Response(new Blob([bytes as BlobPart]), {
          headers: { 'content-type': request.headers.get('content-type') ?? '' },
        }).formData()
      } catch {
        return apiError(requestId, 'invalid_body', 400, 'Missing drop details.', NO_STORE)
      }
      const meta = form.get('meta')
      if (typeof meta !== 'string') {
        return apiError(requestId, 'invalid_body', 400, 'Missing drop details.', NO_STORE)
      }
      metaText = meta
      const file = form.get('image')
      if (file instanceof File && file.size > 0) {
        if (file.size > maxBytes) {
          return apiError(requestId, 'image_too_large', 413, IMAGE_MESSAGE.too_large, NO_STORE)
        }
        imageBytes = new Uint8Array(await file.arrayBuffer())
      }
    } else {
      const text = await readBodyText(request, maxBytes)
      if (text === null) {
        return apiError(requestId, 'body_too_large', 413, 'Request body is too large.', NO_STORE)
      }
      metaText = text
    }
    if (!isMultipart && Buffer.byteLength(metaText, 'utf8') > MAX_JSON_BYTES) {
      return apiError(
        requestId,
        'body_too_large',
        413,
        'Request body is too large.',
        NO_STORE,
      )
    }
    if (isMultipart && Buffer.byteLength(metaText, 'utf8') > MAX_JSON_BYTES) {
      return apiError(
        requestId,
        'body_too_large',
        413,
        'Drop details are too large.',
        NO_STORE,
      )
    }

    let json: unknown
    try {
      json = JSON.parse(metaText)
    } catch {
      return apiError(
        requestId,
        'invalid_body',
        400,
        'Request body must be valid JSON.',
        NO_STORE,
      )
    }
    const parsed = dropInputSchema.safeParse(json)
    if (!parsed.success) {
      return apiError(
        requestId,
        'invalid_body',
        400,
        'Check the drop details and try again.',
        NO_STORE,
      )
    }
    const validation = validateDropInput(parsed.data)
    if (!validation.ok) {
      return Response.json(
        {
          code: 'validation_failed',
          message: 'Fix the highlighted fields.',
          fields: validation.errors,
          requestId,
        },
        { status: 422, headers: NO_STORE },
      )
    }
    const drop = validation.value

    const rl = await consumeRateLimit({
      scope: 'drops-create-wallet',
      subject: wallet,
      limit: RATE_LIMIT,
      windowSeconds: RATE_WINDOW_SECONDS,
    })
    if (!rl.allowed) {
      return apiError(
        requestId,
        'rate_limited',
        429,
        `Too many requests. Try again in ${rl.retryAfterSeconds} seconds.`,
        {
          ...NO_STORE,
          'Retry-After': String(rl.retryAfterSeconds),
        },
      )
    }

    if (!withinDailyLimit(await countRecentDrops(wallet), dailyDropLimit())) {
      return apiError(
        requestId,
        'daily_limit',
        429,
        'You have reached the daily limit for new drops. Try again tomorrow.',
        NO_STORE,
      )
    }
    if (!(await isSlugAvailable(drop.slug))) {
      return Response.json(
        {
          code: 'validation_failed',
          message: 'That link name is taken.',
          fields: { slug: 'That link name is taken. Try another.' },
          requestId,
        },
        { status: 409, headers: NO_STORE },
      )
    }

    let imageSha256: string | null = null
    if (imageBytes) {
      const stored = await storeImage(imageBytes)
      if (!stored.ok) {
        return Response.json(
          {
            code: 'validation_failed',
            message: IMAGE_MESSAGE[stored.reason],
            fields: { image: IMAGE_MESSAGE[stored.reason] },
            requestId,
          },
          { status: 422, headers: NO_STORE },
        )
      }
      imageSha256 = stored.sha256
    }

    // Only the hash goes on chain. Passes carry no secret, so they commit to the empty string.
    const gatedContentHash = commitment(drop.secret).toString('hex')
    const id = crypto.randomUUID()
    const enc = drop.secret === null ? null : encrypt(drop.secret, id)

    const created = await dbTry('drops.create', async () => {
      const { prisma } = await import('@/lib/prisma')
      return prisma.drop.create({
        data: {
          id,
          slug: drop.slug,
          creatorWallet: wallet,
          creatorId: userId,
          type: drop.type,
          status: 'PENDING',
          title: drop.title,
          description: drop.description,
          imageSha256,
          basePriceLamports: drop.basePriceLamports,
          maxSupply: drop.maxSupply,
          tokenQuotingEnabled: drop.tokenQuotingEnabled,
          gatedContentHash,
          pendingExpiresAt: pendingExpiry(new Date()),
          ...(enc && {
            secretCiphertext: enc.ciphertext,
            secretIv: enc.iv,
            secretTag: enc.tag,
            secretKeyVersion: enc.keyVersion,
          }),
        },
        select: { id: true },
      })
    })
    if (!created.ok) {
      // A unique violation on slug means we lost a race with another creator.
      const code = (created.error.cause as { code?: string } | undefined)?.code
      if (code === 'P2002') {
        return Response.json(
          {
            code: 'validation_failed',
            message: 'That link name is taken.',
            fields: { slug: 'That link name is taken. Try another.' },
            requestId,
          },
          { status: 409, headers: NO_STORE },
        )
      }
      throw created.error
    }

    const [address] = dropPda(wallet, drop.slug)
    log.info('drop_created', {
      event: 'drop_created',
      requestId,
      dropId: id,
      wallet,
    })
    return Response.json(
      {
        requestId,
        id,
        slug: drop.slug,
        gatedContentHash,
        dropAddress: address.toBase58(),
        pda: { programSeeds: ['drop', wallet, drop.slug] },
        imageSha256,
      },
      { status: 201, headers: NO_STORE },
    )
  } catch (err) {
    if (err instanceof StoreUnavailableError) {
      return apiError(
        requestId,
        'service_unavailable',
        503,
        'The service is unavailable. Try again shortly.',
        {
          ...NO_STORE,
          'Retry-After': '30',
        },
      )
    }
    return errorResponse(requestId, err)
  }
}
