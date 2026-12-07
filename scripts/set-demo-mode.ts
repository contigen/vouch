/**
 * Turn the program's demo mode on or off (set_demo_mode). Authority only.
 * The operator runs it; it is never run in CI. It needs a Devnet build compiled with
 * the `demo` feature, otherwise the program returns DemoNotCompiled.
 *
 * Usage (Bun loads .env and .env.local automatically):
 *   bun --conditions react-server scripts/set-demo-mode.ts on|off
 *     [--keypair ~/.config/solana/id.json] [--rpc https://...]
 *
 * Authority key: --keypair path to a JSON byte-array keypair file, default
 *   ~/.config/solana/id.json. It must be the program authority.
 * RPC: --rpc overrides. Otherwise the server connection is used (Alchemy Devnet when
 *   ALCHEMY_API_KEY is set, else NEXT_PUBLIC_SOLANA_RPC_URL, else public Devnet).
 *   The `--conditions react-server` flag lets the server-only RPC module load outside Next.
 *
 * Idempotent: if demo mode already has the requested value, nothing is sent.
 * The transaction is confirmed by polling getSignatureStatuses.
 */
import { readFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { parseArgs } from 'node:util'
import {
  Connection,
  Keypair,
  Transaction,
  TransactionInstruction,
} from '@solana/web3.js'
import { fetchConfig } from '../src/lib/program-client'
import { configPda, COMMITMENT, programId } from '../src/lib/solana'
import { getConnection } from '../src/lib/solana-server'

// Anchor discriminator of set_demo_mode (src/lib/idl/vouch.json), then `on: bool`.
const SET_DEMO_MODE_DISCRIMINATOR = [190, 208, 120, 39, 35, 234, 145, 104]
const POLL_INTERVAL_MS = 1_000
const POLL_TIMEOUT_MS = 60_000

function fail(message: string): never {
  console.error(`set-demo-mode: ${message}`)
  process.exit(1)
}

function expandHome(p: string): string {
  return p === '~' || p.startsWith('~/') ? homedir() + p.slice(1) : p
}

function loadAuthority(path: string): Keypair {
  try {
    const bytes = JSON.parse(readFileSync(expandHome(path), 'utf8')) as number[]
    return Keypair.fromSecretKey(Uint8Array.from(bytes))
  } catch {
    // Never echo file contents.
    return fail(`cannot read a keypair (JSON byte array) from ${path}`)
  }
}

async function confirmByPolling(
  connection: Connection,
  signature: string,
): Promise<void> {
  const deadline = Date.now() + POLL_TIMEOUT_MS
  while (Date.now() < deadline) {
    const { value } = await connection.getSignatureStatuses([signature], {
      searchTransactionHistory: true,
    })
    const status = value[0]
    if (status?.err) fail(`transaction failed: ${JSON.stringify(status.err)}`)
    if (
      status &&
      (status.confirmationStatus === 'confirmed' ||
        status.confirmationStatus === 'finalized')
    ) {
      return
    }
    await new Promise((r) => setTimeout(r, POLL_INTERVAL_MS))
  }
  fail(`not confirmed within ${POLL_TIMEOUT_MS / 1000}s: ${signature}`)
}

async function main() {
  const { values, positionals } = parseArgs({
    options: {
      keypair: { type: 'string', default: '~/.config/solana/id.json' },
      rpc: { type: 'string' },
    },
    allowPositionals: true,
  })

  const arg = positionals[0]
  if (arg !== 'on' && arg !== 'off') fail('first argument must be "on" or "off"')
  const on = arg === 'on'

  const authority = loadAuthority(values.keypair as string)
  const connection = values.rpc
    ? new Connection(values.rpc, { commitment: COMMITMENT })
    : getConnection()
  const [config] = configPda()
  console.log(`program:   ${programId().toBase58()}`)
  console.log(`authority: ${authority.publicKey.toBase58()}`)
  console.log(`config:    ${config.toBase58()}`)

  const state = await fetchConfig(connection)
  if (!state) fail('ProgramConfig not found; is the program initialised on this cluster?')
  if (!state.authority.equals(authority.publicKey)) {
    fail(`this keypair is not the program authority (${state.authority.toBase58()})`)
  }
  if (state.demoMode === on) {
    console.log(`demo_mode is already ${on}; nothing to do.`)
    return
  }

  const ix = new TransactionInstruction({
    programId: programId(),
    keys: [
      { pubkey: authority.publicKey, isSigner: true, isWritable: false },
      { pubkey: config, isSigner: false, isWritable: true },
    ],
    data: Buffer.from([...SET_DEMO_MODE_DISCRIMINATOR, on ? 1 : 0]),
  })
  const { blockhash, lastValidBlockHeight } =
    await connection.getLatestBlockhash(COMMITMENT)
  const tx = new Transaction({
    feePayer: authority.publicKey,
    blockhash,
    lastValidBlockHeight,
  }).add(ix)
  tx.sign(authority)

  const signature = await connection.sendRawTransaction(tx.serialize(), {
    skipPreflight: false,
    maxRetries: 3,
  })
  console.log(`sent: ${signature}`)
  await confirmByPolling(connection, signature)

  const after = await fetchConfig(connection)
  console.log(`confirmed. demo_mode is now ${after?.demoMode}`)
  if (after?.demoMode !== on) fail('demo_mode did not change as requested')
}

main().catch((err: unknown) => {
  // Print the message only: RPC errors can embed URLs with keys.
  fail(err instanceof Error ? err.message.split('\n')[0] : 'unexpected error')
})
