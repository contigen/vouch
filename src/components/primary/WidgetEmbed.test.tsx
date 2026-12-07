// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { configureAxe } from 'vitest-axe'
import * as matchers from 'vitest-axe/matchers'
import { PublicKey } from '@solana/web3.js'

expect.extend(matchers)
const axe = configureAxe({
  runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa'] },
  rules: { 'color-contrast': { enabled: false } },
})

const ADDRESS = '11111111111111111111111111111112'
const w = vi.hoisted(() => ({
  state: {
    publicKey: null as unknown,
    signMessage: undefined as undefined | ((m: Uint8Array) => Promise<Uint8Array>),
  },
}))
vi.mock('@solana/wallet-adapter-react', () => ({
  useWallet: () => w.state,
  WalletProvider: ({ children }: { children: React.ReactNode }) => <>{children}</>,
}))
// The embed must not depend on the Auth.js client. Any use of it fails the test.
vi.mock('next-auth/react', () => ({
  signIn: () => {
    throw new Error('embed must not call next-auth signIn')
  },
  useSession: () => {
    throw new Error('embed must not call useSession')
  },
}))

import { WidgetEmbedPanel } from './WidgetEmbed'

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  })

beforeEach(() => {
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      disconnect() {}
    },
  )
  w.state.publicKey = new PublicKey(ADDRESS)
  w.state.signMessage = async () => new Uint8Array(64).fill(7)
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

describe('WidgetEmbed (cookieless)', () => {
  it('asks for a nonce, signs it, posts the result and never touches /api/auth', async () => {
    const calls: { url: string; body: Record<string, unknown> }[] = []
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string, init?: RequestInit) => {
        calls.push({ url, body: JSON.parse(String(init?.body ?? '{}')) })
        if (url === '/api/widget/nonce')
          return json({ nonce: 'a'.repeat(32), message: 'sign me' })
        return json({
          state: 'ok',
          token: 't',
          result: { wallet: ADDRESS, verdict: 'VERIFIED_HUMAN', band: '60-100', iat: 1, exp: 2 },
        })
      }),
    )
    const posted = vi.spyOn(window.parent, 'postMessage')
    const { container } = render(
      <WidgetEmbedPanel siteKey='site-1' hostOrigin='https://host.example' />,
    )
    fireEvent.click(screen.getByRole('button', { name: 'Check my wallet' }))
    await screen.findByText(/Done\. The result was sent/)

    expect(calls.map(c => c.url)).toEqual(['/api/widget/nonce', '/api/widget/result'])
    expect(calls[0].body).toEqual({
      address: ADDRESS,
      site: 'site-1',
      origin: 'https://host.example',
    })
    expect(calls[1].body).toMatchObject({
      site: 'site-1',
      origin: 'https://host.example',
      wallet: ADDRESS,
      nonce: 'a'.repeat(32),
    })
    expect(typeof calls[1].body.signature).toBe('string')
    expect(await axe(container)).toHaveNoViolations()
    // Posted to a host only with an explicit target origin, never "*". (jsdom: parent === window.)
    for (const c of posted.mock.calls) expect(c[1]).not.toBe('*')
  })

  it('keeps the frame tall enough for the wallet picker while a dialog is open', async () => {
    const parent = { postMessage: vi.fn() }
    vi.spyOn(window, 'parent', 'get').mockReturnValue(parent as unknown as Window)
    render(<WidgetEmbedPanel siteKey='site-1' hostOrigin='https://host.example' />)
    const heights = () =>
      parent.postMessage.mock.calls
        .map(c => c[0])
        .filter(m => m.type === 'height')
        .map(m => m.height)
    const dialog = document.createElement('div')
    dialog.setAttribute('role', 'dialog')
    document.body.appendChild(dialog)
    await waitFor(() => expect(Math.max(...heights())).toBeGreaterThanOrEqual(420))
    dialog.remove()
    vi.restoreAllMocks()
  })
  it('shows plain copy when no wallet is chosen', async () => {
    w.state.publicKey = null
    const { container } = render(
      <WidgetEmbedPanel siteKey='site-1' hostOrigin='https://host.example' />,
    )
    fireEvent.click(screen.getByRole('button', { name: 'Check my wallet' }))
    await screen.findByText('Choose a wallet first, then check it.')
    expect(await axe(container)).toHaveNoViolations()
  })

  it('shows the server message when the signature is refused', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) =>
        url === '/api/widget/nonce'
          ? json({ nonce: 'b'.repeat(32), message: 'sign me' })
          : json({ code: 'signature_invalid', message: "We couldn't confirm that approval. Try signing again." }, 401),
      ),
    )
    render(<WidgetEmbedPanel siteKey='site-1' hostOrigin='https://host.example' />)
    fireEvent.click(screen.getByRole('button', { name: 'Check my wallet' }))
    await waitFor(() =>
      expect(screen.getByText("We couldn't confirm that approval. Try signing again.")).toBeTruthy(),
    )
  })
})
