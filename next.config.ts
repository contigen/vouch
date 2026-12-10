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

// buildCsp drops upgrade-insecure-requests for localhost, so each CSP rule is emitted twice:
// once for localhost hosts (no upgrade) and once for everything else.
const LOCAL_HOST = { type: 'host', value: '(localhost|127\\.0\\.0\\.1)(:\\d+)?' } as const
function cspRules(source: string, headers: { key: string; value: string }[]) {
  const csp = (value: string) => ({ key: 'Content-Security-Policy', value })
  return [
    { source, has: [LOCAL_HOST], headers: [...headers, csp(buildCsp("'none'", 'localhost'))] },
    { source, missing: [LOCAL_HOST], headers: [...headers, csp(buildCsp("'none'"))] },
  ]
}
const nextConfig: NextConfig = {
  /* config options here */
  async headers() {
    return [
      // Every route except /widget/embed: not framable.
      ...cspRules('/((?!widget/embed(?:/|$)).*)', [
        ...baseSecurityHeaders,
        { key: 'X-Frame-Options', value: 'DENY' },
      ]),
      // /widget/embed is framable only by the origins registered for its site (R20.7).
      // src/proxy.ts replaces this CSP with `frame-ancestors <allowedOrigins>` read from
      // ReputationSite. This fallback is 'none', so a proxy failure fails closed.
      // No X-Frame-Options here: DENY would also block the registered origins.
      ...cspRules('/widget/embed', baseSecurityHeaders),
      { source: '/actions.json', headers: actionsHeaders },
      { source: '/api/actions/:path*', headers: actionsHeaders },
      {
        source: '/fonts/:path*',
        headers: [
          {
            key: 'Cache-Control',
            value: 'public, max-age=31536000, immutable',
          },
        ],
      },
    ]
  },
  allowedDevOrigins: ['*.ngrok-free.app', '*.ngrok.app', '*.ngrok.io'],
  serverExternalPackages: [
    '@modelcontextprotocol/sdk',
    '@modelcontextprotocol/ext-apps',
  ],
  outputFileTracingIncludes: {
    '/api/mcp': ['./public/fonts/glaze/**/*'],
  },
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
