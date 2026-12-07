'use client'

import { useLayoutEffect } from 'react'

/**
 * Glaze does not follow the system colour scheme on its own. It reads `data-theme="dark"` on
 * `<html>`. This returns the inline script text that sets that attribute from `matchMedia`
 * during HTML parsing, before first paint. It is a constant string with no user input, and the
 * CSP allows it through `script-src 'unsafe-inline'`.
 */
export function themeScript(): string {
  return `(function(){try{var d=window.matchMedia('(prefers-color-scheme: dark)').matches;var r=document.documentElement;if(d){r.setAttribute('data-theme','dark')}else{r.removeAttribute('data-theme')}}catch(e){}})()`
}

function applyTheme(dark: boolean) {
  const root = document.documentElement
  if (dark) root.setAttribute('data-theme', 'dark')
  else root.removeAttribute('data-theme')
}

/**
 * Sets `data-theme` on `<html>` before first paint (inline script), then keeps it in step with
 * the system setting. The layout effect re-applies the attribute after React clears it on the
 * development remount, and follows later changes of the system setting.
 */
export function ThemeScript() {
  useLayoutEffect(() => {
    const query = window.matchMedia('(prefers-color-scheme: dark)')
    applyTheme(query.matches)
    const onChange = (event: MediaQueryListEvent) => applyTheme(event.matches)
    query.addEventListener('change', onChange)
    return () => query.removeEventListener('change', onChange)
  }, [])

  return (
    <script
      // The server emits a real script. The browser copy is inert text so React does not warn
      // about a script tag rendered on the client.
      type={typeof window === 'undefined' ? 'text/javascript' : 'text/plain'}
      suppressHydrationWarning
      dangerouslySetInnerHTML={{ __html: themeScript() }}
    />
  )
}
