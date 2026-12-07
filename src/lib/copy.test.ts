import { describe, expect, it } from 'vitest'
import { errorCopy, humanWait } from './copy'

describe('humanWait', () => {
  it('uses plain units', () => {
    expect(humanWait(1)).toBe('a second')
    expect(humanWait(30)).toBe('30 seconds')
    expect(humanWait(60)).toBe('a minute')
    expect(humanWait(2670)).toBe('about 45 minutes')
    expect(humanWait(3500)).toBe('about 58 minutes')
    expect(humanWait(3600)).toBe('about an hour')
    expect(humanWait(7200)).toBe('about 2 hours')
  })
  it('is used by the rate-limit copy', () => {
    expect(errorCopy('rate_limited', { n: 2670 })).toBe('Too many tries. Try again in about 45 minutes.')
    expect(errorCopy('busy', { n: 2 })).toBe('Vouch is busy right now. Try again in 2 seconds.')
  })
})
