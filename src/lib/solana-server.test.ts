import { afterEach, describe, expect, it, vi } from 'vitest'

vi.mock('server-only', () => ({}))

import {
  getConnection,
  getProgramAccountsConnection,
  programAccountsRpcUrl,
  resetConnectionCache,
  serverRpcUrl,
} from './solana-server'

describe('getProgramAccountsConnection', () => {
  afterEach(() => {
    vi.unstubAllEnvs()
    resetConnectionCache()
  })

  it('never uses Alchemy, even when ALCHEMY_API_KEY is set', () => {
    vi.stubEnv('ALCHEMY_API_KEY', 'abc123')
    vi.stubEnv('NEXT_PUBLIC_SOLANA_RPC_URL', '')
    expect(programAccountsRpcUrl()).toBe('https://api.devnet.solana.com')
    expect(getProgramAccountsConnection().rpcEndpoint).toBe(
      'https://api.devnet.solana.com',
    )
    expect(getConnection().rpcEndpoint).toContain('alchemy.com')
  })

  it('uses NEXT_PUBLIC_SOLANA_RPC_URL when set', () => {
    vi.stubEnv('ALCHEMY_API_KEY', 'abc123')
    vi.stubEnv('NEXT_PUBLIC_SOLANA_RPC_URL', 'https://example.com')
    expect(getProgramAccountsConnection().rpcEndpoint).toBe(
      'https://example.com',
    )
  })
})

describe('serverRpcUrl', () => {
  afterEach(() => {
    vi.unstubAllEnvs()
    resetConnectionCache()
  })

  it('prefers Alchemy Devnet when ALCHEMY_API_KEY is set', () => {
    vi.stubEnv('ALCHEMY_API_KEY', 'abc123')
    vi.stubEnv('NEXT_PUBLIC_SOLANA_RPC_URL', 'https://example.com')
    expect(serverRpcUrl()).toBe('https://solana-devnet.g.alchemy.com/v2/abc123')
  })

  it('falls back to NEXT_PUBLIC_SOLANA_RPC_URL, then public Devnet', () => {
    vi.stubEnv('ALCHEMY_API_KEY', '')
    vi.stubEnv('NEXT_PUBLIC_SOLANA_RPC_URL', 'https://example.com')
    expect(serverRpcUrl()).toBe('https://example.com')
    vi.stubEnv('NEXT_PUBLIC_SOLANA_RPC_URL', '')
    expect(serverRpcUrl()).toBe('https://api.devnet.solana.com')
  })
})
