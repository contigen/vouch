// Pure policy for the /api/rpc proxy: which JSON-RPC calls the browser may forward.
// No secrets and no I/O, so it is safe to unit test.

/** Methods the client code and the wallet adapter use. Everything else is rejected. */
export const RPC_ALLOWED_METHODS: ReadonlySet<string> = new Set([
  'getLatestBlockhash',
  'getBlockHeight',
  'isBlockhashValid',
  'getSignatureStatuses',
  'getBalance',
  'getAccountInfo',
  'getMultipleAccounts',
  'getMinimumBalanceForRentExemption',
  'getSlot',
  'simulateTransaction',
  'sendTransaction',
])

export const RPC_MAX_BODY_BYTES = 64 * 1024
export const RPC_MAX_BATCH = 10

export type RpcRequest = { jsonrpc: '2.0'; id: string | number | null; method: string; params?: unknown[] }

export type RpcValidation =
  | { ok: true; payload: RpcRequest | RpcRequest[] }
  | { ok: false; status: number; message: string }

const reject = (status: number, message: string): RpcValidation => ({ ok: false, status, message })

/**
 * Validates a parsed JSON body. Returns a rebuilt payload that holds only the
 * four JSON-RPC fields, so unknown keys never reach the upstream node.
 */
export function validateRpcBody(body: unknown): RpcValidation {
  const isBatch = Array.isArray(body)
  const items: unknown[] = isBatch ? body : [body]
  if (items.length === 0) return reject(400, 'Empty batch.')
  if (items.length > RPC_MAX_BATCH) return reject(400, 'Batch is too large.')
  const out: RpcRequest[] = []
  for (const item of items) {
    if (typeof item !== 'object' || item === null || Array.isArray(item)) return reject(400, 'Invalid request.')
    const { id, method, params } = item as Record<string, unknown>
    if (typeof method !== 'string' || !RPC_ALLOWED_METHODS.has(method)) {
      return reject(403, 'Method not allowed.')
    }
    if (id !== null && id !== undefined && typeof id !== 'string' && typeof id !== 'number') {
      return reject(400, 'Invalid request.')
    }
    if (params !== undefined && !Array.isArray(params)) return reject(400, 'Invalid request.')
    const req: RpcRequest = { jsonrpc: '2.0', id: id ?? null, method }
    if (params !== undefined) req.params = params
    out.push(req)
  }
  return { ok: true, payload: isBatch ? out : out[0] }
}

/** Browser endpoint for the proxy. The `cluster=devnet` query makes the wallet adapter pick the devnet chain. */
export function proxyEndpoint(origin: string): string {
  return `${origin}/api/rpc?cluster=devnet`
}
