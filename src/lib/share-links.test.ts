import { describe, expect, it } from 'vitest'
import { dropShareLinks } from './share-links'

describe('dropShareLinks', () => {
  it('builds the drop link and an encoded Blink link', () => {
    const { dropUrl, blinkUrl } = dropShareLinks('https://vouch.test', 'spring')
    expect(dropUrl).toBe('https://vouch.test/drop/spring')
    expect(blinkUrl).toBe(
      'https://dial.to/devnet?action=solana-action:' +
        encodeURIComponent('https://vouch.test/api/actions/drop/spring'),
    )
  })
})
