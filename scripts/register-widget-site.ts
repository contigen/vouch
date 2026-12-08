/**
 * Register a site for the reputation widget (README: "Register a site").
 * Prints a site key and a one-time secret. Only the SHA-256 hash of the secret is stored,
 * so the secret cannot be shown again. Lose it and you register a new site.
 *
 * Usage (Bun loads .env and .env.local automatically):
 *   bun --conditions react-server scripts/register-widget-site.ts \
 *     --owner <wallet address> --name "My site" --origin https://example.com [--origin http://localhost:3000]
 *   bun --conditions react-server scripts/register-widget-site.ts --delete <site key>
 *
 * --owner   Solana wallet address of the person who owns the site (a User row is created if needed).
 * --name    Display name. Defaults to the first origin.
 * --origin  Origin the widget runs on, as scheme://host[:port]. Repeat for several origins.
 *           No paths and no wildcards. The `--conditions react-server` flag lets the
 *           server-only modules load outside Next.
 * --delete  Remove a site and its widget results. Used to clean up test sites.
 */
import { randomBytes } from 'node:crypto'
import { parseArgs } from 'node:util'
import { PublicKey } from '@solana/web3.js'
import { sha256Hex } from '../src/lib/crypto'
import { normalizeOrigin } from '../src/lib/widget'

function fail(message: string): never {
  console.error(`register-widget-site: ${message}`)
  process.exit(1)
}

/** Site key is public. The secret is random and only its hash is stored. */
function newSiteCredentials(): {
  siteKey: string
  secret: string
  secretHash: string
} {
  const siteKey = `vs_${randomBytes(12).toString('hex')}`
  const secret = `vsk_${randomBytes(32).toString('base64url')}`
  return { siteKey, secret, secretHash: sha256Hex(secret) }
}

async function main(): Promise<void> {
  const { values } = parseArgs({
    options: {
      owner: { type: 'string' },
      name: { type: 'string' },
      origin: { type: 'string', multiple: true },
      delete: { type: 'string' },
    },
    strict: true,
  })

  if (values.delete !== undefined) {
    const { prisma } = await import('../src/lib/prisma')
    try {
      const res = await prisma.reputationSite.deleteMany({
        where: { siteKey: values.delete },
      })
      console.log(
        res.count === 1
          ? `Deleted site ${values.delete}.`
          : `No site with key ${values.delete}.`,
      )
    } finally {
      await prisma.$disconnect()
    }
    return
  }

  if (!values.owner) fail('--owner <wallet address> is required.')
  try {
    new PublicKey(values.owner)
  } catch {
    fail('--owner is not a valid Solana address.')
  }
  const rawOrigins = values.origin ?? []
  if (rawOrigins.length === 0)
    fail('give at least one --origin, for example https://example.com.')
  const origins: string[] = []
  for (const raw of rawOrigins) {
    const o = normalizeOrigin(raw)
    if (!o) fail(`"${raw}" is not an http(s) origin.`)
    if (raw.replace(/\/$/, '') !== o)
      fail(`"${raw}" must be an origin only (${o}), with no path or query.`)
    if (!origins.includes(o)) origins.push(o)
  }
  const name = (values.name ?? origins[0]).slice(0, 80)

  const { siteKey, secret, secretHash } = newSiteCredentials()
  const { prisma } = await import('../src/lib/prisma')
  try {
    const owner = await prisma.user.upsert({
      where: { walletAddress: values.owner },
      create: { walletAddress: values.owner },
      update: {},
    })
    await prisma.reputationSite.create({
      data: {
        siteKey,
        name,
        secretHash,
        allowedOrigins: origins,
        ownerId: owner.id,
      },
    })
  } finally {
    await prisma.$disconnect()
  }

  console.log(`Site key (public, goes in your page): ${siteKey}`)
  console.log(`Allowed origins: ${origins.join(', ')}`)
  console.log(`Site secret (shown once, keep it on your server): ${secret}`)
  console.log(
    'Vouch stores only a hash of the secret. Use it as a Bearer token with POST /api/widget/verify.',
  )
}

main().catch((err: unknown) => {
  fail(err instanceof Error ? err.message : String(err))
})
