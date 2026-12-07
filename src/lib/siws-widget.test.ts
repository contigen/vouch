import { describe, expect, it, vi } from 'vitest'

vi.mock('server-only', () => ({}))
vi.mock('next-auth', () => ({
  CredentialsSignin: class extends Error {
    code = 'x'
  },
}))

import { buildSignInMessage, widgetResources } from './siws'

const base = {
  domain: 'vouch.test',
  origin: 'https://vouch.test',
  address: '11111111111111111111111111111112',
  nonce: 'a'.repeat(32),
  issuedAt: new Date('2030-01-01T00:00:00Z'),
  expiresAt: new Date('2030-01-01T00:05:00Z'),
}

describe('buildSignInMessage resources', () => {
  it('is unchanged when no resources are given', () => {
    expect(buildSignInMessage(base)).toBe(buildSignInMessage({ ...base, resources: [] }))
    expect(buildSignInMessage(base)).not.toContain('Resources:')
  })

  it('appends the site and host origin, and differs per site', () => {
    const a = buildSignInMessage({ ...base, resources: widgetResources('a', 'https://h.example') })
    const b = buildSignInMessage({ ...base, resources: widgetResources('b', 'https://h.example') })
    expect(a).toContain('Resources:\n- vouch-widget-site: a\n- vouch-widget-origin: https://h.example')
    expect(a).not.toBe(b)
  })
})
