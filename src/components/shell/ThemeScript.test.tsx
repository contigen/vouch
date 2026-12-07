// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, render } from '@testing-library/react'
import { ThemeScript, themeScript } from './ThemeScript'

function mockMedia(dark: boolean) {
  const listeners: Array<(e: { matches: boolean }) => void> = []
  window.matchMedia = vi.fn().mockImplementation(() => ({
    matches: dark,
    addEventListener: (_: string, l: (e: { matches: boolean }) => void) => listeners.push(l),
    removeEventListener: () => {},
  })) as unknown as typeof window.matchMedia
  return listeners
}

afterEach(() => {
  cleanup()
  document.documentElement.removeAttribute('data-theme')
})

describe('themeScript', () => {
  it('sets data-theme=dark when the system is dark', () => {
    mockMedia(true)
    new Function(themeScript())()
    expect(document.documentElement.getAttribute('data-theme')).toBe('dark')
  })

  it('removes data-theme when the system is light', () => {
    mockMedia(false)
    document.documentElement.setAttribute('data-theme', 'dark')
    new Function(themeScript())()
    expect(document.documentElement.hasAttribute('data-theme')).toBe(false)
  })

  it('does not throw when matchMedia is unavailable', () => {
    window.matchMedia = undefined as unknown as typeof window.matchMedia
    expect(() => new Function(themeScript())()).not.toThrow()
  })
})

describe('ThemeScript', () => {
  it('applies the theme on mount and follows later changes', () => {
    const listeners = mockMedia(true)
    render(<ThemeScript />)
    expect(document.documentElement.getAttribute('data-theme')).toBe('dark')
    listeners.forEach(l => l({ matches: false }))
    expect(document.documentElement.hasAttribute('data-theme')).toBe(false)
  })
})
