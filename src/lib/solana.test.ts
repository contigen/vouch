import { describe, expect, test, vi } from 'vitest'
import { withRpcRetry } from './solana'

describe('withRpcRetry', () => {
  test('retries once after a transient failure (e.g. a Devnet 429)', async () => {
    const fn = vi.fn().mockRejectedValueOnce(new Error('429 Too Many Requests')).mockResolvedValueOnce('ok')
    await expect(withRpcRetry(fn, 1)).resolves.toBe('ok')
    expect(fn).toHaveBeenCalledTimes(2)
  })
  test('rethrows when the retry also fails, after exactly two attempts', async () => {
    const fn = vi.fn().mockRejectedValue(new Error('down'))
    await expect(withRpcRetry(fn, 1)).rejects.toThrow('down')
    expect(fn).toHaveBeenCalledTimes(2)
  })
})
