// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  cleanup,
  fireEvent,
  render,
  screen,
} from '@testing-library/react'
import { Keypair } from '@solana/web3.js'
import fc from 'fast-check'
import { configureAxe } from 'vitest-axe'
import * as matchers from 'vitest-axe/matchers'

expect.extend(matchers)
// jsdom has no layout engine, so colour contrast cannot be computed here.
const axe = configureAxe({
  runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa'] },
  rules: { 'color-contrast': { enabled: false } },
})

// jsdom has no ResizeObserver; Glaze components may use one.
globalThis.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
}

const m = vi.hoisted(() => ({
  wallet: { publicKey: null as unknown, sendTransaction: vi.fn() },
  waitForNetwork: vi.fn(),
  toastSuccess: vi.fn(),
}))
vi.mock('@solana/wallet-adapter-react', () => ({
  useWallet: () => m.wallet,
  useConnection: () => ({ connection: {} }),
}))
vi.mock('@/lib/claim-client', () => ({ waitForNetwork: m.waitForNetwork }))
// jsdom cannot derive program addresses; the builder is covered in src/lib tests.
vi.mock('@/lib/program-client', () => ({
  buildRefundHumanityBondInstruction: vi.fn(() => ({
    keys: [],
    programId: Keypair.generate().publicKey,
    data: Buffer.alloc(0),
  })),
}))
vi.mock('@/components/glaze/ui/toast', async importOriginal => {
  const actual =
    await importOriginal<typeof import('@/components/glaze/ui/toast')>()
  return { ...actual, toast: { ...actual.toast, success: m.toastSuccess } }
})

import { BondList, type BondItem } from './BondList'

// BondList re-reads the real clock on mount, so fixtures are anchored to it.
const NOW = Math.floor(Date.now() / 1000)
const bond = (
  unlockTimestamp: number,
  over: Partial<BondItem> = {},
): BondItem => ({
  address: 'Bond1111111111111111111111111111111111111111',
  drop: Keypair.generate().publicKey.toBase58(),
  dropTitle: 'Spring drop',
  lamports: '50000000',
  unlockTimestamp,
  ...over,
})

beforeEach(() => {
  m.wallet.publicKey = Keypair.generate().publicKey
})
afterEach(() => {
  cleanup()
  m.wallet.sendTransaction.mockReset()
  m.waitForNetwork.mockReset()
  m.toastSuccess.mockReset()
})

describe('BondList', () => {
  it('shows an empty message with no deposits', () => {
    render(<BondList bonds={[]} demoMode={false} initialNowSeconds={NOW} />)
    expect(screen.getByText('You have no active deposits.')).toBeTruthy()
  })

  it('shows a locked deposit with the time left and a disabled refund', async () => {
    render(
      <BondList
        bonds={[bond(NOW + 3 * 86_400)]}
        demoMode={false}
        initialNowSeconds={NOW}
      />,
    )
    expect(screen.getByText('Locked')).toBeTruthy()
    expect(await screen.findByText(/isn't refundable yet/)).toBeTruthy()
    expect(screen.getByText('0.05 SOL')).toBeTruthy()
    expect(
      screen
        .getByRole('button', { name: 'Get refund' })
        .getAttribute('aria-disabled'),
    ).toBe('true')
    expect(m.wallet.sendTransaction).not.toHaveBeenCalled()
  })

  it('says in words when a deposit can be refunded', () => {
    const { unmount } = render(
      <BondList bonds={[bond(NOW + 86_400)]} demoMode={false} initialNowSeconds={NOW} />,
    )
    expect(screen.getByText(/comes back to your wallet after its unlock time/)).toBeTruthy()
    expect(screen.getByText(/get this deposit back after the unlock time/)).toBeTruthy()
    unmount()
    render(<BondList bonds={[bond(NOW - 10)]} demoMode={false} initialNowSeconds={NOW} />)
    expect(screen.getByText(/get this deposit back now/)).toBeTruthy()
  })

  it('refunds a ready deposit and confirms it', async () => {
    m.wallet.sendTransaction.mockResolvedValue('sig1')
    m.waitForNetwork.mockResolvedValue(true)
    render(
      <BondList
        bonds={[bond(NOW - 10)]}
        demoMode={false}
        initialNowSeconds={NOW}
      />,
    )
    expect(screen.getAllByText('Ready to refund').length).toBeGreaterThan(0)
    fireEvent.click(screen.getByRole('button', { name: 'Get refund' }))
    expect(
      await screen.findByText(/Refund confirmed\. The deposit is back/),
    ).toBeTruthy()
    expect(m.wallet.sendTransaction).toHaveBeenCalledTimes(1)
    expect(m.waitForNetwork).toHaveBeenCalledWith(expect.anything(), 'sig1')
    expect(m.toastSuccess).toHaveBeenCalled()
    expect(screen.getByText('Refunded')).toBeTruthy()
  })

  it('says nothing was sent when the wallet request is declined', async () => {
    m.wallet.sendTransaction.mockRejectedValue(new Error('User rejected'))
    render(
      <BondList
        bonds={[bond(NOW - 10)]}
        demoMode={false}
        initialNowSeconds={NOW}
      />,
    )
    fireEvent.click(screen.getByRole('button', { name: 'Get refund' }))
    expect(await screen.findByText('Nothing was sent')).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Get refund' })).toBeTruthy()
  })

  it('shows a failure when the network does not confirm', async () => {
    m.wallet.sendTransaction.mockResolvedValue('sig2')
    m.waitForNetwork.mockResolvedValue(false)
    render(
      <BondList
        bonds={[bond(NOW - 10)]}
        demoMode={false}
        initialNowSeconds={NOW}
      />,
    )
    fireEvent.click(screen.getByRole('button', { name: 'Get refund' }))
    expect(
      await screen.findByText('The refund did not go through'),
    ).toBeTruthy()
    expect(screen.getByText(/Your deposit is still safe/)).toBeTruthy()
  })

  it('asks to connect a wallet when none is connected', async () => {
    m.wallet.publicKey = null
    render(
      <BondList
        bonds={[bond(NOW - 10)]}
        demoMode={false}
        initialNowSeconds={NOW}
      />,
    )
    expect(
      await screen.findByText('Connect your wallet to claim this refund.'),
    ).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Get refund' }))
    expect(m.wallet.sendTransaction).not.toHaveBeenCalled()
  })

  // Property 2: every deposit state is accessible; failures name the problem and offer one action.
  it.each([
    ['locked', NOW + 86_400, null],
    ['ready', NOW - 10, null],
    ['declined', NOW - 10, 'declined'],
    ['failed', NOW - 10, 'failed'],
    ['refunded', NOW - 10, 'refunded'],
  ] as const)(
    'the %s state has no axe violations',
    async (_name, unlock, outcome) => {
      if (outcome === 'declined')
        m.wallet.sendTransaction.mockRejectedValue(new Error('no'))
      else m.wallet.sendTransaction.mockResolvedValue('sig')
      m.waitForNetwork.mockResolvedValue(outcome !== 'failed')
      const { container } = render(
        <BondList
          bonds={[bond(unlock)]}
          demoMode={false}
          initialNowSeconds={NOW}
        />,
      )
      if (outcome) {
        fireEvent.click(screen.getByRole('button', { name: 'Get refund' }))
        const marker =
          outcome === 'declined'
            ? 'Nothing was sent'
            : outcome === 'failed'
              ? 'The refund did not go through'
              : 'Refunded'
        await screen.findByText(marker)
        if (outcome !== 'refunded') {
          expect(screen.getByText(/Try again/)).toBeTruthy()
          expect(screen.getAllByRole('button')).toHaveLength(1)
        }
      }
      expect(await axe(container)).toHaveNoViolations()
    },
  )

  // Property 8: "Locked" if and only if now < unlock and demo mode is off.
  it('shows Locked exactly when the unlock time is in the future and demo mode is off', () => {
    vi.useFakeTimers()
    try {
      fc.assert(
        fc.property(
          fc.integer({ min: -400_000, max: 400_000 }),
          fc.boolean(),
          (delta, demoMode) => {
            vi.setSystemTime(NOW * 1000)
            const { unmount } = render(
              <BondList
                bonds={[bond(NOW + delta)]}
                demoMode={demoMode}
                initialNowSeconds={NOW}
              />,
            )
            const locked = delta > 0 && !demoMode
            expect(screen.queryByText('Locked') !== null).toBe(locked)
            const refund = screen.getByRole('button', { name: 'Get refund' })
            expect(refund.getAttribute('aria-disabled') === 'true').toBe(locked)
            unmount()
          },
        ),
        { numRuns: 40 },
      )
    } finally {
      vi.useRealTimers()
    }
  })
})
