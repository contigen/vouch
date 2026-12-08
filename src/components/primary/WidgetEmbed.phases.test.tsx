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
const HOST = 'https://host.example'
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

import { WidgetEmbedPanel } from './WidgetEmbed'

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  })

const RESULT = {
  wallet: ADDRESS,
  verdict: 'VERIFIED_HUMAN',
  band: '60-100',
  iat: 1,
  exp: 2,
}

/** Stubs fetch: nonce succeeds, the result call returns whatever `result` yields. */
function stubFetch(result: () => Promise<Response>) {
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) =>
      url === '/api/widget/nonce'
        ? json({ nonce: 'a'.repeat(32), message: 'sign me' })
        : result(),
    ),
  )
}

let parent: { postMessage: ReturnType<typeof vi.fn> }
const messages = () => parent.postMessage.mock.calls.map(c => c[0])

function mount() {
  const view = render(<WidgetEmbedPanel siteKey='site-1' hostOrigin={HOST} />)
  const click = () => fireEvent.click(screen.getByRole('button', { name: 'Check my wallet' }))
  return { ...view, click }
}

beforeEach(() => {
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      disconnect() {}
    },
  )
  parent = { postMessage: vi.fn() }
  vi.spyOn(window, 'parent', 'get').mockReturnValue(parent as unknown as Window)
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({
    height: 150.4,
  } as DOMRect)
  w.state.publicKey = new PublicKey(ADDRESS)
  w.state.signMessage = async () => new Uint8Array(64).fill(7)
})
afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

describe('WidgetEmbed phases', () => {
  it('working: one live status names the step, and the page has no violations', async () => {
    stubFetch(() => new Promise<Response>(() => {}))
    const { container, click } = mount()
    click()
    const status = await screen.findByText('Checking your wallet')
    expect(status.closest('[data-slot="status"]')?.querySelector('[role="status"]')).toBeTruthy()
    expect(await axe(container)).toHaveNoViolations()
  })

  it('done: shows the plain verdict, sends the result to the host origin only', async () => {
    stubFetch(async () => json({ state: 'ok', token: 'tok', result: RESULT }))
    const { container, click } = mount()
    click()
    await screen.findByText(/Done\. The result was sent/)
    expect(await axe(container)).toHaveNoViolations()
    const sent = parent.postMessage.mock.calls.filter(c => c[0].type === 'result')
    expect(sent).toHaveLength(1)
    expect(sent[0][0]).toMatchObject({ source: 'vouch-widget', site: 'site-1', token: 'tok' })
    for (const c of parent.postMessage.mock.calls) expect(c[1]).toBe(HOST)
  })

  it('unavailable: shows an alert, no verdict, and posts "unavailable"', async () => {
    stubFetch(async () => json({ state: 'unavailable' }, 200))
    const { container, click } = mount()
    click()
    await screen.findByText('Verification is unavailable right now. Try again in a minute.')
    expect(screen.queryByText(/Done\./)).toBeNull()
    expect(messages().some(m => m.type === 'unavailable')).toBe(true)
    expect(messages().some(m => m.type === 'result')).toBe(false)
    expect(await axe(container)).toHaveNoViolations()
  })

  it('error: a rejected result shows the generic copy and posts an error message', async () => {
    stubFetch(async () => json({ state: 'error' }, 500))
    const { container, click } = mount()
    click()
    await screen.findByText("We couldn't check your wallet. Try again.")
    expect(messages().some(m => m.type === 'error')).toBe(true)
    expect(await axe(container)).toHaveNoViolations()
  })

  it('error: a wallet that cannot sign says so', async () => {
    w.state.signMessage = undefined
    const { container, click } = mount()
    click()
    await screen.findByText("This wallet can't sign messages, so it can't be checked yet.")
    expect(await axe(container)).toHaveNoViolations()
  })

  it('error: a network failure shows the generic copy', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => Promise.reject(new Error('offline'))))
    const { click } = mount()
    click()
    await screen.findByText("We couldn't check your wallet. Try again.")
  })
})

describe('WidgetEmbed messages', () => {
  it('posts ready, then the measured height (rounded up) to the host origin', async () => {
    mount()
    await waitFor(() => expect(messages().some(m => m.type === 'height')).toBe(true))
    expect(messages()[0]).toEqual({ source: 'vouch-widget', site: 'site-1', type: 'ready' })
    expect(messages().find(m => m.type === 'height')).toEqual({
      source: 'vouch-widget',
      site: 'site-1',
      type: 'height',
      height: 151,
    })
    for (const c of parent.postMessage.mock.calls) expect(c[1]).toBe(HOST)
  })

  it('does not repeat an unchanged height', async () => {
    const { click } = mount()
    stubFetch(() => new Promise<Response>(() => {}))
    click()
    await screen.findByText('Checking your wallet')
    expect(messages().filter(m => m.type === 'height')).toHaveLength(1)
  })
})

describe('widget phases (properties)', () => {
  const failures: [string, () => void, RegExp][] = [
    ['no wallet', () => (w.state.publicKey = null), /Choose a wallet first/],
    ['cannot sign', () => (w.state.signMessage = undefined), /can't sign messages/],
  ]

  it('Property 2: every failure state has a heading, a reason and exactly one next action, with no violations', async () => {
    for (const [, setup, reason] of failures) {
      setup()
      const { container, click, unmount } = mount()
      click()
      await screen.findByText(reason)
      expect(screen.getByRole('heading', { level: 1 }).textContent).toBeTruthy()
      expect(screen.getAllByRole('button', { name: 'Check my wallet' })).toHaveLength(1)
      expect(await axe(container)).toHaveNoViolations()
      unmount()
      w.state.publicKey = new PublicKey(ADDRESS)
      w.state.signMessage = async () => new Uint8Array(64)
    }
  })

  it('Property 1: the working state shows exactly one status, with the working copy', async () => {
    stubFetch(() => new Promise<Response>(() => {}))
    const { container, click } = mount()
    click()
    await screen.findByText('Checking your wallet')
    expect(container.querySelectorAll('[role="status"]')).toHaveLength(1)
    expect(container.querySelectorAll('[data-slot="status-word"]')).toHaveLength(1)
    expect(screen.getAllByText('Checking your wallet')).toHaveLength(1)
  })
})
