import 'server-only'

import {
  createCipheriv,
  createDecipheriv,
  createHash,
  randomBytes,
} from 'node:crypto'

/**
 * Gated_Secret cipher (DD-13, R16.1): AES-256-GCM, key from GATED_SECRET_KEY
 * (base64, 32 bytes), random 12-byte IV per call, drop id as additional
 * authenticated data so a ciphertext cannot be moved to another Drop.
 */

export const SECRET_KEY_VERSION = 1
const IV_BYTES = 12
const TAG_BYTES = 16

export interface EncryptedSecret {
  ciphertext: Buffer<ArrayBuffer>
  iv: Buffer<ArrayBuffer>
  tag: Buffer<ArrayBuffer>
  keyVersion: number
}

/** Reads and validates the key. Error messages name the variable, never its value. */
function loadKey(): Buffer {
  const raw = process.env.GATED_SECRET_KEY
  if (!raw) throw new Error('GATED_SECRET_KEY is not set')
  const key = Buffer.from(raw, 'base64')
  if (key.length !== 32)
    throw new Error('GATED_SECRET_KEY must be a base64-encoded 32-byte key')
  return key
}

export function encrypt(secret: string, dropId: string): EncryptedSecret {
  const iv = randomBytes(IV_BYTES)
  const cipher = createCipheriv('aes-256-gcm', loadKey(), iv)
  cipher.setAAD(Buffer.from(dropId, 'utf8'))
  const ciphertext = Buffer.concat([
    cipher.update(secret, 'utf8'),
    cipher.final(),
  ])
  return {
    ciphertext,
    iv,
    tag: cipher.getAuthTag(),
    keyVersion: SECRET_KEY_VERSION,
  }
}

/** Throws when the key, drop id, IV, tag or ciphertext do not match. Never returns altered plaintext. */
export function decrypt(
  parts: { ciphertext: Uint8Array; iv: Uint8Array; tag: Uint8Array },
  dropId: string,
): string {
  if (parts.iv.length !== IV_BYTES || parts.tag.length !== TAG_BYTES) {
    throw new Error('Invalid encrypted secret')
  }
  const decipher = createDecipheriv('aes-256-gcm', loadKey(), parts.iv, {
    authTagLength: TAG_BYTES,
  })
  decipher.setAAD(Buffer.from(dropId, 'utf8'))
  decipher.setAuthTag(Buffer.from(parts.tag))
  try {
    return Buffer.concat([
      decipher.update(parts.ciphertext),
      decipher.final(),
    ]).toString('utf8')
  } catch {
    throw new Error('Secret decryption failed')
  }
}

/** SHA-256 of the exact UTF-8 secret, the value committed on chain (R14.6). */
export function sha256(data: string | Uint8Array): Buffer {
  return createHash('sha256').update(data).digest()
}

/** Commitment for a Drop: the hash of the exact secret, or of the empty string for passes (null). */
export function gatedContentHash(secret: string | null): Buffer {
  return sha256(secret ?? '')
}

export function sha256Hex(data: string | Uint8Array): string {
  return sha256(data).toString('hex')
}
