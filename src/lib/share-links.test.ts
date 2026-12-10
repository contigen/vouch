import { describe, expect, it } from 'vitest'
import { dropShareLinks, SPOOL_ORIGIN } from './share-links'

describe('dropShareLinks', () => {
  it('builds the drop link, Solana Actions URL, and Spool Blink link', () => {
    const { dropUrl, actionUrl, blinkUrl } = dropShareLinks(
      'https://vouch.test',
      'spring',
    )
    expect(dropUrl).toBe('https://vouch.test/drop/spring')
    expect(actionUrl).toBe('https://vouch.test/api/actions/drop/spring')
    expect(blinkUrl).toBe(
      `${SPOOL_ORIGIN}/?action=solana-action:` +
        encodeURIComponent('https://vouch.test/api/actions/drop/spring'),
    )
  })
})
