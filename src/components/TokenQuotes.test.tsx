// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, render, screen } from '@testing-library/react'
import { TokenQuotes } from './TokenQuotes'

// jsdom has no ResizeObserver; the Glaze table uses one.
globalThis.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
}

const A = 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v'
const B = 'JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN'
const tokens = [
  { address: A, symbol: 'USDC' },
  { address: B, symbol: 'JUP' },
]
const T0 = Date.parse('2026-01-01T00:00:00.000Z')
const set = {
  ticketUsd: 100,
  solUsd: 100,
  quotedAt: new Date(T0).toISOString(),
  quotes: [
    {
      address: A,
      status: 'quoted',
      tokenAmount: 100,
      priceUsd: 1,
      reserveUsd: 2000,
    },
    { address: B, status: 'no_depth' },
  ],
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval'] })
  vi.setSystemTime(T0)
})
afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

const mount = async (fetchImpl: () => Promise<Response>) => {
  vi.stubGlobal('fetch', vi.fn(fetchImpl))
  render(<TokenQuotes ticketLamports='1000000000' tokens={tokens} />)
  await act(async () => {})
}

describe('TokenQuotes', () => {
  it('shows quotes, the timestamp, no-depth text and the Devnet SOL note', async () => {
    await mount(async () => new Response(JSON.stringify(set), { status: 200 }))
    expect(screen.getByText('about 100')).toBeTruthy()
    expect(screen.getByText('Not enough market depth')).toBeTruthy()
    expect(screen.getByText(/12:00:00 AM UTC/)).toBeTruthy()
    expect(screen.getByText(/pay with Devnet SOL/)).toBeTruthy()
    expect(screen.queryByText(/out of date/)).toBeNull()
  })

  it('marks quotes stale after 60 seconds, not before', async () => {
    await mount(async () => new Response(JSON.stringify(set), { status: 200 }))
    await act(async () => {
      vi.setSystemTime(T0 + 60_000)
      vi.advanceTimersByTime(5000)
    })
    expect(screen.getByText(/out of date/)).toBeTruthy()
  })

  it('does not mark quotes stale at exactly 60 seconds', async () => {
    await mount(async () => new Response(JSON.stringify(set), { status: 200 }))
    await act(async () => {
      vi.setSystemTime(T0 + 55_000)
      vi.advanceTimersByTime(5000)
    })
    expect(screen.queryByText(/out of date/)).toBeNull()
  })

  it('shows "Quotes unavailable" with a retry when the request fails', async () => {
    await mount(async () => new Response('{}', { status: 502 }))
    expect(screen.getByText('Quotes unavailable')).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Try again' })).toBeTruthy()
  })

  it('shows "Quotes unavailable" when the network throws', async () => {
    await mount(async () => {
      throw new TypeError('offline')
    })
    expect(screen.getByText('Quotes unavailable')).toBeTruthy()
  })
})
