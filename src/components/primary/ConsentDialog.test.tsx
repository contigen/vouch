// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { ConsentDialog } from './ConsentDialog'

// jsdom has no ResizeObserver; the Glaze dialog body uses one.
globalThis.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
}

afterEach(cleanup)

describe('ConsentDialog', () => {
  it('is named by its heading and states retention', () => {
    render(<ConsentDialog open onAccept={vi.fn()} onDecline={vi.fn()} />)
    expect(screen.getByRole('dialog', { name: 'Before we check this wallet' })).toBeTruthy()
    expect(screen.getByText(/30 days/)).toBeTruthy()
    expect(screen.getByRole('link', { name: 'Read the full privacy page' })).toBeTruthy()
  })

  it('calls onAccept only on Continue', () => {
    const onAccept = vi.fn()
    const onDecline = vi.fn()
    render(<ConsentDialog open onAccept={onAccept} onDecline={onDecline} />)
    expect(onAccept).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }))
    expect(onAccept).toHaveBeenCalledOnce()
    expect(onDecline).not.toHaveBeenCalled()
  })

  it('focuses Continue first', async () => {
    render(<ConsentDialog open onAccept={vi.fn()} onDecline={vi.fn()} />)
    const continueButton = screen.getByRole('button', { name: 'Continue' })
    await vi.waitFor(() => expect(document.activeElement).toBe(continueButton))
  })

  it('treats No thanks and Escape as declining', async () => {
    const onAccept = vi.fn()
    const onDecline = vi.fn()
    render(<ConsentDialog open onAccept={onAccept} onDecline={onDecline} />)
    fireEvent.click(screen.getByRole('button', { name: 'No thanks' }))
    expect(onDecline).toHaveBeenCalledTimes(1)
    fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' })
    await vi.waitFor(() => expect(onDecline).toHaveBeenCalledTimes(2))
    expect(onAccept).not.toHaveBeenCalled()
  })

  it('renders nothing visible while closed', () => {
    render(<ConsentDialog open={false} onAccept={vi.fn()} onDecline={vi.fn()} />)
    expect(screen.queryByRole('dialog')).toBeNull()
  })
})
