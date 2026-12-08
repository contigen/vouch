'use client'

import { useSyncExternalStore } from 'react'
import { Toaster } from 'sileo'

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

/** Root Sileo physics toaster synchronized with Glaze's active light/dark theme. */
export function VouchToaster() {
  const dark = useSyncExternalStore(subscribeTheme, readIsDark, () => false)
  return (
    <Toaster
      position='top-right'
      theme={dark ? 'dark' : 'light'}
      offset={{ top: 64, right: 20 }}
    />
  )
}
