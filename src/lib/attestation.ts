import 'server-only'
import bs58 from 'bs58'
import nacl from 'tweetnacl'
import { PublicKey, TransactionInstruction } from '@solana/web3.js'
import { log } from './log'
import { POLICY } from './policy'
import { StoreUnavailableError } from './db'

// Layout constants. Must match programs/vouch/src/constants.rs.
export const ATTESTATION_LEN = 148
export const ED25519_IX_LEN = 260
export const ATTESTATION_MAGIC = new Uint8Array([
  0x56, 0x4f, 0x55, 0x43, 0x48, 0x76, 0x31, 0x00,
]) // "VOUCHv1\0"
export const ATTESTATION_FUTURE_SKEW_SECONDS = 5
export const ED25519_PROGRAM_ID = new PublicKey(
  'Ed25519SigVerify111111111111111111111111111',
)

export const CLUSTER = { DEVNET: 1, MAINNET: 2, LOCALNET: 3 } as const
export const VERDICT_CODE = { BOT: 0, EXPLORER: 1, HUMAN: 2 } as const
export const PRICE_CLASS_CODE = {
  FACE: 0,
  SURGE: 1,
  BOND: 2,
  FACE_PLUS_BOND: 3,
  FACE_REFERRED: 4,
} as const

const OFF = {
  magic: 0,
  programId: 8,
  cluster: 40,
  drop: 41,
  wallet: 73,
  score: 105,
  verdict: 106,
  priceClass: 107,
  requiredLamports: 108,
  issuedAt: 116,
  expiry: 124,
  nonce: 132,
} as const

export interface AttestationFields {
  programId: Uint8Array // 32 bytes
  cluster: number // 1..3
  drop: Uint8Array // 32 bytes
  wallet: Uint8Array // 32 bytes
  score: number // 0..100
  verdict: number // 0..2
  priceClass: number // 0..4
  requiredLamports: bigint // u64
  issuedAt: bigint // i64 Unix seconds
  expiry: bigint // i64 Unix seconds, <= issuedAt + 120
  nonce: Uint8Array // 16 bytes
}

export class AttestationError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'AttestationError'
  }
}

export class AttesterKeyError extends Error {
  readonly kind = 'attester_key'
  constructor() {
    super('attester key unavailable')
    this.name = 'AttesterKeyError'
  }
}

export class NonceReuseError extends Error {
  readonly kind = 'nonce_reuse'
  constructor() {
    super('attestation nonce already used')
    this.name = 'NonceReuseError'
  }
}

const U64_MAX = (1n << 64n) - 1n
const I64_MIN = -(1n << 63n)
const I64_MAX = (1n << 63n) - 1n

function checkBytes(name: string, v: Uint8Array, len: number): void {
  if (!(v instanceof Uint8Array) || v.length !== len) {
    throw new AttestationError(`${name} must be ${len} bytes`)
  }
}

function checkInt(name: string, v: number, min: number, max: number): void {
  if (!Number.isInteger(v) || v < min || v > max) {
    throw new AttestationError(`${name} out of range`)
  }
}

function validate(f: AttestationFields): void {
  checkBytes('programId', f.programId, 32)
  checkBytes('drop', f.drop, 32)
  checkBytes('wallet', f.wallet, 32)
  checkBytes('nonce', f.nonce, 16)
  checkInt('cluster', f.cluster, 1, 3)
  checkInt('score', f.score, 0, 100)
  checkInt('verdict', f.verdict, 0, 2)
  checkInt('priceClass', f.priceClass, 0, 4)
  if (f.requiredLamports < 0n || f.requiredLamports > U64_MAX) {
    throw new AttestationError('requiredLamports out of range')
  }
  if (
    f.issuedAt < I64_MIN ||
    f.issuedAt > I64_MAX ||
    f.expiry < I64_MIN ||
    f.expiry > I64_MAX
  ) {
    throw new AttestationError('timestamp out of range')
  }
  if (
    f.expiry <= f.issuedAt ||
    f.expiry - f.issuedAt > BigInt(POLICY.ATTESTATION_TTL_SECONDS)
  ) {
    throw new AttestationError('expiry must be within the attestation TTL')
  }
}

/** Encode to the canonical 148-byte little-endian message. */
export function encodeAttestation(f: AttestationFields): Uint8Array {
  validate(f)
  const out = new Uint8Array(ATTESTATION_LEN)
  const view = new DataView(out.buffer)
  out.set(ATTESTATION_MAGIC, OFF.magic)
  out.set(f.programId, OFF.programId)
  out[OFF.cluster] = f.cluster
  out.set(f.drop, OFF.drop)
  out.set(f.wallet, OFF.wallet)
  out[OFF.score] = f.score
  out[OFF.verdict] = f.verdict
  out[OFF.priceClass] = f.priceClass
  view.setBigUint64(OFF.requiredLamports, f.requiredLamports, true)
  view.setBigInt64(OFF.issuedAt, f.issuedAt, true)
  view.setBigInt64(OFF.expiry, f.expiry, true)
  out.set(f.nonce, OFF.nonce)
  return out
}

/** Decode a message of exactly 148 bytes. Anything else throws. */
export function decodeAttestation(bytes: Uint8Array): AttestationFields {
  if (!(bytes instanceof Uint8Array) || bytes.length !== ATTESTATION_LEN) {
    throw new AttestationError(
      `attestation must be exactly ${ATTESTATION_LEN} bytes`,
    )
  }
  for (let i = 0; i < ATTESTATION_MAGIC.length; i++) {
    if (bytes[i] !== ATTESTATION_MAGIC[i])
      throw new AttestationError('bad magic')
  }
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  return {
    programId: bytes.slice(OFF.programId, OFF.programId + 32),
    cluster: bytes[OFF.cluster],
    drop: bytes.slice(OFF.drop, OFF.drop + 32),
    wallet: bytes.slice(OFF.wallet, OFF.wallet + 32),
    score: bytes[OFF.score],
    verdict: bytes[OFF.verdict],
    priceClass: bytes[OFF.priceClass],
    requiredLamports: view.getBigUint64(OFF.requiredLamports, true),
    issuedAt: view.getBigInt64(OFF.issuedAt, true),
    expiry: view.getBigInt64(OFF.expiry, true),
    nonce: bytes.slice(OFF.nonce, OFF.nonce + 16),
  }
}

/** Load the Attester secret. Server only. A failure raises an alert and throws without key material. */
function loadAttesterSecret(): Uint8Array {
  try {
    const raw = process.env.ATTESTER_SECRET_KEY
    if (!raw) throw new Error('missing')
    const secret = bs58.decode(raw)
    if (secret.length !== 64) throw new Error('length')
    const derived = nacl.sign.keyPair.fromSeed(secret.slice(0, 32))
    for (let i = 0; i < 32; i++) {
      if (derived.publicKey[i] !== secret[32 + i]) throw new Error('mismatch')
    }
    return secret
  } catch {
    log.alert('attester_key_load_failed', { event: 'attester_key_load_failed' })
    throw new AttesterKeyError()
  }
}

export interface SignedAttestation {
  message: Uint8Array
  signature: Uint8Array
  publicKey: Uint8Array
}

/** Sign the encoded attestation. The only place ATTESTER_SECRET_KEY is read. */
export function signAttestation(fields: AttestationFields): SignedAttestation {
  const message = encodeAttestation(fields)
  const secret = loadAttesterSecret()
  try {
    const signature = nacl.sign.detached(message, secret)
    return { message, signature, publicKey: secret.slice(32, 64) }
  } finally {
    secret.fill(0)
  }
}

/** Build the canonical 260-byte ed25519 precompile instruction by hand. */
export function buildEd25519Instruction(
  publicKey: Uint8Array,
  signature: Uint8Array,
  message: Uint8Array,
): TransactionInstruction {
  checkBytes('publicKey', publicKey, 32)
  checkBytes('signature', signature, 64)
  checkBytes('message', message, ATTESTATION_LEN)
  const data = new Uint8Array(ED25519_IX_LEN)
  const view = new DataView(data.buffer)
  data[0] = 1 // num_signatures
  data[1] = 0 // padding
  view.setUint16(2, 16, true) // signature_offset
  view.setUint16(4, 0xffff, true) // signature_instruction_index
  view.setUint16(6, 80, true) // public_key_offset
  view.setUint16(8, 0xffff, true) // public_key_instruction_index
  view.setUint16(10, 112, true) // message_data_offset
  view.setUint16(12, ATTESTATION_LEN, true) // message_data_size
  view.setUint16(14, 0xffff, true) // message_instruction_index
  data.set(signature, 16)
  data.set(publicKey, 80)
  data.set(message, 112)
  return new TransactionInstruction({
    programId: ED25519_PROGRAM_ID,
    keys: [],
    data: Buffer.from(data),
  })
}

export interface AttestationRecord {
  nonce: string // 32 hex chars
  proofId: string
  walletAddress: string
  dropAddress: string
  priceClass: keyof typeof PRICE_CLASS_CODE
  requiredLamports: bigint
  score: number
  verdict: 'VERIFIED_HUMAN' | 'NEW_EXPLORER' | 'SUSPECTED_BOT'
  issuedAt: Date
  expiresAt: Date
}

/** Persists the nonce. `insert` must reject with `{ code: 'P2002' }` on a duplicate nonce. */
export interface NonceStore {
  insert(record: AttestationRecord): Promise<void>
}

export const prismaNonceStore: NonceStore = {
  async insert(record) {
    const { prisma } = await import('./prisma')
    await prisma.attestation.create({ data: record })
  },
}

export interface IssueArgs {
  programId: PublicKey
  cluster: number
  drop: PublicKey
  wallet: PublicKey
  score: number
  verdict: AttestationRecord['verdict']
  priceClass: keyof typeof PRICE_CLASS_CODE
  requiredLamports: bigint
  proofId: string
  /** Defaults to the server clock. */
  now?: Date
  /** Defaults to 16 random bytes. */
  nonce?: Uint8Array
}

const VERDICT_TO_CODE: Record<AttestationRecord['verdict'], number> = {
  SUSPECTED_BOT: VERDICT_CODE.BOT,
  NEW_EXPLORER: VERDICT_CODE.EXPLORER,
  VERIFIED_HUMAN: VERDICT_CODE.HUMAN,
}

function toHex(bytes: Uint8Array): string {
  return Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('')
}

/**
 * Issue a signed attestation. issued_at is the server clock and expiry = issued_at + TTL.
 * The nonce is recorded first; a duplicate nonce is refused (R7.8).
 */
export async function issueAttestation(
  args: IssueArgs,
  store: NonceStore = prismaNonceStore,
): Promise<
  SignedAttestation & { fields: AttestationFields; nonceHex: string }
> {
  const nowSeconds = Math.floor((args.now ?? new Date()).getTime() / 1000)
  const issuedAt = BigInt(nowSeconds)
  const expiry = issuedAt + BigInt(POLICY.ATTESTATION_TTL_SECONDS)
  const nonce = args.nonce ?? nacl.randomBytes(16)
  const fields: AttestationFields = {
    programId: args.programId.toBytes(),
    cluster: args.cluster,
    drop: args.drop.toBytes(),
    wallet: args.wallet.toBytes(),
    score: args.score,
    verdict: VERDICT_TO_CODE[args.verdict],
    priceClass: PRICE_CLASS_CODE[args.priceClass],
    requiredLamports: args.requiredLamports,
    issuedAt,
    expiry,
    nonce,
  }
  encodeAttestation(fields) // validate before touching the store or the key
  const nonceHex = toHex(nonce)
  try {
    await store.insert({
      nonce: nonceHex,
      proofId: args.proofId,
      walletAddress: args.wallet.toBase58(),
      dropAddress: args.drop.toBase58(),
      priceClass: args.priceClass,
      requiredLamports: args.requiredLamports,
      score: args.score,
      verdict: args.verdict,
      issuedAt: new Date(nowSeconds * 1000),
      expiresAt: new Date(Number(expiry) * 1000),
    })
  } catch (cause) {
    if (
      cause &&
      typeof cause === 'object' &&
      (cause as { code?: unknown }).code === 'P2002'
    ) {
      throw new NonceReuseError()
    }
    throw new StoreUnavailableError('attestation.insert', { cause })
  }
  return { ...signAttestation(fields), fields, nonceHex }
}
