import { describe, expect, it, vi } from 'vitest'
import { DECLINED_COPY, isUserRejection, sendFailureCopy } from './wallet-errors'

describe('wallet error classification', () => {
  it('treats code 4001 and "User rejected" as declined, including wrapped errors', () => {
    expect(isUserRejection({ code: 4001 })).toBe(true)
    expect(isUserRejection({ name: 'WalletSendTransactionError', error: { code: 4001, message: 'x' } })).toBe(true)
    expect(isUserRejection(new Error('User rejected the request.'))).toBe(true)
  })
  it('does not treat the error class name or "Unexpected error" as declined', () => {
    const e = Object.assign(new Error('Unexpected error'), { name: 'WalletSendTransactionError' })
    expect(isUserRejection(e)).toBe(false)
    expect(isUserRejection(Object.assign(new Error('x'), { name: 'WalletSignTransactionError' }))).toBe(false)
  })
  it('shows send failure copy with a reference, and declined copy only for rejections', () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined)
    const e = Object.assign(new Error('Unexpected error'), { name: 'WalletSendTransactionError' })
    expect(sendFailureCopy(e)).toMatch(/could not send this transaction\. Nothing was charged\..*Reference [0-9a-f]{8}/)
    expect(sendFailureCopy({ code: 4001 })).toBe(DECLINED_COPY)
  })
})
