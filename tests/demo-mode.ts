// Anchor test for demo gating (Task 12.8): Property 56, Requirements 12.2.
// Property 56: an early bond refund succeeds if and only if the binary has the `demo` feature AND
// Program_Config.demo_mode is true. Run with `anchor test` (default build) and
// `anchor test -- --features demo` (demo build). The build is detected at run time.
// Default build: demo_mode can never be set (DemoNotCompiled), so every early refund must fail.
// Demo build: a seeded random sequence of flag values is applied; early refund succeeds iff the flag is true.
// The cell (no feature, flag true) cannot be reached on chain; it is covered by the Rust property
// test in refund_humanity_bond.rs.
// Self-contained script: exits non-zero on any failure. Reuses an existing config (set_attester to its own key).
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
const MAGIC = Buffer.from('VOUCHv1\0', 'latin1')
const BOND_LAMPORTS = 20_000_000n

const authority = (provider.wallet as anchor.Wallet).payer
const attester = Keypair.generate()
const creator = Keypair.generate()

const pda = (seeds: (Buffer | Uint8Array)[]) =>
  PublicKey.findProgramAddressSync(seeds, PROGRAM_ID)[0]
const configPda = pda([Buffer.from('config')])
const vaultPda = (drop: PublicKey) =>
  pda([Buffer.from('vault'), drop.toBuffer()])
const claimPda = (drop: PublicKey, user: PublicKey) =>
  pda([Buffer.from('claim'), drop.toBuffer(), user.toBuffer()])
const bondPda = (drop: PublicKey, user: PublicKey) =>
  pda([Buffer.from('bond'), drop.toBuffer(), user.toBuffer()])

const now = () => Math.floor(Date.now() / 1000)

/** 148-byte little-endian NEW_EXPLORER / BOND attestation, layout from attestation.rs. */
function bondAttestation(wallet: PublicKey, drop: PublicKey): Buffer {
  const b = Buffer.alloc(148)
  MAGIC.copy(b, 0)
  PROGRAM_ID.toBuffer().copy(b, 8)
  b[40] = CLUSTER_LOCALNET
  drop.toBuffer().copy(b, 41)
  wallet.toBuffer().copy(b, 73)
  b[105] = 50
  b[106] = 1 // NEW_EXPLORER
  b[107] = 2 // BOND
  b.writeBigUInt64LE(BOND_LAMPORTS, 108)
  const issued = now() - 1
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
  const x = e as {
    error?: { errorCode?: { code?: string } }
    logs?: string[]
  }
  const logs = Array.isArray(x?.logs) ? x.logs.join('\n') : ''
  return `${x?.error?.errorCode?.code ?? ''} ${String((e as Error)?.message ?? e)} ${logs}`
}

async function setDemo(on: boolean) {
  await program.methods
    .setDemoMode(on)
    .accounts({ authority: authority.publicKey, config: configPda } as never)
    .rpc()
}

/** Creates a drop, stakes and claims a bond for a fresh wallet, and returns the escrow. */
async function stakeFreshBond() {
  const slug = `dm-${Date.now().toString(36)}-${Math.floor(Math.random() * 1e9)}`
  const drop = pda([
    Buffer.from('drop'),
    creator.publicKey.toBuffer(),
    Buffer.from(slug),
  ])
  await program.methods
    .createDrop(slug, 0, new BN(0), 100, Array(32).fill(7))
    .accounts({
      creator: creator.publicKey,
      drop,
      systemProgram: SystemProgram.programId,
    } as never)
    .signers([creator])
    .rpc()
  const user = Keypair.generate()
  await fund(user, 1)
  const stake = await program.methods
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
    .instruction()
  await program.methods
    .claimVerified(0)
    .accounts({
      user: user.publicKey,
      config: configPda,
      drop,
      creator: creator.publicKey,
      cashbackVault: vaultPda(drop),
      claimReceipt: claimPda(drop, user.publicKey),
      bondEscrow: bondPda(drop, user.publicKey),
      instructionsSysvar: SYSVAR_INSTRUCTIONS_PUBKEY,
      systemProgram: SystemProgram.programId,
    } as never)
    .preInstructions([ed25519Ix(bondAttestation(user.publicKey, drop)), stake])
    .signers([user])
    .rpc()
  return { user, escrow: bondPda(drop, user.publicKey) }
}

function earlyRefund(user: Keypair, escrow: PublicKey) {
  return program.methods
    .refundHumanityBond()
    .accounts({
      staker: user.publicKey,
      config: configPda,
      bondEscrow: escrow,
    } as never)
    .signers([user])
    .rpc()
}

/** Property 56 oracle: success iff the feature is compiled in and the flag is true. */
async function checkCell(demoBuild: boolean, flag: boolean) {
  const { user, escrow } = await stakeFreshBond()
  let err: string | null = null
  try {
    await earlyRefund(user, escrow)
  } catch (e) {
    err = errText(e)
  }
  const expectSuccess = demoBuild && flag
  if (expectSuccess && err !== null)
    throw new Error(`demo build, flag on: refund should succeed, got ${err.slice(0, 300)}`)
  if (!expectSuccess && (err === null || !err.includes('BondLocked')))
    throw new Error(
      `demoBuild=${demoBuild} flag=${flag}: expected BondLocked, got ${err === null ? 'success' : err.slice(0, 300)}`,
    )
  const info = await connection.getAccountInfo(escrow)
  if (expectSuccess === (info !== null))
    throw new Error(`escrow state wrong (demoBuild=${demoBuild} flag=${flag})`)
}

/** Small seeded generator so a failing sequence can be replayed. */
function lcg(seed: number) {
  let s = seed >>> 0
  return () => (s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 2 ** 32
}

async function main() {
  console.log('vouch demo gating (Property 56), program', PROGRAM_ID.toBase58())
  await fund(creator, 5)
  if (await connection.getAccountInfo(configPda)) {
    await program.methods
      .setAttester(attester.publicKey)
      .accounts({ authority: authority.publicKey, config: configPda } as never)
      .rpc()
  } else {
    await program.methods
      .initializeConfig(attester.publicKey, CLUSTER_LOCALNET)
      .accounts({
        authority: authority.publicKey,
        config: configPda,
        systemProgram: SystemProgram.programId,
      } as never)
      .rpc()
  }

  let demoBuild = false
  try {
    await setDemo(false)
    demoBuild = true
  } catch (e) {
    if (!errText(e).includes('DemoNotCompiled')) throw e
  }
  console.log(`  build: ${demoBuild ? '--features demo' : 'default (no demo feature)'}`)

  if (!demoBuild) {
    // The flag cannot be turned on, and the early refund stays locked.
    try {
      await setDemo(true)
      throw new Error('set_demo_mode(true) succeeded in a build without `demo`')
    } catch (e) {
      if (!errText(e).includes('DemoNotCompiled')) throw e
    }
    await checkCell(false, false)
    console.log('  ok   default build: early refund is always BondLocked')
    return
  }

  const rand = lcg(56)
  const flags = [true, false, ...Array.from({ length: 4 }, () => rand() < 0.5)]
  try {
    for (const flag of flags) {
      await setDemo(flag)
      await checkCell(true, flag)
    }
  } finally {
    await setDemo(false)
  }
  console.log(`  ok   demo build: early refund succeeds iff demo_mode (sequence ${flags.join(',')})`)
}

main().then(
  () => process.exit(0),
  e => {
    console.error('FAIL', e)
    process.exit(1)
  },
)
