import NextAuth from 'next-auth'
import type { NextFetchEvent, NextRequest } from 'next/server'
import { NextResponse } from 'next/server'
import { authConfig } from '@/auth.config'
import { buildCsp } from '@/lib/csp'
import { frameAncestorsForSite } from '@/lib/widget-frame'

// The session gate. Its overloads are typed for API routes, but as middleware it takes (request, event).
const gate = NextAuth(authConfig).auth as unknown as (
  request: NextRequest,
  event: NextFetchEvent,
) => Promise<Response>

/**
 * Session gate for every page, plus the per-site frame rule for `/widget/embed` (R20.7).
 * next.config.ts sends `frame-ancestors 'none'` on that path as a fallback. Here it is
 * replaced by the origins registered for the site, so a page that is not registered cannot
 * frame the widget, and an unknown site cannot be framed at all.
 */
export async function proxy(request: NextRequest, event: NextFetchEvent) {
  if (request.nextUrl.pathname !== '/widget/embed') return gate(request, event)

  // Public page: no session gate needed.
  const ancestors = await frameAncestorsForSite(
    request.nextUrl.searchParams.get('site'),
  )
  const out = NextResponse.next()
  out.headers.set(
    'Content-Security-Policy',
    buildCsp(ancestors, request.nextUrl.hostname),
  )
  out.headers.set('Cache-Control', 'private, no-store')
  return out
}

export const config = {
  matcher: [
    '/((?!api|_next/static|_next/image|favicon\\.ico|icon\\.svg|apple-icon|opengraph-image|twitter-image|actions\\.json|robots\\.txt|sitemap\\.xml|vouch-widget\\.js|.*\\.(?:png|jpg|jpeg|gif|svg|webp|ico|otf|woff2|woff|ttf)$).*)',
  ],
}
