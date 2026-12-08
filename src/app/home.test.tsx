// @vitest-environment jsdom
import {
  cloneElement,
  isValidElement,
  type ReactElement,
  type ReactNode,
} from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, render, screen } from '@testing-library/react'
import fc from 'fast-check'
import { configureAxe } from 'vitest-axe'
import * as matchers from 'vitest-axe/matchers'

expect.extend(matchers)

const axe = configureAxe({
  runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa'] },
  rules: { 'color-contrast': { enabled: false } },
})

const { state } = vi.hoisted(() => ({
  state: {
    rows: [] as unknown[],
    dbFails: false,
    chain: null as null | { claimed: number; humans: number; bots: number },
  },
}))

vi.mock('next/cache', () => ({ cacheLife: vi.fn(), cacheTag: vi.fn() }))
vi.mock('next/navigation', () => ({
  useRouter: () => ({ replace: vi.fn(), refresh: vi.fn() }),
}))
vi.mock('@/lib/log', () => ({
  log: { warn: vi.fn(), info: vi.fn(), error: vi.fn() },
}))
vi.mock('@/lib/db', () => ({
  dbTry: async (_label: string, fn: () => Promise<unknown>) =>
    state.dbFails
      ? { ok: false, error: new Error('db down') }
      : { ok: true, value: await fn() },
}))
vi.mock('@/lib/prisma', () => ({
  prisma: {
    drop: {
      findMany: vi.fn(async () => state.rows),
      update: vi.fn(async () => ({})),
    },
  },
}))
vi.mock('@/lib/solana-server', () => ({ getConnection: () => ({}) }))
vi.mock('@/lib/program-client', () => ({
  fetchDropByAddress: vi.fn(async () =>
    state.chain
      ? {
          claimedCount: state.chain.claimed,
          humansVerifiedCount: state.chain.humans,
          botsBlockedCount: state.chain.bots,
          cashbackPoolLamports: 0n,
          closedAt: 0n,
        }
      : null,
  ),
}))

import Home from './(site)/page'

globalThis.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
}

/** Awaits each async server component in the tree and renders its output in its place. */
async function resolveTree(node: ReactNode): Promise<ReactNode> {
  if (Array.isArray(node)) return Promise.all(node.map(resolveTree))
  if (!isValidElement(node)) return node
  const el = node as ReactElement<{ children?: ReactNode }>
  const type = el.type as unknown
  if (typeof type === 'function' && type.constructor.name === 'AsyncFunction') {
    return resolveTree(await (type as (p: object) => Promise<ReactNode>)(el.props))
  }
  const children = el.props.children
  if (children === undefined) return el
  const resolved = await resolveTree(children)
  return Array.isArray(resolved)
    ? cloneElement(el, undefined, ...resolved)
    : cloneElement(el, undefined, resolved)
}

async function renderHome() {
  return render(<>{await resolveTree(Home())}</>)
}

function row(i: number, title: string, maxSupply: number, onchain: boolean) {
  return {
    id: `d${i}`,
    slug: `drop-${i}`,
    title,
    type: i % 2 ? 'EVENT_PASS' : 'WAITLIST',
    maxSupply,
    onchainAddress: onchain ? '11111111111111111111111111111113' : null,
    lastChainState: null,
    lastChainReadAt: null,
  }
}

beforeEach(() => {
  state.rows = []
  state.dbFails = false
  state.chain = null
})
afterEach(cleanup)

describe('landing page feed', () => {
  // Feature: glaze-ui, Property 6: Shown data is rendered data
  // **Validates: Requirements 9.2**
  it('renders the title, remaining count, counts and attribution for any drop', async () => {
    const titleArb = fc
      .stringMatching(/^[A-Za-z][A-Za-z0-9]{3,12}( [A-Za-z0-9]{2,8})?$/)
      .map(s => `${s}`)
    await fc.assert(
      fc.asyncProperty(
        titleArb,
        fc.integer({ min: 1, max: 500 }),
        fc.integer({ min: 0, max: 500 }),
        fc.integer({ min: 0, max: 500 }),
        fc.integer({ min: 0, max: 500 }),
        fc.boolean(),
        async (title, maxSupply, claimed, humans, bots, live) => {
          state.rows = [row(1, `Zz ${title}`, maxSupply, live)]
          state.chain = live ? { claimed, humans, bots } : null
          const { container, unmount } = await renderHome()
          try {
            const feed = container.querySelector('#drops') as HTMLElement
            const card = feed.querySelector('li') as HTMLElement
            expect(card.textContent).toContain(`Zz ${title}`)
            expect(card.textContent).toContain('Onchain & market data powered by CoinGecko API')
            if (live) {
              const left = Math.max(0, maxSupply - claimed)
              expect(card.textContent).toContain(`${left} of ${maxSupply} left`)
              expect(card.textContent).toContain('Humans verified')
              expect(card.textContent).toContain('Bots blocked')
              const values = [...card.querySelectorAll('dd')].map(d => d.textContent)
              expect(values).toEqual([String(humans), String(bots)])
            } else {
              expect(card.textContent).toContain(
                "We couldn't read how many are left just now.",
              )
              expect(card.textContent).toContain(
                "We couldn't read the counts just now.",
              )
            }
          } finally {
            unmount()
          }
        },
      ),
      { numRuns: 20 },
    )
  })

  // Feature: glaze-ui, Property 2: Every state is accessible and failures are actionable
  // **Validates: Requirements 13.1**
  it('shows an accessible, actionable alert when the feed is unavailable', async () => {
    state.dbFails = true
    const { container } = await renderHome()
    const alert = await screen.findByRole('alert')
    expect(alert.textContent).toContain('Reload this page to try again.')
    // The bot test still works without a drop list.
    await screen.findByRole('heading', { level: 2, name: 'Bot test' })
    expect(screen.queryByRole('combobox', { name: 'Drop to test' })).toBeNull()
    expect(await axe(container)).toHaveNoViolations()
  })

  it('shows one live count line summed from the cached feed', async () => {
    state.rows = [row(1, 'Alpha drop', 50, true), row(2, 'Beta drop', 20, true)]
    state.chain = { claimed: 5, humans: 4, bots: 3 }
    await renderHome()
    const line = await screen.findByTestId('live-count')
    expect(line.textContent).toBe('8 humans verified · 6 bots blocked across 2 drops')
  })

  it('shows the empty state with one action and the bot test, with no violations', async () => {
    const { container } = await renderHome()
    await screen.findByText('No drops yet.')
    const action = screen.getByText('Create the first drop').closest('a, button')
    expect(action?.getAttribute('href')).toBe('/create')
    expect(await axe(container)).toHaveNoViolations()
  })

  it('activates the 2x2 scroll-snap track only when more than 4 drops are live', async () => {
    state.rows = [1, 2, 3, 4].map(i => row(i, `Drop ${i}`, 50, true))
    state.chain = { claimed: 1, humans: 1, bots: 0 }
    const first = await renderHome()
    const listFour = first.container.querySelector('#drops ul')
    expect(listFour?.getAttribute('data-drops-snap')).toBeNull()
    first.unmount()

    state.rows = [1, 2, 3, 4, 5].map(i => row(i, `Drop ${i}`, 50, true))
    const second = await renderHome()
    const listFive = second.container.querySelector('#drops ul')
    expect(listFive?.getAttribute('data-drops-snap')).toBe('true')
    expect(listFive?.querySelectorAll('li').length).toBe(5)
    expect(await axe(second.container)).toHaveNoViolations()
  })
})
