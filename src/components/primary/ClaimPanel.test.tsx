// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react'
import fc from 'fast-check'
import { configureAxe } from 'vitest-axe'
import * as matchers from 'vitest-axe/matchers'
import { PublicKey } from '@solana/web3.js'

expect.extend(matchers)

// jsdom has no layout engine, so colour contrast cannot be computed here.
const axe = configureAxe({
  runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa'] },
  rules: { 'color-contrast': { enabled: false } },
})

const { ADDRESS, wallet, connection, session } = vi.hoisted(() => ({
  ADDRESS: '11111111111111111111111111111112',
  wallet: {
    state: {
      publicKey: null as PublicKey | null,
      signMessage: undefined as
        | undefined
        | ((m: Uint8Array) => Promise<Uint8Array>),
      signTransaction: undefined,
      connected: false,
      connecting: false,
      sendTransaction: vi.fn(),
    },
  },
  connection: { getSignatureStatuses: vi.fn() },
  session: { wallet: null as string | null },
}))

vi.mock('@solana/wallet-adapter-react', () => ({
  useWallet: () => wallet.state,
  useConnection: () => ({ connection }),
}))
vi.mock('next/navigation', () => ({
  useRouter: () => ({ replace: vi.fn(), refresh: vi.fn() }),
}))
vi.mock('next-auth/react', () => ({
  signIn: vi.fn().mockResolvedValue({ ok: true }),
  getSession: vi.fn(async () =>
    session.wallet ? { user: { walletAddress: session.wallet } } : null,
  ),
}))

import { ClaimPanel } from './ClaimPanel'

globalThis.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
}

type Handler = () => Promise<Response>
const never = () => new Promise<Response>(() => {})
const json = (body: unknown, status = 200) =>
  Promise.resolve(
    new Response(JSON.stringify(body), {
      status,
      headers: { 'Content-Type': 'application/json' },
    }),
  )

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

// A serialized one-instruction transfer. Built once with web3.js; jsdom's Uint8Array cannot be used to encode it here.
const TX_BASE64 =
  'AQAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAABAAECAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAEAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAQECAAAMAgAAAAEAAAAAAAAA'


const OFFER = {
  transactionBase64: TX_BASE64,
  message: 'You will put down a refundable deposit.',
  offer: {
    priceClass: 'bond',
    requiredLamports: '100000000',
    priceLamports: '0',
    bondLamports: '100000000',
  },
}

const CLAIM = {
  claim: {
    receiptAddress: ADDRESS,
    verdict: 'NEW_EXPLORER',
    isSurge: false,
    paidLamports: '100000000',
    claimedAt: '2025-01-01T00:00:05.000Z',
    txSignature: 'sig1',
  },
}

const routes: Record<string, Handler> = {}
let prepareCalls = 0

function installFetch(overrides: Record<string, Handler> = {}) {
  prepareCalls = 0
  const table: Record<string, Handler> = {
    '/api/siws/nonce': () => json({ nonce: 'n1', message: 'hello' }),
    '/api/verify': () =>
      json({ proof: PROOF, reused: false, plainStatus: 'New Explorer' }),
    '/api/claim/prepare': () => json(OFFER),
    '/api/claim/confirm': () => json(CLAIM),
    ...overrides,
  }
  Object.assign(routes, table)
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => {
      if (url === '/api/claim/prepare') prepareCalls += 1
      const handler = table[String(url)]
      if (!handler) throw new Error(`unmocked fetch ${url}`)
      return handler()
    }),
  )
}

const CREATOR_ADDRESS = 'Sysvar1111111111111111111111111111111111111'

const props = {
  slug: 'demo',
  title: 'Demo drop',
  creator: CREATOR_ADDRESS,
  dropType: 'WAITLIST' as const,
}

type PhaseName =
  | 'idle'
  | 'consent'
  | 'connect'
  | 'sign_in'
  | 'verifying'
  | 'preparing'
  | 'offer'
  | 'opening'
  | 'signing'
  | 'confirming'
  | 'done'
  | 'unavailable'
  | 'error'

const APPROVE = 'Approve and claim'

interface PhaseSpec {
  /** Landmark the phase renders: a named group, dialog or alert. */
  landmark: { role: 'group' | 'dialog' | 'alert'; name: RegExp }
  /** Text of the panel-level live region ('' when nothing is announced). */
  live: string
  /** Accessible name of the single primary action, or null when the phase has none. */
  primary: string | null
}

const SPEC: Record<PhaseName, PhaseSpec> = {
  idle: {
    landmark: { role: 'group', name: /Claim your spot/ },
    live: '',
    primary: 'Verify and claim',
  },
  consent: {
    landmark: { role: 'dialog', name: /./ },
    live: '',
    primary: 'Continue',
  },
  connect: {
    landmark: { role: 'group', name: /Choose a wallet/ },
    live: '',
    primary: 'Continue',
  },
  sign_in: {
    landmark: { role: 'group', name: /Sign in with your wallet/ },
    live: 'Waiting for your approval to sign in',
    primary: null,
  },
  verifying: {
    landmark: { role: 'group', name: /Checking your wallet/ },
    live: "Reading this wallet's public history",
    primary: null,
  },
  preparing: {
    landmark: { role: 'group', name: /Checking your wallet/ },
    live: 'Preparing your claim',
    primary: null,
  },
  offer: {
    landmark: { role: 'group', name: /Your claim/ },
    live: 'Your result is ready',
    primary: APPROVE,
  },
  opening: {
    landmark: { role: 'group', name: /Your claim/ },
    live: 'Opening your wallet…',
    primary: APPROVE,
  },
  signing: {
    landmark: { role: 'group', name: /Your claim/ },
    live: 'Waiting for your approval',
    primary: APPROVE,
  },
  confirming: {
    landmark: { role: 'group', name: /Your claim/ },
    live: 'Confirming',
    primary: APPROVE,
  },
  done: {
    landmark: { role: 'group', name: /You're in/ },
    live: "You're in",
    primary: null,
  },
  unavailable: {
    landmark: { role: 'alert', name: /^$/ },
    live: 'We could not check this wallet.',
    primary: 'Try again',
  },
  error: {
    landmark: { role: 'alert', name: /^$/ },
    live: 'The network is busy.',
    primary: 'Try again',
  },
}

const PHASES = Object.keys(SPEC) as PhaseName[]

function setWallet(connected: boolean) {
  wallet.state.publicKey = connected ? new PublicKey(ADDRESS) : null
  wallet.state.connected = connected
  wallet.state.signMessage = connected
    ? vi.fn(async () => new Uint8Array([1, 2, 3]))
    : undefined
  wallet.state.sendTransaction = vi.fn(() => new Promise<string>(() => {}))
  connection.getSignatureStatuses = vi.fn(() => new Promise(() => {}))
  session.wallet = connected ? ADDRESS : null
}

function click(name: string) {
  fireEvent.click(screen.getByRole('button', { name }))
}

/** Renders the panel and drives it to the named phase. Pending steps hold on a fetch or wallet call that never settles. */
async function reach(
  phase: PhaseName,
  dropType: 'WAITLIST' | 'EVENT_PASS' = 'WAITLIST',
) {
  const connected = phase !== 'idle' && phase !== 'consent' && phase !== 'connect'
  setWallet(connected)
  const overrides: Record<string, Handler> = {}
  if (phase === 'sign_in') {
    session.wallet = null
    overrides['/api/siws/nonce'] = never
  }
  if (phase === 'verifying') overrides['/api/verify'] = never
  if (phase === 'unavailable')
    overrides['/api/verify'] = () =>
      json(
        { code: 'verification_unavailable', message: SPEC.unavailable.live },
        503,
      )
  if (phase === 'error')
    overrides['/api/verify'] = () =>
      json(
        { code: 'internal', message: SPEC.error.live, requestId: 'req-1234' },
        500,
      )
  if (phase === 'preparing') overrides['/api/claim/prepare'] = never
  if (phase === 'opening')
    overrides['/api/claim/prepare'] = () =>
      prepareCalls === 1 ? json(OFFER) : never()
  if (phase === 'confirming')
    wallet.state.sendTransaction = vi.fn(async () => 'sig1')
  if (phase === 'done') {
    wallet.state.sendTransaction = vi.fn(async () => 'sig1')
    connection.getSignatureStatuses = vi.fn(async () => ({
      value: [{ err: null, confirmationStatus: 'confirmed' }],
    }))
  }
  installFetch(overrides)

  const view = render(<ClaimPanel {...props} dropType={dropType} />)
  if (phase === 'idle') return view
  click('Verify and claim')
  if (phase === 'consent') {
    await screen.findByRole('dialog')
    return view
  }
  click('Continue')
  if (phase === 'connect') {
    await screen.findByRole('group', { name: /Choose a wallet/ })
    return view
  }
  const live = () => view.container.querySelector('p[aria-live="polite"]')
  if (['sign_in', 'verifying', 'preparing', 'unavailable', 'error'].includes(phase)) {
    await waitFor(() => expect(live()?.textContent).toBe(SPEC[phase].live))
    return view
  }
  await screen.findByRole('button', { name: APPROVE })
  if (phase === 'offer') return view
  click(APPROVE)
  if (phase === 'opening') {
    await waitFor(() => expect(live()?.textContent).toBe('Opening your wallet…'))
    return view
  }
  if (phase === 'done') {
    await screen.findByRole('group', { name: /You're in/ }, { timeout: 4000 })
    return view
  }
  // The panel switches to "signing" about 1.2 s after the wallet call starts.
  await waitFor(
    () =>
      expect(live()?.textContent).toBe(
        phase === 'confirming' ? 'Confirming' : 'Waiting for your approval',
      ),
    { timeout: 4000 },
  )
  return view
}

/** Visible buttons that are the main action of their group (not secondary, ghost or a copy control). */
function primaryButtons(root: HTMLElement) {
  return within(root)
    .queryAllByRole('button')
    .filter(b => {
      const variant = b.getAttribute('data-variant')
      return variant && variant !== 'secondary' && variant !== 'ghost'
    })
}

beforeEach(() => setWallet(false))
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

describe('ClaimPanel states', () => {
  it.each(PHASES)(
    '%s renders its Glaze landmark, a status and the right primary action, with no violations',
    async phase => {
      const { container } = await reach(phase)
      const spec = SPEC[phase]
      const root = phase === 'consent' ? document.body : container

      const landmark =
        spec.landmark.role === 'alert'
          ? screen.getByRole('alert')
          : screen.getByRole(spec.landmark.role, { name: spec.landmark.name })
      expect(landmark).toBeTruthy()
      // Rendered with Glaze: the panel's actions are Glaze buttons.
      for (const b of within(root).queryAllByRole('button')) {
        expect(b.getAttribute('data-slot')).toBeTruthy()
      }

      const live = container.querySelector('p[aria-live="polite"][role="status"]')
      expect(live).toBeTruthy()
      expect(live?.textContent).toBe(spec.live)

      const primaries = primaryButtons(root)
      if (spec.primary === null) {
        expect(primaries).toHaveLength(0)
      } else {
        expect(primaries).toHaveLength(1)
        expect(primaries[0].textContent).toContain(spec.primary)
        expect(
          within(root).getByRole('button', { name: spec.primary }),
        ).toBe(primaries[0])
      }

      expect(await axe(root)).toHaveNoViolations()
    },
    20000,
  )

  it('shows a done pass card for an event pass', async () => {
    const { container } = await reach('done', 'EVENT_PASS')
    expect(screen.getByRole('group', { name: /You're in/ })).toBeTruthy()
    expect(await axe(container)).toHaveNoViolations()
  }, 20000)

  it('offer states the refund timing and re-prepares with a typed referral code', async () => {
    await reach('offer')
    expect(screen.getByText('Refund')).toBeTruthy()
    expect(screen.getByText(/Available after 7 days/)).toBeTruthy()
    expect(screen.getByTestId('limitation-note').textContent).toContain(
      'New people can score low',
    )
    const before = prepareCalls
    fireEvent.click(screen.getByRole('button', { name: 'Have a referral code?' }))
    fireEvent.change(screen.getByRole('textbox', { name: 'Referral code' }), {
      target: { value: 'FRIEND1' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Apply code' }))
    await waitFor(() => expect(prepareCalls).toBe(before + 1))
    expect(
      await screen.findByRole('button', { name: 'Remove code' }),
    ).toBeTruthy()
  }, 20000)
  it('error and unavailable name a heading, a reason, one next action and the request id', async () => {
    await reach('error')
    const alert = screen.getByRole('alert')
    expect(alert.textContent).toContain("Your claim didn't finish")
    expect(alert.textContent).toContain(SPEC.error.live)
    expect(screen.getAllByRole('button', { name: 'Try again' })).toHaveLength(1)
    expect(screen.getByText('req-1234')).toBeTruthy()
    expect(screen.getByRole('button', { name: /Copy request id/i })).toBeTruthy()
    cleanup()

    await reach('unavailable')
    expect(screen.getByRole('alert').textContent).toContain(
      'No result was produced',
    )
    expect(screen.getAllByRole('button', { name: 'Try again' })).toHaveLength(1)
  }, 20000)
})

describe('ClaimPanel properties', () => {
  /** **Validates: Requirements 5.3, 13.3** */
  it('Property 1: the step list marks exactly the current step and the live region names it', async () => {
    const steps = {
      verifying: 'Reading this wallet\'s public history',
      preparing: 'Preparing your claim',
    } as const
    await fc.assert(
      fc.asyncProperty(
        fc.constantFrom<'verifying' | 'preparing'>('verifying', 'preparing'),
        async phase => {
          cleanup()
          const { container } = await reach(phase)
          const current = container.querySelectorAll('li[aria-current="step"]')
          expect(current).toHaveLength(1)
          expect(current[0].textContent).toContain(steps[phase])
          expect(
            container.querySelector('p[aria-live="polite"]')?.textContent,
          ).toBe(steps[phase])
        },
      ),
      { numRuns: 6 },
    )

    // The wallet-wait phases are not a step list, but the live region still names the step.
    await fc.assert(
      fc.asyncProperty(
        fc.constantFrom<'opening' | 'signing' | 'confirming'>(
          'opening',
          'signing',
          'confirming',
        ),
        async phase => {
          cleanup()
          const { container } = await reach(phase)
          expect(
            container.querySelector('p[aria-live="polite"]')?.textContent,
          ).toBe(SPEC[phase].live)
        },
      ),
      { numRuns: 4 },
    )
  }, 60000)

  /** **Validates: Requirements 5.6, 13.1** */
  it('Property 2: every phase has no violations, and each failure has a heading, a reason and one action', async () => {
    await fc.assert(
      fc.asyncProperty(fc.constantFrom(...PHASES), async phase => {
        cleanup()
        const { container } = await reach(phase)
        const root = phase === 'consent' ? document.body : container
        expect(await axe(root)).toHaveNoViolations()
        if (phase === 'error' || phase === 'unavailable') {
          const alert = screen.getByRole('alert')
          expect(alert.textContent).toContain(SPEC[phase].live)
          expect(alert.textContent!.length).toBeGreaterThan(
            SPEC[phase].live.length,
          )
          expect(
            screen
              .getAllByRole('button')
              .filter(b => !/^Copy /i.test(b.getAttribute('aria-label') ?? b.textContent ?? '')),
          ).toHaveLength(1)
        }
      }),
      { numRuns: 20 },
    )
  }, 120000)

  /** **Validates: Requirements 5.8** */
  it('Property 7: the approve button keeps its accessible name while the claim runs', async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.constantFrom<'opening' | 'signing' | 'confirming'>(
          'opening',
          'signing',
          'confirming',
        ),
        async phase => {
          cleanup()
          const { container } = await reach(phase)
          const button = within(container).getByRole('button', { name: APPROVE })
          expect(button.getAttribute('aria-busy')).toBe('true')
          expect(button.hasAttribute('disabled') || button.getAttribute('aria-disabled') === 'true').toBe(true)
        },
      ),
      { numRuns: 4 },
    )
    // Before the action starts the name is the same.
    cleanup()
    const { container } = await reach('offer')
    const idle = within(container).getByRole('button', { name: APPROVE })
    expect(idle.getAttribute('aria-busy')).toBeNull()
  }, 60000)
})
