// @vitest-environment jsdom
import { Suspense, type ReactElement, type ReactNode } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, render, screen } from '@testing-library/react'
import fc from 'fast-check'

const { DROP_ADDRESS, RECEIPT_ADDRESS, state } = vi.hoisted(() => ({
  DROP_ADDRESS: '11111111111111111111111111111113',
  RECEIPT_ADDRESS: '11111111111111111111111111111114',
  state: {
    kind: 'valid' as 'valid' | 'invalid' | 'unavailable',
    title: 'Demo event',
  },
}))

vi.mock('@/lib/log', () => ({
  log: { warn: vi.fn(), info: vi.fn(), error: vi.fn() },
}))
vi.mock('@/lib/db', () => ({
  dbTry: async (_label: string, fn: () => Promise<unknown>) => ({
    ok: true,
    value: await fn(),
  }),
}))
vi.mock('@/lib/prisma', () => ({
  prisma: {
    drop: { findUnique: vi.fn(async () => ({ title: state.title })) },
  },
}))
vi.mock('@/lib/solana-server', () => ({ getConnection: () => ({}) }))
vi.mock('@/lib/solana', () => ({
  programId: () => ({ equals: () => true }),
  toPublicKey: (v: string) => v,
  readAccount: vi.fn(async () => {
    if (state.kind === 'unavailable') throw new Error('rpc down')
    if (state.kind === 'invalid') return null
    return { owner: { equals: () => true }, data: Buffer.alloc(0) }
  }),
}))
vi.mock('@/lib/program-client', () => ({
  fetchDropByAddress: vi.fn(async () => ({
    slug: 'demo',
    address: { toBase58: () => DROP_ADDRESS },
  })),
  decodeClaimReceipt: vi.fn(() => ({ drop: DROP_ADDRESS })),
}))

import CheckPage from './page'

async function renderCheck() {
  const page = CheckPage({
    params: Promise.resolve({ receipt: RECEIPT_ADDRESS }),
    searchParams: Promise.resolve({}),
  }) as ReactElement<{ children: ReactElement<{ children: ReactNode }> }>
  // The page is `main > Suspense > async view`. Await the async view and
  // render its output, as jsdom cannot resolve async server components.
  const suspense = page.props.children as ReactElement<{
    children: ReactElement<{
      params: Promise<never>
      searchParams: Promise<never>
    }>
  }>
  expect(suspense.type).toBe(Suspense)
  const view = suspense.props.children
  const out = await (view.type as (p: object) => Promise<ReactNode>)(view.props)
  return render(<main>{out}</main>)
}

beforeEach(() => {
  state.kind = 'valid'
  state.title = 'Demo event'
})
afterEach(cleanup)

describe('check page states', () => {
  it('valid: icon, "Valid pass for <title>", status role', async () => {
    const { container } = await renderCheck()
    const h1 = await screen.findByRole('heading', {
      level: 1,
      name: 'Valid pass for Demo event',
    })
    const region = h1.closest('[role="status"]') as HTMLElement
    expect(region).toBeTruthy()
    expect(region.querySelector('svg')).toBeTruthy()
    expect(container.textContent).not.toMatch(/Not valid/)
    expect(
      screen.getByText('Back to Vouch').closest('a')?.getAttribute('href'),
    ).toBe('/')
  })

  it('invalid: icon and the words "Not valid"', async () => {
    state.kind = 'invalid'
    await renderCheck()
    const h1 = await screen.findByRole('heading', {
      level: 1,
      name: 'Not valid',
    })
    const region = h1.closest('[role="status"]') as HTMLElement
    expect(region).toBeTruthy()
    expect(region.querySelector('svg')).toBeTruthy()
    expect(screen.queryByText(/Valid pass for/)).toBeNull()
  })

  it('outage: icon and text, never reads "Not valid"', async () => {
    state.kind = 'unavailable'
    const { container } = await renderCheck()
    const h1 = await screen.findByRole('heading', {
      level: 1,
      name: /couldn't check this pass/,
    })
    expect(h1.parentElement?.querySelector('svg')).toBeTruthy()
    expect(screen.getByText('This is not a result')).toBeTruthy()
    expect(container.textContent).not.toMatch(/not valid/i)
    expect(screen.queryByText(/Valid pass for/)).toBeNull()
  })
})

describe('Property 6: Shown data is rendered data', () => {
  it('a valid pass shows any generated title', async () => {
    // Non-blank titles with no leading/trailing space, as the text node is trimmed by name matching.
    const title = fc
      .string({ minLength: 1, maxLength: 60 })
      .filter(s => s.trim() === s && !/\s{2,}/.test(s))
    await fc.assert(
      fc.asyncProperty(title, async t => {
        state.kind = 'valid'
        state.title = t
        const { container } = await renderCheck()
        const h1 = container.querySelector('h1')
        const ok = h1?.textContent === `Valid pass for ${t}`
        cleanup()
        return ok
      }),
      { numRuns: 50 },
    )
  })
})
