import { z } from 'zod'

const ALPHABET = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz'

/** Decodes base58 into a byte length without needing a dependency. Returns -1 on bad input. */
function base58ByteLength(value: string): number {
  const bytes: number[] = []
  for (const ch of value) {
    let carry = ALPHABET.indexOf(ch)
    if (carry < 0) return -1
    for (let i = 0; i < bytes.length; i++) {
      carry += bytes[i] * 58
      bytes[i] = carry & 0xff
      carry >>= 8
    }
    while (carry > 0) {
      bytes.push(carry & 0xff)
      carry >>= 8
    }
  }
  let zeros = 0
  for (const ch of value) {
    if (ch !== '1') break
    zeros++
  }
  return bytes.length + zeros
}

const required = z.string().min(1)

const positiveInt = (fallback: number) =>
  z
    .string()
    .regex(/^\d+$/)
    .transform(Number)
    .refine((n) => n > 0)
    .optional()
    .transform((n) => n ?? fallback)

const bool = (fallback: boolean) =>
  z
    .enum(['true', 'false'])
    .optional()
    .transform((v) => (v === undefined ? fallback : v === 'true'))

const base64Key32 = z.string().refine((v) => {
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(v)) return false
  return Buffer.from(v, 'base64').length === 32
})

const base58Key64 = z.string().refine((v) => base58ByteLength(v) === 64)

const url = z.string().refine((v) => {
  try {
    new URL(v)
    return true
  } catch {
    return false
  }
})

/** Every variable, with its validator. Keys marked required must be present. */
const shape = {
  DATABASE_URL: required,
  AUTH_SECRET: required,
  AUTH_URL: url.optional(),
  AUTH_ALLOWED_DOMAINS: z.string().optional(),
  COINGECKO_API_KEY: required,
  COINGECKO_BUDGET_RPM: positiveInt(300),
  COINGECKO_MAX_PAGES: positiveInt(3),
  PROOF_FRESHNESS_SECONDS: positiveInt(600),
  PROOF_STORE_SNAPSHOT: bool(true),
  ATTESTER_SECRET_KEY: base58Key64,
  GATED_SECRET_KEY: base64Key32,
  DROPS_PER_DAY_LIMIT: z.string().optional(),
  HEALTH_TOKEN: required,
  CRON_SECRET: required,
  ALCHEMY_API_KEY: z.string().min(1).optional(),
  NEXT_PUBLIC_SOLANA_RPC_URL: url,
  NEXT_PUBLIC_VOUCH_PROGRAM_ID: required,
} as const

export type EnvKey = keyof typeof shape

export type Env = {
  [K in EnvKey]: z.output<(typeof shape)[K]>
}

/** Variables that must be set for the server to start in any environment. */
export const CORE_KEYS: readonly EnvKey[] = ['AUTH_SECRET', 'DATABASE_URL']

/**
 * Legacy names used in `.env.example`, read when the canonical name is unset.
 */
const ALIASES: Partial<Record<EnvKey, string>> = {
  COINGECKO_BUDGET_RPM: 'CG_BUDGET_PER_MINUTE',
  COINGECKO_MAX_PAGES: 'CG_MAX_PAGES',
  PROOF_FRESHNESS_SECONDS: 'CG_FRESHNESS_SECONDS',
}

type Source = Record<string, string | undefined>

function read(source: Source, key: EnvKey): string | undefined {
  const raw = source[key] ?? (ALIASES[key] ? source[ALIASES[key]!] : undefined)
  return raw === undefined || raw === '' ? undefined : raw
}

/**
 * Validates `source`. Throws an Error naming each missing or malformed
 * variable. The message never contains a value.
 * `keys` limits the check (default: every variable).
 */
export function assertEnv(
  source: Source = process.env,
  keys: readonly EnvKey[] = Object.keys(shape) as EnvKey[],
): void {
  const bad: string[] = []
  for (const key of keys) {
    if (!shape[key].safeParse(read(source, key)).success) bad.push(key)
  }
  if (bad.length > 0) {
    throw new Error(bad.map((k) => `Missing environment variable: ${k}`).join('\n'))
  }
}

let cached: Env | undefined

/** Typed, lazily parsed and memoized environment. */
export function env(): Env {
  if (cached) return cached
  assertEnv(process.env)
  const out: Record<string, unknown> = {}
  for (const key of Object.keys(shape) as EnvKey[]) {
    out[key] = shape[key].parse(read(process.env, key))
  }
  cached = out as Env
  return cached
}

/** Clears the memoized value. For tests. */
export function resetEnvCache(): void {
  cached = undefined
}

export type SiwsAuthority = { domain: string; origin: string }

export class SiwsAuthorityError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'SiwsAuthorityError'
  }
}

const LOCAL_HOSTNAMES = new Set(['localhost', '127.0.0.1', '[::1]'])
const TUNNEL_SUFFIXES = ['.ngrok-free.app', '.ngrok.app', '.ngrok.io']

/** Request headers that decide the SIWS authority. */
export type SiwsHostInput = {
  host?: string | null
  forwardedHost?: string | null
  forwardedProto?: string | null
}

/** Reads the relevant headers from a Headers object or a plain request. */
export function siwsHostInput(headers?: { get(name: string): string | null } | null): SiwsHostInput {
  return {
    host: headers?.get('host') ?? null,
    forwardedHost: headers?.get('x-forwarded-host') ?? null,
    forwardedProto: headers?.get('x-forwarded-proto') ?? null,
  }
}

function parseHost(host: string): URL | null {
  // Reject anything that is not a bare authority (no path, userinfo, spaces).
  if (!/^[A-Za-z0-9.\-[\]:]+$/.test(host)) return null
  try {
    return new URL(`http://${host}`)
  } catch {
    return null
  }
}

/** Lowercased hosts from a comma list, a URL, or a bare host. Invalid entries are dropped. */
function toHosts(values: Array<string | undefined>): string[] {
  const out: string[] = []
  for (const v of values) {
    for (const part of (v ?? '').split(',')) {
      const t = part.trim().toLowerCase()
      if (!t) continue
      const parsed = parseHost(t.replace(/^https?:\/\//, '').replace(/\/+$/, ''))
      if (parsed) out.push(parsed.host)
    }
  }
  return out
}

/** Hosts allowed in production: Vercel system vars, AUTH_ALLOWED_DOMAINS and an optional AUTH_URL. */
function productionHosts(source: Source): string[] {
  const authUrl = read(source, 'AUTH_URL')
  let authUrlHost: string | undefined
  try {
    authUrlHost = authUrl ? new URL(authUrl).host : undefined
  } catch {
    authUrlHost = undefined
  }
  return toHosts([
    source.VERCEL_PROJECT_PRODUCTION_URL,
    source.VERCEL_URL,
    source.VERCEL_BRANCH_URL,
    read(source, 'AUTH_ALLOWED_DOMAINS'),
    authUrlHost,
  ])
}

function first(value?: string | null): string | undefined {
  return value?.split(',')[0]?.trim().toLowerCase() || undefined
}

/**
 * SIWS domain (RFC 4501 authority, host plus port) and origin (URI line).
 * Host: x-forwarded-host first, then host.
 * - Development: localhost / 127.0.0.1 / [::1] on any port, or an ngrok tunnel host.
 *   Scheme: x-forwarded-proto, else http for localhost and https otherwise.
 * - Production: the host must match a Vercel system URL (VERCEL_PROJECT_PRODUCTION_URL,
 *   VERCEL_URL, VERCEL_BRANCH_URL), AUTH_ALLOWED_DOMAINS or AUTH_URL. Scheme is https.
 *   No allowed hosts at all throws. No manual host config is required on Vercel.
 */
export function resolveSiwsAuthority(
  input?: SiwsHostInput | string | null,
  source: Source = process.env,
): SiwsAuthority {
  const req: SiwsHostInput = typeof input === 'string' ? { host: input } : (input ?? {})
  const production = source.NODE_ENV === 'production'
  const allowed = production ? productionHosts(source) : []
  if (production && allowed.length === 0) {
    throw new SiwsAuthorityError('No allowed sign-in hosts are configured.')
  }
  const raw = first(req.forwardedHost) ?? first(req.host)
  const parsed = raw ? parseHost(raw) : null
  if (!raw || !parsed) throw new SiwsAuthorityError('Missing or invalid request host.')
  const host = parsed.host
  const local = LOCAL_HOSTNAMES.has(parsed.hostname)
  if (production) {
    if (!allowed.includes(host)) throw new SiwsAuthorityError('Request host is not allowed for sign-in.')
    return { domain: host, origin: `https://${host}` }
  }
  const tunnel = TUNNEL_SUFFIXES.some((s) => parsed.hostname.endsWith(s) && parsed.hostname.length > s.length)
  if (!local && !tunnel) throw new SiwsAuthorityError('Request host is not allowed for sign-in.')
  const proto = first(req.forwardedProto)
  const scheme = proto === 'http' || proto === 'https' ? proto : local ? 'http' : 'https'
  return { domain: host, origin: `${scheme}://${host}` }
}
