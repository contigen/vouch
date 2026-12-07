import { prisma } from './prisma'

/** Site keys are short opaque strings. Anything else is rejected before a database call. */
const SITE_KEY = /^[A-Za-z0-9_-]{1,64}$/

/** Fail closed: no page may frame the widget. */
export const NO_FRAMING = "'none'"

/**
 * Normalises one registered origin to `scheme://host[:port]`, or null.
 * `URL.origin` can contain no spaces, semicolons or commas, so the value is safe to
 * place in a CSP directive.
 */
function cleanOrigin(value: string): string | null {
  try {
    const u = new URL(value)
    if (u.protocol !== 'https:' && u.protocol !== 'http:') return null
    return u.origin
  } catch {
    return null
  }
}

/** Builds a `frame-ancestors` source list. An empty or invalid list gives `'none'`. */
export function frameAncestorsValue(allowedOrigins: readonly string[]): string {
  const clean = [...new Set(allowedOrigins.map(cleanOrigin).filter((o): o is string => o !== null))]
  return clean.length > 0 ? clean.join(' ') : NO_FRAMING
}

/**
 * The `frame-ancestors` value for a site key, read from `ReputationSite.allowedOrigins` (R20.7).
 * Unknown site, bad key or a database error all return `'none'`.
 */
export async function frameAncestorsForSite(siteKey: string | null): Promise<string> {
  if (!siteKey || !SITE_KEY.test(siteKey)) return NO_FRAMING
  try {
    const site = await prisma.reputationSite.findUnique({
      where: { siteKey },
      select: { allowedOrigins: true },
    })
    return site ? frameAncestorsValue(site.allowedOrigins) : NO_FRAMING
  } catch {
    return NO_FRAMING
  }
}
