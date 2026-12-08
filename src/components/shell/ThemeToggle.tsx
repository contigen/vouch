'use client'

import { useSyncExternalStore } from 'react'
import { Button } from '@/components/glaze/ui/button'
import { Dark, Icon, Light } from '@/components/glaze/icon'
import { THEME_STORAGE_KEY } from './ThemeScript'

function subscribeTheme(cb: () => void) {
  const observer = new MutationObserver(cb)
  observer.observe(document.documentElement, {
    attributes: true,
    attributeFilter: ['data-theme'],
  })
  return () => observer.disconnect()
}

function readIsDark(): boolean {
  return document.documentElement.getAttribute('data-theme') === 'dark'
}

/** Switches between Glaze light (paper) and dark (ink) themes and saves the choice. */
export function ThemeToggle() {
  const dark = useSyncExternalStore(subscribeTheme, readIsDark, () => false)

  function toggle() {
    const nextDark = !readIsDark()
    const root = document.documentElement
    if (nextDark) root.setAttribute('data-theme', 'dark')
    else root.removeAttribute('data-theme')
    try {
      window.localStorage.setItem(THEME_STORAGE_KEY, nextDark ? 'dark' : 'light')
    } catch {
      // Storage may be unavailable in restricted contexts.
    }
  }

  return (
    <Button
      type='button'
      variant='ghost'
      size='icon-sm'
      onClick={toggle}
      aria-label={dark ? 'Switch to light theme' : 'Switch to dark theme'}
      title={dark ? 'Switch to light theme' : 'Switch to dark theme'}
    >
      <Icon icon={dark ? Light : Dark} size={14} />
    </Button>
  )
}
