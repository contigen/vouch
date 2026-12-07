// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { WalletReadyState } from '@solana/wallet-adapter-base'
import fc from 'fast-check'
import { shortAddress } from '@/lib/short-address'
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

import { WalletPicker, isUsableWallet } from './WalletPicker'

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

// Feature: glaze-ui, Property 9: Wallet picker lists usable wallets only
// **Validates: Requirements 3.2, 4.1**
describe('Property 9: wallet picker lists usable wallets only', () => {
  const states = [
    WalletReadyState.Installed,
    WalletReadyState.Loadable,
    WalletReadyState.NotDetected,
    WalletReadyState.Unsupported,
  ]

  it('lists exactly the installed or loadable wallets and selects the clicked one', () => {
    fc.assert(
      fc.property(
        fc.array(fc.constantFrom(...states), { minLength: 0, maxLength: 6 }),
        fc.nat(),
        (readyStates, pick) => {
          w.state.wallets = readyStates.map((s, i) => entry(`Wallet${i}`, s))
          w.state.select.mockClear()
          const { unmount } = render(
            <GlazePortalProvider>
              <WalletPicker open onOpenChange={() => {}} />
            </GlazePortalProvider>,
          )
          const usable = readyStates.flatMap((s, i) => (isUsableWallet(s) ? [`Wallet${i}`] : []))
          const shown = screen.queryAllByTestId('wallet-option')
          expect(shown.map(el => el.textContent)).toEqual(usable.map(n => expect.stringContaining(n)))
          if (usable.length > 0) {
            const name = usable[pick % usable.length]
            fireEvent.click(screen.getByRole('button', { name: `Connect ${name}` }))
            expect(w.state.select).toHaveBeenCalledWith(name)
          } else {
            expect(screen.getByText('No wallet found')).toBeTruthy()
          }
          unmount()
          cleanup()
        },
      ),
      { numRuns: 30 },
    )
  })

  it('short address is shorter and keeps the first and last characters', () => {
    fc.assert(
      fc.property(fc.stringMatching(/^[1-9A-HJ-NP-Za-km-z]{32,44}$/), address => {
        const short = shortAddress(address)
        expect(short.length).toBeLessThan(address.length)
        expect(short.startsWith(address.slice(0, 4))).toBe(true)
        expect(short.endsWith(address.slice(-4))).toBe(true)
      }),
    )
  })
})
