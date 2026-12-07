import { describe, expect, it } from 'vitest'
import { RPC_ALLOWED_METHODS, RPC_MAX_BATCH, proxyEndpoint, validateRpcBody } from './rpc-proxy'

const call = (method: string, id: number | string = 1) => ({ jsonrpc: '2.0', id, method, params: [] })

describe('validateRpcBody', () => {
  it('accepts every allowlisted method', () => {
    for (const method of RPC_ALLOWED_METHODS) expect(validateRpcBody(call(method)).ok).toBe(true)
  })

  it.each(['requestAirdrop', 'getProgramAccounts', 'getTokenLargestAccounts', 'getVoteAccounts'])(
    'rejects %s with 403',
    (method) => {
      expect(validateRpcBody(call(method))).toMatchObject({ ok: false, status: 403 })
    },
  )

  it('rejects a batch that contains a disallowed method', () => {
    expect(validateRpcBody([call('getBalance'), call('requestAirdrop', 2)])).toMatchObject({ ok: false, status: 403 })
  })

  it('accepts a batch of 10 and rejects 11 or an empty batch', () => {
    const batch = (n: number) => Array.from({ length: n }, (_, i) => call('getBalance', i))
    expect(validateRpcBody(batch(RPC_MAX_BATCH)).ok).toBe(true)
    expect(validateRpcBody(batch(RPC_MAX_BATCH + 1))).toMatchObject({ ok: false, status: 400 })
    expect(validateRpcBody([])).toMatchObject({ ok: false, status: 400 })
  })

  it('rejects malformed bodies', () => {
    for (const body of [null, 'x', 5, [null], { method: 7 }, { method: 'getBalance', params: {} }, { method: 'getBalance', id: {} }]) {
      expect(validateRpcBody(body).ok).toBe(false)
    }
  })

  it('forwards only the JSON-RPC fields', () => {
    const res = validateRpcBody({ ...call('getBalance'), extra: 'x', url: 'http://evil' })
    expect(res).toEqual({ ok: true, payload: { jsonrpc: '2.0', id: 1, method: 'getBalance', params: [] } })
  })
})

describe('proxyEndpoint', () => {
  it('is absolute and carries a devnet marker for wallet chain detection', () => {
    expect(proxyEndpoint('http://localhost:3000')).toBe('http://localhost:3000/api/rpc?cluster=devnet')
  })
})
