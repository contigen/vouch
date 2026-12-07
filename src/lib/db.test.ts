import { afterEach, describe, expect, it, vi } from 'vitest'
import { dbTry, StoreUnavailableError } from './db'

afterEach(() => {
  vi.restoreAllMocks()
})

function spyConsole() {
  return [
    vi.spyOn(console, 'log').mockImplementation(() => {}),
    vi.spyOn(console, 'warn').mockImplementation(() => {}),
    vi.spyOn(console, 'error').mockImplementation(() => {}),
  ]
}

describe('dbTry', () => {
  it('returns ok: true with the value on success', async () => {
    const r = await dbTry('op', async () => ({ id: 1 }))
    expect(r).toEqual({ ok: true, value: { id: 1 } })
  })

  it('returns ok: true with null for a missing row (not an error)', async () => {
    spyConsole()
    const r = await dbTry('find', async () => null)
    expect(r.ok).toBe(true)
    if (r.ok) expect(r.value).toBeNull()
  })

  it('yields ok: false with StoreUnavailableError when the callback throws', async () => {
    spyConsole()
    const cause = new Error('connection refused')
    const r = await dbTry('load_drop', async () => {
      throw cause
    })
    expect(r.ok).toBe(false)
    if (!r.ok) {
      expect(r.error).toBeInstanceOf(StoreUnavailableError)
      expect(r.error.kind).toBe('store_unavailable')
      expect(r.error.op).toBe('load_drop')
      expect(r.error.cause).toBe(cause)
    }
  })

  it('handles non-Error throws', async () => {
    spyConsole()
    const r = await dbTry('op', () => Promise.reject('boom'))
    expect(r.ok).toBe(false)
  })

  it('logs only op and error code, never query text, values or the message', async () => {
    const spies = spyConsole()
    const err = Object.assign(
      new Error('insert into users (email) values ($1) failed: alice@example.com'),
      { code: '57P01', query: 'SELECT secret FROM t', params: ['alice@example.com'] },
    )
    await dbTry('save_user', async () => {
      throw err
    })
    const out = spies.flatMap((s) => s.mock.calls.map((c) => c.join(' '))).join('\n')
    expect(out).toContain('db_error')
    expect(out).toContain('save_user')
    expect(out).toContain('57P01')
    for (const leak of ['insert into', 'alice@example.com', 'SELECT secret', '$1']) {
      expect(out).not.toContain(leak)
    }
  })
})
