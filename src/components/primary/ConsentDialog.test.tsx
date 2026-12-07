// @vitest-environment jsdom
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { ConsentDialog } from './ConsentDialog'

beforeAll(() => {
  // jsdom lacks the dialog methods.
  HTMLDialogElement.prototype.showModal = function () {
    this.setAttribute('open', '')
  }
  HTMLDialogElement.prototype.close = function () {
    this.removeAttribute('open')
  }
})
afterEach(cleanup)

describe('ConsentDialog', () => {
  it('states retention and calls onAccept only on Continue', () => {
    const onAccept = vi.fn()
    const onDecline = vi.fn()
    render(<ConsentDialog open onAccept={onAccept} onDecline={onDecline} />)
    expect(screen.getByText(/30 days/)).toBeTruthy()
    expect(onAccept).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }))
    expect(onAccept).toHaveBeenCalledOnce()
    expect(onDecline).not.toHaveBeenCalled()
  })

  it('treats decline and Escape as declining', () => {
    const onAccept = vi.fn()
    const onDecline = vi.fn()
    render(<ConsentDialog open onAccept={onAccept} onDecline={onDecline} />)
    fireEvent.click(screen.getByRole('button', { name: 'No thanks' }))
    fireEvent(screen.getByTestId('consent-dialog'), new Event('cancel', { cancelable: true }))
    expect(onDecline).toHaveBeenCalledTimes(2)
    expect(onAccept).not.toHaveBeenCalled()
  })
})
