/**
 * Seed a Drop: create it on Devnet and insert the matching `Drop` row with an
 * encrypted Gated_Secret placeholder. Lets the claim slice run before the Create
 * flow exists. The operator runs it (Task 14); it is never run in CI.
 *
 * Usage (Bun loads .env and .env.local automatically):
 *   bun --conditions react-server scripts/seed-drop.ts --slug demo-drop [--type waitlist|event-pass]
 *     [--price-lamports 0] [--max-supply 100] [--title "..."] [--description "..."]
 *     [--secret "https://example.com/..."]
 *
 * Environment:
 *   SEED_CREATOR_SECRET_KEY  Creator keypair, base58 (64 bytes) or a JSON byte array.
 *                            Devnet funds only. Never reuse the Attester or authority key.
 *   DATABASE_URL, GATED_SECRET_KEY, NEXT_PUBLIC_VOUCH_PROGRAM_ID, NEXT_PUBLIC_SOLANA_RPC_URL
 *   ALCHEMY_API_KEY (optional) selects Alchemy Devnet; NEXT_PUBLIC_SOLANA_RPC_URL is the fallback.
 *   The `--conditions react-server` flag lets the server-only RPC module load outside Next.
 *
 * Idempotent: an existing on-chain Drop is reused, and an existing database row with
 * the same slug is left unchanged.
 */
import { randomUUID } from 'node:crypto'
import { parseArgs } from 'node:util'
import bs58 from 'bs58'
import {
  Keypair,
  Transaction,
  sendAndConfirmTransaction,
} from '@solana/web3.js'
import {
  buildCreateDropInstruction,
  fetchDropByAddress,
} from '../src/lib/program-client'
import { dropPda, getBalanceLamports, programId } from '../src/lib/solana'
import { getConnection } from '../src/lib/solana-server'
import { encrypt, gatedContentHash as commitment } from '../src/lib/crypto'
import { isValidSlug } from '../src/lib/slug'

const MIN_EVENT_PASS_LAMPORTS = 1_000_000n
const MIN_CREATOR_BALANCE_LAMPORTS = 20_000_000 // rent for the Drop and vault plus fees

function fail(message: string): never {
  console.error(`seed-drop: ${message}`)
  process.exit(1)
}

function requireEnv(name: string): string {
  const v = process.env[name]
  if (!v) fail(`${name} is not set`) // names the variable, never prints a value
  return v
}

function loadCreator(): Keypair {
  const raw = requireEnv('SEED_CREATOR_SECRET_KEY').trim()
  try {
    const bytes = raw.startsWith('[')
      ? Uint8Array.from(JSON.parse(raw) as number[])
      : bs58.decode(raw)
    return Keypair.fromSecretKey(bytes)
  } catch {
    return fail(
      'SEED_CREATOR_SECRET_KEY is not a valid 64-byte keypair (base58 or JSON array)',
    )
  }
}

async function main() {
  const { values } = parseArgs({
    options: {
      slug: { type: 'string' },
      type: { type: 'string', default: 'waitlist' },
      'price-lamports': { type: 'string' },
      'max-supply': { type: 'string', default: '100' },
      title: { type: 'string' },
      description: { type: 'string' },
      secret: { type: 'string' },
    },
  })

  const slug = values.slug ?? fail('--slug is required')
  if (!isValidSlug(slug))
    fail('slug must be 1 to 32 characters of a-z, 0-9 and "-"')

  if (values.type !== 'waitlist' && values.type !== 'event-pass')
    fail('--type must be waitlist or event-pass')
  const isEventPass = values.type === 'event-pass'

  let price: bigint
  try {
    price = BigInt(values['price-lamports'] ?? (isEventPass ? '10000000' : '0'))
  } catch {
    return fail('--price-lamports must be an integer')
  }
  if (isEventPass ? price < MIN_EVENT_PASS_LAMPORTS : price !== 0n) {
    fail(
      isEventPass
        ? 'an event pass needs --price-lamports of at least 1000000'
        : 'a waitlist drop must have price 0',
    )
  }

  const maxSupply = Number(values['max-supply'])
  if (
    !Number.isInteger(maxSupply) ||
    maxSupply < 1 ||
    maxSupply > 0xffff_ffff
  ) {
    fail('--max-supply must be a positive integer')
  }

  const creator = loadCreator()
  requireEnv('GATED_SECRET_KEY')
  // Passes carry no secret and commit to the empty string, like POST /api/drops.
  const secret = isEventPass
    ? null
    : (values.secret ?? `https://example.com/vouch-seed/${slug}?placeholder=1`)
  const gatedContentHash = commitment(secret)

  const connection = getConnection()
  const [dropAddress] = dropPda(creator.publicKey, slug)
  console.log(`program:  ${programId().toBase58()}`)
  console.log(`creator:  ${creator.publicKey.toBase58()}`)
  console.log(`drop PDA: ${dropAddress.toBase58()}`)

  // 1. On-chain Drop (skipped when it already exists).
  let createTx: string | null = null
  let onchain = await fetchDropByAddress(dropAddress, connection)
  if (onchain) {
    console.log('Drop already exists on Devnet, reusing it.')
  } else {
    const balance = await getBalanceLamports(creator.publicKey, connection)
    if (balance < MIN_CREATOR_BALANCE_LAMPORTS) {
      fail(
        `creator balance is ${balance} lamports; fund it with Devnet SOL (need about ${MIN_CREATOR_BALANCE_LAMPORTS})`,
      )
    }
    const tx = new Transaction().add(
      buildCreateDropInstruction({
        creator: creator.publicKey,
        slug,
        dropType: isEventPass ? 1 : 0,
        basePriceLamports: price,
        maxSupply,
        gatedContentHash,
      }),
    )
    createTx = await sendAndConfirmTransaction(connection, tx, [creator], {
      commitment: 'confirmed',
    })
    console.log(`create_drop confirmed: ${createTx}`)
    onchain = await fetchDropByAddress(dropAddress, connection)
    if (!onchain) fail('Drop account not found after create_drop')
  }

  // The database row must mirror what is actually on chain, including the secret hash.
  const onchainHashHex = Buffer.from(onchain.gatedContentHash).toString('hex')
  if (onchainHashHex !== gatedContentHash.toString('hex')) {
    fail(
      'the existing on-chain Drop was created with a different secret; pass the same --secret or choose a new slug',
    )
  }

  // 2. Database row (imported lazily so argument errors do not need a database).
  const { prisma } = await import('../src/lib/prisma')
  try {
    const existing = await prisma.drop.findUnique({
      where: { slug },
      select: { id: true, creatorWallet: true },
    })
    if (existing) {
      if (existing.creatorWallet !== creator.publicKey.toBase58()) {
        fail('a database Drop with this slug belongs to a different creator')
      }
      console.log(
        `Database row already exists (id ${existing.id}), left unchanged.`,
      )
      return
    }

    const user = await prisma.user.upsert({
      where: { walletAddress: creator.publicKey.toBase58() },
      create: { walletAddress: creator.publicKey.toBase58() },
      update: {},
    })
    const id = randomUUID()
    const enc = secret === null ? null : encrypt(secret, id)
    const now = new Date()
    await prisma.drop.create({
      data: {
        id,
        slug,
        creatorWallet: creator.publicKey.toBase58(),
        creatorId: user.id,
        type: isEventPass ? 'EVENT_PASS' : 'WAITLIST',
        status: 'PUBLISHED',
        title: values.title ?? `Seed drop ${slug}`,
        description:
          values.description ??
          'Seeded Devnet drop for testing the claim flow.',
        basePriceLamports: price,
        maxSupply,
        gatedContentHash: gatedContentHash.toString('hex'),
        onchainAddress: dropAddress.toBase58(),
        createTx,
        ...(enc && {
          secretCiphertext: enc.ciphertext,
          secretIv: enc.iv,
          secretTag: enc.tag,
          secretKeyVersion: enc.keyVersion,
        }),
        publishedAt: now,
      },
    })
    console.log(`Database row created (id ${id}). Page: /drop/${slug}`)
  } finally {
    await prisma.$disconnect()
  }
}

main().catch((err: unknown) => {
  // Print the message only: errors from RPC or the database can embed URLs with keys.
  fail(err instanceof Error ? err.message.split('\n')[0] : 'unexpected error')
})
