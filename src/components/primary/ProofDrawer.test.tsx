// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest'
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { ProofDrawer } from './ProofDrawer'
import type { ProofSummary } from '@/lib/verify'

// jsdom has no ResizeObserver; the Glaze sheet body uses one.
globalThis.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
}

const pillar = { raw: 10, applied: 10, range: [0, 40] as [number, number] }
const proof = {
  id: 'p1',
  walletAddress: 'w',
  source: 'WEB',
  scorerVersion: '1',
  score: 72,
  verdict: 'PASS',
  plainStatus: 'Looks human',
  referenceTime: 1_700_000_000,
  requestedAt: '2024-01-02T03:04:05.000Z',
  completedAt: '2024-01-02T03:04:06.000Z',
  calls: [
    {
      seq: 0,
      endpointTemplate: '/onchain/x',
      path: '/onchain/x',
      query: { page: '1', x_cg_pro_api_key: 'SECRET' },
      requestedAt: '2024-01-02T03:04:05.000Z',
      httpStatus: 200,
      durationMs: 5,
      sha256: 'abc',
      bytes: 1,
    },
  ],
  auditTrail: {
    scorerVersion: '1',
    referenceTime: 1_700_000_000,
    inputs: { holdings: { liquid: ['a', 'b'] } },
    pillars: { p1: pillar, p2: pillar, p3: pillar },
  },
  notAvailable: [{ metric: 'holdings[a].valueUsd', reason: 'x' }],
} as unknown as ProofSummary

afterEach(cleanup)

const openSheet = () => fireEvent.click(screen.getByRole('button', { name: 'Inspect Verifiable CoinGecko Proof' }))

describe('ProofDrawer', () => {
  it('is closed by default, then opens a named sheet that hides the API key', async () => {
    const { container } = render(<ProofDrawer proof={proof} />)
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(container.textContent).not.toContain('page=1')

    openSheet()
    const dialog = await screen.findByRole('dialog', { name: 'Inspect Verifiable CoinGecko Proof' })
    fireEvent.click(within(dialog).getByRole('button', { name: 'Technical details' }))
    expect(await within(dialog).findByText('page=1')).toBeTruthy()
    expect(document.body.textContent).not.toContain('SECRET')
  })

  it('shows Not available, reuse notice, and explorer link', async () => {
    render(<ProofDrawer proof={proof} reused txSignature='sig1' />)
    openSheet()
    await screen.findByRole('dialog')
    expect(screen.getByText(/holdings\[a\]\.valueUsd: Not available/)).toBeTruthy()
    expect(screen.getByText(/Reused from a verification run at 2024-01-02 03:04:05 UTC/)).toBeTruthy()
    expect(screen.getByText('View on Devnet Explorer').getAttribute('href')).toContain('cluster=devnet')
    expect(screen.getByText('Onchain & market data powered by CoinGecko API')).toBeTruthy()
  })
})
