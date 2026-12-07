// @vitest-environment jsdom
import { cloneElement, type ReactElement, type ReactNode } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, render, screen } from '@testing-library/react'
import { configureAxe } from 'vitest-axe'
import * as matchers from 'vitest-axe/matchers'

expect.extend(matchers)

const axe = configureAxe({
  runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa'] },
  rules: { 'color-contrast': { enabled: false } },
})

const seeded = vi.hoisted(() => ({
  creator: '11111111111111111111111111111112',
  row: null as unknown,
}))

vi.mock('next/cache', () => ({ cacheLife: vi.fn(), cacheTag: vi.fn() }))
vi.mock('next/navigation', () => ({
  notFound: () => {
    throw new Error('NEXT_NOT_FOUND')
  },
}))
vi.mock('@/lib/prisma', () => ({
  prisma: {
    drop: {
      findUnique: vi.fn(async () => ({
        slug: 'demo',
        title: 'Demo event',
        description: 'A seeded event pass.',
        type: 'EVENT_PASS',
        status: 'PUBLISHED',
        creatorWallet: seeded.creator,
        basePriceLamports: 1_000_000_000n,
        maxSupply: 50,
        onchainAddress: null,
        deletedAt: null,
      })),
    },
  },
}))
vi.mock('@/lib/db', () => ({
  dbTry: async (_label: string, fn: () => Promise<unknown>) => ({ ok: true, value: await fn() }),
}))
vi.mock('@/lib/solana-server', () => ({ getConnection: () => ({}) }))
vi.mock('@/lib/program-client', () => ({
  fetchDrop: vi.fn(async () => ({
    claimedCount: 10,
    humansVerifiedCount: 7,
    botsBlockedCount: 3,
    maxSupply: 50,
    closedAt: 0n,
    cashbackPoolLamports: 0n,
  })),
}))
vi.mock('@solana/wallet-adapter-react', () => ({
  useWallet: () => ({ publicKey: null, signMessage: undefined, sendTransaction: vi.fn() }),
  useConnection: () => ({ connection: {} }),
}))
vi.mock('@solana/wallet-adapter-react-ui', () => ({
  WalletMultiButton: () => <button type='button'>Select Wallet</button>,
}))
vi.mock('next-auth/react', () => ({ signIn: vi.fn(), getSession: vi.fn() }))

import DropPage from './page'

afterEach(cleanup)

describe('/drop/[slug] accessibility', () => {
  it('has no violations for a seeded Event pass Drop', async () => {
    // React cannot resolve an async server component in a client render, so the async
    // DropDetails child is awaited here and its output is rendered in its place.
    const page = DropPage({ params: Promise.resolve({ slug: 'demo' }) }) as ReactElement<{
      children: ReactNode[]
    }>
    const [suspense, footer] = page.props.children as [ReactElement<{ children: ReactElement }>, ReactNode]
    const details = suspense.props.children as ReactElement<object> & {
      type: (p: object) => Promise<ReactNode>
    }
    const resolved = await details.type(details.props)
    const { container } = render(cloneElement(page, {}, resolved, footer))
    await screen.findByRole('heading', { level: 1, name: 'Demo event' })
    await screen.findByRole('button', { name: 'Verify & Claim' })
    expect(screen.getAllByText('Devnet test funds').length).toBeGreaterThan(0)
    expect(await axe(container)).toHaveNoViolations()
  })
})
