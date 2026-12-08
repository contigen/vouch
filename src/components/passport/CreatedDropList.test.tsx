// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest'
import { cleanup, render, screen } from '@testing-library/react'
import { CreatedDropList, type CreatedDropItem } from './CreatedDropList'

const drop = (over: Partial<CreatedDropItem> = {}): CreatedDropItem => ({
  slug: 'spring',
  title: 'Spring drop',
  type: 'EVENT_PASS',
  status: 'PUBLISHED',
  maxSupply: 50,
  createdAtMs: Date.UTC(2025, 0, 15),
  ...over,
})

afterEach(cleanup)

describe('CreatedDropList', () => {
  it('renders nothing when the wallet created no drops', () => {
    const { container } = render(<CreatedDropList drops={[]} />)
    expect(container.firstChild).toBeNull()
  })

  it('lists each drop as a link to its page with plain status', () => {
    render(
      <CreatedDropList
        drops={[drop(), drop({ slug: 'old', title: 'Old list', type: 'WAITLIST', status: 'CLOSED', maxSupply: 1 })]}
      />,
    )
    expect(screen.getByRole('heading', { name: 'Drops you created' })).toBeTruthy()
    expect(screen.getByRole('link', { name: 'Spring drop' }).getAttribute('href')).toBe('/drop/spring')
    expect(screen.getByRole('link', { name: 'Old list' }).getAttribute('href')).toBe('/drop/old')
    expect(screen.getByText('Live')).toBeTruthy()
    expect(screen.getByText('Closed')).toBeTruthy()
    expect(screen.getByText(/Waitlist, 1 spot\./)).toBeTruthy()
    expect(screen.getByText(/Event pass, 50 spots\./)).toBeTruthy()
  })
})
