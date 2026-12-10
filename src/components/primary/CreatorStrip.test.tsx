// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest'
import { cleanup, render, screen } from '@testing-library/react'
import { configureAxe } from 'vitest-axe'
import * as matchers from 'vitest-axe/matchers'
import { CreatorStrip } from './CreatorStrip'

expect.extend(matchers)
const axe = configureAxe({
  runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa'] },
  rules: { 'color-contrast': { enabled: false } },
})

const counts = { claimed: 4, humans: 3, bots: 1, maxSupply: 10 }

afterEach(cleanup)

describe('CreatorStrip', () => {
  it('shows the counts, both share links and the way to cashback', async () => {
    const { container } = render(
      <CreatorStrip slug='spring' title='Spring drop' counts={counts} closed={false} />,
    )
    const group = screen.getByRole('group', { name: 'Your drop' })
    expect(group.id).toBe('creator-strip')
    expect(screen.getByText('4 of 10')).toBeTruthy()
    expect(screen.getByText('Humans verified').nextElementSibling?.textContent).toBe('3')
    expect(screen.getByText('Bots blocked').nextElementSibling?.textContent).toBe('1')
    expect(container.textContent).toContain(`${window.location.origin}/drop/spring`)
    expect(container.textContent).toContain('spool-action.vercel.app/?action=solana-action:')
    expect(screen.getByRole('button', { name: 'Copy drop link' })).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Copy blink link' })).toBeTruthy()
    const jump = screen.getByRole('button', { name: 'Close the drop or collect cashback' })
    expect(jump.getAttribute('href')).toBe('#cashback')
    expect(await axe(container)).toHaveNoViolations()
  })

  it('says so when the counts could not be read', () => {
    render(<CreatorStrip slug='spring' title='Spring drop' counts={null} closed={false} />)
    expect(screen.getByText(/couldn't read the counts/)).toBeTruthy()
  })

  it('points to cashback once the drop is closed', () => {
    render(<CreatorStrip slug='spring' title='Spring drop' counts={counts} closed />)
    expect(screen.getByText('This drop is closed.')).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Go to cashback' })).toBeTruthy()
  })
})
