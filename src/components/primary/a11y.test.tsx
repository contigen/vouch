// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react'
import { configureAxe } from 'vitest-axe'
import * as matchers from 'vitest-axe/matchers'
import { PublicKey } from '@solana/web3.js'

expect.extend(matchers)

// jsdom has no layout engine, so colour contrast cannot be computed here.
const axe = configureAxe({
  runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa'] },
  rules: { 'color-contrast': { enabled: false } },
})

const { ADDRESS, wallet } = vi.hoisted(() => ({
  ADDRESS: '11111111111111111111111111111112',
  wallet: {
    state: {
      publicKey: null as PublicKey | null,
      signMessage: undefined as
        undefined | ((m: Uint8Array) => Promise<Uint8Array>),
      connected: false,
      connecting: false,
      sendTransaction: vi.fn(),
    },
  },
}))

vi.mock('@solana/wallet-adapter-react', () => ({
  useWallet: () => wallet.state,
  useConnection: () => ({
    connection: { getBalance: vi.fn().mockResolvedValue(10_000_000_000) },
  }),
}))
vi.mock('next/navigation', () => ({
  useRouter: () => ({ replace: vi.fn(), refresh: vi.fn() }),
}))
vi.mock('next-auth/react', () => ({
  signIn: vi.fn().mockResolvedValue({ ok: true }),
  getSession: vi.fn().mockResolvedValue({ user: { walletAddress: ADDRESS } }),
}))

import { ConnectPanel } from './ConnectPanel'
import { ClaimPanel } from './ClaimPanel'
import { ReferralPanel } from './ReferralPanel'
import { LABEL_COPY } from '@/lib/copy'

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  })
}

// jsdom has no ResizeObserver; the Glaze dialog body uses one.
globalThis.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
}

const PROOF = {
  id: 'p1',
  walletAddress: ADDRESS,
  source: 'WEB',
  scorerVersion: '1',
  score: 42,
  verdict: 'NEW_EXPLORER',
  plainStatus: 'New Explorer',
  referenceTime: 1_700_000_000,
  requestedAt: '2025-01-01T00:00:00.000Z',
  completedAt: '2025-01-01T00:00:01.000Z',
  calls: [],
  auditTrail: {
    scorerVersion: '1',
    referenceTime: 1_700_000_000,
    pillars: {
      p1: { applied: 10, range: [0, 40] },
      p2: { applied: 10, range: [0, 30] },
      p3: { applied: 22, range: [0, 30] },
    },
    inputs: { holdings: { liquid: [] } },
  },
  notAvailable: [],
}

beforeEach(() => {
  wallet.state.publicKey = null
  wallet.state.signMessage = undefined
  wallet.state.connected = false
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

describe('ConnectPanel accessibility', () => {
  it('has no violations before a wallet is chosen', async () => {
    const { container } = render(<ConnectPanel callbackPath='/' />)
    expect(await axe(container)).toHaveNoViolations()
  })

  it('has no violations when it shows an error message', async () => {
    const { container } = render(<ConnectPanel callbackPath='/' />)
    fireEvent.click(screen.getByRole('button', { name: 'Sign in' }))
    await screen.findByText('Choose a wallet first, then sign in.')
    expect(await axe(container)).toHaveNoViolations()
  })
})

describe('ClaimPanel accessibility', () => {
  const props = {
    slug: 'demo',
    title: 'Demo drop',
    creator: ADDRESS,
    dropType: 'WAITLIST' as const,
  }

  it('has no violations when idle', async () => {
    const { container } = render(<ClaimPanel {...props} />)
    expect(await axe(container)).toHaveNoViolations()
  })

  it('has no violations when the drop is sold out', async () => {
    const { container } = render(<ClaimPanel {...props} soldOut />)
    // The drop page shows the sold-out notice, so the panel offers no action and repeats nothing.
    expect(screen.queryByRole('button')).toBeNull()
    expect(screen.queryByText(/sold out/i)).toBeNull()
    expect(await axe(container)).toHaveNoViolations()
  })

  it('has no violations on the consent step', async () => {
    const { container } = render(<ClaimPanel {...props} />)
    fireEvent.click(screen.getByRole('button', { name: 'Verify and claim' }))
    expect(screen.getByRole('button', { name: 'No thanks' })).toBeTruthy()
    expect(await axe(container)).toHaveNoViolations()
  })

  it('returns to the start when consent is declined', async () => {
    render(<ClaimPanel {...props} />)
    fireEvent.click(screen.getByRole('button', { name: 'Verify and claim' }))
    fireEvent.click(screen.getByRole('button', { name: 'No thanks' }))
    expect(screen.getByRole('button', { name: 'Verify and claim' })).toBeTruthy()
  })

  it('has no violations on the wallet step', async () => {
    const { container } = render(<ClaimPanel {...props} />)
    fireEvent.click(screen.getByRole('button', { name: 'Verify and claim' }))
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }))
    await screen.findByText('Choose a wallet')
    expect(await axe(container)).toHaveNoViolations()
  })

  it('has no violations on the offer and unavailable steps (fetch mocked)', async () => {
    wallet.state.publicKey = new PublicKey(ADDRESS)
    wallet.state.connected = true
    const offer = {
      transactionBase64: '',
      message: 'You will put down a refundable deposit.',
      offer: {
        priceClass: 'bond',
        requiredLamports: '100000000',
        priceLamports: '0',
        bondLamports: '100000000',
      },
    }
    let verifyOk = true
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        if (url === '/api/verify') {
          return verifyOk
            ? json({ proof: PROOF, reused: false, plainStatus: 'New Explorer' })
            : json(
                {
                  error: {
                    code: 'verification_unavailable',
                    message: 'We could not check this wallet.',
                  },
                },
                503,
              )
        }
        return json(offer)
      }),
    )

    const { container } = render(<ClaimPanel {...props} />)
    fireEvent.click(screen.getByRole('button', { name: 'Verify and claim' }))
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }))
    await screen.findByRole('button', { name: 'Approve and claim' })
    expect(screen.getAllByText('Devnet test funds').length).toBeGreaterThan(0)
    expect(screen.getByText('Mainnet history (CoinGecko)')).toBeTruthy()
    expect(
      screen.getByText(
        'Vouch Score is calculated by Vouch from CoinGecko onchain data',
      ),
    ).toBeTruthy()
    expect(screen.getByText(LABEL_COPY.limitation)).toBeTruthy()
    expect(screen.getByText('Inspect Verifiable CoinGecko Proof')).toBeTruthy()
    expect(await axe(container)).toHaveNoViolations()

    verifyOk = false
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    fireEvent.click(screen.getByRole('button', { name: 'Verify and claim' }))
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }))
    await waitFor(() =>
      expect(screen.getByRole('button', { name: 'Try again' })).toBeTruthy(),
    )
    expect(await axe(container)).toHaveNoViolations()
  })
})

describe('ClaimPanel token quotes', () => {
  const props = {
    slug: 'demo',
    title: 'Demo drop',
    creator: ADDRESS,
    dropType: 'EVENT_PASS' as const,
  }
  const QUOTED_AT = new Date().toISOString()

  function mockFetch(priceLamports: string) {
    const calls: string[] = []
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        calls.push(String(url))
        if (url === '/api/verify')
          return json({
            proof: PROOF,
            reused: false,
            plainStatus: 'New Explorer',
          })
        if (String(url).startsWith('/api/quotes')) {
          return json({
            ticketUsd: 100,
            solUsd: 100,
            quotedAt: QUOTED_AT,
            quotes: [
              {
                address: 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v',
                status: 'quoted',
                tokenAmount: 100,
                priceUsd: 1,
                reserveUsd: 1e6,
              },
            ],
          })
        }
        return json({
          transactionBase64: '',
          message: 'Your ticket is ready.',
          offer: {
            priceClass: 'FACE',
            requiredLamports: priceLamports,
            priceLamports,
            bondLamports: '0',
          },
        })
      }),
    )
    return calls
  }

  async function reachOffer() {
    wallet.state.publicKey = new PublicKey(ADDRESS)
    wallet.state.connected = true
    fireEvent.click(screen.getByRole('button', { name: 'Verify and claim' }))
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }))
    await screen.findByRole('button', { name: 'Approve and claim' })
  }

  it('shows quotes on a priced offer when the flag is on, with no violations', async () => {
    const calls = mockFetch('1000000000')
    const { container } = render(<ClaimPanel {...props} tokenQuotingEnabled />)
    await reachOffer()
    await screen.findByText('USDC')
    expect(screen.getByText('Ticket price in other tokens')).toBeTruthy()
    expect(calls.some(u => u.startsWith('/api/quotes?ticket=1000000000'))).toBe(
      true,
    )
    expect(await axe(container)).toHaveNoViolations()
  })

  it('shows no quotes when the flag is off', async () => {
    const calls = mockFetch('1000000000')
    render(<ClaimPanel {...props} />)
    await reachOffer()
    expect(screen.queryByText('Ticket price in other tokens')).toBeNull()
    expect(calls.some(u => u.startsWith('/api/quotes'))).toBe(false)
  })

  it('shows no quotes on a free offer even when the flag is on', async () => {
    const calls = mockFetch('0')
    render(<ClaimPanel {...props} tokenQuotingEnabled />)
    await reachOffer()
    expect(screen.queryByText('Ticket price in other tokens')).toBeNull()
    expect(calls.some(u => u.startsWith('/api/quotes'))).toBe(false)
  })
})

describe('referral accessibility', () => {
  const props = {
    slug: 'demo',
    title: 'Demo drop',
    creator: ADDRESS,
    dropType: 'WAITLIST' as const,
  }
  const future = new Date(Date.now() + 86_400_000).toISOString()

  afterEach(() => window.history.replaceState(null, '', '/'))

  async function startClaim() {
    wallet.state.publicKey = new PublicKey(ADDRESS)
    wallet.state.connected = true
    fireEvent.click(screen.getByRole('button', { name: 'Verify and claim' }))
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }))
  }

  it('ReferralPanel shows codes and the remaining count with no violations', async () => {
    const { container } = render(
      <ReferralPanel
        slug='demo'
        title='Demo drop'
        limit={2}
        initialCodes={[{ code: 'ABCDEFGHJK', expiresAt: future, used: false }]}
        origin='https://vouch.test'
      />,
    )
    expect(screen.getByText('1 of 2 codes left')).toBeTruthy()
    expect(
      screen.getByRole('button', { name: 'Copy link for ABCDEFGHJK' }),
    ).toBeTruthy()
    expect(await axe(container)).toHaveNoViolations()
  })

  it('ReferralPanel makes a code, updates the count and copies the link', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined)
    vi.stubGlobal('navigator', { clipboard: { writeText } })
    const fetchMock = vi.fn(async () =>
      json({ requestId: 'r', code: 'MNPQRSTVWX', expiresAt: future }),
    )
    vi.stubGlobal('fetch', fetchMock)
    const { container } = render(
      <ReferralPanel
        slug='demo'
        title='Demo drop'
        limit={1}
        initialCodes={[]}
        origin='https://vouch.test'
      />,
    )
    fireEvent.click(
      screen.getByRole('button', { name: 'Make a referral code' }),
    )
    await screen.findByText('MNPQRSTVWX')
    expect(
      screen.getByText('You have used all your codes for this drop.'),
    ).toBeTruthy()
    expect(
      screen.queryByRole('button', { name: 'Make a referral code' }),
    ).toBeNull()
    fireEvent.click(
      screen.getByRole('button', { name: 'Copy link for MNPQRSTVWX' }),
    )
    await waitFor(() =>
      expect(writeText).toHaveBeenCalledWith(
        'https://vouch.test/drop/demo?ref=MNPQRSTVWX',
      ),
    )
    expect(await axe(container)).toHaveNoViolations()
  })

  it('ReferralPanel shows the server message when the limit is reached', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        json(
          {
            code: 'limit_reached',
            message: 'You have already made 2 referral codes for this drop.',
          },
          409,
        ),
      ),
    )
    const { container } = render(
      <ReferralPanel
        slug='demo'
        title='Demo drop'
        limit={2}
        initialCodes={[]}
        origin=''
      />,
    )
    fireEvent.click(
      screen.getByRole('button', { name: 'Make a referral code' }),
    )
    await screen.findByText(
      'You have already made 2 referral codes for this drop.',
    )
    expect(await axe(container)).toHaveNoViolations()
  })

  it('ClaimPanel names a referral code from the link before the claim starts', async () => {
    window.history.replaceState(null, '', '/drop/demo?ref=ABCDEFGHJK')
    const { container } = render(<ClaimPanel {...props} />)
    expect(await screen.findByText('Referral code found')).toBeTruthy()
    expect(await axe(container)).toHaveNoViolations()
  })

  it('ClaimPanel sends ?ref= to prepare and shows the referred offer', async () => {
    window.history.replaceState(null, '', '/drop/demo?ref=ABCDEFGHJK')
    const bodies: unknown[] = []
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string, init?: RequestInit) => {
        if (url === '/api/verify')
          return json({
            proof: PROOF,
            reused: false,
            plainStatus: 'New Explorer',
          })
        bodies.push(JSON.parse(String(init?.body)))
        return json({
          transactionBase64: '',
          message:
            'This claim is free, with no deposit. Your referral code covers it.',
          offer: {
            priceClass: 'FACE_REFERRED',
            requiredLamports: '0',
            priceLamports: '0',
            bondLamports: '0',
          },
        })
      }),
    )
    const { container } = render(<ClaimPanel {...props} />)
    await startClaim()
    await screen.findByText(
      'This claim is free, with no deposit. Your referral code covers it.',
    )
    expect(bodies[0]).toMatchObject({
      dropSlug: 'demo',
      referral: 'ABCDEFGHJK',
    })
    expect(await axe(container)).toHaveNoViolations()
  })

  it('ClaimPanel explains an unusable referral code in plain English', async () => {
    window.history.replaceState(null, '', '/drop/demo?ref=ABCDEFGHJK')
    const message =
      "That referral code can't be used here. It may be already used, expired or for another drop."
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) =>
        url === '/api/verify'
          ? json({ proof: PROOF, reused: false, plainStatus: 'New Explorer' })
          : json({ code: 'invalid_referral', message }, 400),
      ),
    )
    const { container } = render(<ClaimPanel {...props} />)
    await startClaim()
    await screen.findByRole('alert')
    expect(screen.getByRole('alert').textContent).toContain(message)
    expect(screen.getByText("That referral code didn't work")).toBeTruthy()
    expect(await axe(container)).toHaveNoViolations()
  })
})
