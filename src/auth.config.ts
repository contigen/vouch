import type { NextAuthConfig } from 'next-auth'
import { NextResponse } from 'next/server'
import { safeCallbackPath } from '@/lib/safe-redirect'

const PUBLIC_EXACT = ['/', '/ai', '/connect', '/privacy', '/actions.json'] as const
const PUBLIC_PREFIX = ['/drop', '/check', '/widget'] as const

/** Segment-bounded: `/drop` and `/drop/abc` match, `/dropbox` does not. */
export function isPublicPath(pathname: string): boolean {
  return (
    (PUBLIC_EXACT as readonly string[]).includes(pathname) ||
    PUBLIC_PREFIX.some(p => pathname === p || pathname.startsWith(p + '/'))
  )
}

/** Edge-light config: no Prisma import. Providers are added in `auth.ts`. */
export const authConfig = {
  // The host is validated by our own SIWS allowlist (resolveSiwsAuthority), so no AUTH_URL is needed.
  // Secure cookies follow x-forwarded-proto.
  trustHost: true,
  session: { strategy: 'jwt', maxAge: 60 * 60 * 24 },
  pages: { signIn: '/connect', signOut: '/connect', error: '/connect' },
  callbacks: {
    authorized({ request, auth }) {
      const { pathname, searchParams } = request.nextUrl
      const loggedIn = Boolean(auth?.user?.walletAddress)
      if (loggedIn && pathname === '/connect') {
        const to = safeCallbackPath(searchParams.get('callbackUrl')) ?? '/'
        return NextResponse.redirect(new URL(to, request.nextUrl.origin))
      }
      return loggedIn || isPublicPath(pathname)
    },
    jwt({ token, user }) {
      if (user) {
        token.id = user.id
        token.walletAddress = user.walletAddress
      }
      return token
    },
    session({ session, token }) {
      if (session.user) {
        session.user.id = token?.id as string
        session.user.walletAddress = token?.walletAddress as string
      }
      return session
    },
  },
  providers: [],
} satisfies NextAuthConfig
