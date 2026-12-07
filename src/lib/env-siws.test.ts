import { describe, expect, test } from 'vitest'
import { resolveSiwsAuthority } from './env'

describe('resolveSiwsAuthority', () => {
  test('dev: localhost keeps its port', () => {
    expect(resolveSiwsAuthority('localhost:3000', { NODE_ENV: 'development' })).toEqual({
      domain: 'localhost:3000',
      origin: 'http://localhost:3000',
    })
  })
  test('optional AUTH_URL host is allowed, others are rejected', () => {
    const env = { AUTH_URL: 'https://vouch.app', NODE_ENV: 'production' }
    expect(resolveSiwsAuthority('vouch.app', env)).toEqual({ domain: 'vouch.app', origin: 'https://vouch.app' })
    expect(() => resolveSiwsAuthority('evil.test', env)).toThrow()
  })
  test('production accepts Vercel system hosts without AUTH_URL', () => {
    const env = { NODE_ENV: 'production', VERCEL_URL: 'vouch-abc.vercel.app', VERCEL_PROJECT_PRODUCTION_URL: 'vouch.vercel.app' }
    expect(resolveSiwsAuthority('vouch.vercel.app', env).origin).toBe('https://vouch.vercel.app')
    expect(resolveSiwsAuthority('vouch-abc.vercel.app', env).domain).toBe('vouch-abc.vercel.app')
  })
  test('dev accepts ngrok via x-forwarded-host before host', () => {
    expect(
      resolveSiwsAuthority({ host: 'localhost:3000', forwardedHost: 'a1.ngrok-free.app', forwardedProto: 'https' }, { NODE_ENV: 'development' }),
    ).toEqual({ domain: 'a1.ngrok-free.app', origin: 'https://a1.ngrok-free.app' })
  })
  test('production without AUTH_URL or allow list throws', () => {
    expect(() => resolveSiwsAuthority('localhost:3000', { NODE_ENV: 'production' })).toThrow()
  })
  test('allow list is enforced', () => {
    const env = { NODE_ENV: 'production', AUTH_ALLOWED_DOMAINS: 'a.app, b.app' }
    expect(resolveSiwsAuthority('b.app', env).origin).toBe('https://b.app')
    expect(() => resolveSiwsAuthority('evil.test', env)).toThrow()
  })
  test('dev rejects an unlisted non-local host', () => {
    expect(() => resolveSiwsAuthority('evil.test', { NODE_ENV: 'development' })).toThrow()
  })
})
