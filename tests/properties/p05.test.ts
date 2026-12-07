/* eslint-disable @typescript-eslint/no-explicit-any */
// Feature: vouch, Property 5: Session callbacks never throw and carry only the two allowed fields
// **Validates: Requirements 1.12**
import fc from 'fast-check'
import { describe, expect, test } from 'vitest'
import { authConfig } from '@/auth.config'

// The callbacks are typed against Auth.js internals; arbitrary junk is the point here.
const jwt = authConfig.callbacks.jwt as (args: any) => any
const session = authConfig.callbacks.session as (args: any) => any

const anyValue = fc.anything()
const extraKeys = fc.dictionary(
  fc.string().filter((k) => !['id', 'walletAddress', '__proto__'].includes(k)),
  anyValue,
  { maxKeys: 6 },
)

describe('Property 5: session callbacks', () => {
  test('jwt never throws and copies only id and walletAddress from user', () => {
    fc.assert(
      fc.property(
        fc.oneof(fc.constant(undefined), fc.constant(null), extraKeys),
        fc.oneof(
          fc.constant(undefined),
          fc.constant(null),
          fc.record({ id: anyValue, walletAddress: anyValue }).chain((u) =>
            extraKeys.map((e) => ({ ...e, ...u })),
          ),
        ),
        (tokenBase, user) => {
          const token = { ...(tokenBase ?? {}) }
          const out = jwt({ token, user })
          if (user) {
            expect(out.id).toBe((user as any).id)
            expect(out.walletAddress).toBe((user as any).walletAddress)
          }
          // No other user field leaks into the token.
          for (const k of Object.keys(out)) {
            if (k === 'id' || k === 'walletAddress') continue
            expect(out[k]).toBe((tokenBase as any)?.[k])
          }
        },
      ),
      { numRuns: 100 },
    )
  })

  test('session never throws and sets only id and walletAddress on user', () => {
    fc.assert(
      fc.property(
        fc.oneof(fc.constant(undefined), fc.constant(null), extraKeys, fc.record({ id: anyValue, walletAddress: anyValue }).chain((t) => extraKeys.map((e) => ({ ...e, ...t })))),
        fc.oneof(
          fc.constant({}),
          fc.constant({ user: undefined }),
          extraKeys.map((e) => ({ expires: 'x', user: { ...e } })),
        ),
        (token, sess) => {
          const userBefore = (sess as any).user ? { ...(sess as any).user } : undefined
          const out = session({ session: sess, token })
          expect(out).toBe(sess)
          if (!userBefore) {
            expect(out.user).toBeUndefined()
            return
          }
          expect(out.user.id).toBe((token as any)?.id)
          expect(out.user.walletAddress).toBe((token as any)?.walletAddress)
          const added = Object.keys(out.user).filter((k) => !(k in userBefore))
          for (const k of added) expect(['id', 'walletAddress']).toContain(k)
          for (const k of Object.keys(userBefore)) {
            if (k !== 'id' && k !== 'walletAddress') expect(out.user[k]).toBe(userBefore[k])
          }
        },
      ),
      { numRuns: 100 },
    )
  })
})
