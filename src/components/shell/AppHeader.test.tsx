// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, render, screen } from '@testing-library/react'

vi.mock('@/components/WalletButton', () => ({
  WalletButton: () => <Button>Connect wallet</Button>,
}))

import { Button } from '@/components/glaze/ui/button'
import { AppHeader, NAV_LINKS } from './AppHeader'

afterEach(cleanup)

describe('AppHeader', () => {
  it('exports Drops, Create and Passport in order', () => {
    expect(NAV_LINKS).toEqual([
      { href: '/', label: 'Drops' },
      { href: '/create', label: 'Create' },
      { href: '/passport', label: 'Passport' },
    ])
  })

  it('renders a main nav with a link per entry, plus the brand and wallet control', () => {
    render(<AppHeader />)
    const nav = screen.getByRole('navigation', { name: 'Main' })
    for (const { href, label } of NAV_LINKS) {
      // The Glaze link button renders an anchor with role="button".
      const link = screen.getByText(label).closest('a')
      expect(link).not.toBeNull()
      expect(nav.contains(link)).toBe(true)
      expect(link?.getAttribute('href')).toBe(href)
    }
    expect(screen.getByRole('link', { name: 'Vouch' }).getAttribute('href')).toBe('/')
    expect(screen.getByRole('button', { name: 'Connect wallet' })).toBeTruthy()
  })
})
