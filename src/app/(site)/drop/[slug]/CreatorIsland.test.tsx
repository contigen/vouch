import { beforeEach, describe, expect, it, vi } from 'vitest'

const session = vi.hoisted(() => ({ value: null as unknown }))

vi.mock('next/server', () => ({ connection: vi.fn(async () => undefined) }))
vi.mock('@/auth', () => ({ auth: vi.fn(async () => session.value) }))

import { CreatorIsland } from './CreatorIsland'
import { CreatorGate } from './CreatorGate'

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
  it('passes sessionIsCreator=true when the session wallet is the creator', async () => {
    session.value = { user: { walletAddress: 'CreatorWallet1' } }
    const el = await CreatorIsland(props)
    expect(el.type).toBe(CreatorGate)
    expect(el.props.sessionIsCreator).toBe(true)
    expect(el.props.creator).toBe('CreatorWallet1')
    expect(el.props.slug).toBe('spring')
  })

  it('passes sessionIsCreator=false for another wallet or no session', async () => {
    session.value = { user: { walletAddress: 'SomeoneElse' } }
    const other = await CreatorIsland(props)
    expect(other.type).toBe(CreatorGate)
    expect(other.props.sessionIsCreator).toBe(false)

    session.value = null
    const none = await CreatorIsland(props)
    expect(none.type).toBe(CreatorGate)
    expect(none.props.sessionIsCreator).toBe(false)
  })
})
