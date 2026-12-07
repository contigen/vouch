import { describe, expect, it } from 'vitest'
import { Keypair, SystemProgram } from '@solana/web3.js'
import fc from 'fast-check'
import {
  CASHBACK_WINDOW_SECONDS,
  cashbackShare,
  creatorPhase,
  fanPhase,
  formatCashback,
  withdrawReadyAt,
} from './cashback'
import {
  buildClaimCashbackInstruction,
  buildCloseDropInstruction,
  buildWithdrawCashbackInstruction,
  type ClaimReceiptState,
  type DropState,
} from './program-client'
import { claimReceiptPda, vaultPda } from './solana'

const creator = Keypair.generate().publicKey
const user = Keypair.generate().publicKey
const dropKey = Keypair.generate().publicKey

function drop(over: Partial<DropState> = {}): DropState {
  return {
    address: dropKey,
    creator,
    closedAt: 0n,
    snapshotHumans: 2,
    cashbackSnapshotLamports: 1_000n,
    cashbackPoolLamports: 0n,
    creatorWithdrawn: false,
    ...over,
  } as DropState
}
function receipt(over: Partial<ClaimReceiptState> = {}): ClaimReceiptState {
  return { verdict: 2, isSurge: false, cashbackClaimed: false, ...over } as ClaimReceiptState
}

describe('cashback rules', () => {
  it('share is the floor split and zero without humans', () => {
    fc.assert(
      fc.property(fc.bigInt({ min: 0n, max: 2n ** 64n - 1n }), fc.integer({ min: 1, max: 1000 }), (pool, n) => {
        const s = cashbackShare(pool, n)
        expect(s).toBe(pool / BigInt(n))
        expect(s * BigInt(n)).toBeLessThanOrEqual(pool)
      }),
    )
    expect(cashbackShare(100n, 0)).toBe(0n)
  })

  it('creator phases follow close, window and withdraw', () => {
    const t = 1_000_000n
    expect(creatorPhase(drop(), t)).toBe('open')
    const closed = drop({ closedAt: t })
    expect(creatorPhase(closed, t + CASHBACK_WINDOW_SECONDS)).toBe('claiming')
    expect(creatorPhase(closed, t + CASHBACK_WINDOW_SECONDS + 1n)).toBe('withdrawable')
    expect(creatorPhase({ ...closed, creatorWithdrawn: true }, t + 99_999_999n)).toBe('withdrawn')
    expect(withdrawReadyAt(t, 0)).toBe(t + CASHBACK_WINDOW_SECONDS)
  })

  it('fan phases: only non-surge humans qualify, and only inside the window', () => {
    const t = 1_000_000n
    const closed = drop({ closedAt: t })
    expect(fanPhase(closed, receipt(), t + 1n)).toBe('claimable')
    expect(fanPhase(closed, receipt(), t + CASHBACK_WINDOW_SECONDS)).toBe('claimable')
    expect(fanPhase(closed, receipt(), t + CASHBACK_WINDOW_SECONDS + 1n)).toBe('expired')
    expect(fanPhase(drop(), receipt(), t)).toBe('pending')
    expect(fanPhase(closed, receipt({ cashbackClaimed: true }), t)).toBe('claimed')
    expect(fanPhase(closed, receipt({ isSurge: true }), t)).toBe('not_eligible')
    expect(fanPhase(closed, receipt({ verdict: 1 }), t)).toBe('not_eligible')
    expect(fanPhase(closed, null, t)).toBe('not_eligible')
  })

  it('never shows a nonzero amount as 0', () => {
    expect(formatCashback(0n)).toBe('0')
    expect(formatCashback(5n)).toBe('less than 0.0001')
    expect(formatCashback(1_500_000_000n)).toBe('1.5')
  })
})

describe('cashback instruction builders', () => {
  it('close_drop: creator signs, vault is read-only', () => {
    const ix = buildCloseDropInstruction({ creator, drop: dropKey })
    expect(ix.keys.map(k => k.pubkey.toBase58())).toEqual([
      creator.toBase58(),
      dropKey.toBase58(),
      vaultPda(dropKey)[0].toBase58(),
    ])
    expect(ix.keys.map(k => k.isSigner)).toEqual([true, false, false])
    expect(ix.keys[2].isWritable).toBe(false)
  })

  it('claim_cashback has no creator account', () => {
    const ix = buildClaimCashbackInstruction({ user, drop: dropKey })
    expect(ix.keys.map(k => k.pubkey.toBase58())).toEqual([
      user.toBase58(),
      dropKey.toBase58(),
      vaultPda(dropKey)[0].toBase58(),
      claimReceiptPda(dropKey, user)[0].toBase58(),
      SystemProgram.programId.toBase58(),
    ])
    expect(ix.keys[0].isSigner).toBe(true)
  })

  it('withdraw_cashback: creator signs, vault is writable', () => {
    const ix = buildWithdrawCashbackInstruction({ creator, drop: dropKey })
    expect(ix.keys).toHaveLength(4)
    expect(ix.keys[0].isSigner).toBe(true)
    expect(ix.keys[2].isWritable).toBe(true)
  })

  it('instruction data starts with distinct 8 byte discriminators', () => {
    const ds = [
      buildCloseDropInstruction({ creator, drop: dropKey }),
      buildClaimCashbackInstruction({ user, drop: dropKey }),
      buildWithdrawCashbackInstruction({ creator, drop: dropKey }),
    ].map(i => i.data.toString('hex'))
    expect(new Set(ds).size).toBe(3)
    for (const d of ds) expect(d).toHaveLength(16)
  })
})
