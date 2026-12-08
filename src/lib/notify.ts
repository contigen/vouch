'use client'

import { sileo } from 'sileo'

/**
 * Thin wrapper around Sileo physics toasts so callers stay decoupled and easy to test.
 * Never use toasts as the sole announcement of a result — inline live regions stay primary.
 */
export const notify = {
  success(title: string, description?: string) {
    return sileo.success({
      title,
      ...(description ? { description } : {}),
    })
  },
  error(title: string, description?: string) {
    return sileo.error({
      title,
      ...(description ? { description } : {}),
    })
  },
  info(title: string, description?: string) {
    return sileo.info({
      title,
      ...(description ? { description } : {}),
    })
  },
}
