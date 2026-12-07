// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { PublicKey } from '@solana/web3.js'

const { wallet, replace, signIn } = vi.hoisted(() => ({
  wallet: {
    state: {} as Record<string, unknown>,
  },
  replace: vi.fn(),
  signIn: vi.fn(),
}))

vi.mock('@solana/wallet-adapter-react', () => ({ useWallet: () => wallet.state }))
vi.mock('next/navigation', () => ({
  useRouter: () => ({ replace, refresh: vi.fn() }),
}))
vi.mock('next-auth/react', () => ({ signIn }))

import { ConnectPanel } from './ConnectPanel'

globalThis.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
}

const ADDRESS = '11111111111111111111111111111112'

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  replace.mockReset()
  signIn.mockReset()
})

describe('ConnectPanel', () => {
  it('shows the reason notice when one is given', () => {
    wallet.state = { publicKey: null, connected: false, connecting: false }
    render(<ConnectPanel callbackPath='/' notice='Sign in to see that page.' />)
    expect(screen.getByText('Sign in to see that page.')).toBeTruthy()
  })

  it('offers another wallet when the wallet cannot sign messages', () => {
    wallet.state = {
      publicKey: new PublicKey(ADDRESS),
      connected: true,
      connecting: false,
      signMessage: undefined,
    }
    render(<ConnectPanel callbackPath='/' />)
    expect(
      screen.getByText(
        "This wallet can't sign messages, so it can't be used to sign in yet.",
      ),
    ).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Choose another wallet' })).toBeTruthy()
  })

  it('signs a nonce message, signs in and redirects', async () => {
    const signMessage = vi.fn().mockResolvedValue(new Uint8Array([1, 2, 3]))
    wallet.state = {
      publicKey: new PublicKey(ADDRESS),
      connected: true,
      connecting: false,
      signMessage,
    }
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        new Response(JSON.stringify({ nonce: 'n1', message: 'hello' }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        }),
      ),
    )
    signIn.mockResolvedValue({ ok: true })
    render(<ConnectPanel callbackPath='/passport' />)
    fireEvent.click(screen.getByRole('button', { name: 'Sign in' }))
    await waitFor(() => expect(replace).toHaveBeenCalledWith('/passport'))
    expect(signMessage).toHaveBeenCalledOnce()
    expect(signIn).toHaveBeenCalledWith(
      'credentials',
      expect.objectContaining({ address: ADDRESS, nonce: 'n1', signature: 'AQID', redirect: false }),
    )
  })

  it('shows the reference id when the nonce request fails', async () => {
    wallet.state = {
      publicKey: new PublicKey(ADDRESS),
      connected: true,
      connecting: false,
      signMessage: vi.fn(),
    }
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        new Response(
          JSON.stringify({ message: 'Busy right now.', requestId: 'abcd1234-ffff' }),
          { status: 503, headers: { 'Content-Type': 'application/json' } },
        ),
      ),
    )
    render(<ConnectPanel callbackPath='/' />)
    fireEvent.click(screen.getByRole('button', { name: 'Sign in' }))
    expect(await screen.findByText(/Reference abcd1234\./)).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Try again' })).toBeTruthy()
  })
})
