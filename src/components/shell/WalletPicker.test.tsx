// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { WalletReadyState } from '@solana/wallet-adapter-base'
import { GlazePortalProvider } from '@/lib/glaze/portal'

const w = vi.hoisted(() => ({
  state: {
    wallets: [] as unknown[],
    wallet: null as unknown,
    connected: false,
    select: vi.fn(),
    connect: vi.fn().mockResolvedValue(undefined),
  },
}))
vi.mock('@solana/wallet-adapter-react', () => ({ useWallet: () => w.state }))

import { WalletPicker } from './WalletPicker'

// jsdom has no ResizeObserver; the Glaze dialog body uses one.
globalThis.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
}

const entry = (name: string, readyState: WalletReadyState) => ({
  adapter: { name, icon: 'data:image/svg+xml;base64,AA==' },
  readyState,
})

afterEach(() => {
  cleanup()
  w.state.wallets = []
  w.state.wallet = null
  w.state.select.mockClear()
})

describe('WalletPicker', () => {
  it('lists installed and loadable wallets only, and selects the clicked one', () => {
    w.state.wallets = [
      entry('Phantom', WalletReadyState.Installed),
      entry('Backpack', WalletReadyState.Loadable),
      entry('Ledger', WalletReadyState.NotDetected),
      entry('Old', WalletReadyState.Unsupported),
    ]
    render(
      <GlazePortalProvider>
        <WalletPicker open onOpenChange={() => {}} />
      </GlazePortalProvider>,
    )
    expect(screen.getAllByTestId('wallet-option')).toHaveLength(2)
    expect(screen.queryByText('Ledger')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Connect Backpack' }))
    expect(w.state.select).toHaveBeenCalledWith('Backpack')
  })

  it('shows a plain message when no wallet is usable', () => {
    w.state.wallets = [entry('Ledger', WalletReadyState.NotDetected)]
    render(
      <GlazePortalProvider>
        <WalletPicker open onOpenChange={() => {}} />
      </GlazePortalProvider>,
    )
    expect(screen.getByText('No wallet found')).toBeTruthy()
  })
})
