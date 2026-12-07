'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import { Attribution } from '@/components/Attribution'

/**
 * React wrapper for the Vouch reputation widget iframe (R20.1, R20.6). Mirrors
 * public/vouch-widget.js: same embed URL, same strict message checks. The result token is
 * only a hint in the browser; the host's server must confirm it with POST /api/widget/verify.
 */

const SITE_KEY = /^[A-Za-z0-9_-]{1,64}$/
export const MIN_HEIGHT = 160
export const MAX_HEIGHT = 900

export type VouchWidgetResult =
  | { type: 'result'; site: string; token: string; result?: unknown }
  | { type: 'unavailable'; site: string }
  | { type: 'error'; site: string }

export function isValidSiteKey(key: string): boolean {
  return SITE_KEY.test(key)
}

export function clampHeight(height: number): number {
  return Math.min(Math.max(Math.ceil(height), MIN_HEIGHT), MAX_HEIGHT)
}

export type WidgetMessage =
  | { kind: 'height'; height: number }
  | { kind: 'result'; detail: VouchWidgetResult }

/**
 * Accept a message only from the exact Vouch origin, from the iframe we rendered, and in
 * our own shape for this site key. Returns null for everything else.
 */
export function parseWidgetMessage(
  event: { origin: string; source: unknown; data: unknown },
  expected: { origin: string; frameWindow: unknown; site: string },
): WidgetMessage | null {
  if (event.origin !== expected.origin) return null
  if (!expected.frameWindow || event.source !== expected.frameWindow) return null
  const data = event.data as Record<string, unknown> | null
  if (!data || typeof data !== 'object') return null
  if (data.source !== 'vouch-widget' || data.site !== expected.site) return null

  if (data.type === 'height') {
    if (typeof data.height !== 'number' || !Number.isFinite(data.height)) return null
    return { kind: 'height', height: clampHeight(data.height) }
  }
  if (data.type === 'unavailable' || data.type === 'error') {
    return { kind: 'result', detail: { type: data.type, site: expected.site } }
  }
  if (data.type === 'result') {
    if (typeof data.token !== 'string' || data.token.length > 2048) return null
    return {
      kind: 'result',
      detail: { type: 'result', site: expected.site, token: data.token, result: data.result },
    }
  }
  return null
}

export function VouchReputation({
  siteKey,
  onResult,
  vouchOrigin,
  className,
}: {
  siteKey: string
  onResult?: (detail: VouchWidgetResult) => void
  /** Origin that serves Vouch, e.g. https://vouch.example. */
  vouchOrigin: string
  className?: string
}) {
  const frameRef = useRef<HTMLIFrameElement>(null)
  const onResultRef = useRef(onResult)
  const [height, setHeight] = useState(MIN_HEIGHT)
  const origin = useMemo(() => {
    if (!isValidSiteKey(siteKey)) return null
    try {
      return new URL(vouchOrigin).origin
    } catch {
      return null
    }
  }, [siteKey, vouchOrigin])

  useEffect(() => {
    onResultRef.current = onResult
  }, [onResult])

  // The src depends on window.location, so it is set on the client only (no hydration mismatch).
  useEffect(() => {
    if (!origin || !frameRef.current) return
    frameRef.current.src = `${origin}/widget/embed?site=${encodeURIComponent(
      siteKey,
    )}&origin=${encodeURIComponent(window.location.origin)}`
  }, [origin, siteKey])

  useEffect(() => {
    if (!origin) return
    function onMessage(event: MessageEvent) {
      const msg = parseWidgetMessage(event, {
        origin: origin as string,
        frameWindow: frameRef.current?.contentWindow,
        site: siteKey,
      })
      if (!msg) return
      if (msg.kind === 'height') setHeight(msg.height)
      else onResultRef.current?.(msg.detail)
    }
    window.addEventListener('message', onMessage)
    return () => window.removeEventListener('message', onMessage)
  }, [origin, siteKey])

  return (
    <div className={className}>
      {origin ? (
        <iframe
          ref={frameRef}
          title='Vouch wallet check'
          sandbox='allow-scripts allow-same-origin allow-forms allow-popups'
          referrerPolicy='strict-origin'
          style={{ width: '100%', maxWidth: 440, border: 0, height }}
        />
      ) : (
        <p role='alert' className='text-sm'>
          Vouch widget is not configured.
        </p>
      )}
      <p className='text-xs'>
        <Attribution />
      </p>
    </div>
  )
}
