import 'server-only'

import { WebStandardStreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js'
import type { NextRequest } from 'next/server'
import { guardRate } from '@/lib/api-guard'
import { sha256Hex } from '@/lib/crypto'
import { log } from '@/lib/log'
import { clientIp, newRequestId, NO_STORE } from '@/lib/request'
import { createVouchMcpServer } from '@/mcp/server'

const LIMIT_PER_MINUTE = 60

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, DELETE, OPTIONS',
  'Access-Control-Allow-Headers':
    'Content-Type, Accept, Authorization, Mcp-Session-Id, Mcp-Protocol-Version, Last-Event-ID',
  'Access-Control-Expose-Headers': 'Mcp-Session-Id, Mcp-Protocol-Version',
  ...NO_STORE,
} as const

function resolveOrigin(request: NextRequest): string {
  const configured = process.env.AUTH_URL
  if (configured) {
    try {
      return new URL(configured).origin
    } catch {
      // Fall back to request origin below.
    }
  }
  return request.nextUrl.origin
}

function withCorsHeaders(response: Response): Response {
  const headers = new Headers(response.headers)
  for (const [key, value] of Object.entries(CORS_HEADERS)) {
    headers.set(key, value)
  }
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  })
}

async function handleMcp(request: NextRequest): Promise<Response> {
  const requestId = await newRequestId()
  const ip = clientIp(request)
  try {
    const limited = await guardRate(
      requestId,
      'mcp-ip',
      ip,
      LIMIT_PER_MINUTE,
      60,
    )
    if (limited) return withCorsHeaders(limited)
  } catch (err) {
    // Transient idle-pool ECONNRESET on the rate-limit table should not break MCP discovery/calls.
    log.warn('mcp_rate_limit_skipped', {
      event: 'mcp_rate_limit_skipped',
      requestId,
      error: err instanceof Error ? err.message : String(err),
    })
  }

  const server = createVouchMcpServer({
    origin: resolveOrigin(request),
    ipHash: sha256Hex(ip),
    requestId,
  })
  const transport = new WebStandardStreamableHTTPServerTransport({
    sessionIdGenerator: undefined,
    enableJsonResponse: true,
  })

  try {
    await server.connect(transport)
    const response = await transport.handleRequest(request)
    return withCorsHeaders(response)
  } catch (err) {
    log.error('mcp_request_failed', {
      event: 'mcp_request_failed',
      requestId,
      error: err instanceof Error ? err.message : String(err),
    })
    return Response.json(
      {
        jsonrpc: '2.0',
        error: { code: -32603, message: 'Internal server error' },
        id: null,
      },
      { status: 500, headers: CORS_HEADERS },
    )
  }
}

export async function POST(request: NextRequest): Promise<Response> {
  return handleMcp(request)
}

export async function GET(request: NextRequest): Promise<Response> {
  return handleMcp(request)
}

export async function DELETE(request: NextRequest): Promise<Response> {
  return handleMcp(request)
}

export async function OPTIONS(): Promise<Response> {
  return new Response(null, { status: 204, headers: CORS_HEADERS })
}
