// Feature: vouch, Property 52: Bond refunds always conserve lamports
// **Validates: Requirements 10.9**
//
// Anchor test. Run with `anchor test -- --features demo` (Anchor.toml runs it after tests/vouch.ts).
// Refunds are only possible inside the 7-day lock in a demo build, so in the default build this
// script prints a skip notice and exits 0. For random sets of distinct (drop, wallet) stakes it
// checks that every refund returns exactly the lamports the staker deposited (bond plus escrow
// rent), that the stored bond amount matches the derived bond, and that un-refunded escrows keep
// their lamports untouched. Fees are paid by the provider wallet, so a staker's balance after
// refund must equal the balance before staking.
import * as anchor from '@coral-xyz/anchor'
import { BN, Program } from '@coral-xyz/anchor'
import {
  Keypair,
  LAMPORTS_PER_SOL,
  PublicKey,
  SystemProgram,
  SYSVAR_INSTRUCTIONS_PUBKEY,
  TransactionInstruction,
} from '@solana/web3.js'
import fc from 'fast-check'
import nacl from 'tweetnacl'
import { readFileSync } from 'node:fs'
import path from 'node:path'

const ROOT = path.resolve(__dirname, '..')
const idl = JSON.parse(
  readFileSync(path.join(ROOT, 'target/idl/vouch.json'), 'utf8'),
)
const provider = anchor.AnchorProvider.env()
anchor.setProvider(provider)
const program = new Program(idl, provider)
const connection = provider.connection
const PROGRAM_ID = program.programId
const ED25519_PROGRAM_ID = new PublicKey(
  'Ed25519SigVerify111111111111111111111111111',
)
const CLUSTER_LOCALNET = 3
const VERDICT = { SUSPECTED_BOT: 0, NEW_EXPLORER: 1 }
const CLASS = { BOND: 2, FACE_PLUS_BOND: 3 }
const MAGIC = Buffer.from('VOUCHv1\0', 'latin1')
const BOND_EXPLORER = 20_000_000n
const BOND_BOT = 50_000_000n
const EVENT_FACE = 1_000_000n

// Each stake kind: drop type, verdict, price class, bond and the attested required amount.
const KINDS = [
  {
    type: 0,
    verdict: VERDICT.NEW_EXPLORER,
    cls: CLASS.BOND,
    bond: BOND_EXPLORER,
    required: BOND_EXPLORER,
  },
  {
    type: 0,
    verdict: VERDICT.SUSPECTED_BOT,
    cls: CLASS.BOND,
    bond: BOND_BOT,
    required: BOND_BOT,
  },
  {
    type: 1,
    verdict: VERDICT.NEW_EXPLORER,
    cls: CLASS.FACE_PLUS_BOND,
    bond: BOND_EXPLORER,
    required: BOND_EXPLORER + EVENT_FACE,
  },
] as const

const pda = (seeds: (Buffer | Uint8Array)[]) =>
  PublicKey.findProgramAddressSync(seeds, PROGRAM_ID)[0]
const configPda = pda([Buffer.from('config')])
const dropPda = (creator: PublicKey, slug: string) =>
  pda([Buffer.from('drop'), creator.toBuffer(), Buffer.from(slug)])
const bondPda = (drop: PublicKey, user: PublicKey) =>
  pda([Buffer.from('bond'), drop.toBuffer(), user.toBuffer()])
const claimPda = (drop: PublicKey, user: PublicKey) =>
  pda([Buffer.from('claim'), drop.toBuffer(), user.toBuffer()])

const authority = (provider.wallet as anchor.Wallet).payer
const attester = Keypair.generate()
const creator = Keypair.generate()

async function fund(kp: Keypair, sol: number) {
  const sig = await connection.requestAirdrop(
    kp.publicKey,
    Math.round(sol * LAMPORTS_PER_SOL),
  )
  const latest = await connection.getLatestBlockhash()
  await connection.confirmTransaction(
    { signature: sig, ...latest },
    'confirmed',
  )
}

function errText(e: unknown): string {
  const x = e as { logs?: string[]; message?: string }
  return `${x?.message ?? e} ${Array.isArray(x?.logs) ? x.logs.join('\n') : ''}`
}

/** 148-byte little-endian attestation, layout from attestation.rs. */
function encodeAttestation(
  wallet: PublicKey,
  drop: PublicKey,
  k: (typeof KINDS)[number],
): Buffer {
  const b = Buffer.alloc(148)
  MAGIC.copy(b, 0)
  PROGRAM_ID.toBuffer().copy(b, 8)
  b[40] = CLUSTER_LOCALNET
  drop.toBuffer().copy(b, 41)
  wallet.toBuffer().copy(b, 73)
  b[105] = 30
  b[106] = k.verdict
  b[107] = k.cls
  b.writeBigUInt64LE(k.required, 108)
  const issued = Math.floor(Date.now() / 1000) - 1
  b.writeBigInt64LE(BigInt(issued), 116)
  b.writeBigInt64LE(BigInt(issued + 100), 124)
  Buffer.from(nacl.randomBytes(16)).copy(b, 132)
  return b
}

function ed25519Ix(message: Buffer): TransactionInstruction {
  const sig = Buffer.from(nacl.sign.detached(message, attester.secretKey))
  const header = Buffer.from([
    1, 0, 16, 0, 0xff, 0xff, 80, 0, 0xff, 0xff, 112, 0, 148, 0, 0xff, 0xff,
  ])
  return new TransactionInstruction({
    keys: [],
    programId: ED25519_PROGRAM_ID,
    data: Buffer.concat([header, sig, attester.publicKey.toBuffer(), message]),
  })
}

let slugCounter = 0
async function createDrop(type: number) {
  const slug = `bc-${Date.now().toString(36)}-${slugCounter++}`
  const drop = dropPda(creator.publicKey, slug)
  await program.methods
    .createDrop(
      slug,
      type,
      new BN(type === 1 ? String(EVENT_FACE) : '0'),
      1000,
      Array(32).fill(7),
    )
    .accounts({
      creator: creator.publicKey,
      drop,
      systemProgram: SystemProgram.programId,
    } as never)
    .signers([creator])
    .rpc()
  return drop
}

async function stake(
  user: Keypair,
  drop: PublicKey,
  k: (typeof KINDS)[number],
) {
  await program.methods
    .stakeHumanityBond(0)
    .accounts({
      user: user.publicKey,
      config: configPda,
      drop,
      bondEscrow: bondPda(drop, user.publicKey),
      claimReceipt: claimPda(drop, user.publicKey),
      instructionsSysvar: SYSVAR_INSTRUCTIONS_PUBKEY,
      systemProgram: SystemProgram.programId,
    } as never)
    .preInstructions([ed25519Ix(encodeAttestation(user.publicKey, drop, k))])
    .signers([user])
    .rpc()
}

const setDemo = (on: boolean) =>
  program.methods
    .setDemoMode(on)
    .accounts({ authority: authority.publicKey, config: configPda } as never)
    .rpc()

const refund = (staker: Keypair, escrow: PublicKey) =>
  program.methods
    .refundHumanityBond()
    .accounts({
      staker: staker.publicKey,
      config: configPda,
      bondEscrow: escrow,
    } as never)
    .signers([staker])
    .rpc()

// Distinct (drop, wallet) stakes: a drop index (0..1 waitlist, 2 event pass), a wallet index and a
// kind. Pairs are deduplicated by the run since one wallet can stake once per drop.
const stakeArb = fc.record({
  drop: fc.integer({ min: 0, max: 2 }),
  wallet: fc.integer({ min: 0, max: 3 }),
  kind: fc.integer({ min: 0, max: 1 }),
  refund: fc.boolean(),
})

async function runCase(
  ops: { drop: number; wallet: number; kind: number; refund: boolean }[],
) {
  const seen = new Set<string>()
  const stakes = ops.filter(o => {
    const key = `${o.drop}:${o.wallet}`
    if (seen.has(key)) return false
    seen.add(key)
    return true
  })
  const drops = [await createDrop(0), await createDrop(0), await createDrop(1)]
  const wallets: Keypair[] = []
  for (let i = 0; i < 4; i++) {
    const kp = Keypair.generate()
    await fund(kp, 1)
    wallets.push(kp)
  }
  // Waitlist drops use kind 0 or 1; the event drop always uses the face-plus-bond kind (2).
  const plan = stakes.map(o => ({
    ...o,
    k: o.drop === 2 ? KINDS[2] : KINDS[o.kind],
    user: wallets[o.wallet],
    dropKey: drops[o.drop],
  }))
  const before = new Map<string, number>()
  for (const w of wallets)
    before.set(w.publicKey.toBase58(), await connection.getBalance(w.publicKey))

  for (const p of plan) await stake(p.user, p.dropKey, p.k)

  let expectedHeld = 0
  await setDemo(true)
  try {
    for (const p of plan) {
      const escrow = bondPda(p.dropKey, p.user.publicKey)
      const info = await connection.getAccountInfo(escrow)
      if (!info) throw new Error('escrow missing after stake')
      const acct = (await (
        program.account as unknown as {
          bondEscrow: { fetch(k: PublicKey): Promise<{ lamports: BN }> }
        }
      ).bondEscrow.fetch(escrow)) as { lamports: BN }
      if (BigInt(acct.lamports.toString()) !== p.k.bond)
        throw new Error(`stored bond ${acct.lamports} != derived ${p.k.bond}`)
      if (!p.refund) {
        expectedHeld += info.lamports
        continue
      }
      const pre = await connection.getBalance(p.user.publicKey)
      await refund(p.user, escrow)
      const delta = (await connection.getBalance(p.user.publicKey)) - pre
      if (delta !== info.lamports)
        throw new Error(
          `refund returned ${delta}, escrow held ${info.lamports} (bond ${p.k.bond})`,
        )
      if ((await connection.getAccountInfo(escrow)) !== null)
        throw new Error('escrow not closed after refund')
    }
  } finally {
    await setDemo(false)
  }

  // Un-refunded escrows still hold exactly what was deposited.
  let held = 0
  for (const p of plan) {
    if (p.refund) continue
    held +=
      (await connection.getAccountInfo(bondPda(p.dropKey, p.user.publicKey)))
        ?.lamports ?? 0
  }
  if (held !== expectedHeld)
    throw new Error(`held escrow lamports ${held} != ${expectedHeld}`)

  // Per wallet: balance change equals the lamports still locked, negated.
  for (const w of wallets) {
    let stillLocked = 0
    for (const p of plan) {
      if (p.user !== w || p.refund) continue
      stillLocked +=
        (await connection.getAccountInfo(bondPda(p.dropKey, w.publicKey)))
          ?.lamports ?? 0
    }
    const after = await connection.getBalance(w.publicKey)
    const diff = before.get(w.publicKey.toBase58())! - after
    if (diff !== stillLocked)
      throw new Error(
        `wallet net outflow ${diff} != still locked ${stillLocked}`,
      )
  }
}

async function main() {
  console.log(
    'vouch bond conservation (Property 52), program',
    PROGRAM_ID.toBase58(),
  )
  await fund(creator, 20)
  // Initialize the config if vouch.ts has not, then point it at this script's attester.
  if (!(await connection.getAccountInfo(configPda)))
    await program.methods
      .initializeConfig(attester.publicKey, CLUSTER_LOCALNET)
      .accounts({
        authority: authority.publicKey,
        config: configPda,
        systemProgram: SystemProgram.programId,
      } as never)
      .rpc()
  else
    await program.methods
      .setAttester(attester.publicKey)
      .accounts({ authority: authority.publicKey, config: configPda } as never)
      .rpc()

  try {
    await setDemo(false)
  } catch (e) {
    if (errText(e).includes('DemoNotCompiled')) {
      console.log(
        '  skip bond conservation (default build; run `anchor test -- --features demo`)',
      )
      return
    }
    throw e
  }

  await fc.assert(
    fc.asyncProperty(
      fc.array(stakeArb, { minLength: 1, maxLength: 8 }),
      runCase,
    ),
    { numRuns: 8 },
  )
  console.log('  ok   Property 52: bond refunds always conserve lamports')
}

main().then(
  () => process.exit(0),
  e => {
    console.error(e)
    process.exit(1)
  },
)
