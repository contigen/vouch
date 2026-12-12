# Vouch

Vouch tells real people from bots before they claim a drop online, without CAPTCHAs. It reads a wallet's public Solana history through the CoinGecko API, calculates a Vouch Score, and sets the claim price to match: verified humans claim at face value, suspected bots pay a 10x surge (with the 9x surplus routed on-chain into a cashback pool for verified humans) or lock a refundable bond, and new wallets can post a refundable 0.02 SOL bond or use a friend's referral code. A creator publishes a Drop (a waitlist spot or an event pass) once and gets a web page, a Solana Blink, and live MCP discovery inside AI assistants.

This project is entered in the **Consumer Apps track only**. It runs on Solana **Devnet**: all writes use Devnet test funds. Wallet history is read from Mainnet through CoinGecko.

Data is provided by CoinGecko. Onchain & market data powered by [CoinGecko API](https://www.coingecko.com/en/api). See the [CoinGecko API terms](https://www.coingecko.com/en/api_terms). Vouch is not partnered with, endorsed by, or operated by CoinGecko.

## Live links

- **Web app:** https://use-vouch.vercel.app
- **AI assistant setup (`/ai`):** https://use-vouch.vercel.app/ai
- **MCP App & Events endpoint:** `https://use-vouch.vercel.app/api/mcp`
- **Live Solana Blink (via Spool):** https://spool-action.vercel.app/?action=solana-action:https://use-vouch.vercel.app/api/actions/drop/demo-drop
- **Demo video:** _Link added once uploaded_ ([demo script](./docs/demo-script.md))
- **Environment template:** [`.env.example`](./.env.example)

## Screenshots

![Drop page with a claim](docs/screenshots/drop.png)
![Proof drawer](docs/screenshots/proof-drawer.png)
![Blink on Spool](docs/screenshots/blink.png)
![Bot Simulator](docs/screenshots/bot-simulator.png)
![Vouch MCP App inside Claude](docs/screenshots/mcp_app-views.png)

## Stack

- Bun 1.2 (package manager and script runner)
- Next.js 16.5 (App Router, `cacheComponents` and `partialPrefetching` enabled), React 19, Tailwind CSS 4
- Auth.js (`next-auth` v5 beta) with Sign-In With Solana
- Prisma 7 on PostgreSQL (Prisma Postgres free tier works)
- Anchor 0.31.1 program in `programs/vouch`, `@solana/web3.js` 1.x, wallet adapter, Solana Actions v2
- MCP Apps & SEP-3415 MCP Events (`@modelcontextprotocol/sdk`, `@modelcontextprotocol/ext-apps`)
- Alchemy Devnet RPC, reached by the browser through the same-origin `/api/rpc` proxy

Next.js 16 differs from older versions. Read the guides in `node_modules/next/dist/docs/` before changing code that uses a Next.js API.

## Setup from a clean checkout

Requirements: Bun, a PostgreSQL database, a CoinGecko Pro API key, an Alchemy API key (Solana Devnet), and a Devnet wallet such as Phantom or Solflare.

1. Install dependencies. `postinstall` runs `prisma generate`.

   ```bash
   bun install
   ```

2. Create the environment file and fill it in. Every variable is described in [`.env.example`](./.env.example). Never commit real values.

   ```bash
   cp .env.example .env.local
   ```

   Generate the secrets locally:

   ```bash
   openssl rand -base64 32   # AUTH_SECRET, GATED_SECRET_KEY (base64 32-byte AES key), HEALTH_TOKEN, CRON_SECRET
   ```

   `ATTESTER_SECRET_KEY` is a base58 ed25519 secret key. Its public key must be the attester registered in the program config.

3. Provision the database and run migrations. Create a Postgres database (for example a free Prisma Postgres instance), put its URL in `DATABASE_URL`, then apply the schema/migrations:

   ```bash
   bunx prisma migrate deploy
   ```

   If you change `prisma/schema.prisma`, create a migration with `bunx prisma migrate dev --name <change>` and commit it (or `bunx prisma db push` on a fresh database).

4. Start the app.

   ```bash
   bun dev
   ```

   Open `http://localhost:3000`, connect a Devnet wallet, and sign the sign-in message. Signing is free and sends no transaction. Phantom needs the sign-in message domain to include the port, which the app handles.

5. Seed a Drop (optional). This creates a Drop on Devnet and the matching database row. It needs `SEED_CREATOR_SECRET_KEY` (a Devnet-only keypair with some Devnet SOL; never reuse the attester or authority key).

   ```bash
   bun --conditions react-server scripts/seed-drop.ts --slug demo-drop
   ```

   Options: `--type waitlist|event-pass`, `--price-lamports`, `--max-supply`, `--title`, `--description`, `--secret`. The script is safe to run again. The `--conditions react-server` flag lets the server-only RPC module load outside Next.

6. Check the code.

   ```bash
   bun run test        # vitest (unit, component, and MCP tests)
   bun run check       # eslint, tsc, vitest
   bun run test:smoke  # live smoke tests; needs real keys
   ```

   Program tests run on a local validator with `anchor test` (Anchor 0.31.1). `anchor test -- --features demo` also runs the demo-only cases.

### RPC

`ALCHEMY_API_KEY` is server-only. When set, the server uses Alchemy Devnet and the browser sends RPC calls to `/api/rpc`, so the key never reaches the client. Without it, the server falls back to `NEXT_PUBLIC_SOLANA_RPC_URL`. The public Devnet RPC rate-limits heavily (429 responses with retry delays of about 12 seconds), so use Alchemy.

## Deploy the app (Vercel)

1. Import the repository in Vercel and set the variables from `.env.example` in the project settings.
2. `AUTH_URL` is not needed. Allowed sign-in hosts come from the `VERCEL_PROJECT_PRODUCTION_URL`, `VERCEL_URL`, and `VERCEL_BRANCH_URL` variables that Vercel sets. Add custom domains to `AUTH_ALLOWED_DOMAINS`.
3. Apply migrations before first use with `bunx prisma migrate deploy` (or `bunx prisma db push`) against the production `DATABASE_URL`.
4. [`vercel.json`](./vercel.json) registers a Vercel Cron job that calls `/api/cron/purge` daily at 03:00 UTC. It deletes expired verification data. Set `CRON_SECRET`; Vercel sends it as `Authorization: Bearer <CRON_SECRET>` and the route rejects other callers.
5. `/api/health` requires `Authorization: Bearer <HEALTH_TOKEN>`.

## Deploy the program (Devnet)

Program id: `3Z7w3XnmeGTipBcKshidG1uwmJVJDSqB5smnoY3NeZHS`.

Devnet now requires SBPFv3 programs (SIMD-0500), and the output of `anchor build` from 0.31.1 is rejected. Anchor 0.31.1 is used for local tests only. Devnet builds use Agave 4.3.0 in `programs/vouch`:

```bash
cargo-build-sbf --arch v3 --features demo   # Devnet demo build
cargo-build-sbf --arch v3                   # build without the demo path
```

The Mainnet build uses `--features mainnet`. The program refuses to compile with both `demo` and `mainnet`.

## Solana Blinks (via Spool)

Every Drop exposes a Solana Actions v2 endpoint at `/api/actions/drop/<slug>` (mapped from `/drop/<slug>` by `public/actions.json`) with full Actions CORS headers.

Because `dial.to` went offline during development, we also built and deployed an open-source Solana Actions v2 runner, **Spool** (`https://spool-action.vercel.app`), which supports both Devnet and Mainnet in any browser. Share links in Vouch use this format:

```text
https://spool-action.vercel.app/?action=solana-action:https://<host>/api/actions/drop/<slug>
```

Any Solana Actions v2 client that reads `actions.json` can also unfurl `https://<host>/drop/<slug>` directly.

## MCP App and live events (`/api/mcp`)

Vouch exposes a stateless Streamable HTTP MCP server at `/api/mcp` (consumer setup page at `/ai`) that renders interactive UI cards (`ui://vouch/card.html`, `text/html;profile=mcp-app`) right inside AI assistants:

- **`list_live_drops`**: Renders live drop cards with remaining supply, human vs. bot counts, and one-click `Claim drop` and `Open Blink` links.
- **`check_wallet_reputation`**: Scores any Solana address through the live CoinGecko pipeline and renders the Human Authenticity Tier, 0 to 100 score breakdown, and SHA-256 CoinGecko proof.
- **`inspect_vouch_pass`**: Reads an on-chain receipt and renders a verifiable Vouch Pass card with holder and claim time.
- **SEP-3415 MCP Events (`events/list`, `events/subscribe`, `events/unsubscribe`)**: Lets MCP clients subscribe to live `drop.published`, `drop.claimed`, and `bot.surged` webhooks signed with Standard Webhooks v1 HMAC-SHA256 (secrets encrypted at rest with AES-256-GCM).

Assistants only perform read-only lookups and never see private keys. Claims always sign in the user's own wallet on Vouch or Spool.

Quick connect:

- **Claude:** `Plugins → Add → Add custom connector` → Name `Vouch` → URL `https://use-vouch.vercel.app/api/mcp`
- **Antigravity CLI:** `agy mcp add vouch https://use-vouch.vercel.app/api/mcp`
- **ChatGPT & Cursor:** Full step-by-step instructions at https://use-vouch.vercel.app/ai

Rebuild the self-contained MCP App HTML bundle after editing `src/mcp/app/vouch-app.ts`:

```bash
bun scripts/build-mcp-app.ts
```

## How CoinGecko API is used

All calls are server-side, with the key in `COINGECKO_API_KEY`. Wallet history is read from Mainnet with `network=solana`. Calls respect `CG_BUDGET_PER_MINUTE`, and data older than `CG_FRESHNESS_SECONDS` counts as stale. The proof for each check lists the exact calls, query parameters (without the key), timestamps, HTTP status, and SHA-256 hashes of the responses.

| Endpoint                                                      | Purpose                                                     | Effect on the score                                                                                                                                  |
| ------------------------------------------------------------- | ----------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GET /onchain/wallets/{address}/balances`                     | Current token holdings with USD values and pool reserves.   | Pillar 1: counts liquid tokens (value and pool reserve above the thresholds in `src/lib/policy.ts`). More distinct liquid holdings give more points. |
| `GET /onchain/networks/solana/wallets/{address}/transfers`    | Transfers in the last 30 days (about 30 days minus 1 hour). | Pillar 2: timing and amount regularity, and number of distinct counterparties. Machine-like regularity scores low.                                   |
| `GET /onchain/networks/solana/wallets/{address}/trades`       | Swaps in the same window, with pools and anomaly flags.     | Pillar 3: an anomalous trade removes points. Holding a liquid token for at least 7 days and trading across at least 2 pools add points.              |
| `GET /onchain/wallets/{address}/pnl`                          | Realized and unrealized profit per token.                   | Pillar 3: only tokens with non-zero PnL count toward the pool check.                                                                                 |
| `GET /simple/price`                                           | Live SOL price in USD.                                      | No effect on the score. Used to quote ticket prices in USD.                                                                                          |
| `GET /onchain/simple/networks/solana/token_price/{addresses}` | Token prices and pool reserves.                             | No effect on the score. Used for optional pay-with-any-token quotes, shown only when reserves are at least 20 times the ticket price.                |
| `GET /key`                                                    | API credit usage.                                           | No effect. Logs a warning when under 20% of monthly credits remain.                                                                                  |

**The score, tier, verdict, surge decision, and bond decision are calculated by Vouch.** CoinGecko does not return them. The score is the sum of the three pillars, clamped to 0 to 100. A score of 60 or more is Verified Human, 30 to 59 is New Explorer, and below 30 is Suspected Bot. The interface shows plain labels. The Proof Drawer separates CoinGecko-provided inputs from Vouch-computed values. Vouch does not use CoinGecko webhooks.

## How Solana is used

- **Actions and Blinks.** `/api/actions/drop/<slug>` and `/actions.json` implement the Solana Actions v2 spec (GET returns the action, POST returns a transaction to sign). Users can run any Vouch Blink in [Spool](https://spool-action.vercel.app) or any Actions v2 client. The description includes the CoinGecko attribution.
- **Wallet adapter.** `@solana/wallet-adapter-*` connects wallets. Sign-In With Solana (a signed message, no transaction) creates the Auth.js session.
- **Program.** The Anchor program `vouch` has these accounts: `ProgramConfig` (authority, attester, cluster, `demo_mode`), `DropAccount` (counters, supply, cashback snapshot), a cashback vault, `ClaimReceipt` (one per wallet and Drop), and `BondEscrow` (holds a staked bond until its 7-day unlock). Instructions: `initialize_config`, `set_attester`, `set_demo_mode`, `create_drop`, `claim_verified`, `stake_humanity_bond`, `refund_humanity_bond`, `close_drop`, `claim_cashback`, `withdraw_cashback`.
- **Attestation.** The server (the Attester) signs an ed25519 message that binds program id, cluster, Drop, wallet, score, verdict, price class, required lamports, an expiry of at most 120 seconds, and a random nonce. The claim transaction includes the ed25519 verification instruction, and the program reads it through instruction introspection. The program derives the price and bond from the attested verdict and the Drop's base price, so a client cannot alter them. Phantom adds ComputeBudget instructions first, so the program finds the ed25519 instruction relative to the current one.
- **Devnet and Mainnet.** Every write (create Drop, claim, bond, refund) is on Devnet with test funds. Reads of wallet history come from Mainnet through CoinGecko. The app labels which network each figure comes from, and "Devnet test funds" is shown where money moves.

## Trust model

The Attester is a trusted off-chain signer. The program trusts any attestation signed by the key in `ProgramConfig.attester`. It cannot check CoinGecko data itself.

If the Attester key is compromised, an attacker can sign attestations that claim any score for any wallet, so they could claim at face value or skip bonds until the key is rotated. They cannot take funds beyond what a verified claim already allows, change prices, or act as the program authority. Attestations expire after 120 seconds, and each nonce is single-use. The authority calls `set_attester` to rotate the key, and attestations from the old key fail at once. Keep the Attester key and the program authority key separate, and keep both server-side only.

## Demo mode and the early bond refund

Bonds lock for 7 days. To let judges test a refund, the program has a demo fast-unlock path. It works only when **both** hold:

1. The program was compiled with the Cargo feature `demo`. Builds without it do not contain the code path, and `set_demo_mode` returns `DemoNotCompiled`.
2. `ProgramConfig.demo_mode` is `true`. Only the program authority can set it. No request parameter can turn it on.

While it is on, every page shows a banner: "Demo mode is active. Bonds can be refunded early." The path is absent from production builds, and a build with both `demo` and `mainnet` fails to compile.

To trigger the early refund as a judge: claim a Drop with a wallet that gets the bond path (for example a fresh wallet with little history), open Passport, and press "Claim Refund" under "Refundable deposits". The refund returns the full deposit and keeps the claim.

Turning demo mode on needs the authority key, which is not shared. The operator runs this once, against Devnet, with the authority keypair file (default `~/.config/solana/id.json`):

```bash
bun --conditions react-server scripts/set-demo-mode.ts on
bun --conditions react-server scripts/set-demo-mode.ts off   # turn it off again
```

Options: `--keypair <path>` (JSON byte-array keypair file) and `--rpc <url>`. Without `--rpc` the script uses the same server RPC as the app (Alchemy Devnet when `ALCHEMY_API_KEY` is set). It checks that the keypair is the program authority, skips the transaction if the flag already has the requested value, and confirms by polling `getSignatureStatuses`. The Devnet program must be a `--features demo` build.

## Honest limitations

- **False positives.** A new but legitimate user has little history and may be scored as a New Explorer or Suspected Bot. They can still claim, by paying the surge or staking a refundable bond (or using a friend's referral code).
- **30 days of history.** CoinGecko's wallet transfer and trade endpoints cover only about the last 30 days, so older activity does not count.
- **No native SOL transfers.** The transfer data does not include native SOL transfers, so Pillar 2 sees only token transfers.
- **CoinGecko coverage.** The score is only as good as CoinGecko's indexing. Unindexed wallets return empty data and score low. A very active wallet can hit the 9.5-second verification deadline on the transfers call. A fresh wallet takes about 4.4 seconds for 4 calls.
- **Attester trust.** See the trust model above.
- **Devnet only.** There is no Mainnet deployment. Token quotes are informational, and settlement uses Devnet SOL.
- **Transactions expire.** A blockhash lives about 60 to 90 seconds and an attestation lasts 120 seconds. The transaction is built when you press Approve and is simulated on the server first. A slow signature can fail and needs a retry.
- **CoinGecko plan.** The CoinGecko plan used in development reports 500 requests per minute and 500,000 monthly credits. Operation after 31 December 2026 needs a CoinGecko plan that includes the wallet endpoints.

## Judging criteria and where to find them

| Criterion              | Features                                                                                                                                                                                                     |
| ---------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Usefulness             | Creators run bot-resistant waitlists and event passes without CAPTCHAs. Fans see a plain-English result and a refundable bond or referral path instead of a dead end, across web, Blinks, and AI chat.       |
| CoinGecko data at work | Four wallet endpoints feed a three-pillar score. The Proof Drawer shows every call, hash, and computed value. The Bot Simulator scores live wallets, not canned results. Token quotes use live pool reserves. |
| Execution              | Prisma migrations, rate limits, request ids, tests (unit, property, MCP, and program tests), a daily purge job, a health endpoint, and a data-deletion route.                                                |
| Solana integration     | Actions v2 and Blinks (plus our open-source Spool runner), wallet adapter with Sign-In With Solana, and an Anchor program with attested claims, bond escrow, cashback, and referrals.                        |
| Design and demo        | Plain labels instead of jargon, instant navigation with Cache Components and Partial Prefetching, interactive MCP App cards in Claude, demo mode for refunds, and a timed [demo script](./docs/demo-script.md). |

## Project history

The repository's initial commit is dated **5 December 2026** (the Create Next App scaffold). The work below was built from 1 December 2026 onward, in this repository: the Anchor program and its tests; the entropy scorer and CoinGecko client; SIWS auth; the verify, claim, drop, quote, referral, and simulator APIs; the Drop, Create, Passport, AI connect, and privacy pages; the Proof Drawer; the Solana Actions v2 Blink endpoint (paired with our companion open-source runner Spool); and the MCP App & SEP-3415 MCP Events server at `/api/mcp`.

## Privacy

Vouch stores the score and proof for 30 days and deletes them with the daily purge. A visitor can delete their data from the app. See `/privacy` in the app.
