// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react'
import { configureAxe } from 'vitest-axe'
import * as matchers from 'vitest-axe/matchers'
import { GlazePortalProvider } from '@/lib/glaze/portal'

expect.extend(matchers)
// jsdom has no layout engine, so colour contrast cannot be computed here.
const axe = configureAxe({
  runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa'] },
  rules: { 'color-contrast': { enabled: false } },
})

// jsdom has no ResizeObserver; Glaze dialogs use one.
globalThis.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
}

const nav = vi.hoisted(() => ({ push: vi.fn(), refresh: vi.fn() }))
vi.mock('next/navigation', () => ({ useRouter: () => nav }))

import { DeleteDataButton } from './DeleteDataButton'

const fetchMock = vi.fn()
vi.stubGlobal('fetch', fetchMock)

const open = () => {
  render(
    <GlazePortalProvider>
      <DeleteDataButton />
    </GlazePortalProvider>,
  )
  fireEvent.click(
    screen.getByRole('button', { name: 'Delete my verification data' }),
  )
}

afterEach(() => {
  cleanup()
  fetchMock.mockReset()
  nav.push.mockReset()
  nav.refresh.mockReset()
})

describe('DeleteDataButton', () => {
  it('asks for confirmation before deleting', async () => {
    open()
    expect(await screen.findByRole('alertdialog')).toBeTruthy()
    expect(screen.getByText('Delete your verification data?')).toBeTruthy()
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('moves focus into the dialog and returns it to the button on Escape', async () => {
    open()
    const dialog = await screen.findByRole('alertdialog')
    await waitFor(() => expect(dialog.contains(document.activeElement)).toBe(true))
    fireEvent.keyDown(document.activeElement ?? dialog, { key: 'Escape' })
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull())
    await waitFor(() =>
      expect(document.activeElement).toBe(
        screen.getByRole('button', { name: 'Delete my verification data' }),
      ),
    )
  })

  it('does nothing when the user keeps their data', async () => {
    open()
    fireEvent.click(await screen.findByRole('button', { name: 'Keep my data' }))
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull())
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('deletes on confirm and reports success', async () => {
    fetchMock.mockResolvedValue({ ok: true, status: 200 })
    open()
    fireEvent.click(
      await screen.findByRole('button', { name: 'Delete my data' }),
    )
    await waitFor(() =>
      expect(screen.getByRole('status').textContent).toMatch(/was deleted/),
    )
    expect(fetchMock).toHaveBeenCalledWith('/api/me/data', { method: 'DELETE' })
    expect(nav.refresh).toHaveBeenCalled()
  })

  it('sends a signed-out user to /connect on 401', async () => {
    fetchMock.mockResolvedValue({ ok: false, status: 401 })
    open()
    fireEvent.click(
      await screen.findByRole('button', { name: 'Delete my data' }),
    )
    await waitFor(() =>
      expect(nav.push).toHaveBeenCalledWith(
        '/connect?callbackUrl=%2Fpassport&reason=session',
      ),
    )
  })

  it('shows an actionable failure when the server errors', async () => {
    fetchMock.mockResolvedValue({ ok: false, status: 500 })
    open()
    fireEvent.click(
      await screen.findByRole('button', { name: 'Delete my data' }),
    )
    expect(await screen.findByText('Your data was not deleted')).toBeTruthy()
    expect(screen.getByText(/Nothing was changed\. Try again\./)).toBeTruthy()
  })

  // Property 2: idle, confirm and failed states are accessible; the failure leaves one action.
  it('has no axe violations in idle, confirm and failed states', async () => {
    fetchMock.mockResolvedValue({ ok: false, status: 503 })
    const { baseElement } = render(
      <GlazePortalProvider>
        <DeleteDataButton />
      </GlazePortalProvider>,
    )
    expect(await axe(baseElement)).toHaveNoViolations()
    fireEvent.click(
      screen.getByRole('button', { name: 'Delete my verification data' }),
    )
    await screen.findByRole('alertdialog')
    expect(await axe(baseElement)).toHaveNoViolations()
    fireEvent.click(screen.getByRole('button', { name: 'Delete my data' }))
    expect(await screen.findByText('Your data was not deleted')).toBeTruthy()
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull())
    expect(screen.getAllByRole('button')).toHaveLength(1)
    expect(await axe(baseElement)).toHaveNoViolations()
  })

  it('shows an actionable failure when the request throws', async () => {
    fetchMock.mockRejectedValue(new Error('offline'))
    open()
    fireEvent.click(
      await screen.findByRole('button', { name: 'Delete my data' }),
    )
    expect(await screen.findByText('Your data was not deleted')).toBeTruthy()
  })
})
