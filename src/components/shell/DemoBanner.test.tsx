// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, render, screen } from '@testing-library/react'

const m = vi.hoisted(() => ({ fetchConfig: vi.fn() }))
vi.mock('next/cache', () => ({ cacheLife: () => {} }))
vi.mock('@/lib/program-client', () => ({ fetchConfig: m.fetchConfig }))
vi.mock('@/lib/solana-server', () => ({ getConnection: () => ({}) }))

import { DemoBanner } from './DemoBanner'

afterEach(() => {
  cleanup()
  m.fetchConfig.mockReset()
})

async function show() {
  render(await DemoBanner())
}

describe('DemoBanner', () => {
  it('shows the exact text as a status when demo mode is on', async () => {
    m.fetchConfig.mockResolvedValue({ demoMode: true })
    await show()
    const banner = screen.getByTestId('demo-banner')
    expect(banner.getAttribute('role')).toBe('status')
    expect(banner.textContent).toContain('Demo mode is active. Bonds can be refunded early.')
  })

  it('renders nothing when demo mode is off', async () => {
    m.fetchConfig.mockResolvedValue({ demoMode: false })
    await show()
    expect(screen.queryByTestId('demo-banner')).toBeNull()
  })

  it('renders nothing when the config is missing or the read fails', async () => {
    m.fetchConfig.mockResolvedValue(null)
    await show()
    expect(screen.queryByTestId('demo-banner')).toBeNull()
    m.fetchConfig.mockRejectedValue(new Error('429'))
    await show()
    expect(screen.queryByTestId('demo-banner')).toBeNull()
  })
})
