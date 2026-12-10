import { describe, expect, it } from 'vitest'
import { dropShareLinks } from './share-links'

describe('dropShareLinks', () => {
  it('builds the drop link and the Solana Actions endpoint URL', () => {
    const { dropUrl, actionUrl } = dropShareLinks('https://vouch.test', 'spring')
    expect(dropUrl).toBe('https://vouch.test/drop/spring')
    expect(actionUrl).toBe('https://vouch.test/api/actions/drop/spring')
  })
})
