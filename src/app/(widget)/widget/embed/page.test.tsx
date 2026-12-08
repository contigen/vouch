// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, render, screen } from '@testing-library/react'
import type { ReactElement } from 'react'
import { configureAxe } from 'vitest-axe'
import * as matchers from 'vitest-axe/matchers'

expect.extend(matchers)
const axe = configureAxe({
  runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa'] },
  rules: { 'color-contrast': { enabled: false } },
})

vi.mock('server-only', () => ({}))
const db = vi.hoisted(() => ({ findUnique: vi.fn() }))
vi.mock('@/lib/prisma', () => ({
  prisma: { reputationSite: { findUnique: db.findUnique } },
}))
vi.mock('@/components/primary/WidgetEmbed', () => ({
  WidgetEmbed: (p: { siteKey: string; hostOrigin: string }) => (
    <div data-testid='embed'>{`${p.siteKey}|${p.hostOrigin}`}</div>
  ),
}))

import WidgetEmbedPage from './page'

/** The page is main > Suspense > EmbedContent. Run EmbedContent directly (it is async). */
async function renderPage(params: Record<string, string>) {
  const page = WidgetEmbedPage({ searchParams: Promise.resolve(params) }) as ReactElement<{ children: ReactElement }>
  const suspense = page.props.children as ReactElement<{ children: ReactElement }>
  const content = suspense.props.children as ReactElement<object>
  const tree = await (content.type as (p: unknown) => Promise<ReactElement>)(content.props)
  return render(<main>{tree}</main>)
}

const NOT_SET_UP = 'This widget is not set up for this site.'

afterEach(() => {
  cleanup()
  db.findUnique.mockReset()
})

describe('/widget/embed page', () => {
  it('renders the widget for a registered site and origin', async () => {
    db.findUnique.mockResolvedValue({
      siteKey: 'site-1',
      allowedOrigins: ['https://host.example'],
    })
    await renderPage({ site: 'site-1', origin: 'https://host.example' })
    expect(screen.getByTestId('embed').textContent).toBe('site-1|https://host.example')
  })

  it.each([
    ['unknown site', {}, null],
    ['missing origin', { site: 'site-1' }, { siteKey: 'site-1', allowedOrigins: ['https://host.example'] }],
    [
      'unregistered origin',
      { site: 'site-1', origin: 'https://evil.example' },
      { siteKey: 'site-1', allowedOrigins: ['https://host.example'] },
    ],
  ])('shows the not-set-up fallback for %s, with no wallet controls', async (_n, params, site) => {
    db.findUnique.mockResolvedValue(site)
    const { container } = await renderPage(params as Record<string, string>)
    expect(screen.getByText(NOT_SET_UP)).toBeTruthy()
    expect(screen.queryByTestId('embed')).toBeNull()
    expect(screen.queryAllByRole('button')).toHaveLength(0)
    expect(await axe(container)).toHaveNoViolations()
  })

  it('fails closed when the lookup throws', async () => {
    db.findUnique.mockRejectedValue(new Error('db down'))
    await renderPage({ site: 'site-1', origin: 'https://host.example' })
    expect(screen.getByText(NOT_SET_UP)).toBeTruthy()
  })
})
