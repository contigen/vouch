import { afterEach, describe, expect, it, vi } from 'vitest'
import { ComputeBudgetProgram, Keypair, SendTransactionError, Transaction, VersionedTransaction } from '@solana/web3.js'
import type { Connection } from '@solana/web3.js'
import { ClaimSendError, programIdsOf, sendClaimTransaction } from './claim-client'

const payer = Keypair.generate()
const signAs = async <T extends Transaction | VersionedTransaction>(t: T): Promise<T> => {
  if ('version' in t) t.sign([payer])
  else t.partialSign(payer)
  return t
}

function tx() {
  const t = new Transaction({ feePayer: payer.publicKey, recentBlockhash: '11111111111111111111111111111111' })
  t.add(ComputeBudgetProgram.setComputeUnitLimit({ units: 200_000 }))
  return t
}

afterEach(() => vi.restoreAllMocks())

describe('sendClaimTransaction', () => {
  it('signs with the wallet and sends raw through the connection with preflight on', async () => {
    vi.spyOn(console, 'info').mockImplementation(() => undefined)
    const signTransaction = signAs
    const sendTransaction = vi.fn()
    const sendRawTransaction = vi.fn(async () => 'sig1')
    const id = await sendClaimTransaction(tx(), { signTransaction, sendTransaction }, { sendRawTransaction } as unknown as Connection)
    expect(id).toBe('sig1')
    expect(sendTransaction).not.toHaveBeenCalled()
    expect((sendRawTransaction.mock.calls as unknown[][])[0][1]).toMatchObject({ skipPreflight: false })
    expect(programIdsOf(tx())).toEqual([ComputeBudgetProgram.programId.toBase58()])
  })

  it('falls back to the wallet send when it cannot sign alone', async () => {
    vi.spyOn(console, 'info').mockImplementation(() => undefined)
    const sendTransaction = vi.fn(async () => 'sig2')
    expect(await sendClaimTransaction(tx(), { sendTransaction }, {} as Connection)).toBe('sig2')
  })

  it('reports a preflight failure with a reference and logs the program logs', async () => {
    vi.spyOn(console, 'info').mockImplementation(() => undefined)
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    const sendRawTransaction = vi.fn(async () => {
      throw new SendTransactionError({ action: 'send', signature: '', transactionMessage: 'failed', logs: ['Program X failed: 0x1776'] })
    })
    const err = await sendClaimTransaction(
      tx(),
      { signTransaction: signAs, sendTransaction: vi.fn() },
      { sendRawTransaction } as unknown as Connection,
    ).catch(e => e)
    expect(err).toBeInstanceOf(ClaimSendError)
    expect(err.message).toMatch(/could not send this transaction\. Nothing was charged\..*Reference [0-9a-f]{8}/)
    expect(error.mock.calls.flat().join('\n')).toContain('0x1776')
  })

  it('treats a wallet rejection as declined', async () => {
    vi.spyOn(console, 'info').mockImplementation(() => undefined)
    const err = await sendClaimTransaction(
      tx(),
      { signTransaction: async () => Promise.reject({ code: 4001 }), sendTransaction: vi.fn() },
      {} as Connection,
    ).catch(e => e)
    expect(err.declined).toBe(true)
  })
})
