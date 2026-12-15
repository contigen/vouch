// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, render, screen } from '@testing-library/react'
import { PublicKey } from '@solana/web3.js'
import { GlazePortalProvider } from '@/lib/glaze/portal'

const w = vi.hoisted(() => ({
  state: {
    wallets: [] as unknown[],
    wallet: null as unknown,
    publicKey: null as unknown,
    connected: false,
    signMessage: vi.fn(),
    select: vi.fn(),
    connect: vi.fn().mockResolvedValue(undefined),
    disconnect: vi.fn().mockResolvedValue(undefined),
  },
}))
vi.mock('@solana/wallet-adapter-react', () => ({ useWallet: () => w.state }))
vi.mock('next/navigation', () => ({
  useRouter: () => ({ refresh: vi.fn() }),
}))
vi.mock('next-auth/react', () => ({
  signOut: vi.fn().mockResolvedValue(undefined),
}))

import { WalletButton } from '@/components/WalletButton'

globalThis.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
}

afterEach(() => {
  cleanup()
  w.state.connected = false
  w.state.publicKey = null
})

const ui = () => (
  <GlazePortalProvider>
    <WalletButton />
  </GlazePortalProvider>
)

describe('WalletButton', () => {
  it('offers "Connect wallet" when disconnected', () => {
    render(ui())
    expect(screen.getByRole('button', { name: 'Connect wallet' })).toBeTruthy()
  })

  it('shows the short address when connected', () => {
    const key = PublicKey.default
    w.state.connected = true
    w.state.publicKey = key
    render(ui())
    const address = key.toBase58()
    const trigger = screen.getByRole('button', {
      name: `${address.slice(0, 4)}…${address.slice(-4)}`,
    })
    expect(trigger).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Connect wallet' })).toBeNull()
  })
})
