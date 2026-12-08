// DD-14: one static CSP, no nonces, so pages stay statically renderable.
// 'unsafe-eval' is for React dev tooling and HMR only.
// connect-src: 'self' covers the /api/rpc proxy; the explicit wss endpoint is
// SolanaProviders' WS_ENDPOINT (keep the two in sync).
// Shared by next.config.ts (static rule) and proxy.ts (per-site widget rule), so
// it must stay free of server-only imports.
// upgrade-insecure-requests is omitted in dev and for localhost hosts: `next start`
// on http://localhost would otherwise upgrade its own assets and RPC calls to https
// and fail with ERR_SSL_PROTOCOL_ERROR. Deployed (https) hosts keep it.
export function buildCsp(frameAncestors: string, hostname?: string): string {
  const isLocal =
    hostname === 'localhost' || hostname === '127.0.0.1' || hostname === '[::1]'
  const isDev = process.env.NODE_ENV === 'development'
  const directives = [
    `default-src 'self'`,
    `script-src 'self' 'unsafe-inline'${isDev ? " 'unsafe-eval'" : ''}`,
    `style-src 'self' 'unsafe-inline'`,
    `img-src 'self' data: blob:`,
    `font-src 'self'`,
    `connect-src 'self' wss://api.devnet.solana.com${isDev ? ' ws: wss:' : ''}`,
    `object-src 'none'`,
    `base-uri 'self'`,
    `form-action 'self'`,
    `frame-ancestors ${frameAncestors}`,
  ]
  if (!isDev && !isLocal) directives.push('upgrade-insecure-requests')
  return directives.join('; ')
}
