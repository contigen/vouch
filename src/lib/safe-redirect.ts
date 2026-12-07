/**
 * Returns a same-origin path (with query) that is safe to redirect to, or null.
 * Rejects protocol-relative URLs, backslashes, schemes and hosts.
 */
export function safeCallbackPath(raw: string | null): string | null {
  if (
    !raw ||
    !raw.startsWith('/') ||
    raw.startsWith('//') ||
    raw.includes('\\')
  )
    return null
  try {
    const u = new URL(raw, 'http://vouch.invalid')
    if (u.origin !== 'http://vouch.invalid') return null
    const out = u.pathname + u.search
    // Normalization (e.g. "/.//host") can yield a protocol-relative path.
    return out.startsWith('/') && !out.startsWith('//') ? out : null
  } catch {
    return null
  }
}
