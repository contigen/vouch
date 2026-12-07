// **Validates: Requirements 4.8, 4.9, 4.10**
import { describe, expect, it, vi } from 'vitest'

vi.mock('server-only', () => ({}))
vi.mock('./prisma', () => ({ prisma: {} }))

import { VERDICT_CODE } from './attestation'
import {
  consumeReferral,
  generateReferralCode,
  issueReferral,
  normalizeReferralCode,
  releaseReferral,
  reserveReferral,
  REFERRAL_ALPHABET,
  type ReferralStore,
} from './referrals'

function store(over: Partial<ReferralStore> = {}): ReferralStore {
  return {
    loadDrop: async () => ({
      id: 'd1',
      onchainAddress: 'addr',
      referralsPerHuman: 2,
      status: 'PUBLISHED',
    }),
    receiptVerdict: async () => VERDICT_CODE.HUMAN,
    createWithinLimit: async i => ({ code: i.code, expiresAt: i.expiresAt }),
    reserve: async () => true,
    release: async () => undefined,
    consume: async () => true,
    ...over,
  }
}

describe('referrals', () => {
  it('generates 10 character codes from the alphabet that normalize to themselves', () => {
    const c = generateReferralCode()
    expect(c).toHaveLength(10)
    for (const ch of c) expect(REFERRAL_ALPHABET).toContain(ch)
    expect(normalizeReferralCode(c.toLowerCase())).toBe(c)
    expect(normalizeReferralCode('short')).toBeNull()
    expect(normalizeReferralCode('ILOUILOUIL')).toBeNull()
  })

  it('issues only to a Verified Human receipt holder, with a 7 day expiry', async () => {
    const now = new Date('2026-01-01T00:00:00Z')
    const ok = await issueReferral({ wallet: 'w', dropSlug: 's', now }, store())
    expect(ok).toMatchObject({ status: 'ok' })
    if (ok.status === 'ok')
      expect(ok.referral.expiresAt.getTime() - now.getTime()).toBe(7 * 86_400_000)
    for (const v of [null, VERDICT_CODE.EXPLORER, VERDICT_CODE.BOT]) {
      const r = await issueReferral(
        { wallet: 'w', dropSlug: 's' },
        store({ receiptVerdict: async () => v }),
      )
      expect(r.status).toBe('not_eligible')
    }
  })

  it('reports an unknown drop and the per-drop limit', async () => {
    expect(
      (await issueReferral({ wallet: 'w', dropSlug: 's' }, store({ loadDrop: async () => null }))).status,
    ).toBe('drop_not_found')
    expect(
      await issueReferral(
        { wallet: 'w', dropSlug: 's' },
        store({ createWithinLimit: async () => null }),
      ),
    ).toEqual({ status: 'limit_reached', limit: 2 })
  })

  it('rejects malformed codes without touching the store and passes valid ones through', async () => {
    const reserve = vi.fn(async () => true)
    const until = new Date()
    expect(
      await reserveReferral({ code: 'nope', dropId: 'd', wallet: 'w', until }, store({ reserve })),
    ).toBe(false)
    expect(reserve).not.toHaveBeenCalled()
    expect(
      await reserveReferral({ code: 'abcd-efghjk', dropId: 'd', wallet: 'w', until }, store({ reserve })),
    ).toBe(true)
    expect(reserve).toHaveBeenCalledWith(expect.objectContaining({ code: 'ABCDEFGHJK' }))
    const release = vi.fn(async () => undefined)
    await releaseReferral({ code: 'bad', dropId: 'd', wallet: 'w' }, store({ release }))
    expect(release).not.toHaveBeenCalled()
    expect(await consumeReferral({ dropId: 'd', wallet: 'w' }, store())).toBe(true)
  })
})
