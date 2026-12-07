// Feature: vouch, Property 58: Every ActionGetResponse description ends with the Attribution_Text
// **Validates: Requirements 13.3**
import fc from 'fast-check'
import { describe, expect, test, vi } from 'vitest'

let currentRow: Record<string, unknown> | null = null

vi.mock('server-only', () => ({}))
vi.mock('next/server', () => ({ connection: async () => undefined }))
vi.mock('@/lib/env', () => ({}))
vi.mock('@/lib/prisma', () => ({
  prisma: { drop: { findUnique: async () => currentRow } },
}))

import { GET } from '@/app/api/actions/drop/[slug]/route'

const ATTRIBUTION = 'Onchain & market data powered by CoinGecko API'
const slug = fc.stringMatching(/^[a-z0-9-]{1,32}$/)
const text = fc.string({ minLength: 0, maxLength: 200 })

describe('Property 58: GET description ends with the Attribution_Text', () => {
  test('for any drop, free or priced, the description ends with the attribution', async () => {
    await fc.assert(
      fc.asyncProperty(
        slug,
        text,
        text,
        fc.constantFrom('PERK', 'BOND', 'ALLOWLIST'),
        fc.constantFrom('LIVE', 'CLOSED', 'SOLD_OUT'),
        fc.bigInt({ min: 0n, max: 1_000_000_000_000n }),
        async (s, title, description, type, status, basePriceLamports) => {
          currentRow = { title, description, type, status, basePriceLamports, deletedAt: null }
          const req = { nextUrl: new URL('https://vouch.test/api/actions/drop/x'), headers: new Headers() } as never
          const res = await GET(req, { params: Promise.resolve({ slug: s }) })
          expect(res.status).toBe(200)
          const body = (await res.json()) as { description: string }
          expect(body.description.endsWith(ATTRIBUTION)).toBe(true)
        },
      ),
      { numRuns: 100 },
    )
  })
})
