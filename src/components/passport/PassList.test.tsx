// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from '@testing-library/react'
import fc from 'fast-check'
import { GlazePortalProvider } from '@/lib/glaze/portal'

// jsdom has no ResizeObserver; Glaze dialogs and collapsibles use one.
globalThis.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
}

// Cashback reads the chain and the wallet; it is covered in its own test file.
vi.mock('@/components/primary/CashbackPanel', () => ({
  CashbackPanel: () => null,
}))

import { PassList, type PassItem } from './PassList'

const pass = (over: Partial<PassItem> = {}): PassItem => ({
  receiptAddress: 'Receipt1111111111111111111111111111111111111',
  dropSlug: 'spring-drop',
  dropTitle: 'Spring drop',
  creator: 'Creator111111111111111111111111111111111111',
  verdict: 'VERIFIED_HUMAN',
  claimedAtMs: Date.UTC(2025, 0, 15),
  perk: 'Early access',
  ...over,
})

const renderList = (passes: PassItem[]) =>
  render(
    <GlazePortalProvider>
      <PassList passes={passes} />
    </GlazePortalProvider>,
  )

afterEach(cleanup)

describe('PassList', () => {
  it('renders nothing when there are no passes', () => {
    const { container } = renderList([])
    expect(container.querySelector('section')).toBeNull()
  })

  it('shows a row with title, perk and claim date', () => {
    renderList([pass()])
    expect(screen.getByRole('heading', { name: 'Your passes' })).toBeTruthy()
    expect(screen.getByText('Spring drop')).toBeTruthy()
    expect(screen.getByText('Unlocked: Early access')).toBeTruthy()
    expect(screen.getAllByText(/Jan 15, 2025/).length).toBeGreaterThan(0)
  })

  it('opens the Show pass dialog with the pass and its QR code', async () => {
    renderList([pass()])
    fireEvent.click(
      screen.getByRole('button', { name: 'Show pass for Spring drop' }),
    )
    const dialog = screen.getByRole('dialog')
    expect(within(dialog).getAllByText(/Spring drop/).length).toBeGreaterThan(0)
    expect(
      await within(dialog).findByRole('img', {
        name: /QR code for the Spring drop pass/,
      }),
    ).toBeTruthy()
  })

  it('offers referral codes for a Verified Human pass and reveals the panel', () => {
    renderList([
      pass({
        referral: {
          limit: 3,
          codes: [
            {
              code: 'ABC123',
              expiresAt: '2099-01-01T00:00:00.000Z',
              used: false,
            },
          ],
        },
      }),
    ])
    const trigger = screen.getByRole('button', {
      name: 'Referral codes for Spring drop',
    })
    expect(trigger).toBeTruthy()
    expect(screen.getByText('Up to 3 codes')).toBeTruthy()
    fireEvent.click(trigger)
    expect(screen.getByText(/ABC123/)).toBeTruthy()
  })

  it('points a Verified Human pass to the cashback card on the drop page', () => {
    renderList([pass()])
    const link = screen.getByRole('link', { name: 'Cashback for Spring drop' })
    expect(link.getAttribute('href')).toBe('/drop/spring-drop#cashback')
  })

  it('has no cashback pointer on a pass that is not Verified Human', () => {
    renderList([pass({ verdict: 'NEW_EXPLORER' })])
    expect(screen.queryByRole('link', { name: /^Cashback for/ })).toBeNull()
  })

  it('hides referral codes for a pass that is not Verified Human', () => {
    renderList([
      pass({ verdict: 'NEW_EXPLORER', referral: { limit: 3, codes: [] } }),
    ])
    expect(
      screen.queryByRole('button', { name: /Referral codes for/ }),
    ).toBeNull()
  })

  // Property 6: shown data is rendered data (per-pass title, perk, link, one copy action per code).
  it('renders every generated title, a Show pass action and one copy action per code', () => {
    const word = fc.stringMatching(/^[A-Za-z][A-Za-z0-9]{3,11}$/)
    fc.assert(
      fc.property(
        fc.uniqueArray(word, { minLength: 1, maxLength: 3 }),
        fc.uniqueArray(fc.stringMatching(/^[A-Z0-9]{6,8}$/), {
          minLength: 0,
          maxLength: 3,
        }),
        (titles, codes) => {
          const passes = titles.map((t, i) =>
            pass({
              receiptAddress: `R${i}${'1'.repeat(40)}`,
              dropTitle: `Title ${t}`,
              dropSlug: `slug-${i}`,
              referral:
                i === 0
                  ? {
                      limit: 3,
                      codes: codes.map(code => ({
                        code,
                        expiresAt: '2099-01-01T00:00:00.000Z',
                        used: false,
                      })),
                    }
                  : undefined,
            }),
          )
          const { unmount } = renderList(passes)
          for (const t of titles) {
            expect(
              screen.getByRole('button', { name: `Show pass for Title ${t}` }),
            ).toBeTruthy()
          }
          if (codes.length > 0) {
            fireEvent.click(
              screen.getByRole('button', {
                name: 'Referral codes for Title ' + titles[0],
              }),
            )
            expect(
              screen.getAllByRole('button', { name: /^Copy code/ }).length,
            ).toBe(codes.length)
          }
          unmount()
        },
      ),
      { numRuns: 15 },
    )
  })
})
