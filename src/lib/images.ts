import { createHash } from 'node:crypto'
import { prisma } from '@/lib/prisma'

/** Maximum accepted image size in bytes (1 MiB). Requirement 14.11, DD-11. */
export const MAX_IMAGE_BYTES = 1_048_576

export type ImageMime = 'image/png' | 'image/jpeg' | 'image/webp'

export type ImageRejection = 'empty' | 'too_large' | 'unsupported_type'

export type ImageCheck =
  | { ok: true; mime: ImageMime }
  | { ok: false; reason: ImageRejection }

const SHA256_HEX = /^[0-9a-f]{64}$/

/** Detect the image type from magic bytes only; the client-declared type is never trusted. */
export function detectImageMime(bytes: Uint8Array): ImageMime | null {
  if (
    bytes.length >= 8 &&
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47 &&
    bytes[4] === 0x0d &&
    bytes[5] === 0x0a &&
    bytes[6] === 0x1a &&
    bytes[7] === 0x0a
  ) {
    return 'image/png'
  }
  if (
    bytes.length >= 3 &&
    bytes[0] === 0xff &&
    bytes[1] === 0xd8 &&
    bytes[2] === 0xff
  ) {
    return 'image/jpeg'
  }
  // RIFF....WEBP
  if (
    bytes.length >= 12 &&
    bytes[0] === 0x52 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x46 &&
    bytes[8] === 0x57 &&
    bytes[9] === 0x45 &&
    bytes[10] === 0x42 &&
    bytes[11] === 0x50
  ) {
    return 'image/webp'
  }
  return null
}

/** Accept exactly: 1..1,048,576 bytes whose magic bytes are PNG, JPEG or WebP. */
export function validateImage(bytes: Uint8Array): ImageCheck {
  if (bytes.length === 0) return { ok: false, reason: 'empty' }
  if (bytes.length > MAX_IMAGE_BYTES) return { ok: false, reason: 'too_large' }
  const mime = detectImageMime(bytes)
  if (!mime) return { ok: false, reason: 'unsupported_type' }
  return { ok: true, mime }
}

/** Lowercase hex SHA-256, used as the image id. */
export function imageHash(bytes: Uint8Array): string {
  return createHash('sha256').update(bytes).digest('hex')
}

export function isImageHash(value: string): boolean {
  return SHA256_HEX.test(value)
}

export type StoreImageResult =
  | { ok: true; sha256: string; mime: ImageMime; size: number }
  | { ok: false; reason: ImageRejection }

/** Validate and store an image, idempotent by content hash. */
export async function storeImage(bytes: Uint8Array): Promise<StoreImageResult> {
  const check = validateImage(bytes)
  if (!check.ok) return check
  const sha256 = imageHash(bytes)
  const data = Buffer.from(bytes)
  await prisma.dropImage.upsert({
    where: { sha256 },
    create: { sha256, mime: check.mime, size: data.length, bytes: data },
    update: {},
  })
  return { ok: true, sha256, mime: check.mime, size: data.length }
}

/** Load a stored image by content hash, or null if absent or the id is malformed. */
export async function loadImage(
  sha256: string,
): Promise<{ mime: string; bytes: Uint8Array } | null> {
  if (!isImageHash(sha256)) return null
  const row = await prisma.dropImage.findUnique({
    where: { sha256 },
    select: { mime: true, bytes: true },
  })
  return row ? { mime: row.mime, bytes: row.bytes } : null
}

/** URL under which a stored image is served. */
export function imageUrl(sha256: string): string {
  return `/api/images/${sha256}`
}
