// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react'
import { configureAxe } from 'vitest-axe'
import * as matchers from 'vitest-axe/matchers'
import { BotSimulator } from './BotSimulator'

expect.extend(matchers)

// jsdom has no layout engine, so colour contrast cannot be computed here.
const axe = configureAxe({
  runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa'] },
  rules: { 'color-contrast': { enabled: false } },
})

globalThis.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
}

const W1 = '11111111111111111111111111111112'
const W2 = '11111111111111111111111111111113'

const OK_ROW = {
  wallet: W1,
  label: 'Test wallet 1',
  status: 'ok' as const,
  score: 12,
  verdict: 'SUSPECTED_BOT' as const,
  plainStatus: 'Suspected Bot',
  proofId: 'proof-1',
  reused: false,
  callsUsed: 2,
}
const FAILED_ROW = {
  wallet: W2,
  label: 'Test wallet 2',
  status: 'unavailable' as const,
  message: 'We could not check this wallet.',
}

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  })
}

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

async function runWith(fetchMock: ReturnType<typeof vi.fn>) {
  vi.stubGlobal('fetch', fetchMock)
  const view = render(
    <BotSimulator
      dropSlug='demo'
      renderProof={id => <p>Proof panel for {id}</p>}
    />,
  )
  fireEvent.click(screen.getByRole('button', { name: 'Run the bot test' }))
  return view
}

describe('BotSimulator asked-for column', () => {
  it('derives what each verdict would be asked for from the selected drop, with no extra request', async () => {
    const fetchMock = vi.fn(async () =>
      json({ rows: [OK_ROW, FAILED_ROW], callsUsed: 2, generated: true }),
    )
    vi.stubGlobal('fetch', fetchMock)
    render(
      <BotSimulator
        dropSlug='demo'
        offerDrop={{ type: 'WAITLIST', basePriceLamports: '0' }}
      />,
    )
    fireEvent.click(screen.getByRole('button', { name: 'Run the bot test' }))
    const table = await screen.findByRole('table', { name: 'Bot test results' })
    expect(within(table).getByText('Would be asked for')).toBeTruthy()
    expect(within(table).getByText(/refundable deposit/)).toBeTruthy()
    expect(within(table).getByText('Not checked')).toBeTruthy()
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })
})

describe('BotSimulator results', () => {
  it('renders the results table, View proof and a per-row Retry, with no violations', async () => {
    const fetchMock = vi.fn(async () =>
      json({ rows: [OK_ROW, FAILED_ROW], callsUsed: 2, generated: true }),
    )
    const { container } = await runWith(fetchMock)

    const table = await screen.findByRole('table', { name: 'Bot test results' })
    expect(within(table).getByText('Test wallet 1')).toBeTruthy()
    expect(within(table).getByText('Test wallet 2')).toBeTruthy()
    expect(within(table).getByText('Not available')).toBeTruthy()
    expect(
      within(table).getByText('We could not check this wallet.'),
    ).toBeTruthy()
    expect(
      screen.getByText('CoinGecko calls used in this test: 2'),
    ).toBeTruthy()
    expect(await axe(container)).toHaveNoViolations()

    const viewProof = screen.getByRole('button', { name: 'View proof' })
    fireEvent.click(viewProof)
    expect(screen.getByText('Proof panel for proof-1')).toBeTruthy()
    expect(viewProof.getAttribute('aria-expanded')).toBe('true')
    expect(screen.getByRole('button', { name: 'Hide proof' })).toBeTruthy()
    expect(await axe(container)).toHaveNoViolations()
  })

  it('retries one failed row and replaces it with the new result', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        json({ rows: [OK_ROW, FAILED_ROW], callsUsed: 2, generated: true }),
      )
      .mockResolvedValueOnce(
        json({
          rows: [
            {
              ...OK_ROW,
              wallet: W2,
              label: 'Test wallet 2',
              proofId: 'proof-2',
            },
          ],
          callsUsed: 1,
          generated: false,
        }),
      )
    const { container } = await runWith(fetchMock)
    await screen.findByRole('table', { name: 'Bot test results' })

    fireEvent.click(screen.getByRole('button', { name: 'Retry' }))
    await waitFor(() =>
      expect(screen.queryByRole('button', { name: 'Retry' })).toBeNull(),
    )

    expect(JSON.parse(String(fetchMock.mock.calls[1][1].body))).toMatchObject({
      dropSlug: 'demo',
      wallets: [W2],
    })
    expect(screen.getAllByRole('button', { name: 'View proof' })).toHaveLength(
      2,
    )
    expect(
      screen.getByText('CoinGecko calls used in this test: 3'),
    ).toBeTruthy()
    expect(await axe(container)).toHaveNoViolations()
  })
})

describe('BotSimulator failures', () => {
  it('shows "Too many tries" with the server message on a 429, with no violations', async () => {
    const message = 'Too many tests from this device. Try again in a minute.'
    const { container } = await runWith(
      vi.fn(async () =>
        json({ error: { code: 'rate_limited', message } }, 429),
      ),
    )
    const alert = await screen.findByRole('alert')
    expect(within(alert).getByText('Too many tries')).toBeTruthy()
    expect(within(alert).getByText(message)).toBeTruthy()
    expect(await axe(container)).toHaveNoViolations()
  })

  it('shows "The test could not run" when the request fails, with no violations', async () => {
    const { container } = await runWith(
      vi.fn(async () => {
        throw new Error('offline')
      }),
    )
    const alert = await screen.findByRole('alert')
    expect(within(alert).getByText('The test could not run')).toBeTruthy()
    expect(
      within(alert).getByText(
        'The test could not run. Check your connection and try again.',
      ),
    ).toBeTruthy()
    expect(await axe(container)).toHaveNoViolations()
  })

  it('shows the too-many-addresses error and keeps the run button disabled', async () => {
    const { container } = render(<BotSimulator />)
    fireEvent.change(screen.getByRole('textbox'), {
      target: { value: 'a b c d e f' },
    })
    await screen.findByText('Enter at most 5 addresses.')
    expect(
      (
        screen.getByRole('button', {
          name: 'Run the bot test',
        }) as HTMLButtonElement
      ).disabled,
    ).toBe(true)
    expect(await axe(container)).toHaveNoViolations()
  })
})
