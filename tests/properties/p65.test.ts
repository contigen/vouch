// Feature: vouch, Property 65: Publishing a Drop requires the on-chain account to match the submitted metadata in every checked field
// **Validates: Requirements 14.4**
import { describe, it, expect, vi } from 'vitest'
import fc from 'fast-check'
import { Keypair, PublicKey } from '@solana/web3.js'

// drops.ts imports the Prisma client lazily for reads; publishMatches is pure.
vi.mock('@/lib/prisma', () => ({ prisma: {} }))

import { publishMatches, DROP_TYPE_CODE, type DropMetadata } from '@/lib/drops'
import type { DropState } from '@/lib/program-client'

type Field = keyof DropMetadata
const FIELDS: Field[] = [
  'creatorWallet',
  'slug',
  'type',
  'basePriceLamports',
  'maxSupply',
  'gatedContentHash',
]

const hex = (b: Uint8Array) => Buffer.from(b).toString('hex')

const arbKey = fc
  .uint8Array({ minLength: 32, maxLength: 32 })
  .map((s) => Keypair.fromSeed(s).publicKey)
const arbSlug = fc.stringMatching(/^[a-z0-9-]{1,32}$/)
const arbType = fc.constantFrom<'WAITLIST' | 'EVENT_PASS'>('WAITLIST', 'EVENT_PASS')

const arbMeta = fc.record({
  creator: arbKey,
  slug: arbSlug,
  type: arbType,
  price: fc.bigInt({ min: 0n, max: 10n ** 12n }),
  supply: fc.integer({ min: 1, max: 1_000_000 }),
  hash: fc.uint8Array({ minLength: 32, maxLength: 32 }),
})

type Base = {
  creator: PublicKey
  slug: string
  type: 'WAITLIST' | 'EVENT_PASS'
  price: bigint
  supply: number
  hash: Uint8Array
}

function build(b: Base): { onchain: DropState; metadata: DropMetadata } {
  const onchain = {
    creator: b.creator,
    slug: b.slug,
    dropType: DROP_TYPE_CODE[b.type],
    basePriceLamports: b.price,
    maxSupply: b.supply,
    gatedContentHash: b.hash,
  } as unknown as DropState
  const metadata: DropMetadata = {
    creatorWallet: b.creator.toBase58(),
    slug: b.slug,
    type: b.type,
    basePriceLamports: b.price,
    maxSupply: b.supply,
    gatedContentHash: hex(b.hash),
  }
  return { onchain, metadata }
}

/** Change exactly one field of the metadata so it differs from the on-chain account. */
function corrupt(m: DropMetadata, f: Field): DropMetadata {
  switch (f) {
    case 'creatorWallet':
      return {
        ...m,
        creatorWallet: Keypair.generate().publicKey.toBase58(),
      }
    case 'slug':
      return { ...m, slug: m.slug + 'x' }
    case 'type':
      return { ...m, type: m.type === 'WAITLIST' ? 'EVENT_PASS' : 'WAITLIST' }
    case 'basePriceLamports':
      return { ...m, basePriceLamports: m.basePriceLamports + 1n }
    case 'maxSupply':
      return { ...m, maxSupply: m.maxSupply + 1 }
    case 'gatedContentHash': {
      // flip one nibble
      const h = m.gatedContentHash
      const flipped = h[0] === '0' ? '1' : '0'
      return { ...m, gatedContentHash: flipped + h.slice(1) }
    }
  }
}

describe('Property 65: publication requires every checked field to match', () => {
  it('succeeds when all fields match, including an upper-case hash', () => {
    fc.assert(
      fc.property(arbMeta, fc.boolean(), (b, upper) => {
        const { onchain, metadata } = build(b)
        if (upper)
          metadata.gatedContentHash = metadata.gatedContentHash.toUpperCase()
        expect(publishMatches(onchain, metadata)).toEqual({ ok: true })
      }),
      { numRuns: 100 },
    )
  })

  it('refuses when exactly one field differs and names that field', () => {
    fc.assert(
      fc.property(arbMeta, fc.constantFrom(...FIELDS), (b, field) => {
        const { onchain, metadata } = build(b)
        const res = publishMatches(onchain, corrupt(metadata, field))
        expect(res).toEqual({ ok: false, mismatches: [field] })
      }),
      { numRuns: 100 },
    )
  })
})
