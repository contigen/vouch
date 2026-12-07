// Anchor test matrix for the Vouch program (Tasks 9.7 and 12.2).
// Run with `anchor test` (Anchor.toml: `bun run tests/vouch.ts`). Self-contained script: exits non-zero on any failure.
// The demo fast-unlock test runs only in a `--features demo` build: `anchor test -- --features demo`.
// The build is detected at run time (set_demo_mode succeeds only when the feature is compiled in).
// The refund-after-lock test starts a second, warped solana-test-validator under ./.tmp/ (see warpedRefund).
import * as anchor from '@coral-xyz/anchor'
import { BN, Program } from '@coral-xyz/anchor'
import {
  ComputeBudgetProgram,
  Keypair,
  LAMPORTS_PER_SOL,
  PublicKey,
  SystemProgram,
  SYSVAR_INSTRUCTIONS_PUBKEY,
  TransactionInstruction,
} from '@solana/web3.js'
import nacl from 'tweetnacl'
import { spawn, type ChildProcess } from 'node:child_process'
import {
  closeSync,
  mkdirSync,
  openSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import path from 'node:path'

const ROOT = path.resolve(__dirname, '..')
const idl = JSON.parse(
  readFileSync(path.join(ROOT, 'target/idl/vouch.json'), 'utf8'),
)
const table = JSON.parse(
  readFileSync(path.join(ROOT, 'tests/fixtures/offer-table.json'), 'utf8'),
) as {
  priceClassCodes: Record<string, number>
  cases: {
    verdict: string
    dropType: string
    baseLamports: string
    referralValid: boolean
    priceClass: string
    requiredLamports: string
    bondLamports: string
    priceLamports: string
    instructions: string[]
  }[]
}

const provider = anchor.AnchorProvider.env()
anchor.setProvider(provider)
const program = new Program(idl, provider)
const connection = provider.connection
const PROGRAM_ID = program.programId
const ED25519_PROGRAM_ID = new PublicKey(
  'Ed25519SigVerify111111111111111111111111111',
)

const CLUSTER_LOCALNET = 3
const VERDICT: Record<string, number> = {
  SUSPECTED_BOT: 0,
  NEW_EXPLORER: 1,
  VERIFIED_HUMAN: 2,
}
const DROP_TYPE: Record<string, number> = { WAITLIST: 0, EVENT_PASS: 1 }
const CLASS = {
  FACE: 0,
  SURGE: 1,
  BOND: 2,
  FACE_PLUS_BOND: 3,
  FACE_REFERRED: 4,
}
const MAGIC = Buffer.from('VOUCHv1\0', 'latin1')

// ---------- helpers ----------

interface AttestationFields {
  wallet: PublicKey
  drop: PublicKey
  cluster?: number
  score?: number
  verdict?: number
  priceClass?: number
  required?: bigint
  issuedAt?: number
  expiry?: number
  nonce?: Buffer
}

function now(): number {
  return Math.floor(Date.now() / 1000)
}

/** 148-byte little-endian message, layout from attestation.rs. */
function encodeAttestation(f: AttestationFields): Buffer {
  const b = Buffer.alloc(148)
  MAGIC.copy(b, 0)
  PROGRAM_ID.toBuffer().copy(b, 8)
  b[40] = f.cluster ?? CLUSTER_LOCALNET
  f.drop.toBuffer().copy(b, 41)
  f.wallet.toBuffer().copy(b, 73)
  b[105] = f.score ?? 80
  b[106] = f.verdict ?? VERDICT.VERIFIED_HUMAN
  b[107] = f.priceClass ?? CLASS.FACE
  b.writeBigUInt64LE(f.required ?? 0n, 108)
  const issued = f.issuedAt ?? now() - 1
  b.writeBigInt64LE(BigInt(issued), 116)
  b.writeBigInt64LE(BigInt(f.expiry ?? issued + 100), 124)
  ;(f.nonce ?? Buffer.from(nacl.randomBytes(16))).copy(b, 132)
  return b
}

interface Ed25519Opts {
  /** Key written into the instruction as the attester (and used to sign unless `signWith` is set). */
  attester: Keypair
  signWith?: Keypair
  mutateHeader?: (header: Buffer) => void
  trailing?: Buffer
}

/** Canonical 260-byte ed25519 instruction: header(16) | sig(64) | pubkey(32) | message(148). */
function ed25519Ix(message: Buffer, o: Ed25519Opts): TransactionInstruction {
  const signer = o.signWith ?? o.attester
  const sig = Buffer.from(nacl.sign.detached(message, signer.secretKey))
  const header = Buffer.from([
    1, 0, 16, 0, 0xff, 0xff, 80, 0, 0xff, 0xff, 112, 0, 148, 0, 0xff, 0xff,
  ])
  o.mutateHeader?.(header)
  const data = Buffer.concat([
    header,
    sig,
    o.attester.publicKey.toBuffer(),
    message,
    o.trailing ?? Buffer.alloc(0),
  ])
  return new TransactionInstruction({
    keys: [],
    programId: ED25519_PROGRAM_ID,
    data,
  })
}

const pda = (seeds: (Buffer | Uint8Array)[]) =>
  PublicKey.findProgramAddressSync(seeds, PROGRAM_ID)[0]
const configPda = pda([Buffer.from('config')])
const dropPda = (creator: PublicKey, slug: string) =>
  pda([Buffer.from('drop'), creator.toBuffer(), Buffer.from(slug)])
const vaultPda = (drop: PublicKey) =>
  pda([Buffer.from('vault'), drop.toBuffer()])
const claimPda = (drop: PublicKey, user: PublicKey) =>
  pda([Buffer.from('claim'), drop.toBuffer(), user.toBuffer()])
const bondPda = (drop: PublicKey, user: PublicKey) =>
  pda([Buffer.from('bond'), drop.toBuffer(), user.toBuffer()])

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

async function newFunded(sol = 2): Promise<Keypair> {
  const kp = Keypair.generate()
  await fund(kp, sol)
  return kp
}

type Anyish = Record<string, unknown>

/** Flattens an error (AnchorError, SendTransactionError, plain) to searchable text. */
function errText(e: unknown): string {
  const x = e as Anyish & {
    error?: { errorCode?: { code?: string; number?: number } }
    logs?: string[]
  }
  const code = x?.error?.errorCode
  const logs = Array.isArray(x?.logs) ? x.logs.join('\n') : ''
  return `${code?.code ?? ''} ${code?.number ?? ''} ${String((e as Error)?.message ?? e)} ${logs}`
}

async function expectFail(
  p: Promise<unknown>,
  match: string | RegExp,
  label: string,
) {
  let text: string
  try {
    await p
  } catch (e) {
    text = errText(e)
    const ok =
      typeof match === 'string' ? text.includes(match) : match.test(text)
    if (!ok)
      throw new Error(`${label}: expected ${match}, got: ${text.slice(0, 600)}`)
    return
  }
  throw new Error(`${label}: expected failure ${match}, but it succeeded`)
}

const results: { name: string; ok: boolean; err?: string }[] = []
async function test(name: string, fn: () => Promise<void>) {
  try {
    await fn()
    results.push({ name, ok: true })
    console.log(`  ok   ${name}`)
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e)
    results.push({ name, ok: false, err: msg })
    console.log(`  FAIL ${name}\n       ${msg}`)
  }
}
function assert(cond: unknown, msg: string): asserts cond {
  if (!cond) throw new Error(`assertion failed: ${msg}`)
}
function eq<T>(a: T, b: T, msg: string) {
  if (String(a) !== String(b))
    throw new Error(`${msg}: expected ${String(b)}, got ${String(a)}`)
}

// ---------- fixtures ----------

const authority = (provider.wallet as anchor.Wallet).payer
const attester = Keypair.generate()
const creator = Keypair.generate()
let slugCounter = 0
const nextSlug = (p: string) =>
  `${p}-${Date.now().toString(36)}-${slugCounter++}`

async function createDrop(
  opts: {
    type?: number
    price?: number | bigint
    supply?: number
    slug?: string
  } = {},
) {
  const slug = opts.slug ?? nextSlug('d')
  const drop = dropPda(creator.publicKey, slug)
  await program.methods
    .createDrop(
      slug,
      opts.type ?? 0,
      new BN(String(opts.price ?? 0)),
      opts.supply ?? 1000,
      Array(32).fill(7),
    )
    .accounts({
      creator: creator.publicKey,
      drop,
      systemProgram: SystemProgram.programId,
    } as never)
    .signers([creator])
    .rpc()
  return { slug, drop }
}

interface ClaimOpts {
  user: Keypair
  drop: PublicKey
  creatorKey?: PublicKey
  fields?: Partial<AttestationFields>
  ed?: Partial<Ed25519Opts>
  ixIndex?: number
  message?: Buffer
  /** Instructions placed before the ed25519 instruction (for example a wallet's compute budget). */
  before?: TransactionInstruction[]
  /** Instructions placed between the ed25519 instruction and claim_verified. */
  extra?: TransactionInstruction[]
  /** Leave the ed25519 instruction out entirely. */
  noEd?: boolean
}

function claimCall(o: ClaimOpts) {
  const message =
    o.message ??
    encodeAttestation({
      wallet: o.user.publicKey,
      drop: o.drop,
      ...(o.fields ?? {}),
    })
  const ix = ed25519Ix(message, { attester, ...(o.ed ?? {}) })
  return program.methods
    .claimVerified(o.ixIndex ?? 0)
    .accounts({
      user: o.user.publicKey,
      config: configPda,
      drop: o.drop,
      creator: o.creatorKey ?? creator.publicKey,
      cashbackVault: vaultPda(o.drop),
      claimReceipt: claimPda(o.drop, o.user.publicKey),
      bondEscrow: bondPda(o.drop, o.user.publicKey),
      instructionsSysvar: SYSVAR_INSTRUCTIONS_PUBKEY,
      systemProgram: SystemProgram.programId,
    } as never)
    .preInstructions([
      ...(o.before ?? []),
      ...(o.noEd ? [] : [ix]),
      ...(o.extra ?? []),
    ])
    .signers([o.user])
    .rpc()
}

const BOND_ESCROW_SPACE = 8 + 32 + 32 + 8 + 8 + 8 + 1 + 1
const BOND_LOCK_SECONDS = 604_800

type Fetcher = { fetch(k: PublicKey): Promise<Anyish> }
const accounts = (p: Program = program) =>
  p.account as Anyish as {
    bondEscrow: Fetcher
    claimReceipt: Fetcher
    dropAccount: Fetcher
  }

function stakeIx(o: { user: Keypair; drop: PublicKey; ixIndex?: number }) {
  return program.methods
    .stakeHumanityBond(o.ixIndex ?? 0)
    .accounts({
      user: o.user.publicKey,
      config: configPda,
      drop: o.drop,
      bondEscrow: bondPda(o.drop, o.user.publicKey),
      claimReceipt: claimPda(o.drop, o.user.publicKey),
      instructionsSysvar: SYSVAR_INSTRUCTIONS_PUBKEY,
      systemProgram: SystemProgram.programId,
    } as never)
    .instruction()
}

/** `[ed25519, stake_humanity_bond]` only, without the claim. */
async function stakeOnly(o: ClaimOpts) {
  const message =
    o.message ??
    encodeAttestation({
      wallet: o.user.publicKey,
      drop: o.drop,
      ...(o.fields ?? {}),
    })
  const ix = ed25519Ix(message, { attester, ...(o.ed ?? {}) })
  return program.methods
    .stakeHumanityBond(o.ixIndex ?? 0)
    .accounts({
      user: o.user.publicKey,
      config: configPda,
      drop: o.drop,
      bondEscrow: bondPda(o.drop, o.user.publicKey),
      claimReceipt: claimPda(o.drop, o.user.publicKey),
      instructionsSysvar: SYSVAR_INSTRUCTIONS_PUBKEY,
      systemProgram: SystemProgram.programId,
    } as never)
    .preInstructions([ix])
    .signers([o.user])
    .rpc()
}

/** The production bond shape: `[ed25519, stake_humanity_bond, claim_verified]` in one transaction. */
async function stakeAndClaim(o: ClaimOpts) {
  const message =
    o.message ??
    encodeAttestation({
      wallet: o.user.publicKey,
      drop: o.drop,
      ...(o.fields ?? {}),
    })
  const ed = ed25519Ix(message, { attester, ...(o.ed ?? {}) })
  const stake = await stakeIx({ user: o.user, drop: o.drop })
  return program.methods
    .claimVerified(0)
    .accounts({
      user: o.user.publicKey,
      config: configPda,
      drop: o.drop,
      creator: o.creatorKey ?? creator.publicKey,
      cashbackVault: vaultPda(o.drop),
      claimReceipt: claimPda(o.drop, o.user.publicKey),
      bondEscrow: bondPda(o.drop, o.user.publicKey),
      instructionsSysvar: SYSVAR_INSTRUCTIONS_PUBKEY,
      systemProgram: SystemProgram.programId,
    } as never)
    .preInstructions([ed, stake])
    .signers([o.user])
    .rpc()
}

/** Fees are paid by the provider wallet, so the staker's balance change is exactly the escrow's lamports. */
function refundCall(staker: Keypair, escrow: PublicKey, p: Program = program) {
  return p.methods
    .refundHumanityBond()
    .accounts({
      staker: staker.publicKey,
      config: configPda,
      bondEscrow: escrow,
    } as never)
    .signers([staker])
    .rpc()
}

async function setDemo(on: boolean) {
  await program.methods
    .setDemoMode(on)
    .accounts({ authority: authority.publicKey, config: configPda } as never)
    .rpc()
}

// ---------- warped validator (refund after the 7-day lock) ----------
//
// solana-test-validator cannot move the clock of a running ledger, and restarting a ledger with
// `--warp-slot` drops unrooted state. So the real escrow and config accounts staked on the main
// validator are copied into the genesis of a second validator that starts already warped forward.
// Two runtime limits shape the numbers:
//  - After a warp the Clock follows the slot-based estimate, held back by the 25% "fast" drift
//    bound, so the clock gains about 0.75 * 0.4 s per warped slot.
//  - A warp past 1/4 of an epoch stalls waiting for the epoch accounts hash, so the epoch is made
//    longer than 4x the warp slot.

const WARP_RPC_PORT = 18899
const WARP_DIR = path.join(ROOT, '.tmp', 'anchor-warp')

interface DumpedAccount {
  pubkey: PublicKey
  lamports: number
  owner: PublicKey
  data: Buffer
}

async function dumpAccount(
  k: PublicKey,
  label: string,
): Promise<DumpedAccount> {
  // Provider commitment (processed): the stake just landed and may not be confirmed yet.
  const info = await connection.getAccountInfo(k)
  assert(info, `${label} account ${k.toBase58()} exists`)
  return {
    pubkey: k,
    lamports: info.lamports,
    owner: info.owner,
    data: info.data,
  }
}

async function readClock(conn: anchor.web3.Connection): Promise<number> {
  const info = await conn.getAccountInfo(anchor.web3.SYSVAR_CLOCK_PUBKEY)
  assert(info, 'clock sysvar')
  return Number(info.data.readBigInt64LE(32))
}

async function startWarpedValidator(
  accountsToLoad: DumpedAccount[],
  secondsAhead: number,
): Promise<{ child: ChildProcess; conn: anchor.web3.Connection }> {
  rmSync(WARP_DIR, { recursive: true, force: true })
  mkdirSync(WARP_DIR, { recursive: true })
  const warpSlot = Math.ceil(secondsAhead / 0.3)
  const args = [
    '--ledger',
    path.join(WARP_DIR, 'ledger'),
    '--reset',
    '--quiet',
    '--rpc-port',
    String(WARP_RPC_PORT),
    // RPC pubsub takes WARP_RPC_PORT + 1, so the faucet goes elsewhere.
    '--faucet-port',
    '18990',
    '--gossip-port',
    '18001',
    '--dynamic-port-range',
    '18010-18060',
    '--slots-per-epoch',
    String(warpSlot * 5),
    '--warp-slot',
    String(warpSlot),
    '--bpf-program',
    PROGRAM_ID.toBase58(),
    path.join(ROOT, 'target/deploy/vouch.so'),
  ]
  for (const a of accountsToLoad) {
    const file = path.join(WARP_DIR, `${a.pubkey.toBase58()}.json`)
    writeFileSync(
      file,
      JSON.stringify({
        pubkey: a.pubkey.toBase58(),
        account: {
          lamports: a.lamports,
          data: [a.data.toString('base64'), 'base64'],
          owner: a.owner.toBase58(),
          executable: false,
          rentEpoch: 0,
          space: a.data.length,
        },
      }),
    )
    args.push('--account', a.pubkey.toBase58(), file)
  }
  const log = openSync(path.join(WARP_DIR, 'validator.out'), 'w')
  const child = spawn('solana-test-validator', args, {
    cwd: ROOT,
    stdio: ['ignore', log, log],
  })
  closeSync(log)
  const conn = new anchor.web3.Connection(
    `http://127.0.0.1:${WARP_RPC_PORT}`,
    'confirmed',
  )
  for (let i = 0; i < 60; i++) {
    await new Promise(r => setTimeout(r, 1000))
    if (child.exitCode !== null)
      throw new Error(`warped validator exited with ${child.exitCode}`)
    try {
      // The warp bank itself keeps the genesis clock; the warped time shows from the next slot on.
      if ((await conn.getSlot()) > warpSlot + 1) return { child, conn }
    } catch {
      // not up yet
    }
  }
  child.kill('SIGKILL')
  throw new Error('warped validator did not start within 60 s')
}

async function main() {
  console.log('vouch v1 anchor tests, program', PROGRAM_ID.toBase58())
  await fund(creator, 20)

  // --- config ---
  await test('initialize_config: rejects an unknown cluster byte', async () => {
    await expectFail(
      program.methods
        .initializeConfig(attester.publicKey, 9)
        .accounts({
          authority: authority.publicKey,
          config: configPda,
          systemProgram: SystemProgram.programId,
        } as never)
        .rpc(),
      'WrongCluster',
      'bad cluster',
    )
  })
  await test('initialize_config: sets authority, attester and cluster', async () => {
    await program.methods
      .initializeConfig(attester.publicKey, CLUSTER_LOCALNET)
      .accounts({
        authority: authority.publicKey,
        config: configPda,
        systemProgram: SystemProgram.programId,
      } as never)
      .rpc()
    const c = (await (
      program.account as Anyish as {
        programConfig: { fetch(k: PublicKey): Promise<Anyish> }
      }
    ).programConfig.fetch(configPda)) as Anyish
    eq(
      (c.authority as PublicKey).toBase58(),
      authority.publicKey.toBase58(),
      'authority',
    )
    eq(
      (c.attester as PublicKey).toBase58(),
      attester.publicKey.toBase58(),
      'attester',
    )
    eq(c.cluster, CLUSTER_LOCALNET, 'cluster')
    eq(c.demoMode, false, 'demo mode')
  })
  await test('set_attester / set_demo_mode: non-authority rejected', async () => {
    const mallory = await newFunded(1)
    await expectFail(
      program.methods
        .setAttester(mallory.publicKey)
        .accounts({ authority: mallory.publicKey, config: configPda } as never)
        .signers([mallory])
        .rpc(),
      'NotAuthority',
      'set_attester',
    )
    await expectFail(
      program.methods
        .setDemoMode(true)
        .accounts({ authority: mallory.publicKey, config: configPda } as never)
        .signers([mallory])
        .rpc(),
      'NotAuthority',
      'set_demo_mode',
    )
  })
  // Detect the build: set_demo_mode(false) is a no-op in a demo build and DemoNotCompiled otherwise.
  let demoBuild = false
  try {
    await setDemo(false)
    demoBuild = true
  } catch (e) {
    if (!errText(e).includes('DemoNotCompiled')) throw e
  }
  console.log(
    `  build: ${demoBuild ? '--features demo' : 'default (no demo feature)'}`,
  )
  if (!demoBuild)
    await test('set_demo_mode: authority gets DemoNotCompiled in the default build', async () => {
      await expectFail(setDemo(true), 'DemoNotCompiled', 'demo')
    })
  else
    await test('set_demo_mode: authority can toggle demo_mode in a demo build', async () => {
      await setDemo(true)
      const c = await (
        program.account as Anyish as { programConfig: Fetcher }
      ).programConfig.fetch(configPda)
      eq(c.demoMode, true, 'demo on')
      await setDemo(false)
      const d = await (
        program.account as Anyish as { programConfig: Fetcher }
      ).programConfig.fetch(configPda)
      eq(d.demoMode, false, 'demo off')
    })

  // --- create_drop ---
  await test('create_drop: success stores every field (waitlist and event pass)', async () => {
    const wl = await createDrop({ type: 0, price: 0, supply: 5 })
    const ev = await createDrop({ type: 1, price: 1_000_000, supply: 7 })
    const acc = program.account as Anyish as {
      dropAccount: { fetch(k: PublicKey): Promise<Anyish> }
    }
    const a = await acc.dropAccount.fetch(wl.drop)
    eq(
      (a.creator as PublicKey).toBase58(),
      creator.publicKey.toBase58(),
      'creator',
    )
    eq(a.slug, wl.slug, 'slug')
    eq(a.dropType, 0, 'type')
    eq(a.maxSupply, 5, 'supply')
    eq(a.claimedCount, 0, 'claimed')
    eq(a.closedAt, 0, 'closed')
    const b = await acc.dropAccount.fetch(ev.drop)
    eq(b.dropType, 1, 'type')
    eq(String(b.basePriceLamports), '1000000', 'price')
  })
  const badDrop = (
    label: string,
    slug: string,
    type: number,
    price: number,
    supply: number,
    code: string | RegExp,
    dropOverride?: PublicKey,
  ) =>
    test(`create_drop: rejects ${label}`, async () => {
      await expectFail(
        program.methods
          .createDrop(slug, type, new BN(price), supply, Array(32).fill(0))
          .accounts({
            creator: creator.publicKey,
            drop: dropOverride ?? dropPda(creator.publicKey, slug),
            systemProgram: SystemProgram.programId,
          } as never)
          .signers([creator])
          .rpc(),
        code,
        label,
      )
    })
  await badDrop('uppercase slug', 'BadSlug', 0, 0, 1, 'InvalidSlug')
  await badDrop('underscore slug', 'bad_slug', 0, 0, 1, 'InvalidSlug')
  await badDrop('empty slug', '', 0, 0, 1, 'InvalidSlug')
  await badDrop(
    '33-character slug',
    'a'.repeat(33),
    0,
    0,
    1,
    // Anchor derives the PDA seeds before the slug constraint runs, so an over-long slug fails with the
    // runtime's seed-length error instead of InvalidSlug. The drop is still rejected.
    /InvalidSlug|Length of the seed is too long/,
    dropPda(creator.publicKey, 'a'.repeat(32)),
  )
  await badDrop('drop type 2', nextSlug('t'), 2, 0, 1, 'InvalidDropType')
  await badDrop('zero supply', nextSlug('s'), 0, 0, 0, 'InvalidSupply')
  await badDrop('waitlist with a price', nextSlug('w'), 0, 1, 1, 'InvalidPrice')
  await badDrop(
    'event pass below 1,000,000 lamports',
    nextSlug('e'),
    1,
    999_999,
    1,
    'InvalidPrice',
  )
  await test('create_drop: rejects a duplicate slug for the same creator', async () => {
    const { slug } = await createDrop()
    await expectFail(
      createDrop({ slug }),
      /already in use|custom program error: 0x0/,
      'duplicate',
    )
  })

  // --- tamper tests (claim_verified) ---
  const tamperDrop = (await createDrop({ type: 0, price: 0, supply: 1000 }))
    .drop
  const otherDrop = (await createDrop({ type: 0, price: 0, supply: 1000 })).drop

  await test('tamper: attestation for a different wallet -> WrongWallet', async () => {
    const user = await newFunded(1)
    const other = Keypair.generate()
    await expectFail(
      claimCall({
        user,
        drop: tamperDrop,
        message: encodeAttestation({
          wallet: other.publicKey,
          drop: tamperDrop,
        }),
      }),
      'WrongWallet',
      'wrong wallet',
    )
  })
  await test('tamper: attestation for a different drop -> WrongDrop', async () => {
    const user = await newFunded(1)
    await expectFail(
      claimCall({
        user,
        drop: tamperDrop,
        message: encodeAttestation({ wallet: user.publicKey, drop: otherDrop }),
      }),
      'WrongDrop',
      'wrong drop',
    )
  })
  await test('tamper: wrong cluster byte -> WrongCluster', async () => {
    const user = await newFunded(1)
    await expectFail(
      claimCall({ user, drop: tamperDrop, fields: { cluster: 2 } }),
      'WrongCluster',
      'cluster',
    )
  })
  await test('tamper: expired attestation -> Expired', async () => {
    const user = await newFunded(1)
    const t = now()
    await expectFail(
      claimCall({
        user,
        drop: tamperDrop,
        fields: { issuedAt: t - 600, expiry: t - 500 },
      }),
      'Expired',
      'expired',
    )
  })
  await test('tamper: lifetime above 120 seconds -> AttestationTooLong', async () => {
    const user = await newFunded(1)
    const t = now()
    await expectFail(
      claimCall({
        user,
        drop: tamperDrop,
        fields: { issuedAt: t - 1, expiry: t + 200 },
      }),
      'AttestationTooLong',
      'ttl',
    )
  })
  await test('tamper: signed by a key that is not the attester -> WrongAttester', async () => {
    const user = await newFunded(1)
    const imposter = Keypair.generate()
    await expectFail(
      claimCall({ user, drop: tamperDrop, ed: { attester: imposter } }),
      'WrongAttester',
      'imposter',
    )
  })
  await test('tamper: attester key named but signed by another key -> precompile rejects', async () => {
    const user = await newFunded(1)
    await expectFail(
      claimCall({
        user,
        drop: tamperDrop,
        ed: { signWith: Keypair.generate() },
      }),
      /./,
      'bad signature',
    )
  })
  await test('tamper: message altered after signing -> precompile rejects', async () => {
    const user = await newFunded(1)
    const msg = encodeAttestation({ wallet: user.publicKey, drop: tamperDrop })
    const signed = Buffer.from(nacl.sign.detached(msg, attester.secretKey))
    const altered = Buffer.from(msg)
    altered[107] = CLASS.SURGE
    const data = Buffer.concat([
      Buffer.from([
        1, 0, 16, 0, 0xff, 0xff, 80, 0, 0xff, 0xff, 112, 0, 148, 0, 0xff, 0xff,
      ]),
      signed,
      attester.publicKey.toBuffer(),
      altered,
    ])
    const ix = new TransactionInstruction({
      keys: [],
      programId: ED25519_PROGRAM_ID,
      data,
    })
    await expectFail(
      program.methods
        .claimVerified(0)
        .accounts({
          user: user.publicKey,
          config: configPda,
          drop: tamperDrop,
          creator: creator.publicKey,
          cashbackVault: vaultPda(tamperDrop),
          claimReceipt: claimPda(tamperDrop, user.publicKey),
          bondEscrow: bondPda(tamperDrop, user.publicKey),
          instructionsSysvar: SYSVAR_INSTRUCTIONS_PUBKEY,
          systemProgram: SystemProgram.programId,
        } as never)
        .preInstructions([ix])
        .signers([user])
        .rpc(),
      /./,
      'altered message',
    )
  })
  await test('tamper: altered required_lamports -> AmountMismatch', async () => {
    const user = await newFunded(1)
    await expectFail(
      claimCall({ user, drop: tamperDrop, fields: { required: 1n } }),
      'AmountMismatch',
      'amount',
    )
  })
  await test('tamper: price class not allowed for the verdict -> BadPriceClass', async () => {
    const user = await newFunded(1)
    await expectFail(
      claimCall({
        user,
        drop: tamperDrop,
        fields: { verdict: VERDICT.VERIFIED_HUMAN, priceClass: CLASS.SURGE },
      }),
      'BadPriceClass',
      'class',
    )
  })
  await test('tamper: bond class without a bond escrow -> BondMissing', async () => {
    const user = await newFunded(1)
    await expectFail(
      claimCall({
        user,
        drop: tamperDrop,
        fields: {
          verdict: VERDICT.NEW_EXPLORER,
          priceClass: CLASS.BOND,
          required: 20_000_000n,
        },
      }),
      'BondMissing',
      'bond',
    )
  })
  await test('tamper offsets: header points message at another instruction -> BadAttestation', async () => {
    const user = await newFunded(1)
    // message_instruction_index = 0 reads the same instruction (precompile passes) but is not canonical.
    await expectFail(
      claimCall({
        user,
        drop: tamperDrop,
        ed: { mutateHeader: h => h.writeUInt16LE(0, 14) },
      }),
      'BadAttestation',
      'message ix index',
    )
  })
  await test('tamper offsets: non-canonical public key instruction index -> BadAttestation', async () => {
    const user = await newFunded(1)
    await expectFail(
      claimCall({
        user,
        drop: tamperDrop,
        ed: { mutateHeader: h => h.writeUInt16LE(0, 8) },
      }),
      'BadAttestation',
      'pubkey ix index',
    )
  })
  await test('tamper offsets: trailing bytes after the message -> BadAttestation', async () => {
    const user = await newFunded(1)
    await expectFail(
      claimCall({ user, drop: tamperDrop, ed: { trailing: Buffer.from([0]) } }),
      'BadAttestation',
      'trailing',
    )
  })
  await test('tamper: no ed25519 instruction present -> BadAttestation', async () => {
    const user = await newFunded(1)
    await expectFail(
      claimCall({ user, drop: tamperDrop, noEd: true }),
      'BadAttestation',
      'no ed25519',
    )
  })
  await test('tamper: two ed25519 instructions -> BadAttestation', async () => {
    const user = await newFunded(1)
    const message = encodeAttestation({
      wallet: user.publicKey,
      drop: tamperDrop,
    })
    await expectFail(
      claimCall({
        user,
        drop: tamperDrop,
        extra: [ed25519Ix(message, { attester })],
      }),
      'BadAttestation',
      'two ed25519',
    )
  })
  await test('wallet-inserted compute budget before the ed25519 instruction -> claim still succeeds', async () => {
    const user = await newFunded(1)
    const shiftDrop = (await createDrop({ type: 0, price: 0, supply: 10 })).drop
    await claimCall({
      user,
      drop: shiftDrop,
      ixIndex: 1, // ignored by the program
      before: [
        ComputeBudgetProgram.setComputeUnitLimit({ units: 250_000 }),
        ComputeBudgetProgram.setComputeUnitPrice({ microLamports: 1000 }),
      ],
      extra: [
        SystemProgram.transfer({
          fromPubkey: user.publicKey,
          toPubkey: creator.publicKey,
          lamports: 1,
        }),
      ],
    })
    const receipt = await accounts().claimReceipt.fetch(
      claimPda(shiftDrop, user.publicKey),
    )
    assert(
      (receipt.user as PublicKey).toBase58() === user.publicKey.toBase58(),
      'receipt created',
    )
  })
  await test('tamper: wrong creator account -> rejected', async () => {
    const user = await newFunded(1)
    await expectFail(
      claimCall({
        user,
        drop: tamperDrop,
        creatorKey: Keypair.generate().publicKey,
      }),
      /ConstraintAddress|2012|address/i,
      'creator',
    )
  })
  await test('tamper: nothing was claimed by the rejected attempts', async () => {
    const a = await (
      program.account as Anyish as {
        dropAccount: { fetch(k: PublicKey): Promise<Anyish> }
      }
    ).dropAccount.fetch(tamperDrop)
    eq(a.claimedCount, 0, 'claimed count')
  })

  // --- face-value claim, double claim, sold out ---
  await test('claim_verified: face-value human claim writes receipt and counters', async () => {
    const { drop } = await createDrop({ type: 0, price: 0, supply: 10 })
    const user = await newFunded(1)
    await claimCall({ user, drop })
    const acc = program.account as Anyish as {
      claimReceipt: { fetch(k: PublicKey): Promise<Anyish> }
      dropAccount: { fetch(k: PublicKey): Promise<Anyish> }
    }
    const r = await acc.claimReceipt.fetch(claimPda(drop, user.publicKey))
    eq(
      (r.user as PublicKey).toBase58(),
      user.publicKey.toBase58(),
      'receipt user',
    )
    eq(r.verdict, VERDICT.VERIFIED_HUMAN, 'verdict')
    eq(String(r.paidLamports), '0', 'paid')
    eq(r.isSurge, false, 'surge')
    const d = await acc.dropAccount.fetch(drop)
    eq(d.claimedCount, 1, 'claimed')
    eq(d.humansVerifiedCount, 1, 'humans')
  })
  await test('claim_verified: priced face value pays the creator', async () => {
    const { drop } = await createDrop({ type: 1, price: 5_000_000, supply: 10 })
    const user = await newFunded(1)
    const before = await connection.getBalance(creator.publicKey)
    await claimCall({ user, drop, fields: { required: 5_000_000n } })
    const after = await connection.getBalance(creator.publicKey)
    eq(after - before, 5_000_000, 'creator received')
  })
  await test('claim_verified: second claim by the same wallet fails (account already in use)', async () => {
    const { drop } = await createDrop({ type: 0, price: 0, supply: 10 })
    const user = await newFunded(1)
    await claimCall({ user, drop })
    // Fresh nonce and blockhash, so only the existing receipt PDA can make this fail.
    await expectFail(
      claimCall({ user, drop }),
      /already in use/i,
      'double claim',
    )
    const d = await (
      program.account as Anyish as {
        dropAccount: { fetch(k: PublicKey): Promise<Anyish> }
      }
    ).dropAccount.fetch(drop)
    eq(d.claimedCount, 1, 'claimed after retry')
  })
  await test('claim_verified: claim at max_supply is rejected with SoldOut', async () => {
    const { drop } = await createDrop({ type: 0, price: 0, supply: 1 })
    const a = await newFunded(1)
    const b = await newFunded(1)
    await claimCall({ user: a, drop })
    await expectFail(claimCall({ user: b, drop }), 'SoldOut', 'sold out')
    const d = await (
      program.account as Anyish as {
        dropAccount: { fetch(k: PublicKey): Promise<Anyish> }
      }
    ).dropAccount.fetch(drop)
    eq(d.claimedCount, 1, 'claimed')
  })

  // --- offer table (tests/fixtures/offer-table.json) ---
  const dropCache = new Map<string, PublicKey>()
  const tableDrop = async (type: number, base: string) => {
    const k = `${type}:${base}`
    let d = dropCache.get(k)
    if (!d)
      d = (await createDrop({ type, price: BigInt(base), supply: 1000 })).drop
    dropCache.set(k, d)
    return d
  }
  let i = 0
  for (const c of table.cases) {
    const code = table.priceClassCodes[c.priceClass]
    const label = `offer table #${i++}: ${c.verdict} / ${c.dropType} / base ${c.baseLamports}${c.referralValid ? ' / referred' : ''} -> ${c.priceClass}`
    const bonded = c.instructions.includes('stake_humanity_bond')
    await test(label, async () => {
      const type = DROP_TYPE[c.dropType]
      const drop = await tableDrop(type, c.baseLamports)
      const price = BigInt(c.priceLamports)
      const user = await newFunded(Number(price) / LAMPORTS_PER_SOL + 1)
      const fields = {
        verdict: VERDICT[c.verdict],
        priceClass: code,
        required: BigInt(c.requiredLamports),
      }
      if (bonded)
        // Without the stake instruction the claim must be refused.
        await expectFail(
          claimCall({ user, drop, fields }),
          'BondMissing',
          'bond required',
        )
      const cBefore = await connection.getBalance(creator.publicKey)
      const vBefore = await connection.getBalance(vaultPda(drop))
      const uBefore = await connection.getBalance(user.publicKey)
      if (bonded) await stakeAndClaim({ user, drop, fields })
      else await claimCall({ user, drop, fields })
      if (bonded) {
        const escrow = bondPda(drop, user.publicKey)
        const b = await accounts().bondEscrow.fetch(escrow)
        eq(String(b.lamports), c.bondLamports, 'escrow.lamports')
        eq(
          (b.staker as PublicKey).toBase58(),
          user.publicKey.toBase58(),
          'staker',
        )
        const rent =
          await connection.getMinimumBalanceForRentExemption(BOND_ESCROW_SPACE)
        eq(
          await connection.getBalance(escrow),
          rent + Number(c.bondLamports),
          'escrow balance = rent + bond',
        )
        // The user pays price + bond + the two rents; the provider pays the fee.
        const receiptRent = (await connection.getAccountInfo(
          claimPda(drop, user.publicKey),
        ))!.lamports
        eq(
          BigInt(uBefore - (await connection.getBalance(user.publicKey))),
          BigInt(c.requiredLamports) + BigInt(rent + receiptRent),
          'user paid required + rents',
        )
      }
      const r = await (
        program.account as Anyish as {
          claimReceipt: { fetch(k: PublicKey): Promise<Anyish> }
        }
      ).claimReceipt.fetch(claimPda(drop, user.publicKey))
      eq(String(r.paidLamports), c.priceLamports, 'paid_lamports')
      eq(r.priceClass, code, 'price class')
      eq(r.isSurge, c.priceClass === 'SURGE', 'is_surge')
      const cDelta = BigInt(
        (await connection.getBalance(creator.publicKey)) - cBefore,
      )
      const vDelta = BigInt(
        (await connection.getBalance(vaultPda(drop))) - vBefore,
      )
      if (c.priceClass === 'SURGE') {
        eq(cDelta, BigInt(c.baseLamports), 'creator gets base')
        eq(vDelta, price - BigInt(c.baseLamports), 'vault gets surcharge')
      } else {
        eq(cDelta, price, 'creator gets price')
        eq(vDelta, 0n, 'vault unchanged')
      }
    })
  }

  // --- surge: cashback pool and bots_blocked_count ---
  await test('surge: two bot claims put 9x base in the vault and the pool matches the vault balance', async () => {
    const base = 1_000_000n
    const { drop } = await createDrop({ type: 1, price: base, supply: 10 })
    const vault = vaultPda(drop)
    const fields = {
      verdict: VERDICT.SUSPECTED_BOT,
      priceClass: CLASS.SURGE,
      required: base * 10n,
    }
    for (let k = 1; k <= 2; k++) {
      const user = await newFunded(1)
      const cBefore = await connection.getBalance(creator.publicKey)
      await claimCall({ user, drop, fields })
      eq(
        (await connection.getBalance(creator.publicKey)) - cBefore,
        Number(base),
        `creator gets base (claim ${k})`,
      )
      const d = await accounts().dropAccount.fetch(drop)
      eq(String(d.cashbackPoolLamports), String(base * 9n * BigInt(k)), 'pool')
      eq(
        await connection.getBalance(vault),
        Number(base * 9n * BigInt(k)),
        'vault balance',
      )
      eq(d.botsBlockedCount, k, 'bots blocked')
      eq(d.humansVerifiedCount, 0, 'humans')
      eq(d.claimedCount, k, 'claimed')
    }
  })
  await test('surge: a human face-value claim leaves the pool and bots_blocked_count unchanged', async () => {
    const { drop } = await createDrop({ type: 1, price: 1_000_000, supply: 10 })
    await claimCall({
      user: await newFunded(1),
      drop,
      fields: { required: 1_000_000n },
    })
    const d = await accounts().dropAccount.fetch(drop)
    eq(String(d.cashbackPoolLamports), '0', 'pool')
    eq(d.botsBlockedCount, 0, 'bots blocked')
    eq(await connection.getBalance(vaultPda(drop)), 0, 'vault balance')
  })

  // --- stake_humanity_bond ---
  const explorerBond = {
    verdict: VERDICT.NEW_EXPLORER,
    priceClass: CLASS.BOND,
    required: 20_000_000n,
  }
  await test('stake_humanity_bond: success sets staker, amount and unlock = staked_at + 604800', async () => {
    const { drop } = await createDrop()
    const user = await newFunded(1)
    await stakeOnly({ user, drop, fields: explorerBond })
    const b = await accounts().bondEscrow.fetch(bondPda(drop, user.publicKey))
    eq((b.staker as PublicKey).toBase58(), user.publicKey.toBase58(), 'staker')
    eq((b.drop as PublicKey).toBase58(), drop.toBase58(), 'drop')
    eq(String(b.lamports), '20000000', 'lamports')
    eq(
      Number(b.unlockTimestamp) - Number(b.stakedAt),
      BOND_LOCK_SECONDS,
      'lock length',
    )
    assert(Math.abs(Number(b.stakedAt) - now()) < 300, 'staked_at is now')
    eq(b.refunded, false, 'refunded')
  })
  await test('stake_humanity_bond: a second stake for the same wallet and drop is rejected', async () => {
    const { drop } = await createDrop()
    const user = await newFunded(1)
    await stakeOnly({ user, drop, fields: explorerBond })
    await expectFail(
      stakeOnly({ user, drop, fields: explorerBond }),
      /already in use/i,
      'duplicate escrow',
    )
  })
  await test('stake_humanity_bond: rejected after the wallet already claimed (ReceiptExists)', async () => {
    const { drop } = await createDrop()
    const user = await newFunded(1)
    await claimCall({ user, drop })
    await expectFail(
      stakeOnly({ user, drop, fields: explorerBond }),
      'ReceiptExists',
      'receipt exists',
    )
  })
  await test('stake_humanity_bond: a non-bond price class is rejected (BadPriceClass)', async () => {
    const { drop } = await createDrop()
    const user = await newFunded(1)
    await expectFail(stakeOnly({ user, drop }), 'BadPriceClass', 'face class')
  })
  await test('stake_humanity_bond: altered bond amount is rejected (AmountMismatch)', async () => {
    const { drop } = await createDrop()
    const user = await newFunded(1)
    await expectFail(
      stakeOnly({ user, drop, fields: { ...explorerBond, required: 1n } }),
      'AmountMismatch',
      'amount',
    )
  })

  // --- refund_humanity_bond ---
  await test('refund_humanity_bond: early refund is rejected with BondLocked', async () => {
    const { drop } = await createDrop()
    const user = await newFunded(1)
    await stakeAndClaim({ user, drop, fields: explorerBond })
    await expectFail(
      refundCall(user, bondPda(drop, user.publicKey)),
      'BondLocked',
      'locked',
    )
    const b = await accounts().bondEscrow.fetch(bondPda(drop, user.publicKey))
    eq(b.refunded, false, 'still staked')
  })
  await test('refund_humanity_bond: a non-staker is rejected with NotStaker', async () => {
    const { drop } = await createDrop()
    const user = await newFunded(1)
    const mallory = await newFunded(1)
    await stakeOnly({ user, drop, fields: explorerBond })
    await expectFail(
      refundCall(mallory, bondPda(drop, user.publicKey)),
      'NotStaker',
      'non-staker',
    )
  })

  if (demoBuild)
    await test('refund_humanity_bond (demo build): demo_mode allows an early refund and keeps the claim', async () => {
      const { drop } = await createDrop()
      const user = await newFunded(1)
      const escrow = bondPda(drop, user.publicKey)
      await stakeAndClaim({ user, drop, fields: explorerBond })
      const escrowLamports = await connection.getBalance(escrow)
      const before = await connection.getBalance(user.publicKey)
      await setDemo(true)
      try {
        await refundCall(user, escrow)
      } finally {
        await setDemo(false)
      }
      eq(
        (await connection.getBalance(user.publicKey)) - before,
        escrowLamports,
        'bond and rent returned',
      )
      eq(await connection.getAccountInfo(escrow), null, 'escrow closed')
      const r = await accounts().claimReceipt.fetch(
        claimPda(drop, user.publicKey),
      )
      eq(
        (r.user as PublicKey).toBase58(),
        user.publicKey.toBase58(),
        'claim kept',
      )
      // With demo_mode off again the lock applies to other bonds.
      const other = await newFunded(1)
      await stakeOnly({ user: other, drop, fields: explorerBond })
      await expectFail(
        refundCall(other, bondPda(drop, other.publicKey)),
        'BondLocked',
        'locked after demo off',
      )
    })
  else
    console.log(
      '  skip refund_humanity_bond demo-mode test (default build; run `anchor test -- --features demo`)',
    )

  await test('refund_humanity_bond: succeeds after the clock passes unlock_timestamp (warped validator)', async () => {
    const { drop } = await createDrop()
    const user = await newFunded(1)
    const escrow = bondPda(drop, user.publicKey)
    const receipt = claimPda(drop, user.publicKey)
    await stakeAndClaim({ user, drop, fields: explorerBond })
    await expectFail(refundCall(user, escrow), 'BondLocked', 'locked first')
    const b = await accounts().bondEscrow.fetch(escrow)
    const unlock = Number(b.unlockTimestamp)
    const dumped = await Promise.all([
      dumpAccount(configPda, 'config'),
      dumpAccount(escrow, 'escrow'),
      dumpAccount(receipt, 'receipt'),
    ])
    const escrowLamports = dumped[1].lamports
    // One hour of margin over the remaining lock.
    const { child, conn } = await startWarpedValidator(
      dumped,
      unlock - now() + 3600,
    )
    try {
      let clock = await readClock(conn)
      for (let t = 0; t < 10 && clock < unlock; t++) {
        await new Promise(r => setTimeout(r, 1000))
        clock = await readClock(conn)
      }
      assert(
        clock >= unlock,
        `warped clock ${clock} is past unlock_timestamp ${unlock}`,
      )
      const wProvider = new anchor.AnchorProvider(conn, provider.wallet, {
        commitment: 'confirmed',
      })
      const wProgram = new Program(idl, wProvider)
      // Right after the warp the validator is still settling fees, so poll balances and retry.
      for (const k of [authority.publicKey, user.publicKey]) {
        const start = await conn.getBalance(k)
        let funded = false
        for (let attempt = 0; attempt < 5 && !funded; attempt++) {
          try {
            await conn.requestAirdrop(k, LAMPORTS_PER_SOL)
          } catch {
            // faucet not ready yet
          }
          for (let t = 0; t < 10 && !funded; t++) {
            await new Promise(r => setTimeout(r, 1000))
            funded = (await conn.getBalance(k)) > start
          }
        }
        assert(funded, `airdrop on the warped validator to ${k.toBase58()}`)
      }
      const before = await conn.getBalance(user.publicKey)
      await refundCall(user, escrow, wProgram)
      eq(
        (await conn.getBalance(user.publicKey)) - before,
        escrowLamports,
        'bond and rent returned',
      )
      eq(await conn.getAccountInfo(escrow), null, 'escrow closed')
      const r = await accounts(wProgram).claimReceipt.fetch(receipt)
      eq(
        (r.user as PublicKey).toBase58(),
        user.publicKey.toBase58(),
        'claim kept',
      )
    } finally {
      child.kill('SIGKILL')
    }
  })

  // --- cashback: close_drop, claim_cashback, withdraw_cashback (Task 21.2) ---
  const CASHBACK_WINDOW = 2_592_000
  const CB_BASE = 1_000_003n // odd base so the pool does not divide evenly
  const RENT_MIN_0 = 890_880n // rent-exempt minimum of a 0-byte system account (vault reserve)
  const botFields = {
    verdict: VERDICT.SUSPECTED_BOT,
    priceClass: CLASS.SURGE,
    required: CB_BASE * 10n,
  }
  const humanFields = { required: CB_BASE }

  const closeCall = (who: Keypair, drop: PublicKey) =>
    program.methods
      .closeDrop()
      .accounts({
        creator: who.publicKey,
        drop,
        cashbackVault: vaultPda(drop),
      } as never)
      .signers([who])
      .rpc()
  const cashbackCall = (user: Keypair, drop: PublicKey, p: Program = program) =>
    p.methods
      .claimCashback()
      .accounts({
        user: user.publicKey,
        drop,
        cashbackVault: vaultPda(drop),
        claimReceipt: claimPda(drop, user.publicKey),
        systemProgram: SystemProgram.programId,
      } as never)
      .signers([user])
      .rpc()
  const withdrawCall = (who: Keypair, drop: PublicKey, p: Program = program) =>
    p.methods
      .withdrawCashback()
      .accounts({
        creator: who.publicKey,
        drop,
        cashbackVault: vaultPda(drop),
        systemProgram: SystemProgram.programId,
      } as never)
      .signers([who])
      .rpc()

  await test('close_drop / claim_cashback / withdraw_cashback: close, share, double claim and ineligible receipts', async () => {
    const { drop } = await createDrop({ type: 1, price: CB_BASE, supply: 10 })
    const bot = await newFunded(1)
    const h1 = await newFunded(1)
    const h2 = await newFunded(1)
    await claimCall({ user: bot, drop, fields: botFields })
    await claimCall({ user: h1, drop, fields: humanFields })
    await claimCall({ user: h2, drop, fields: humanFields })
    const vaultTotal = CB_BASE * 9n
    const pool = vaultTotal - RENT_MIN_0 // snapshot keeps the rent reserve out of the shares
    await expectFail(cashbackCall(h1, drop), 'NotClosed', 'claim before close')
    await expectFail(
      withdrawCall(creator, drop),
      'NotClosed',
      'withdraw before close',
    )
    await expectFail(closeCall(h1, drop), 'NotCreator', 'close by non-creator')
    await closeCall(creator, drop)
    const d = await accounts().dropAccount.fetch(drop)
    assert(Number(d.closedAt) > 0, 'closed_at set')
    eq(String(d.cashbackSnapshotLamports), String(pool), 'snapshot')
    eq(d.snapshotHumans, 2, 'snapshot humans')
    await expectFail(closeCall(creator, drop), 'DropClosed', 'double close')
    await expectFail(
      claimCall({ user: await newFunded(1), drop, fields: humanFields }),
      'DropClosed',
      'claim_verified after close',
    )

    const share = pool / 2n
    const before = await connection.getBalance(h1.publicKey)
    await cashbackCall(h1, drop)
    eq(
      BigInt((await connection.getBalance(h1.publicKey)) - before),
      share,
      'h1 receives the floor share',
    )
    const r = await accounts().claimReceipt.fetch(claimPda(drop, h1.publicKey))
    eq(r.cashbackClaimed, true, 'receipt flagged')
    await expectFail(cashbackCall(h1, drop), 'AlreadyClaimed', 'double claim')
    await expectFail(
      cashbackCall(bot, drop),
      'NotEligibleForCashback',
      'surge receipt',
    )
    await expectFail(
      cashbackCall(await newFunded(1), drop),
      /AccountNotInitialized|not initialized/i,
      'no receipt',
    )
    await expectFail(
      withdrawCall(creator, drop),
      'WithdrawTooEarly',
      'withdraw inside the window',
    )
    await expectFail(
      withdrawCall(h1, drop),
      'NotCreator',
      'withdraw by non-creator',
    )
  })

  await test('cashback: sell-out closes the drop; after the window late claims fail and the creator withdraws the rest (warped validator)', async () => {
    const { drop } = await createDrop({ type: 1, price: CB_BASE, supply: 6 })
    const humans: Keypair[] = []
    for (let i = 0; i < 2; i++)
      await claimCall({ user: await newFunded(1), drop, fields: botFields })
    for (let i = 0; i < 4; i++) {
      const u = await newFunded(1)
      humans.push(u)
      await claimCall({ user: u, drop, fields: humanFields })
    }
    const d0 = await accounts().dropAccount.fetch(drop)
    const vaultTotal = CB_BASE * 18n
    const pool = vaultTotal - RENT_MIN_0
    const closedAt = Number(d0.closedAt)
    assert(closedAt > 0, 'sell-out closed the drop')
    eq(String(d0.cashbackSnapshotLamports), String(pool), 'snapshot')
    eq(d0.snapshotHumans, 4, 'snapshot humans')
    const share = pool / 4n

    // Two of four humans claim inside the window.
    const claimed = [humans[0], humans[1]]
    let paidOut = 0n
    for (const u of claimed) {
      const b = await connection.getBalance(u.publicKey)
      await cashbackCall(u, drop)
      paidOut += BigInt((await connection.getBalance(u.publicKey)) - b)
    }
    eq(paidOut, share * 2n, 'two shares paid')
    await expectFail(
      withdrawCall(creator, drop),
      'WithdrawTooEarly',
      'inside window',
    )

    const late = humans[2]
    const dumped = await Promise.all([
      dumpAccount(drop, 'drop'),
      dumpAccount(vaultPda(drop), 'vault'),
      dumpAccount(claimPda(drop, late.publicKey), 'late receipt'),
      dumpAccount(creator.publicKey, 'creator'),
      dumpAccount(late.publicKey, 'late claimant'),
    ])
    const vaultBefore = dumped[1].lamports
    const target = closedAt + CASHBACK_WINDOW
    const { child, conn } = await startWarpedValidator(
      dumped,
      target - now() + 3600,
    )
    try {
      let clock = await readClock(conn)
      for (let t = 0; t < 10 && clock <= target; t++) {
        await new Promise(r => setTimeout(r, 1000))
        clock = await readClock(conn)
      }
      assert(
        clock > target,
        `warped clock ${clock} is past the window end ${target}`,
      )
      const wProvider = new anchor.AnchorProvider(conn, provider.wallet, {
        commitment: 'confirmed',
      })
      const wProgram = new Program(idl, wProvider)
      const start = await conn.getBalance(authority.publicKey)
      let funded = false
      for (let a = 0; a < 5 && !funded; a++) {
        try {
          await conn.requestAirdrop(authority.publicKey, LAMPORTS_PER_SOL)
        } catch {
          // faucet not ready yet
        }
        for (let t = 0; t < 10 && !funded; t++) {
          await new Promise(r => setTimeout(r, 1000))
          funded = (await conn.getBalance(authority.publicKey)) > start
        }
      }
      assert(funded, 'airdrop on the warped validator')

      await expectFail(
        cashbackCall(late, drop, wProgram),
        'CashbackWindowClosed',
        'claim after the window',
      )
      const cBefore = await conn.getBalance(creator.publicKey)
      await withdrawCall(creator, drop, wProgram)
      const withdrawn = BigInt(
        (await conn.getBalance(creator.publicKey)) - cBefore,
      )
      // Two unclaimed shares, the rounding remainder and the rent reserve.
      eq(
        withdrawn,
        vaultTotal - share * 2n,
        'creator withdraws the unclaimed part and the reserve',
      )
      eq(await conn.getBalance(vaultPda(drop)), 0, 'vault drained')
      eq(
        paidOut + withdrawn,
        vaultTotal,
        'conservation: claimants + creator = vault balance at close',
      )
      eq(
        BigInt(vaultBefore),
        vaultTotal - share * 2n,
        'vault held exactly the unclaimed part plus the reserve',
      )
      const d1 = await accounts(wProgram).dropAccount.fetch(drop)
      eq(
        String(d1.cashbackPaidLamports),
        String(vaultTotal),
        'paid counter equals the vault balance at close',
      )
      eq(d1.creatorWithdrawn, true, 'creator_withdrawn')
      await expectFail(
        withdrawCall(creator, drop, wProgram),
        'AlreadyClaimed',
        'second withdraw',
      )
    } finally {
      child.kill('SIGKILL')
    }
  })

  await test('cashback: small pool: every human claims, then the creator withdraws the reserve', async () => {
    // Smallest event-pass pool (one surge at the 1M minimum base) shared by 8 humans: the
    // remainder after the early claims drops below the rent minimum, which a dust sweep broke.
    const base = 1_000_000n
    const { drop } = await createDrop({ type: 1, price: base, supply: 20 })
    await claimCall({
      user: await newFunded(1),
      drop,
      fields: { verdict: VERDICT.SUSPECTED_BOT, priceClass: CLASS.SURGE, required: base * 10n },
    })
    const humans: Keypair[] = []
    for (let i = 0; i < 8; i++) {
      const u = await newFunded(1)
      humans.push(u)
      await claimCall({ user: u, drop, fields: { required: base } })
    }
    const vaultTotal = base * 9n
    eq(await connection.getBalance(vaultPda(drop)), Number(vaultTotal), 'vault funded')
    await closeCall(creator, drop) // 3 slots left: closed by the creator, not sold out
    const d = await accounts().dropAccount.fetch(drop)
    const pool = vaultTotal - RENT_MIN_0
    eq(String(d.cashbackSnapshotLamports), String(pool), 'snapshot excludes the reserve')
    const share = pool / 8n
    let total = 0n
    for (const u of humans) {
      const b = await connection.getBalance(u.publicKey)
      await cashbackCall(u, drop)
      total += BigInt((await connection.getBalance(u.publicKey)) - b)
    }
    eq(total, share * 8n, 'all humans receive the equal floor share')
    eq(
      BigInt(await connection.getBalance(vaultPda(drop))),
      vaultTotal - share * 8n,
      'vault keeps the rounding remainder and the reserve',
    )
    // The creator's withdraw is time-gated; the warped-validator test above covers it end to end.
    await expectFail(withdrawCall(creator, drop), 'WithdrawTooEarly', 'withdraw inside the window')
  })
  await test('cashback: a drop with no surge claims closes with a zero snapshot and the human claims 0', async () => {
    const { drop } = await createDrop({ type: 1, price: CB_BASE, supply: 6 })
    const h = await newFunded(1)
    await claimCall({ user: h, drop, fields: humanFields })
    eq(await connection.getBalance(vaultPda(drop)), 0, 'vault never funded')
    await closeCall(creator, drop)
    const d = await accounts().dropAccount.fetch(drop)
    eq(String(d.cashbackSnapshotLamports), '0', 'snapshot is 0')
    await cashbackCall(h, drop)
    const r = await accounts().claimReceipt.fetch(claimPda(drop, h.publicKey))
    eq(r.cashbackClaimed, true, 'zero-share claim succeeds')
  })
  const failed = results.filter(r => !r.ok)
  console.log(`\n${results.length - failed.length}/${results.length} passed`)
  if (failed.length) {
    for (const f of failed) console.log(` - ${f.name}: ${f.err}`)
    process.exit(1)
  }
}

main().then(
  () => process.exit(process.exitCode ?? 0),
  e => {
    console.error(e)
    process.exit(1)
  },
)
