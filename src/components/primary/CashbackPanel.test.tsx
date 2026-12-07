// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { Keypair } from '@solana/web3.js'

const { state, send, fetched } = vi.hoisted(() => ({
  state: { publicKey: null as unknown },
  send: vi.fn(),
  fetched: { drop: null as unknown, receipt: null as unknown },
}))
vi.mock('@solana/wallet-adapter-react', () => ({
  useWallet: () => ({ publicKey: state.publicKey, signTransaction: undefined, sendTransaction: vi.fn() }),
  useConnection: () => ({ connection: {} }),
}))
vi.mock('@/lib/cashback-client', () => ({ sendCashbackInstruction: send }))
// Builders are covered in src/lib/cashback.test.ts (node). jsdom cannot derive program addresses.
vi.mock('@/lib/program-client', () => ({
  buildCloseDropInstruction: vi.fn(() => ({})),
  buildClaimCashbackInstruction: vi.fn(() => ({})),
  buildWithdrawCashbackInstruction: vi.fn(() => ({})),
  fetchDrop: vi.fn(async () => fetched.drop),
  fetchClaimReceipt: vi.fn(async () => fetched.receipt),
}))
import { CashbackPanel } from './CashbackPanel'

const creator = Keypair.generate().publicKey
const fan = Keypair.generate().publicKey
const address = Keypair.generate().publicKey
const baseDrop = {
  address,
  creator,
  closedAt: 0n,
  snapshotHumans: 0,
  cashbackSnapshotLamports: 0n,
  cashbackPoolLamports: 9_000_000n,
  creatorWithdrawn: false,
}

afterEach(() => {
  cleanup()
  send.mockReset()
})

describe('CashbackPanel', () => {
  it('shows the live pool and lets the creator close the drop', async () => {
    state.publicKey = creator
    fetched.drop = baseDrop
    send.mockResolvedValue({ ok: true, txId: 'x' })
    render(<CashbackPanel creator={creator.toBase58()} slug='demo' />)
    expect(await screen.findByText('0.009 SOL')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Close this drop' }))
    await waitFor(() => expect(send).toHaveBeenCalledTimes(1))
    expect(await screen.findByText(/Drop closed/)).toBeTruthy()
  })

  it('lets an eligible fan claim their equal share after closure', async () => {
    state.publicKey = fan
    const closedAt = BigInt(Math.floor(Date.now() / 1000) - 60)
    fetched.drop = { ...baseDrop, closedAt, snapshotHumans: 2, cashbackSnapshotLamports: 8_000_000n }
    fetched.receipt = { verdict: 2, isSurge: false, cashbackClaimed: false }
    send.mockResolvedValue({ ok: true, txId: 'x' })
    render(<CashbackPanel creator={creator.toBase58()} slug='demo' variant='passport' title='Demo' />)
    expect(await screen.findByText('0.004 SOL')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Claim cashback' }))
    await waitFor(() => expect(send).toHaveBeenCalledTimes(1))
  })

  it('stays hidden on the passport when the wallet has no cashback', async () => {
    state.publicKey = fan
    fetched.drop = baseDrop
    fetched.receipt = { verdict: 2, isSurge: true, cashbackClaimed: false }
    const { container } = render(<CashbackPanel creator={creator.toBase58()} slug='demo' variant='passport' />)
    await waitFor(() => expect(container.querySelector('section')).toBeNull())
  })

  it('shows the error when the wallet request is declined', async () => {
    state.publicKey = creator
    fetched.drop = baseDrop
    send.mockResolvedValue({ ok: false, declined: true, message: 'You declined the request.' })
    render(<CashbackPanel creator={creator.toBase58()} slug='demo' />)
    fireEvent.click(await screen.findByRole('button', { name: 'Close this drop' }))
    expect((await screen.findByRole('alert')).textContent).toContain('declined')
  })
})
