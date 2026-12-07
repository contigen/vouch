import 'server-only'
import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto'
import { canonicalJson } from './canonical-json'
import { sha256Hex } from './crypto'
import type { Verdict } from './policy'
import { POLICY } from './policy'

/** Widget result lifetime cap (R20.2). */
export const WIDGET_MAX_TTL_SECONDS = 600

export type WidgetBand = '60-100' | '30-59' | '0-29'

export interface WidgetPayload {
  v: 1
  site: string
  wallet: string
  verdict: Verdict
  band: WidgetBand
  /** Unix seconds. */
  iat: number
  /** Unix seconds. `exp - iat <= 600`. */
  exp: number
  nonce: string
}

/** Coarse score band. The audit trail is never part of a widget result. */
export function bandFor(score: number): WidgetBand {
  if (score >= POLICY.VERIFIED_MIN) return '60-100'
  if (score >= POLICY.EXPLORER_MIN) return '30-59'
  return '0-29'
}

function b64u(data: Uint8Array | string): string {
  return Buffer.from(data).toString('base64url')
}

function macKey(): Buffer {
  const secret = process.env.AUTH_SECRET
  if (!secret) throw new Error('AUTH_SECRET is not set')
  return createHmac('sha256', secret).update('vouch-widget-result-v1').digest()
}

function mac(body: string): string {
  return createHmac('sha256', macKey()).update(body).digest('base64url')
}

/** Builds the payload for a result issued at `nowSeconds`. */
export function buildPayload(args: {
  site: string
  wallet: string
  verdict: Verdict
  score: number
  nowSeconds: number
  ttlSeconds?: number
}): WidgetPayload {
  const ttl = Math.min(args.ttlSeconds ?? WIDGET_MAX_TTL_SECONDS, WIDGET_MAX_TTL_SECONDS)
  return {
    v: 1,
    site: args.site,
    wallet: args.wallet,
    verdict: args.verdict,
    band: bandFor(args.score),
    iat: args.nowSeconds,
    exp: args.nowSeconds + ttl,
    nonce: randomBytes(16).toString('hex'),
  }
}

/** Token is `base64url(canonical payload) "." base64url(HMAC)`. */
export function signPayload(payload: WidgetPayload): { token: string; id: string; signature: string } {
  const body = b64u(canonicalJson(payload))
  const signature = mac(body)
  const token = `${body}.${signature}`
  return { token, id: sha256Hex(token), signature }
}

/** Checks the MAC and returns the payload, or null for a malformed or forged token. */
export function openToken(token: string): WidgetPayload | null {
  if (token.length > 2048) return null
  const parts = token.split('.')
  if (parts.length !== 2) return null
  const [body, sig] = parts as [string, string]
  const expected = Buffer.from(mac(body))
  const given = Buffer.from(sig)
  if (expected.length !== given.length || !timingSafeEqual(expected, given)) return null
  try {
    const p = JSON.parse(Buffer.from(body, 'base64url').toString('utf8')) as WidgetPayload
    if (p.v !== 1 || typeof p.site !== 'string' || typeof p.exp !== 'number') return null
    return p
  } catch {
    return null
  }
}

/** Constant-time compare of a presented site secret against its stored SHA-256 hex. */
export function secretMatches(presented: string, secretHash: string): boolean {
  const a = Buffer.from(sha256Hex(presented))
  const b = Buffer.from(secretHash)
  return a.length === b.length && timingSafeEqual(a, b)
}

/** Normalises an origin to `scheme://host[:port]`, or null if it is not an http(s) origin. */
export function normalizeOrigin(value: string): string | null {
  try {
    const u = new URL(value)
    if (u.protocol !== 'https:' && u.protocol !== 'http:') return null
    return u.origin
  } catch {
    return null
  }
}

/** True when `origin` is registered for the site (R20.7). */
export function originAllowed(origin: string, allowedOrigins: readonly string[]): boolean {
  const o = normalizeOrigin(origin)
  if (!o) return false
  return allowedOrigins.some((a) => normalizeOrigin(a) === o)
}
