import 'server-only'
import { randomBytes } from 'node:crypto'
import { CredentialsSignin } from 'next-auth'
import bs58 from 'bs58'
import nacl from 'tweetnacl'
import { z } from 'zod'
import { resolveSiwsAuthority, siwsHostInput } from '@/lib/env'
import { prisma } from '@/lib/prisma'
import type { SiwsErrorCode } from '@/lib/copy'

/** Sign-in nonce lifetime. Requirement 1.1 allows at most 5 minutes. */
export const NONCE_TTL_MS = 5 * 60 * 1000

export const SIWS_STATEMENT =
  'Sign in to Vouch. This proves you own this wallet. It costs nothing and cannot move funds.'

/** Auth.js error whose `code` reaches the client and maps to plain copy. */
export class SiwsError extends CredentialsSignin {
  constructor(code: SiwsErrorCode) {
    super(code)
    this.code = code
  }
}

export type SignInMessageParams = {
  domain: string
  origin: string
  address: string
  nonce: string
  issuedAt: Date
  expiresAt: Date
  /** Optional SIWS `Resources` lines. The widget flow binds the host site and origin here. */
  resources?: readonly string[]
}

/** Pure builder for the exact text the wallet signs. */
export function buildSignInMessage(p: SignInMessageParams): string {
  const lines = [
    `${p.domain} wants you to sign in with your Solana account:`,
    p.address,
    '',
    SIWS_STATEMENT,
    '',
    `URI: ${p.origin}`,
    'Version: 1',
    `Nonce: ${p.nonce}`,
    `Issued At: ${p.issuedAt.toISOString()}`,
    `Expiration Time: ${p.expiresAt.toISOString()}`,
  ]
  if (p.resources && p.resources.length > 0) {
    lines.push('Resources:', ...p.resources.map(r => `- ${r}`))
  }
  return lines.join('\n')
}

/** Resource lines that tie a widget sign-in to one site key and one host origin. */
export function widgetResources(site: string, hostOrigin: string): string[] {
  return [`vouch-widget-site: ${site}`, `vouch-widget-origin: ${hostOrigin}`]
}

/** Domain and origin for this request. A rejected host maps to service_unavailable. */
type HeaderSource = { get(name: string): string | null }

function authorityFor(headers?: HeaderSource | null) {
  try {
    return resolveSiwsAuthority(siwsHostInput(headers))
  } catch {
    throw new SiwsError('service_unavailable')
  }
}

function decodeBase58(value: string): Uint8Array | null {
  try {
    return bs58.decode(value)
  } catch {
    return null
  }
}

const addressSchema = z.string().refine(v => decodeBase58(v)?.length === 32, {
  message: 'invalid address',
})

export function isValidAddress(value: string): boolean {
  return addressSchema.safeParse(value).success
}

export type IssuedNonce = { nonce: string; message: string; expiresAt: string }

/** Stores a single-use nonce for `address` and returns the message to sign. */
export async function issueNonce(
  address: string,
  now: Date = new Date(),
  headers?: HeaderSource | null,
  resources?: readonly string[],
): Promise<IssuedNonce> {
  if (!isValidAddress(address)) throw new SiwsError('nonce_wrong_wallet')
  const { domain, origin } = authorityFor(headers)
  const nonce = randomBytes(16).toString('hex')
  const issuedAt = now
  const expiresAt = new Date(now.getTime() + NONCE_TTL_MS)
  try {
    await prisma.authNonce.create({
      data: { nonce, walletAddress: address, issuedAt, expiresAt },
    })
  } catch {
    throw new SiwsError('service_unavailable')
  }
  const message = buildSignInMessage({
    domain,
    origin,
    address,
    nonce,
    issuedAt,
    expiresAt,
    resources,
  })
  return { nonce, message, expiresAt: expiresAt.toISOString() }
}

const credentialsSchema = z.object({
  address: addressSchema,
  nonce: z.string().regex(/^[0-9a-f]{32}$/),
  signature: z.string().refine(v => {
    if (!/^[A-Za-z0-9+/]+={0,2}$/.test(v)) return false
    return Buffer.from(v, 'base64').length === 64
  }),
})
// Auth.js also passes csrfToken, callbackUrl and json to authorize(). Unknown keys are dropped, not rejected.

export type VerifiedUser = { id: string; walletAddress: string }

/**
 * Verifies a signed nonce and consumes it. Returns the wallet address. Creates no user and no session.
 * Order: parse, load nonce, wallet, expiry, rebuild message, verify signature, atomic consume.
 * The nonce is consumed only after the signature is valid. `resources` must match what was
 * issued, so a nonce signed for one flow or widget site cannot be used for another.
 */
export async function verifySignedNonce(
  raw: unknown,
  now: Date = new Date(),
  headers?: HeaderSource | null,
  resources?: readonly string[],
): Promise<string> {
  const parsed = credentialsSchema.safeParse(raw)
  if (!parsed.success) throw new SiwsError('signature_invalid')
  const { address, nonce, signature } = parsed.data

  let row
  try {
    row = await prisma.authNonce.findUnique({ where: { nonce } })
  } catch {
    throw new SiwsError('service_unavailable')
  }
  if (!row) throw new SiwsError('nonce_unknown')
  if (row.walletAddress !== address) throw new SiwsError('nonce_wrong_wallet')
  if (now.getTime() >= row.expiresAt.getTime())
    throw new SiwsError('nonce_expired')
  if (row.consumedAt !== null) throw new SiwsError('nonce_used')

  // The nonce row stores no domain. The message is rebuilt from the same request host.
  const { domain, origin } = authorityFor(headers)
  const message = buildSignInMessage({
    domain,
    origin,
    address,
    nonce: row.nonce,
    issuedAt: row.issuedAt,
    expiresAt: row.expiresAt,
    resources,
  })
  const publicKey = decodeBase58(address)
  const valid =
    publicKey !== null &&
    nacl.sign.detached.verify(
      new TextEncoder().encode(message),
      new Uint8Array(Buffer.from(signature, 'base64')),
      publicKey,
    )
  if (!valid) throw new SiwsError('signature_invalid')

  try {
    const consumed = await prisma.authNonce.updateMany({
      where: {
        id: row.id,
        consumedAt: null,
        expiresAt: { gt: now },
        walletAddress: address,
      },
      data: { consumedAt: now },
    })
    if (consumed.count !== 1) throw new SiwsError('nonce_used')
    return address
  } catch (err) {
    if (err instanceof SiwsError) throw err
    throw new SiwsError('service_unavailable')
  }
}

/** Verifies a signed sign-in message (no resources) and upserts the user for the Auth.js session. */
export async function verifySignIn(
  raw: unknown,
  now: Date = new Date(),
  headers?: HeaderSource | null,
): Promise<VerifiedUser> {
  const address = await verifySignedNonce(raw, now, headers)
  try {
    const user = await prisma.user.upsert({
      where: { walletAddress: address },
      update: { lastSignInAt: now },
      create: { walletAddress: address, lastSignInAt: now },
    })
    return { id: user.id, walletAddress: address }
  } catch {
    throw new SiwsError('service_unavailable')
  }
}
