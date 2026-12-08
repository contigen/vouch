# Vouch

Vouch tells real people from bots before they claim something online. It reads a wallet's public Solana history through the CoinGecko API, scores it, and sets the price of a claim to match: real people pay face value, suspicious wallets pay a surge price or lock a refundable bond. A creator publishes a Drop (a waitlist spot or an event pass) as a link or a Solana Blink. Fans claim it with a wallet. A Solana program enforces the result.

This project is entered in the **Consumer track only**. It runs on Solana **Devnet**: all writes use Devnet test funds. Wallet history is read from Mainnet through CoinGecko.

Data is provided by CoinGecko. Onchain & market data powered by [CoinGecko API](https://www.coingecko.com/en/api). See the [CoinGecko API terms](https://www.coingecko.com/en/api_terms). Vouch is not partnered with, endorsed by or operated by CoinGecko.

**Submission status.** Pending: the live app URL (task 27.1), the demo video link (task 27.4) and the screenshots (task 27.3). They are added here when available.

Quick links: [`.env.example`](./.env.example) (the Builder Kit calls this file `env.example`) and [demo script](./docs/demo-script.md).

## Screenshots

Screenshots are stored under `docs/screenshots/`. **Pending:** the four image files are not captured yet (manual task 27.3), so the links below are placeholders until they are added.

![Drop page with a claim](docs/screenshots/drop.png)
![Proof drawer](docs/screenshots/proof-drawer.png)
![Blink on dial.to](docs/screenshots/blink.png)
![Bot Simulator](docs/screenshots/bot-simulator.png)

## Stack

- Bun 1.2 (package manager and script runner)
- Next.js 16.5 (App Router, `cacheComponents` on), React 19, Tailwind CSS 4
- Auth.js (`next-auth` v5 beta) with Sign-In With Solana
- Prisma 7 on PostgreSQL (Prisma Postgres free tier works)
- Anchor 0.31.1 program in `programs/vouch`, `@solana/web3.js` 1.x, wallet adapter, Solana Actions
- Alchemy Devnet RPC, reached by the browser through the same-origin `/api/rpc` proxy

Next.js 16 differs from older versions. Read the guides in `node_modules/next/dist/docs/` before changing code that uses a Next.js API.

## Setup from a clean checkout

Requirements: Bun, a PostgreSQL database, a CoinGecko Pro API key, an Alchemy API key (Solana Devnet), a Devnet wallet such as Phantom.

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

3. Provision the database and run migrations. Create a Postgres database (for example a free Prisma Postgres instance), put its URL in `DATABASE_URL`, then apply the committed migrations:

   ```bash
   bunx prisma migrate deploy
   ```

   If you change `prisma/schema.prisma`, create a migration with `bunx prisma migrate dev --name <change>` and commit it. If your provider does not allow the shadow database that `migrate dev` needs, generate the SQL with `bunx prisma migrate diff --from-empty --to-schema prisma/schema.prisma --script` and apply it with `migrate deploy`.

4. Start the app.

   ```bash
   bun dev
   ```

   Open http://localhost:3000, connect a Devnet wallet and sign the sign-in message. Signing is free and sends no transaction. Phantom needs the sign-in message domain to include the port, which the app handles.

5. Seed a Drop (optional). This creates a Drop on Devnet and the matching database row. It needs `SEED_CREATOR_SECRET_KEY` (a Devnet-only keypair with some Devnet SOL; never reuse the attester or authority key).

   ```bash
   bun --conditions react-server scripts/seed-drop.ts --slug demo-drop
   ```

   Options: `--type waitlist|event-pass`, `--price-lamports`, `--max-supply`, `--title`, `--description`, `--secret`. The script is safe to run again. The `--conditions react-server` flag lets the server-only RPC module load outside Next.

6. Check the code.

   ```bash
   bun run test        # vitest
   bun run check       # eslint, tsc, vitest
   bun run test:smoke  # live smoke tests; needs real keys
   ```

   Program tests run on a local validator with `anchor test` (Anchor 0.31.1). `anchor test -- --features demo` also runs the demo-only cases.

### RPC

`ALCHEMY_API_KEY` is server-only. When set, the server uses Alchemy Devnet and the browser sends RPC calls to `/api/rpc`, so the key never reaches the client. Without it, the server falls back to `NEXT_PUBLIC_SOLANA_RPC_URL`. The public Devnet RPC rate-limits heavily (429 responses with retry delays of about 12 seconds), so use Alchemy.

## Deploy the app (Vercel)

1. Import the repository in Vercel and set the variables from `.env.example` in the project settings.
2. `AUTH_URL` is not needed. Allowed sign-in hosts come from the `VERCEL_PROJECT_PRODUCTION_URL`, `VERCEL_URL` and `VERCEL_BRANCH_URL` variables that Vercel sets. Add custom domains to `AUTH_ALLOWED_DOMAINS`.
3. Apply migrations before first use with `bunx prisma migrate deploy` against the production `DATABASE_URL`. Migrations are a separate step so a failed build never half-migrates the database.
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

## Blink URL format

A Drop has an Actions endpoint at `/api/actions/drop/<slug>` (mapped from `/drop/<slug>` by `public/actions.json`). The Create page shows the Blink link for a Drop. It has this form, where `<host>` is the deployed app host and the action URL is percent-encoded:

```
https://dial.to/devnet?action=solana-action:https%3A%2F%2F<host>%2Fapi%2Factions%2Fdrop%2F<slug>
```

Open it on dial.to with a Devnet wallet. The app must be reachable from the public internet, so use the deployed URL or a tunnel.

## Embed the reputation widget
Four steps: register your site, embed the widget, receive the result in the browser, and confirm it on your server. The widget has no Vouch page around it. It is a small card inside an iframe.
### 1. Register a site
Run this once per site, with the Vouch app's `DATABASE_URL` set (Bun loads `.env` and `.env.local`). `--owner` is the wallet address of the site's owner. Repeat `--origin` for each place the widget runs, such as production and local development. An origin is `scheme://host[:port]` with no path and no wildcard.
```bash
bun --conditions react-server scripts/register-widget-site.ts \
  --owner <wallet address> --name "My site" \
  --origin https://example.com --origin http://localhost:3000
```
It prints a **site key** (public) and a **site secret**. The secret is shown once. Vouch stores only its SHA-256 hash, so it cannot be recovered. If you lose it, register a new site. To remove a site: `bun --conditions react-server scripts/register-widget-site.ts --delete <site key>`.
### 2. Embed the widget
The page must be served from a registered origin. Use the script tag:
```html
<div data-vouch-site="YOUR_SITE_KEY" data-vouch-callback="onVouch"></div>
<script src="https://YOUR_VOUCH_HOST/vouch-widget.js" async></script>
<script>
  function onVouch(detail) {
    // detail.type is "result", "unavailable" or "error".
    // For "result", send detail.token to YOUR server. Do not trust it in the browser.
  }
</script>
```
Or, in a React app, copy `src/components/VouchReputation.tsx` and render it:
```tsx
<VouchReputation
  siteKey="YOUR_SITE_KEY"
  vouchOrigin="https://YOUR_VOUCH_HOST"
  onResult={(detail) => {
    if (detail.type === 'result') sendToMyServer(detail.token)
  }}
/>
```
### 3. The visitor checks their wallet
The visitor presses "Check my wallet", connects a wallet and signs one short message. The widget shows a plain verdict and a score band, then calls your callback with `{ type: 'result', token }`. If Vouch cannot check the wallet, you get `type: "unavailable"` with no verdict. If the site key or origin is not registered, the widget shows "This widget is not set up for this site."
### 4. Confirm the token on your server
Send the token with your site secret as a Bearer token. Keep the secret in a server environment variable.
```bash
curl -X POST https://YOUR_VOUCH_HOST/api/widget/verify \
  -H "Authorization: Bearer $VOUCH_SITE_SECRET" \
  -H "Content-Type: application/json" \
  -d '{"token":"TOKEN_FROM_THE_BROWSER"}'
```
A good token returns `{"valid":true,"result":{"site","wallet","verdict","band","iat","exp",...}}`. Otherwise you get `{"valid":false,"reason":"invalid" | "expired" | "consumed"}`. A wrong or missing secret returns 401.
### Security notes
- The token is signed, expires within 10 minutes and works once. It carries the wallet, verdict and score band, not the full proof.
- Never put the site secret in a page, a bundle or a repository. Anyone who has it can confirm tokens for your site.
- Do not act on a token in the browser. Act only on a `valid: true` answer from your server.
- Only registered origins can use your site key. A signature made for one site or origin is rejected on another.
- Every `/api/widget/verify` call uses your secret, so call it from a server, never a browser.
**How the widget proves wallet ownership.** The widget works inside a cross-site iframe because it uses no cookies and no Vouch session. The visitor connects a wallet and signs one short message. The message names the Vouch host and carries your site key and your page's origin, so a signature made for one site is rejected on another. Each message holds a single-use nonce that expires in 5 minutes. The iframe sends the nonce and signature once, to `POST /api/widget/result`, which checks them and returns the signed token. Nothing is stored in the browser, the widget never reconnects a remembered wallet, and the main app's session cookie is unchanged.

## How CoinGecko API is used

All calls are server-side, with the key in `COINGECKO_API_KEY`. Wallet history is read from Mainnet with `network=solana`. Calls respect `CG_BUDGET_PER_MINUTE`, and data older than `CG_FRESHNESS_SECONDS` counts as stale. The proof for each check lists the exact calls, query parameters (without the key), timestamps, HTTP status and SHA-256 hashes of the responses.

| Endpoint                                                      | Purpose                                                     | Effect on the score                                                                                                                                  |
| ------------------------------------------------------------- | ----------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GET /onchain/wallets/{address}/balances`                     | Current token holdings with USD values and pool reserves.   | Pillar 1: counts liquid tokens (value and pool reserve above the thresholds in `src/lib/policy.ts`). More distinct liquid holdings give more points. |
| `GET /onchain/networks/solana/wallets/{address}/transfers`    | Transfers in the last 30 days (about 30 days minus 1 hour). | Pillar 2: timing and amount regularity, and number of distinct counterparties. Machine-like regularity scores low.                                   |
| `GET /onchain/networks/solana/wallets/{address}/trades`       | Swaps in the same window, with pools and anomaly flags.     | Pillar 3: an anomalous trade removes points. Holding a liquid token for at least 7 days and trading across at least 2 pools add points.              |
| `GET /onchain/wallets/{address}/pnl`                          | Realized and unrealized profit per token.                   | Pillar 3: only tokens with non-zero PnL count toward the pool check.                                                                                 |
| `GET /simple/price`                                           | Live SOL price in USD.                                      | No effect on the score. Used to quote ticket prices in USD.                                                                                          |
| `GET /onchain/simple/networks/solana/token_price/{addresses}` | Token prices and pool reserves.                             | No effect on the score. Used for optional pay-with-any-token quotes, shown only when reserves are at least 20 times the ticket price.                |
| `GET /key`                                                    | API credit usage.                                           | No effect. Logs a warning when under 20% of monthly credits remain.                                                                                  |

**The score, tier, verdict, surge decision and bond decision are calculated by Vouch.** CoinGecko does not return them. The score is the sum of the three pillars, clamped to 0 to 100. A score of 60 or more is Verified Human, 30 to 59 is New Explorer, and below 30 is Suspected Bot. The interface shows plain labels. The Proof Drawer separates CoinGecko-provided inputs from Vouch-computed values. Vouch does not use CoinGecko webhooks.

## How Solana is used

- **Actions and Blinks.** `/api/actions/drop/<slug>` implements the Solana Actions spec (GET returns the action, POST returns a transaction to sign). Any Blink client such as dial.to can run a claim. The description includes the CoinGecko attribution.
- **Wallet adapter.** `@solana/wallet-adapter-*` connects wallets. Sign-In With Solana (a signed message, no transaction) creates the Auth.js session.
- **Program.** The Anchor program `vouch` has these accounts: `ProgramConfig` (authority, attester, cluster, `demo_mode`), `DropAccount` (counters, supply, cashback snapshot), a cashback vault, `ClaimReceipt` (one per wallet and Drop), and `BondEscrow` (holds a staked bond until its 7-day unlock). Instructions: `initialize_config`, `set_attester`, `set_demo_mode`, `create_drop`, `claim_verified`, `stake_humanity_bond`, `refund_humanity_bond`, `close_drop`, `claim_cashback`, `withdraw_cashback`.
- **Attestation.** The server (the Attester) signs an ed25519 message that binds program id, cluster, Drop, wallet, score, verdict, price class, required lamports, an expiry of at most 120 seconds and a random nonce. The claim transaction includes the ed25519 verification instruction, and the program reads it through instruction introspection. The program derives the price and bond from the attested verdict and the Drop's base price, so a client cannot alter them. Phantom adds ComputeBudget instructions first, so the program finds the ed25519 instruction relative to the current one.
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

Options: `--keypair <path>` (JSON byte-array keypair file) and `--rpc <url>`. Without `--rpc` the script uses the same server RPC as the app (Alchemy Devnet when `ALCHEMY_API_KEY` is set). It checks that the keypair is the program authority, skips the transaction if the flag already has the requested value, and confirms by polling `getSignatureStatuses`. The Devnet program must be a `--features demo` build. The script has not been run against the deployed Devnet program yet, so check that the banner appears.

## Honest limitations

- **False positives.** A new but legitimate user has little history and may be scored as a New Explorer or Suspected Bot. They can still claim, by paying the surge or staking a refundable bond.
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
| Usefulness             | Creators run bot-resistant waitlists and event passes. Fans see a plain-English result and a refundable bond path instead of a rejection. The widget lets other sites use the same check.                    |
| CoinGecko data at work | Four wallet endpoints feed a three-pillar score. The Proof Drawer shows every call, hash and computed value. The Bot Simulator scores live wallets, not canned results. Token quotes use live pool reserves. |
| Execution              | Prisma migrations, rate limits, request ids, tests (unit, property and program tests), a daily purge job, a health endpoint, and a data-deletion route.                                                      |
| Solana integration     | Actions and Blinks, wallet adapter with Sign-In With Solana, an Anchor program with attested claims, bond escrow, cashback and referrals.                                                                    |
| Design and demo        | Plain labels instead of jargon, a demo mode for the refund, and a timed [demo script](./docs/demo-script.md).                                                                                                |

## Project history

The repository's initial commit is dated **5 December 2026** (the Create Next App scaffold). The work below was built from 1 December 2026 onward, in this repository: the Anchor program and its tests; the entropy scorer and CoinGecko client; SIWS auth; the verify, claim, drop, quote, referral, simulator and widget APIs; the Drop, Create, Passport, check and privacy pages; the Proof Drawer; and the Blink endpoint.

## Privacy

Vouch stores the score and proof for 30 days and deletes them with the daily purge. A visitor can delete their data from the app. See `/privacy` in the app.
