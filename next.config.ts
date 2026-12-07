import type { NextConfig } from 'next'
import { ACTIONS_HEADERS } from './src/lib/actions-headers'
import { buildCsp } from './src/lib/csp'

// CORS and Actions headers apply only to the Actions API and actions.json.
const actionsHeaders = Object.entries(ACTIONS_HEADERS).map(([key, value]) => ({
  key,
  value,
}))

const baseSecurityHeaders = [
  { key: 'X-Content-Type-Options', value: 'nosniff' },
  { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
]

const nextConfig: NextConfig = {
  /* config options here */
  async headers() {
    return [
      // Every route except /widget/embed: not framable.
      {
        source: '/((?!widget/embed(?:/|$)).*)',
        headers: [
          ...baseSecurityHeaders,
          { key: 'X-Frame-Options', value: 'DENY' },
          { key: 'Content-Security-Policy', value: buildCsp("'none'") },
        ],
      },
      // /widget/embed is framable only by the origins registered for its site (R20.7).
      // src/proxy.ts replaces this CSP with `frame-ancestors <allowedOrigins>` read from
      // ReputationSite. This fallback is 'none', so a proxy failure fails closed.
      // No X-Frame-Options here: DENY would also block the registered origins.
      {
        source: '/widget/embed',
        headers: [
          ...baseSecurityHeaders,
          { key: 'Content-Security-Policy', value: buildCsp("'none'") },
        ],
      },
      { source: '/actions.json', headers: actionsHeaders },
      { source: '/api/actions/:path*', headers: actionsHeaders },
    ]
  },
  allowedDevOrigins: ['*.ngrok-free.app', '*.ngrok.app', '*.ngrok.io'],
  cacheComponents: true,
  partialPrefetching: true,
  reactCompiler: true,
  turbopack: {
    // Pin the root to this project; a stray lockfile in the home directory made Next infer it.
    root: process.cwd(),
    rules: {
      '*.css': {
        loaders: ['@tailwindcss/turbopack'],
        as: '*.css',
      },
    },
  },
}

export default nextConfig
