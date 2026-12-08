import { beforeEach, describe, expect, it, vi } from 'vitest'

const session = vi.hoisted(() => ({ value: null as unknown }))

vi.mock('next/server', () => ({ connection: vi.fn(async () => undefined) }))
vi.mock('@/auth', () => ({ auth: vi.fn(async () => session.value) }))

import { CreatorIsland } from './CreatorIsland'
import { CreatorStrip } from '@/components/primary/CreatorStrip'

const props = {
  creator: 'CreatorWallet1',
  slug: 'spring',
  title: 'Spring drop',
  counts: { claimed: 1, humans: 1, bots: 0, maxSupply: 5 },
  closed: false,
}

beforeEach(() => {
  session.value = null
})

describe('CreatorIsland', () => {
  it('renders the strip when the session wallet is the creator', async () => {
    session.value = { user: { walletAddress: 'CreatorWallet1' } }
    const el = await CreatorIsland(props)
    expect(el?.type).toBe(CreatorStrip)
    expect(el?.props).not.toHaveProperty('creator')
    expect(el?.props.slug).toBe('spring')
  })

  it('renders nothing for another wallet or no session', async () => {
    session.value = { user: { walletAddress: 'SomeoneElse' } }
    expect(await CreatorIsland(props)).toBeNull()
    session.value = null
    expect(await CreatorIsland(props)).toBeNull()
  })
})
