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
import { PublicKey, TransactionInstruction } from '@solana/web3.js'

const { ADDRESS, wallet, connection, claim } = vi.hoisted(() => ({
  ADDRESS: '11111111111111111111111111111112',
  wallet: {
    state: {
      publicKey: null as PublicKey | null,
      signTransaction: vi.fn(),
      sendTransaction: vi.fn(),
    },
  },
  connection: {
    getMinimumBalanceForRentExemption: vi.fn(),
    getLatestBlockhash: vi.fn(),
  },
  claim: {
    send: vi.fn(),
    wait: vi.fn(),
  },
}))

vi.mock('@solana/wallet-adapter-react', () => ({
  useWallet: () => wallet.state,
  useConnection: () => ({ connection }),
}))
vi.mock('@/components/WalletButton', () => ({
  WalletButton: () => <button type='button'>Connect wallet</button>,
}))
vi.mock('qrcode', () => ({
  default: { toDataURL: vi.fn(async () => 'data:image/png;base64,AAAA') },
}))
vi.mock('@/lib/claim-client', () => ({
  ClaimSendError: class ClaimSendError extends Error {
    declined = false
  },
  sendClaimTransaction: (...args: unknown[]) => claim.send(...args),
  waitForNetwork: (...args: unknown[]) => claim.wait(...args),
}))
vi.mock('@/lib/program-client', () => ({
  buildCreateDropInstruction: () =>
    new TransactionInstruction({
      keys: [],
      programId: new PublicKey(ADDRESS),
      data: Buffer.alloc(0),
    }),
}))

import { CreateDropForm, sha256Bytes, toHex } from './CreateDropForm'

globalThis.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
}

const json = (body: unknown, status = 200) =>
  Promise.resolve(
    new Response(JSON.stringify(body), {
      status,
      headers: { 'Content-Type': 'application/json' },
    }),
  )
const never = () => new Promise<Response>(() => {})

const SECRET = 'https://example.com/secret-perk'
const STEPS = {
  creating: 'Saving your drop details',
  signing: 'Waiting for your approval in your wallet',
  confirming: 'Confirming on the network',
  publishing: 'Publishing your drop',
} as const
type StepPhase = keyof typeof STEPS

let fetchMock: ReturnType<typeof vi.fn>

function setup() {
  return render(<CreateDropForm sessionWallet={ADDRESS} />)
}

function type(label: RegExp | string, value: string) {
  fireEvent.change(screen.getByLabelText(label), { target: { value } })
}

function fillWaitlist() {
  type('Title', 'Fan Club')
  type(/Secret link or perk/, SECRET)
}

async function submit() {
  const button = await screen.findByRole('button', { name: 'Create drop' })
  fireEvent.click(button)
}

function mockCreateOk() {
  return async (url: string) => {
    if (url === '/api/drops') {
      return json({
        id: 'd1',
        slug: 'fan-club',
        gatedContentHash: toHex(await sha256Bytes(SECRET)),
      })
    }
    return json({ ok: true })
  }
}

beforeEach(() => {
  wallet.state.publicKey = new PublicKey(ADDRESS)
  wallet.state.signTransaction = vi.fn()
  connection.getMinimumBalanceForRentExemption.mockResolvedValue(2_000_000)
  connection.getLatestBlockhash.mockResolvedValue({
    blockhash: '11111111111111111111111111111111',
    lastValidBlockHeight: 10,
  })
  claim.send.mockResolvedValue('sig1')
  claim.wait.mockResolvedValue(true)
  fetchMock = vi.fn(mockCreateOk())
  vi.stubGlobal('fetch', fetchMock)
})

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  vi.clearAllMocks()
})

describe('CreateDropForm fields', () => {
  it('shows waitlist fields by default and swaps to price fields for event passes', () => {
    setup()
    expect(screen.getByLabelText(/Secret link or perk/)).toBeTruthy()
    expect(screen.queryByLabelText(/Price in SOL/)).toBeNull()
    expect(screen.queryByLabelText(/Show token price guides/)).toBeNull()

    fireEvent.click(screen.getByRole('radio', { name: /Anti-Scalper Event/ }))

    expect(screen.queryByLabelText(/Secret link or perk/)).toBeNull()
    expect(screen.getByLabelText(/Price in SOL/)).toBeTruthy()
    expect(screen.getByRole('checkbox', { name: /Show token price guides/ }))
      .toBeTruthy()
  })

  it('derives the link name from the title until the person edits it', () => {
    setup()
    type('Title', 'My Big Show!')
    expect((screen.getByLabelText('Link name') as HTMLInputElement).value).toBe(
      'my-big-show',
    )
    type('Link name', 'custom')
    type('Title', 'Another')
    expect((screen.getByLabelText('Link name') as HTMLInputElement).value).toBe(
      'custom',
    )
  })

  it('sends the event pass price and token quoting in the request', async () => {
    setup()
    fireEvent.click(screen.getByRole('radio', { name: /Anti-Scalper Event/ }))
    type('Title', 'Gig')
    const price = screen.getByLabelText(/Price in SOL/)
    fireEvent.focus(price)
    fireEvent.change(price, { target: { value: '0.05' } })
    fireEvent.blur(price)
    fireEvent.click(screen.getByRole('checkbox', { name: /Show token price/ }))
    await submit()
    await waitFor(() => expect(fetchMock).toHaveBeenCalled())
    const [url, init] = fetchMock.mock.calls[0]
    expect(url).toBe('/api/drops')
    expect(JSON.parse(init.body)).toMatchObject({
      type: 'EVENT_PASS',
      title: 'Gig',
      basePriceSol: '0.05',
      tokenQuotingEnabled: true,
    })
  })

  it('rejects a non-image file next to the image field and focuses it', async () => {
    setup()
    const file = new File(['x'], 'notes.txt', { type: 'text/plain' })
    const input = document.querySelector<HTMLInputElement>('input[type=file]')
    expect(input).toBeTruthy()
    fireEvent.change(input!, { target: { files: [file] } })
    const error = await screen.findByText('Use a PNG, JPEG or WebP image.')
    const trigger = document.getElementById('create-image')!
    expect(trigger.getAttribute('aria-invalid')).toBe('true')
    expect(trigger.getAttribute('aria-describedby')).toContain(error.id)
  })
})

describe('CreateDropForm estimate', () => {
  it('shows the fee, account cost, total and the test funds badge', async () => {
    setup()
    const panel = await screen.findByRole('group', { name: 'Estimated cost' })
    await within(panel).findByText('0.000005 SOL')
    expect(within(panel).getByText('0.002 SOL')).toBeTruthy()
    expect(within(panel).getByText(/About 0.002005 SOL/)).toBeTruthy()
    expect(within(panel).getByText('Devnet test funds')).toBeTruthy()
  })

  it('explains when the cost cannot be worked out', async () => {
    connection.getMinimumBalanceForRentExemption.mockRejectedValue(
      new Error('rpc down'),
    )
    setup()
    expect(await screen.findByText(/couldn't work out the cost/)).toBeTruthy()
    expect(screen.queryByText('Devnet test funds')).toBeNull()
  })
})

describe('CreateDropForm wallet gate', () => {
  it('disables Create drop and asks to connect when no wallet is connected', () => {
    wallet.state.publicKey = null
    setup()
    expect(
      (screen.getByRole('button', { name: 'Create drop' }) as HTMLButtonElement)
        .disabled,
    ).toBe(true)
    expect(screen.getByText(/Connect the wallet you signed in with/)).toBeTruthy()
  })

  it('warns when the connected wallet differs from the session wallet', () => {
    wallet.state.publicKey = new PublicKey(
      'SysvarRent111111111111111111111111111111111',
    )
    setup()
    expect(screen.getByText(/not the wallet you signed in with/)).toBeTruthy()
  })
})

describe('Property 10: First invalid field gets focus', () => {
  const WAITLIST_FIELDS = [
    'title',
    'description',
    'slug',
    'image',
    'secret',
    'maxSupply',
  ] as const

  it('focuses the first invalid field in form order and links every error by aria-describedby', async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.subarray([...WAITLIST_FIELDS], { minLength: 1 }),
        async subset => {
          cleanup()
          fetchMock.mockReset()
          const messages: Record<string, string> = {}
          for (const f of subset) messages[f] = `Problem with ${f}.`
          fetchMock.mockImplementation(() =>
            json(
              {
                code: 'invalid',
                message: 'Fix the highlighted fields.',
                fields: messages,
              },
              400,
            ),
          )
          setup()
          fillWaitlist()
          await submit()

          const first = WAITLIST_FIELDS.find(f => subset.includes(f))!
          await waitFor(() =>
            expect(document.activeElement?.id).toBe(`create-${first}`),
          )
          for (const f of subset) {
            const error = screen.getByText(messages[f])
            const control = document.getElementById(`create-${f}`)!
            expect(control.getAttribute('aria-invalid')).toBe('true')
            expect(control.getAttribute('aria-describedby') ?? '').toContain(
              error.id,
            )
          }
          // The step list stays hidden while the fix is in the fields.
          expect(screen.queryByRole('list', { name: 'Creating your drop' }))
            .toBeNull()
        },
      ),
      { numRuns: 12 },
    )
  })

  it('clears a field message as soon as the person edits that field', async () => {
    fetchMock.mockImplementation(() =>
      json({ message: 'Fix it.', fields: { title: 'Title is taken.' } }, 400),
    )
    setup()
    fillWaitlist()
    await submit()
    await screen.findByText('Title is taken.')
    type('Title', 'Different')
    await waitFor(() => expect(screen.queryByText('Title is taken.')).toBeNull())
  })

  it('checks the event pass price locally and focuses it without calling the server', async () => {
    setup()
    fireEvent.click(screen.getByRole('radio', { name: /Anti-Scalper Event/ }))
    type('Title', 'Gig')
    await submit()
    await screen.findByText('Enter a price in SOL, for example 0.05.')
    await waitFor(() =>
      expect(document.activeElement?.id).toBe('create-basePriceSol'),
    )
    expect(fetchMock).not.toHaveBeenCalled()
  })
})

describe('Property 1: Step lists name the current step (create phases)', () => {
  function hold(phase: StepPhase) {
    fetchMock.mockImplementation(async (url: string) => {
      if (url === '/api/drops') {
        if (phase === 'creating') return never()
        return mockCreateOk()(url)
      }
      return phase === 'publishing' ? never() : json({ ok: true })
    })
    if (phase === 'signing') claim.send.mockImplementation(() => new Promise(() => {}))
    if (phase === 'confirming') claim.wait.mockImplementation(() => new Promise(() => {}))
  }

  it('marks exactly the current step and announces its plain-English copy', async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.constantFrom<StepPhase>(
          'creating',
          'signing',
          'confirming',
          'publishing',
        ),
        async phase => {
          cleanup()
          vi.clearAllMocks()
          claim.send.mockResolvedValue('sig1')
          claim.wait.mockResolvedValue(true)
          hold(phase)
          setup()
          fillWaitlist()
          await submit()

          const list = await screen.findByRole('list', {
            name: 'Creating your drop',
          })
          await waitFor(() => {
            const current = list.querySelectorAll('[aria-current="step"]')
            expect(current).toHaveLength(1)
            expect(current[0].textContent).toContain(STEPS[phase])
          })
          const live = document.querySelector('[role=status][aria-live=polite]')
          expect(live?.textContent).toBe(STEPS[phase])
        },
      ),
      { numRuns: 8 },
    )
  })

  it('marks the failed step and offers Try again after a network failure', async () => {
    claim.wait.mockResolvedValue(false)
    setup()
    fillWaitlist()
    await submit()
    expect(
      (await screen.findAllByText(/didn't confirm your transaction/)).length,
    ).toBeGreaterThan(0)
    const list = screen.getByRole('list', { name: 'Creating your drop' })
    const current = list.querySelector('[aria-current="step"]')
    expect(current?.textContent).toContain(STEPS.confirming)
    expect(screen.getByRole('button', { name: 'Try again' })).toBeTruthy()
  })
})

describe('CreateDropForm done state', () => {
  async function finish() {
    setup()
    fillWaitlist()
    await submit()
    return screen.findByRole('heading', { name: /Your drop is live/ })
  }

  it('shows the share links, Blink hint, QR, next steps and Open drop', async () => {
    await finish()
    const origin = window.location.origin
    expect(screen.getByText(`${origin}/drop/fan-club`)).toBeTruthy()
    expect(
      screen.getByText(
        `https://dial.to/devnet?action=solana-action:${encodeURIComponent(`${origin}/api/actions/drop/fan-club`)}`,
      ),
    ).toBeTruthy()
    expect(
      screen.getByText('Paste this where Blinks are supported, such as dial.to.'),
    ).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Copy drop link' })).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Copy blink link' })).toBeTruthy()
    expect(
      await screen.findByRole('img', { name: /QR code for your drop link/ }),
    ).toBeTruthy()
    expect(
      screen.getByText('Open drop').closest('a')?.getAttribute('href'),
    ).toBe(`${origin}/drop/fan-club`)
    expect(screen.getByText('What happens next')).toBeTruthy()
    expect(screen.getByText('Share the link')).toBeTruthy()
    expect(screen.getByText('Watch the counts')).toBeTruthy()
    expect(screen.getByText('Close the drop for cashback')).toBeTruthy()
  })

  it('Create another returns to an empty, editable form', async () => {
    await finish()
    fireEvent.click(screen.getByRole('button', { name: 'Create another' }))
    const title = (await screen.findByLabelText('Title')) as HTMLInputElement
    expect(title.value).toBe('')
    expect(title.disabled).toBe(false)
    expect(
      (screen.getByLabelText(/Secret link or perk/) as HTMLTextAreaElement)
        .value,
    ).toBe('')
    expect(screen.queryByRole('heading', { name: /Your drop is live/ })).toBeNull()
    expect(screen.getByRole('button', { name: 'Create drop' })).toBeTruthy()
  })
})
