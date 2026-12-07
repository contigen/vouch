# Design Document: Vouch

## Overview

Vouch turns a wallet's public Solana mainnet history into a deterministic 0 to 100 score. The score decides whether a person gets in free, pays face value, posts a refundable bond, or pays a 10x surge price. Creators publish a Human-Verified Drop in about 30 seconds. Every Drop is a web page and a Solana Blink. State changes run on Solana Devnet in an Anchor program. All wallet history comes from live CoinGecko onchain wallet endpoints.

This document designs every requirement in `requirements.md` (R1 to R34) against the code that exists today in `/Users/macbook/Desktop/code/vouch`. It is decisive: where the requirements leave a choice open, this document makes it and records the reason.

### Design Principles

1. **One trust path.** The web claim, the Blink claim, the Bot Simulator and the widget all call the same `verifyWallet` pipeline. Only the Attester key turns a verdict into something the Anchor program accepts.
2. **The chain derives money; the client never states it.** Instructions take no amount arguments. The program computes every lamport figure from the attested verdict, the Drop's base price and constants.
3. **No fake data.** If CoinGecko cannot answer, the user sees "verification unavailable". There is no default score and no cached stand-in from another wallet.
4. **Pure core, thin edges.** The scorer, the policy table, the attestation codec and the bond and surge math are pure functions with property-based tests. Network, database and chain code sit around them.
5. **Cache Components first.** Public, shareable data is cached with `use cache`. Per-wallet and secret-bearing data is never placed in the Next.js cache; per-wallet freshness lives in Postgres.
6. **Cut-safe.** The build order protects the 3-minute demo story. Features that are not in that story are cut first (see Build Order and Risk Register).

### Key Decisions

| ID    | Decision               | Choice                                                                                                                                                                                                | Reason                                                                                                                                                                                                                    |
| ----- | ---------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| DD-1  | CoinGecko client       | Thin typed `fetch` client with zod, not the SDK                                                                                                                                                       | The proof drawer needs a SHA-256 of the exact body bytes before parsing. Retries must count against the budget (R6.2, R6.6) and the SDK hides its retries. Strict schema errors are required (R2.9). No extra dependency. |
| DD-2  | Solana JS stack        | `@solana/web3.js` v1 (pinned `^1.99.0`), `@coral-xyz/anchor` 0.31.x, `@solana/wallet-adapter-*`                                                                                                       | `npm install @solana/web3.js` now resolves to v3. Anchor's TS client and the wallet adapter are written for v1. Pinning v1 avoids a breaking mix.                                                                         |
| DD-3  | Actions types          | Types from `@solana/actions-spec`, header constants in `src/lib/actions-headers.ts`                                                                                                                   | The header set is small and must be exact. Owning it avoids a transitive web3.js version conflict.                                                                                                                        |
| DD-4  | Attestation            | ed25519 signature over a fixed 148-byte message, verified by the Solana ed25519 precompile and read by instruction introspection                                                                      | Matches R7. A canonical layout is checked byte by byte on chain to prevent offset tricks.                                                                                                                                 |
| DD-5  | Price classes          | Five: FACE, SURGE, BOND, FACE_PLUS_BOND, FACE_REFERRED                                                                                                                                                | Covers every verdict and drop-type combination in R4 and A1/A2 with one attestation per transaction.                                                                                                                      |
| DD-6  | Access proof           | A Claim_Receipt is the only access proof. A bond never grants access without a receipt.                                                                                                               | A refunded bond closes the Bond_Escrow, yet access must survive (R10.7). The receipt persists.                                                                                                                            |
| DD-7  | Bond transaction shape | `[ed25519, stake_humanity_bond, claim_verified]` in one transaction; wallets may prepend ComputeBudget instructions, so the program finds the ed25519 instruction relative to the current instruction | Gives one signature, one supply check and one receipt. Phantom inserts ComputeBudget instructions first, so a fixed index fails. Each instruction also works alone and is tested alone.                                   |
| DD-8  | Scoring arithmetic     | Integer seconds, BigInt sums, exact rational test for CV below 0.15                                                                                                                                   | The 0.149 versus 0.15 boundary must not depend on floating point.                                                                                                                                                         |
| DD-9  | Session                | Auth.js JWT, 24 hour max age, Credentials provider with a DB-stored nonce                                                                                                                             | R1. Credentials requires the JWT strategy.                                                                                                                                                                                |
| DD-10 | Rate limits and budget | Postgres fixed-window counters with atomic upsert                                                                                                                                                     | R27.2 requires consistent counters across instances. No Redis (R31.6, $0).                                                                                                                                                |
| DD-11 | Image storage          | Postgres `bytea` table, max 1 MB, magic-byte validated, served by content hash                                                                                                                        | No filesystem in serverless (R27.3). No object store needed at this scale.                                                                                                                                                |
| DD-12 | Test stack             | Vitest, fast-check, vitest-axe; `anchor test` for the program                                                                                                                                         | Fast, TypeScript native, one command for lint, types, unit and property tests (R29.8).                                                                                                                                    |
| DD-13 | Gated secret cipher    | AES-256-GCM, key in `GATED_SECRET_KEY`, drop id as additional authenticated data                                                                                                                      | R16.1.                                                                                                                                                                                                                    |
| DD-14 | CSP                    | One static CSP from `next.config.ts` headers, `'unsafe-inline'` for scripts                                                                                                                           | A nonce CSP forces dynamic rendering of every page and defeats the static shell. Residual risk is recorded.                                                                                                               |

### Clarifications and Deviations From the Requirements

These are places where the design makes a choice the requirements left open, or tightens a requirement. Each is traced in the Requirement Traceability section.

| ID   | Item                                                                           | Design position                                                                                                                                                                     |
| ---- | ------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| G-1  | R16.3 lets a Bond_Escrow or a Claim_Receipt open the Gated_Secret              | Only a Claim_Receipt does (DD-6). A standalone stake with no claim holds funds but grants nothing.                                                                                  |
| G-2  | R13.7 says the Blink builds a `stake_humanity_bond` transaction                | It builds `[ed25519, stake_humanity_bond, claim_verified]` (DD-7). The stake instruction is still the first program instruction.                                                    |
| G-3  | R7.2 says an Attestation expires within 120 seconds of issue                   | The message carries `issued_at` and `expiry`. The program rejects `expiry - issued_at > 120`.                                                                                       |
| G-4  | R8 does not constrain price for waitlists                                      | A Waitlist_Drop must have `base_price_lamports = 0`. An Event_Pass_Drop must have at least 1,000,000 lamports (0.001 SOL), so the 9x surplus can open a rent-exempt cashback vault. |
| G-5  | Slug is unique per creator on chain, but `/drop/[slug]` has no creator segment | The database enforces a globally unique slug. The on-chain PDA remains per creator.                                                                                                 |
| G-6  | R13.10 lists four allowed CORS request headers                                 | The design adds `X-Accept-Action-Version` and `X-Accept-Blockchain-Ids`. A client that sends them would otherwise fail preflight.                                                   |
| G-7  | R2.8 allows a window of 30 days                                                | The client requests `30 days minus 1 hour` to stay under the documented limit with room for clock skew.                                                                             |
| G-8  | R5.1 says hash the exact response body bytes                                   | The hash covers the decoded body bytes as the HTTP client delivers them (after `Content-Encoding` is removed).                                                                      |
| G-9  | R23.3 forbids storing raw bodies beyond the freshness window                   | Reads never serve an expired snapshot. Physical deletion happens on every verification write and in a daily cron, so deletion can lag by up to 24 hours when traffic stops.         |
| G-10 | R23.1 consent on first verification                                            | The web path shows a consent dialog. The Blink path cannot, so the Action description carries the same notice and the first POST is treated as acceptance.                          |
| G-11 | R4.11 dynamic bond sizing                                                      | Deferred. R4.11 is conditional ("WHERE the Creator enables"). The program has no multiplier field.                                                                                  |
| G-12 | R1.10 route directory `[...nextauth]`                                          | Renamed from `[...next-auth]`. Auth.js works with either name; the rename is for conformance (R34.4).                                                                               |

### Defects Found in the Current Repository

The review of `src/auth.ts`, `src/proxy.ts`, `src/lib/*` and `src/app/*` found these. Each has a fix in the section noted.

| #   | File                              | Defect                                                                                                    | Fix                                    |
| --- | --------------------------------- | --------------------------------------------------------------------------------------------------------- | -------------------------------------- |
| 1   | `src/auth.ts`                     | `authorize` accepts a bare `walletAddress`. Anyone can sign in as anyone.                                 | Sign-In With Solana (Authentication)   |
| 2   | `src/auth.ts`                     | `pathname.startsWith(route)` makes `/dropbox` public when `/drop` is public.                              | Segment-boundary matcher               |
| 3   | `src/auth.ts`                     | `auth?.user.walletAddress` throws when `auth` has no `user`.                                              | Optional chaining                      |
| 4   | `src/auth.ts`                     | `callbackUrl` is passed to `new URL(callbackURL, req.url)`, so `https://evil.example` redirects off-site. | `safeCallbackPath`                     |
| 5   | `src/auth.ts`                     | `jwt` callback spreads the whole `user` into the token.                                                   | Copy only `id` and `walletAddress`     |
| 6   | `src/auth.ts`                     | PUBLIC_ROUTES lists `/pay` and `/status`, which are not Vouch routes.                                     | Replace with the real list             |
| 7   | `src/auth.ts`                     | Unused `JWT` type import behind an eslint-disable.                                                        | Remove                                 |
| 8   | `src/proxy.ts`                    | The matcher does not exclude `/actions.json`, so Blink clients are redirected to `/connect`.              | Matcher update                         |
| 9   | `src/lib/prisma.ts`               | Imports `@/app/generated/prisma/client`, while `db-queries.ts` imports `@/generated/prisma/client`.       | One path: `@/generated/prisma/client`  |
| 10  | `src/lib/db-queries.ts`           | Unused `Prisma` import. `withTryCatch` returns `null` on a database failure, which reads as "not found".  | `DbResult` type                        |
| 11  | `src/app/actions.ts`              | `getBaseUrl` is unused.                                                                                   | Remove                                 |
| 12  | `src/app/api/auth/[...next-auth]` | Directory name differs from R1.10.                                                                        | Rename to `[...nextauth]`              |
| 13  | `package.json`                    | `prisma` `^8.0.0-rc.40` with `@prisma/client` `^7.10.1`. `postinstall` runs `prisma skills sync`.         | Pin Prisma 7 and run `prisma generate` |
| 14  | `prisma.config.ts`                | Uses `definePrismaConfig` with only a `skills` block. No schema, no datasource.                           | `defineConfig` (Data Models)           |
| 15  | `tsconfig.json`                   | `include: **/*.ts` pulls `.agents/**` and a future `.tmp/` and `programs/` into type-check.               | Add to `exclude`                       |

### Research Findings

Sources were read during design. Items that could not be confirmed are in the Assumptions list at the end.

**CoinGecko** ([docs.coingecko.com](https://docs.coingecko.com/llms.txt) wallet reference pages, fetched for this design):

- Balances: `GET /onchain/wallets/{address}/balances`. `networks` is required. `per_page` is 1 to 100 (default 50) and pagination is by `page`, not cursor. `balance`, `price_usd`, `value_usd`, `total_reserve_in_usd` and `coingecko_coin_id` are nullable. `balance_raw` is always present. Native tokens return `token_type: native`.
- Transfers: `GET /onchain/networks/{network}/wallets/{address}/transfers`. `per_page` up to 300. Cursor pagination through `meta.next_cursor`. `from` and `to` must be sent together and span at most 30 days. `amount` is nullable and `amount_raw` is always present. Native SOL transfers are not supported. `direction` is `in` or `out` relative to the wallet.
- Trades: `GET /onchain/networks/{network}/wallets/{address}/trades`. Same cursor and window rules. `include_anomalous` defaults to false. Each trade carries `pool_address`, `tx_hash`, `kind`, `from_token_address`, `to_token_address`, `volume_in_usd` and `is_anomalous`. An expired cursor returns 400.
- PnL: `GET /onchain/wallets/{address}/pnl`. Pagination by `page`. Totals plus per-token `token_stats` with nullable `unrealized_pnl_usd`. No pool address and no holding duration.
- Token price: `GET /onchain/simple/networks/{network}/token_price/{addresses}`, up to 100 addresses, with `include_total_reserve_in_usd=true`. Values are strings keyed by address.
- Key usage: `GET /key` returns `current_remaining_monthly_calls`, `monthly_call_credit` and rate limits.
- SOL price: `GET /simple/price` with `ids=solana`, `vs_currencies=usd`, `include_last_updated_at=true`.
- SDK method names confirmed for R2.15: `client.onchain.wallets.balances.get`, `client.onchain.networks.wallets.transfers.get`, `client.onchain.networks.wallets.trades.get`, `client.onchain.wallets.pnl.get`, `client.onchain.simple.networks.tokenPrice.getAddresses`, `client.key.get`. The SDK is not used (DD-1).
- Attribution guide ([brand.coingecko.com](https://brand.coingecko.com/resources/attribution-guide)): text attribution next to the data, an optional `?utm_source=vouch&utm_medium=referral` on the link, no partnership claims, and no more attribution than needed per section.

**Solana Actions** ([actions-spec types](https://raw.githubusercontent.com/solana-developers/solana-actions/main/packages/actions-spec/index.d.ts), [sRFC 31](https://forum.solana.com/t/srfc-31-compatibility-of-blinks-and-actions/1892)):

- `ActionGetResponse` has `type?`, `icon`, `title`, `description`, `label`, `disabled?`, `links.actions[]`, `error?`. `ActionPostRequest` has `account` and optional `data`. A transaction response is `{ type: "transaction", transaction, message? }`. `actions.json` rules use `pathPattern` and `apiPath`.
- `X-Action-Version` and `X-Blockchain-Ids` are response headers. A missing `X-Blockchain-Ids` means mainnet. Browsers need `Access-Control-Expose-Headers: X-Action-Version, X-Blockchain-Ids`. The Devnet id is `solana:EtWTRABZaYq6iMfeYKouRu166VU2xqa1`. A client that sees an action version newer than it supports shows an incompatible fallback, so the design sends the lowest version that covers the fields used.

**Solana ed25519 precompile** ([solana-ed25519-program docs](https://docs.rs/solana-ed25519-program/latest/solana_ed25519_program/struct.Ed25519SignatureOffsets.html)): the offsets struct has seven `u16` fields: `signature_offset`, `signature_instruction_index`, `public_key_offset`, `public_key_instruction_index`, `message_data_offset`, `message_data_size`, `message_instruction_index`. The instruction data is `num_signatures: u8`, `padding: u8`, then one 14-byte offsets struct per signature, then the data. An instruction index of `0xFFFF` means "this instruction".

**Anchor and web3.js**: Anchor 0.31.1 pairs with Solana CLI 2.1.x; its TS client uses `@solana/web3.js` 1.99 ([release notes](https://www.anchor-lang.com/docs/updates/release-notes/0-31-2)). The Anchor docs now also reference an `@anchor-lang/core` package for the TS client. `npm install @solana/web3.js` installs v3, which breaks v1 code ([Chainstack](https://docs.chainstack.com/docs/common-errors-with-solana-web3js)).

**Next.js 16.5 (local docs, `node_modules/next/dist/docs/`)**:

- `proxy.ts` replaces middleware and runs on Node.js. A matcher that excludes a path also skips Server Functions on that path, so every Server Function checks the session itself.
- With `cacheComponents`, `GET` route handlers run at request time unless they touch only static or cached data. `dynamic`, `revalidate`, `fetchCache` and `runtime` exports are not supported. Cache data in a helper with `use cache` and `cacheLife`.
- `use cache` functions cannot read `cookies()` or `headers()`. Read them outside and pass values as arguments. Arguments and return values must be serializable.
- `Math.random()`, `Date.now()` and `crypto.randomUUID()` need `await connection()` before them, or must sit inside a cached scope.
- `updateTag` works only in Server Actions. `revalidateTag(tag, 'max')` works in route handlers.
- A nonce-based CSP requires dynamic rendering of the whole page.

## Architecture

### System Context

```mermaid
flowchart LR
  subgraph Browser
    UI[Next.js pages and client islands]
    W[Wallet via Wallet Standard]
  end
  subgraph BlinkClients[Blink clients]
    D[dial.to or wallet]
  end
  subgraph Host[Third-party site]
    X[Reputation widget iframe]
  end
  subgraph Vercel[Vouch_App on Next.js 16]
    P[proxy.ts session gate]
    RH[Route handlers: verify, claim, drops, actions, gated, widget]
    SA[Server Actions]
    PIPE[verifyWallet pipeline]
    ATT[Attester signer]
  end
  DB[(Postgres on Prisma Postgres)]
  CG[CoinGecko Pro API: Solana mainnet history]
  RPC[Solana Devnet RPC]
  PROG[Vouch_Program on Devnet]

  UI --> P --> RH
  UI --> SA
  D --> RH
  X --> RH
  W -->|sign message and transactions| UI
  RH --> PIPE
  PIPE -->|read, 4 to 8 calls| CG
  PIPE --> DB
  PIPE --> ATT
  RH --> RPC
  UI -->|send signed tx| RPC
  RPC --> PROG
  SA --> DB
```

### The Dual-Network Rule

| Concern                                | Network                                                  | Source                            | Rule                                          |
| -------------------------------------- | -------------------------------------------------------- | --------------------------------- | --------------------------------------------- |
| Wallet history for scoring             | Solana mainnet                                           | CoinGecko `networks=solana`       | Read only. Never from a Devnet RPC.           |
| Quote prices (tokens, SOL)             | Solana mainnet markets                                   | CoinGecko                         | Informational only (R21.6).                   |
| Drop, receipt, bond and cashback state | Solana Devnet                                            | Anchor program through Devnet RPC | Every write. Every displayed count.           |
| Attestation                            | Bound to Devnet by the `cluster` byte and the program id | Attester key                      | A mainnet program id would need a new config. |

The same 32-byte public key is a valid wallet on both networks. A judge's Devnet test wallet has no mainnet history and will score as a new account. This is by design. The README demo script uses a wallet with real mainnet activity for the human path and a fresh wallet for the bond or surge path. The UI labels each data item with its network wherever it matters (R31.5): "Mainnet history (CoinGecko)" and "Devnet test funds".

### Request Flow: Web Claim

```mermaid
sequenceDiagram
  autonumber
  actor U as Claimant
  participant C as Drop page (client)
  participant V as POST /api/verify
  participant K as POST /api/claim/prepare
  participant P as verifyWallet pipeline
  participant G as CoinGecko
  participant DB as Postgres
  participant R as Devnet RPC
  participant PR as Vouch_Program

  U->>C: Verify and Claim
  C->>C: consent dialog (first time), connect wallet
  C->>C: SIWS sign-in if no session
  C->>V: wallet, dropSlug, consent
  V->>P: verifyWallet
  P->>DB: fresh proof for wallet within 10 min?
  alt cache miss
    P->>DB: reserve budget, take lease
    P->>G: balances, transfers, trades, pnl (parallel)
    G-->>P: bodies
    P->>P: hash bytes, parse, score
    P->>DB: store proof and call hashes
  end
  P-->>V: score, verdict, offer, proof summary
  V-->>C: result and plain status
  C->>K: proofId, dropSlug, referral?
  K->>R: getAccountInfo(Drop_Account), getBalance(wallet)
  K->>DB: store attestation nonce
  K->>K: sign 148-byte attestation, build tx
  K-->>C: unsigned tx base64 and plain message
  U->>C: approve once in wallet
  C->>R: sendRawTransaction
  R->>PR: ed25519 precompile, then program ix
  PR-->>R: Claim_Receipt created
  C->>R: fetch Claim_Receipt
  C->>U: Pass card or unlocked secret (from chain data)
```

### Request Flow: Blink Claim

```mermaid
sequenceDiagram
  autonumber
  actor U as Person in a Blink client
  participant B as Blink client (dial.to or wallet)
  participant A as /api/actions/drop/[slug]
  participant P as shared claim pipeline
  participant G as CoinGecko
  participant R as Devnet RPC

  B->>A: OPTIONS (preflight)
  A-->>B: 204 with CORS and X-Action-Version
  B->>A: GET
  A-->>B: ActionGetResponse (title, label, attribution, consent notice)
  U->>B: press Verify Humanity and Claim
  B->>A: POST account
  A->>A: validate account, rate limit by IP and account
  A->>P: runClaimPipeline(account, drop)
  P->>G: verify (or reuse fresh proof)
  P->>R: read Drop_Account, balance, receipt
  P->>P: decide offer, sign attestation, build tx
  P-->>A: transaction, message
  A-->>B: type transaction, base64 tx, plain message
  U->>B: sign in wallet
  B->>R: send transaction
```

`runClaimPipeline` is the same function the web `POST /api/claim/prepare` calls. The only difference is the caller's proof of wallet control: the web path uses the SIWS session, the Blink path relies on the wallet's transaction signature (A21).

### Request Flow: Bond Stake and Refund

```mermaid
sequenceDiagram
  autonumber
  actor U as Claimant
  participant C as Client
  participant S as Vouch_App
  participant PR as Vouch_Program
  participant R as Devnet RPC

  Note over U,S: Stake (Explorer on a waitlist: 0.02 SOL, Bot on a waitlist: 0.05 SOL)
  C->>S: claim/prepare (price class BOND)
  S-->>C: tx [ed25519, stake_humanity_bond, claim_verified]
  U->>C: sign once
  C->>R: send
  R->>PR: stake_humanity_bond
  PR->>PR: verify attestation, derive amount, create Bond_Escrow with unlock = now + 7 days
  R->>PR: claim_verified (price 0)
  PR->>PR: create Claim_Receipt, claimed_count +1
  Note over U,S: Refund (Passport page)
  C->>S: read Bond_Escrow from chain
  alt now at or after unlock_timestamp
    U->>C: Claim Refund, sign once
    C->>R: refund_humanity_bond
    R->>PR: close Bond_Escrow, return all lamports to staker
  else demo build and demo_mode true
    U->>C: Claim Refund, sign once
    R->>PR: refund_humanity_bond skips the lock check
  else locked
    C->>U: button disabled, show time remaining
  end
```

### Request Flow: Bot Simulator

```mermaid
sequenceDiagram
  autonumber
  actor V as Visitor
  participant B as BotSimulator (client)
  participant S as POST /api/simulate
  participant P as verifyWallet pipeline
  participant G as CoinGecko

  V->>B: Simulate Bot Attack
  B->>S: dropSlug, optional up to 5 real addresses
  S->>S: per-IP limit 1 per minute and 10 per hour
  S->>S: if no addresses, make 5 random key pairs, keep public keys only
  par five wallets
    S->>P: verifyWallet(source SIMULATOR, no attestation)
    P->>G: same four endpoint calls as a real claim
  end
  S-->>B: rows of score, verdict, plain status, proofId, calls used
  B->>V: each row labeled Simulated test wallet
```

The simulator never builds a transaction and never reads or writes Drop counters. Its proofs carry `source = SIMULATOR` and a 24 hour retention.

### Verification Pipeline

```mermaid
flowchart TD
  A[verifyWallet wallet, source] --> B{valid 32-byte base58 key?}
  B -- no --> E1[HTTP 400, no CoinGecko call]
  B -- yes --> C{rate limits ok? IP and wallet}
  C -- no --> E2[HTTP 429 with Retry-After]
  C -- yes --> D{fresh proof in Postgres? under 10 min}
  D -- yes --> Z[return reused proof with original timestamp]
  D -- no --> F{another instance holds the lease?}
  F -- yes --> W[poll for its proof up to 10 s] --> Z
  F -- no --> G{budget available for 4 calls?}
  G -- no --> E3[busy, seconds until refill]
  G -- yes --> H[fetch 4 endpoints in parallel, paginate to cap]
  H -- any failure --> E4[verification unavailable, no score]
  H -- ok --> I[hash bytes, parse with zod, derive ScorerInput]
  I --> J[score pure function]
  J --> K[store proof, calls, audit trail]
  K --> Z
```

### Cache Components Rules

| Data                                                        | Where it lives                        | Next.js cache                                                                                    | Notes                                                                                                |
| ----------------------------------------------------------- | ------------------------------------- | ------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------- |
| Public Drop metadata (title, description, type, image hash) | `getDropMeta(slug)`                   | `use cache`, `cacheLife({ stale: 30, revalidate: 60, expire: 600 })`, `cacheTag('drop:' + slug)` | Invalidated with `revalidateTag(tag, 'max')` on publish or close.                                    |
| Drops feed                                                  | `getFeed()`                           | `use cache`, `cacheLife({ stale: 15, revalidate: 15, expire: 120 })`, `cacheTag('drops')`        | Includes chain counts. On RPC failure it returns the last stored counts and their timestamp (R17.4). |
| SOL price in USD                                            | `getSolUsd()`                         | `use cache`, `cacheLife({ stale: 30, revalidate: 60, expire: 300 })`                             | Shared across users.                                                                                 |
| Per-wallet CoinGecko data and proofs                        | Postgres                              | Never                                                                                            | R31.2. Proof freshness is a database row, not a Next.js cache entry.                                 |
| Gated secrets                                               | Postgres, decrypted per request       | Never                                                                                            | `Cache-Control: no-store`.                                                                           |
| Session-dependent UI (header, Passport)                     | Server Components behind `<Suspense>` | Not cached                                                                                       | `auth()` reads cookies.                                                                              |

Rules that every route and page follows:

1. Any component that calls `auth()`, `cookies()`, `headers()` or reads `params` of a dynamic route sits under a `<Suspense>` boundary. The static shell holds the layout, the footer and fallbacks.
2. `cookies()` and `headers()` are read outside `use cache` and passed in as arguments.
3. A route handler that generates a request id calls `await connection()` first. Handlers read `request` or `await params`, which already makes them request-time.
4. The `/drop/[slug]` page uses `generateStaticParams` returning an empty list and relies on ISR with Cache Components for the shell. Per-visitor state loads in a client island.
5. Route handlers never export `dynamic`, `revalidate` or `runtime`.

### Repository Layout

```text
.env.example
README.md
Anchor.toml
Cargo.toml
prisma.config.ts
prisma/
  schema.prisma
  migrations/
programs/vouch/
  Cargo.toml
  src/{lib.rs, constants.rs, state.rs, errors.rs, events.rs, attestation.rs, math.rs}
  src/instructions/{initialize_config.rs, set_attester.rs, set_demo_mode.rs, create_drop.rs,
                    claim_verified.rs, stake_humanity_bond.rs, refund_humanity_bond.rs,
                    close_drop.rs, claim_cashback.rs, withdraw_cashback.rs}
tests/
  vouch.ts                    Anchor tests (R29.4)
  fixtures/smoke-wallets.json
public/
  actions.json
  vouch-widget.js
src/
  auth.config.ts              route gate, session shape, pages
  auth.ts                     Credentials provider (SIWS)
  proxy.ts
  instrumentation.ts          assertEnv() at server start
  app/
    layout.tsx, page.tsx, globals.css
    connect/page.tsx
    create/page.tsx
    drop/[slug]/page.tsx
    passport/page.tsx
    privacy/page.tsx
    check/[receipt]/page.tsx
    widget/embed/page.tsx
    actions.ts                Server Actions (sign out, delete data, referral)
    api/
      auth/[...nextauth]/route.ts
      siws/nonce/route.ts
      verify/route.ts
      claim/prepare/route.ts
      claim/confirm/route.ts
      drops/route.ts
      drops/[id]/confirm/route.ts
      drops/[id]/secret/route.ts
      images/[sha256]/route.ts
      actions/drop/[slug]/route.ts
      simulate/route.ts
      referrals/route.ts
      widget/nonce/route.ts
      widget/result/route.ts
      widget/verify/route.ts
      health/route.ts
      cron/purge/route.ts
  components/
    primary/                  copy-linted, plain English only
    technical/                may use protocol terms (ProofDrawer details)
    ProofDrawer.tsx, VouchPassCard.tsx, BotSimulator.tsx
  lib/
    env.ts, log.ts, request.ts, policy.ts, copy.ts
    prisma.ts, db.ts, rate-limit.ts, crypto.ts
    coingecko.ts, coingecko-schemas.ts, budget.ts
    entropy-scorer.ts, canonical-json.ts, plain-status.ts
    verify.ts, claim-pipeline.ts, attestation.ts, solana.ts, program-client.ts
    actions-headers.ts, siws.ts, safe-redirect.ts
  generated/prisma/           gitignored
```

## Components and Interfaces

### Shared Policy Constants (`src/lib/policy.ts`, `programs/vouch/src/constants.rs`)

One module holds every threshold, bond and price constant (R4.13). The Rust file mirrors it. A parity test parses both files and fails if a value differs.

```ts
export const POLICY = {
  VERIFIED_MIN: 60, // score >= 60
  EXPLORER_MIN: 30, // 30..59
  SURGE_MULTIPLIER: 10n,
  BOND_EXPLORER_LAMPORTS: 20_000_000n, // 0.02 SOL
  BOND_BOT_LAMPORTS: 50_000_000n, // 0.05 SOL
  BOND_LOCK_SECONDS: 604_800, // 7 days
  ATTESTATION_TTL_SECONDS: 120,
  MIN_EVENT_BASE_LAMPORTS: 1_000_000n, // 0.001 SOL, so 9x surplus opens a rent-exempt vault
  CASHBACK_WINDOW_SECONDS: 2_592_000, // 30 days
  CASHBACK_ZERO_HUMANS_GRACE_SECONDS: 2_592_000,
  LIQUID_RESERVE_USD: 5000,
  LIQUID_VALUE_USD: 1,
  CV_THRESHOLD_NUM: 9n,
  CV_THRESHOLD_DEN: 400n, // CV^2 < 9/400 means CV < 0.15
  HISTORY_WINDOW_SECONDS: 30 * 86400 - 3600, // G-7
  HOLDING_DURATION_SECONDS: 7 * 86400,
  PNL_NONZERO_EPSILON_USD: 0.01,
} as const
```

### Authentication: Sign-In With Solana (R1)

#### Files

| File                                      | Responsibility                                                                                           |
| ----------------------------------------- | -------------------------------------------------------------------------------------------------------- |
| `src/auth.config.ts`                      | Edge-light config: `pages`, `session`, `authorized`, `jwt`, `session` callbacks. No Prisma import.       |
| `src/auth.ts`                             | `NextAuth({ ...authConfig, providers: [Credentials(...)] })`. Exports `handlers, signIn, signOut, auth`. |
| `src/proxy.ts`                            | `export const proxy = NextAuth(authConfig).auth` and the matcher.                                        |
| `src/lib/siws.ts`                         | `buildSignInMessage`, `issueNonce`, `verifySignIn`. Pure message builder, DB for nonce.                  |
| `src/lib/safe-redirect.ts`                | `safeCallbackPath(raw)`.                                                                                 |
| `src/app/api/siws/nonce/route.ts`         | `POST { address }` returns `{ nonce, message, expiresAt }`.                                              |
| `src/app/api/auth/[...nextauth]/route.ts` | `export const { GET, POST } = handlers`.                                                                 |
| `src/app/connect/page.tsx`                | The connect and sign page.                                                                               |

The split keeps the database client out of the proxy bundle. `proxy.ts` only decodes the JWT with `AUTH_SECRET`.

#### Message Format

The message follows the Sign-In With Solana text layout. The server builds it. The client signs the exact string it receives and never builds its own.

```text
{domain} wants you to sign in with your Solana account:
{address}

Sign in to Vouch. This proves you own this wallet. It costs nothing and cannot move funds.

URI: {origin}
Version: 1
Nonce: {nonce}
Issued At: {issuedAtIso}
Expiration Time: {expiresAtIso}
```

- `domain` is the host of `AUTH_URL` and includes the port (`localhost:3000`), which Phantom requires. `AUTH_URL` is optional; on Vercel the host is derived from the deployment environment. It is never read from the request `Host` header. `AUTH_ALLOWED_DOMAINS` (comma list) permits preview deployments.
- `nonce` is 16 random bytes as 32 hex characters.
- The statement contains no protocol jargon (R26.1).

#### Sequence

```mermaid
sequenceDiagram
  autonumber
  actor U as Visitor
  participant C as /connect (client)
  participant N as POST /api/siws/nonce
  participant A as Auth.js Credentials authorize
  participant DB as Postgres

  U->>C: Connect wallet
  C->>N: address
  N->>N: validate address, rate limit by IP (20 per minute)
  N->>DB: insert AuthNonce (address, nonce, issuedAt, expiresAt = +5 min)
  N-->>C: nonce, message, expiresAt
  U->>C: Sign message in wallet (no transaction)
  C->>A: signIn credentials: address, nonce, signature (base64)
  A->>DB: load AuthNonce by nonce
  A->>A: rebuild expected message from stored row and AUTH_URL domain
  A->>A: verify ed25519 signature over those exact bytes
  A->>DB: consume nonce: UPDATE ... WHERE consumedAt IS NULL AND expiresAt > now() AND address matches
  alt count is 1
    A->>DB: upsert User by walletAddress
    A-->>C: session cookie (httpOnly, 24 h)
  else count is 0
    A-->>C: nonce already used or expired
  end
```

#### `authorize` Algorithm

1. Parse `{ address, nonce, signature }` with zod. Reject unknown fields. `address` must decode to 32 bytes. `signature` must decode to 64 bytes.
2. `row = AuthNonce.findUnique({ nonce })`. If the database throws, raise `SiwsError('service_unavailable')`. If no row, `SiwsError('nonce_unknown')`.
3. Check `row.walletAddress === address`, else `nonce_wrong_wallet`.
4. Check `now < row.expiresAt`, else `nonce_expired`. Check `row.consumedAt === null`, else `nonce_used`.
5. Rebuild the message from `row.issuedAt`, `row.expiresAt`, `row.nonce`, the address and the configured domain and origin. This is the domain check: a signature over a message for a different domain cannot match these bytes.
6. Verify the signature with `tweetnacl` `sign.detached.verify(messageBytes, signature, publicKeyBytes)`. On failure, `SiwsError('signature_invalid')`.
7. Consume atomically: `updateMany({ where: { id: row.id, consumedAt: null, expiresAt: { gt: now }, walletAddress: address }, data: { consumedAt: now } })`. If `count !== 1`, `SiwsError('nonce_used')`. Verification happens before consumption, so an attacker who can request a nonce for a victim cannot burn it without a valid signature.
8. `user = upsert({ where: { walletAddress: address }, update: { lastSignInAt: now }, create: { walletAddress: address } })`. Return `{ id: user.id, walletAddress: address }`.

`SiwsError` extends Auth.js `CredentialsSignin` and sets `code` to one of the strings above. With `signIn('credentials', { redirect: false })` the client receives `{ error, code }` and maps `code` to a plain-English message in `src/lib/copy.ts`. `service_unavailable` maps to "We can't reach our database right now. Try again in a minute." and is distinct from `signature_invalid` ("That signature didn't match this wallet. Try again.") (R1.16, R27.15).

#### Config

```ts
// src/auth.config.ts
import type { NextAuthConfig } from 'next-auth'
import { NextResponse } from 'next/server'
import { safeCallbackPath } from '@/lib/safe-redirect'

const PUBLIC_EXACT = ['/', '/connect', '/privacy', '/actions.json'] as const
const PUBLIC_PREFIX = ['/drop', '/check', '/widget'] as const

export function isPublicPath(pathname: string) {
  return (
    PUBLIC_EXACT.includes(pathname as never) ||
    PUBLIC_PREFIX.some(p => pathname === p || pathname.startsWith(p + '/'))
  )
}

export const authConfig = {
  session: { strategy: 'jwt', maxAge: 60 * 60 * 24 },
  pages: { signIn: '/connect', signOut: '/connect', error: '/connect' },
  callbacks: {
    authorized({ request, auth }) {
      const { pathname, searchParams } = request.nextUrl
      const loggedIn = Boolean(auth?.user?.walletAddress)
      if (loggedIn && pathname === '/connect') {
        const to = safeCallbackPath(searchParams.get('callbackUrl')) ?? '/'
        return NextResponse.redirect(new URL(to, request.nextUrl.origin))
      }
      return loggedIn || isPublicPath(pathname)
    },
    jwt({ token, user }) {
      if (user) {
        token.id = user.id
        token.walletAddress = user.walletAddress
      }
      return token
    },
    session({ session, token }) {
      session.user.id = token.id as string
      session.user.walletAddress = token.walletAddress as string | undefined
      return session
    },
  },
  providers: [],
} satisfies NextAuthConfig
```

`/create` and `/passport` are the only protected pages. Every other path is public or denied by default. `newUser: '/'` is dropped because it has no effect with the Credentials provider.

#### Route-Protection Matcher

```ts
export const config = {
  matcher: [
    '/((?!api|_next/static|_next/image|favicon.ico|opengraph-image|actions\\.json|robots\\.txt|sitemap\\.xml|vouch-widget\\.js|.*\\.(?:png|jpg|jpeg|gif|svg|webp|ico)$).*)',
  ],
}
```

`api` stays excluded, so each route handler authenticates itself with `auth()`. `actions.json` is excluded so Blink clients never meet a redirect (R1.14). Server Actions are not covered by the matcher on excluded paths, so each Server Action calls `getUserSession()` (R1.13 and the proxy docs warning).

#### Session Typing

```ts
declare module 'next-auth' {
  interface Session {
    user: { id: string; walletAddress: string } & DefaultSession['user']
  }
  interface User {
    walletAddress: string
  }
}
declare module 'next-auth/jwt' {
  interface JWT {
    id?: string
    walletAddress?: string
  }
}
```

`getUserSession()` in `src/app/actions.ts` returns `Session | null` and a second helper `requireUserSession()` redirects to `/connect`. `getUserId()` uses `requireUserSession()`. No code reads `session.user` without a null check (R1.12).

#### Safe Redirect

```ts
export function safeCallbackPath(raw: string | null): string | null {
  if (
    !raw ||
    !raw.startsWith('/') ||
    raw.startsWith('//') ||
    raw.includes('\\')
  )
    return null
  try {
    const u = new URL(raw, 'http://vouch.invalid')
    return u.origin === 'http://vouch.invalid' ? u.pathname + u.search : null
  } catch {
    return null
  }
}
```

#### `/connect` Page

A Server Component shell with a client island `ConnectPanel`.

- Heading "Prove you're a person, for free".
- One paragraph: "You'll sign a short message. It costs nothing and can't move your money."
- `WalletMultiButton` for selection. Wallets come from Wallet Standard auto-detection (R26.8).
- Primary button "Sign in" runs nonce, `signMessage`, `signIn`. States: idle, connecting, waiting for signature, verifying, signed in, error. An `aria-live="polite"` region announces each state.
- On success it navigates to `safeCallbackPath(callbackUrl) ?? '/'`.
- Ledger note under the button: "Hardware wallets that can't sign messages can't sign in yet."
- Attribution is not shown here because no CoinGecko data is shown.

#### Sign Out

A Server Action `signOutAction()` calls `signOut({ redirectTo: '/connect' })`. The wallet-disconnect handler on the client calls it too (R1.8). A JWT cannot be revoked server-side before expiry; the 24 hour maximum bounds a stolen cookie (accepted risk, see Risk Register).

### Persistence Helpers

#### Prisma Client Singleton (`src/lib/prisma.ts`)

```ts
import 'server-only'
import { PrismaClient } from '@/generated/prisma/client'
import { PrismaPg } from '@prisma/adapter-pg'
import { env } from './env'

const g = globalThis as unknown as { __prisma?: PrismaClient }

export const prisma =
  g.__prisma ??
  new PrismaClient({
    adapter: new PrismaPg({
      connectionString: env().DATABASE_URL,
      max: env().DATABASE_POOL_MAX, // default 5
      idleTimeoutMillis: 10_000,
    }),
  })

if (process.env.NODE_ENV !== 'production') g.__prisma = prisma
```

One client per process. In production each serverless instance holds one pool of at most 5 connections. If the Prisma Postgres plan limits connections, lower `DATABASE_POOL_MAX`.

#### Database Results (`src/lib/db.ts`)

`withTryCatch` is deleted. Its `null` return hides outages on auth paths (R27.15).

```ts
export class StoreUnavailableError extends Error {
  readonly kind = 'store_unavailable'
}
export type DbResult<T> =
  { ok: true; value: T } | { ok: false; error: StoreUnavailableError }

export async function dbTry<T>(
  op: string,
  fn: () => Promise<T>,
): Promise<DbResult<T>> {
  try {
    return { ok: true, value: await fn() }
  } catch (cause) {
    log.error({ event: 'db_error', op, code: errorCode(cause) }) // no query text, no values
    return { ok: false, error: new StoreUnavailableError(op, { cause }) }
  }
}
```

`createOrGetUser` returns `DbResult<User>`. Callers that gate access (claims, gated content) treat `ok: false` as fail-closed (R27.8). A missing row is `{ ok: true, value: null }` and is not an error.

### CoinGecko Client (`src/lib/coingecko.ts`, server-only)

#### Module Shape

```ts
import 'server-only'

export interface CgCall {
  // one HTTP exchange, kept for the proof
  seq: number
  endpointTemplate: string // '/onchain/wallets/{address}/balances'
  path: string // with the wallet address
  query: Record<string, string> // no API key
  requestedAt: string // ISO UTC
  httpStatus: number
  durationMs: number
  sha256: string // hex of decoded body bytes
  bytes: number
  body: Uint8Array // dropped after parse unless snapshots are on
}

export interface CgResult<T> {
  data: T
  calls: CgCall[]
  truncated: boolean
}

export type CgErrorKind =
  | 'rate_limited'
  | 'auth'
  | 'server'
  | 'network'
  | 'timeout'
  | 'schema'
  | 'budget'
  | 'not_found'

export class CgError extends Error {
  kind: CgErrorKind
  status?: number
  cgCode?: number
  retryAfterSeconds?: number
}
```

#### Methods

| Method                    | Request                                                                                                                               | Parsed type                                   | Notes                                                                                                                                           |
| ------------------------- | ------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| `getBalances(addr, ctx)`  | `GET /onchain/wallets/{addr}/balances?networks=solana&reserve_in_usd_min=5000&value_usd_min=1&per_page=50&page=1&sort=value_usd_desc` | `Holding[]`                                   | One page. `truncated` is true when `total_holdings` exceeds the rows returned. Four liquid tokens saturate Pillar 1, so more pages add nothing. |
| `getTransfers(addr, ctx)` | `GET /onchain/networks/solana/wallets/{addr}/transfers?from=&to=&per_page=300&cursor=`                                                | `TransferEvent[]`                             | Follows `meta.next_cursor` to the page cap. `truncated` is true when a cursor remains.                                                          |
| `getTrades(addr, ctx)`    | `GET /onchain/networks/solana/wallets/{addr}/trades?from=&to=&include_anomalous=true&per_page=300&cursor=`                            | `TradeEvent[]`                                | Same.                                                                                                                                           |
| `getPnl(addr, ctx)`       | `GET /onchain/wallets/{addr}/pnl?networks=solana&per_page=300&page=1`                                                                 | `PnlSummary`                                  | `truncated` is true when `total_tokens` exceeds `token_stats.length`.                                                                           |
| `getSolUsd()`             | `GET /simple/price?ids=solana&vs_currencies=usd&include_last_updated_at=true`                                                         | `{ usd: number; updatedAt: number }`          | Wrapped by `use cache` in `getSolUsdCached()`.                                                                                                  |
| `getTokenPrices(addrs)`   | `GET /onchain/simple/networks/solana/token_price/{a,b,...}?include_total_reserve_in_usd=true`                                         | `Map<address, { priceUsd; totalReserveUsd }>` | Max 100 addresses.                                                                                                                              |
| `getApiUsage()`           | `GET /key`                                                                                                                            | `{ remainingMonthly; monthlyCredit; rpm }`    | At most once an hour (R6.12).                                                                                                                   |

`from` and `to` are formatted `YYYY-MM-DDTHH:MM` in UTC. `to` is the proof's `referenceTime` floored to the minute. `from = to - HISTORY_WINDOW_SECONDS` (G-7). The unit of `from/to` is documented as ISO string or Unix; ISO is documented as the most compatible, and the UTC reading is an assumption (A-5).

`verifyFetch(wallet, referenceTime)` calls the four wallet methods with `Promise.all` (R2.10). If one rejects, the others are aborted through a shared `AbortController`.

#### Request Core

```ts
async function cgGet(template: string, path: string, query: Record<string,string>, ctx: Ctx): Promise<RawExchange> {
  await budget.reserve(1)                                     // counts 4xx and 5xx too (R6.6)
  const url = new URL(BASE + path); for (const [k,v] of Object.entries(query)) url.searchParams.set(k, v)
  const res = await fetch(url, {
    headers: { 'x-cg-pro-api-key': env().COINGECKO_API_KEY, accept: 'application/json' },
    signal: AbortSignal.any([AbortSignal.timeout(8000), ctx.signal]),
    cache: 'no-store',
  })
  const bytes = new Uint8Array(await res.arrayBuffer())       // hash before parse (R5.6)
  const sha256 = createHash('sha256').update(bytes).digest('hex')
  ...
}
```

- The API key is read inside the function and used only in the header. It never appears in a URL, log, error or proof (R2.12). Error construction copies `status`, `cgCode` and the template, never the request.
- `cache: 'no-store'` keeps the Next.js fetch cache out of wallet data.
- `cgCode` comes from a regex over the body text, `/"error_code"\s*:\s*(\d+)/`, so it works whichever envelope CoinGecko uses (A-4).
- A wallet endpoint returning HTTP 404 with a "not found" shape maps to `not_found`, and the caller treats it as empty data. This is the only place an absence becomes an empty list, and it is applied only if the first smoke run shows CoinGecko answers 404 for never-seen wallets (A-3).

#### Retry and Degradation

| Condition                                                | Behavior                                                                                                                                                    |
| -------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- |
| HTTP 429                                                 | Wait `Retry-After` (capped at 3 s) or `400 ms * 2^attempt + jitter(0..200 ms)`. Retry up to 2 times. Each retry reserves budget again. Then `rate_limited`. |
| HTTP 502, 503, 504, network error                        | Same backoff, up to 2 retries while the 9.5 s verification deadline allows.                                                                                 |
| Timeout (8 s per request)                                | One retry only if at least 3 s of the deadline remains. Then `timeout`.                                                                                     |
| HTTP 401, 403, or `cgCode` in 10002, 10005, 10010, 10011 | No retry. `auth`. Operator alert log with the code and no key material. Users see "Verification is unavailable right now".                                  |
| Zod parse failure                                        | No retry. `schema`. Operator log names the endpoint and the failing path, not the body.                                                                     |
| Budget exhausted                                         | `budget`, with `retryAfterSeconds` to the next minute boundary.                                                                                             |

Any `CgError` from a required endpoint aborts the verification: the Verify_API returns `verification_unavailable` with no score (R6.1). The Actions_API turns the same condition into an `ActionError` (R6.4).

#### Budget (`src/lib/budget.ts`)

A fixed one-minute window counter in Postgres, shared by all instances:

```sql
INSERT INTO "RateLimitBucket" ("key","windowStart","count","expiresAt")
VALUES ($1, $2, $3, $4)
ON CONFLICT ("key","windowStart")
DO UPDATE SET "count" = "RateLimitBucket"."count" + $3
WHERE "RateLimitBucket"."count" + $3 <= $5
RETURNING "count";
```

No returned row means the budget is exhausted. `retryAfterSeconds = 60 - secondsIntoWindow`. The default limit is `COINGECKO_BUDGET_RPM=300` against the plan limit of 500 (R6.5). A verification reserves 4 calls up front and 1 more per extra page. At 4 calls per typical verification the ceiling is 75 verifications a minute. If the database is unreachable, `reserve` throws `StoreUnavailableError` and the pipeline fails closed.

The 24 hour counter for the CoinGecko error rate (R28.5) uses the same table with keys `cg:ok:{5-minute bucket}` and `cg:err:{5-minute bucket}`. When errors exceed 20 percent over the last 5 minutes with at least 10 calls, `log.alert` fires once per bucket.

#### Response Hashing

`ProofCall.sha256` is the SHA-256 of the decoded response bytes (G-8). With `PROOF_STORE_SNAPSHOT=true` (the default) the bytes are also stored gzip-compressed in `bodySnapshot` with `snapshotExpiresAt = completedAt + PROOF_FRESHNESS_SECONDS`. A reviewer downloads the snapshot inside that window, runs `sha256sum`, and compares. After the window the hash remains and the bytes are gone.

#### Null `value_usd`, Native SOL, wSOL

| Case                                                                          | Handling                                                                                                                                                                                                                                       |
| ----------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `value_usd` null, `price_usd` null                                            | `valueUsd = null`. Not a Liquid_Token. Listed in the audit trail as `unvalued`. Never zero.                                                                                                                                                    |
| `total_reserve_in_usd` null                                                   | `totalReserveUsd = null`. Not a Liquid_Token.                                                                                                                                                                                                  |
| `balance` null                                                                | `balance = Number(balance_raw) / 10 ** decimals`. If `decimals > 30` or `balance_raw` is not an integer string, it is a `schema` error.                                                                                                        |
| Native SOL (`token_type: native`, address `11111111111111111111111111111111`) | A `Holding` with `kind: 'native'`.                                                                                                                                                                                                             |
| wSOL (address `So11111111111111111111111111111111111111112`)                  | A `Holding` with `kind: 'spl'`.                                                                                                                                                                                                                |
| Scoring of SOL                                                                | Native SOL and wSOL merge into one `SOL` economic holding with the summed `valueUsd`. It counts as at most one Liquid_Token, and only when the merged `valueUsd >= 1` and `totalReserveUsd >= 5000`. The merge is recorded in the audit trail. |

A bot can fund a wallet with about $1 of SOL to gain 15 Pillar 1 points. With the minimum Pillar 2 value of 5 the total is 20, which is still SUSPECTED_BOT. Two dust holdings reach 30 (NEW_EXPLORER), which costs only a refundable bond. This is a known and accepted limit, listed in the README limitations.

#### Pagination

Transfers and trades loop `while (cursor && page < MAX_PAGES)`. `MAX_PAGES` is `COINGECKO_MAX_PAGES`, default 3. At 300 rows a page, the cap is 900 events per endpoint over the 30 day window. A cursor that CoinGecko rejects with 400 restarts that endpoint once without a cursor, then fails as `schema`/`server`. When the cap truncates, `truncated: true` is passed to the scorer and recorded in the audit trail (R6.9).

### Scorer (`src/lib/entropy-scorer.ts`)

#### Signature and Types

```ts
export function scoreWallet(input: ScorerInput): ScorerResult

export interface Holding {
  address: string
  kind: 'native' | 'spl'
  symbol: string
  balance: number
  valueUsd: number | null
  totalReserveUsd: number | null
}
export interface TransferEvent {
  txHash: string
  timestamp: number // Unix seconds, integer
  direction: 'in' | 'out'
  tokenAddress: string
  counterparty: string
}
export interface TradeEvent {
  txHash: string
  timestamp: number
  poolAddress: string
  kind: 'buy' | 'sell'
  fromToken: string
  toToken: string
  isAnomalous: boolean
}
export interface PnlTokenStat {
  address: string
  realizedUsd: number
  unrealizedUsd: number | null
}
export interface ScorerInput {
  walletAddress: string
  referenceTime: number // Unix seconds; the proof's `to`
  holdings: Holding[]
  transfers: TransferEvent[]
  trades: TradeEvent[]
  pnl: PnlTokenStat[]
  truncation: {
    holdings: boolean
    transfers: boolean
    trades: boolean
    pnl: boolean
  }
}
export type Verdict = 'VERIFIED_HUMAN' | 'NEW_EXPLORER' | 'SUSPECTED_BOT'
export interface ScorerOutput {
  score: number
  verdict: Verdict
  audit: AuditTrail
}
export type ScorerError = {
  code: 'MALFORMED_TIMESTAMP' | 'NEGATIVE_AMOUNT' | 'NON_FINITE'
  field: string
}
export type ScorerResult =
  { ok: true; value: ScorerOutput } | { ok: false; error: ScorerError }
```

The function has no imports from network, database, `Date` or `Math.random`. A lint rule (`no-restricted-globals` for `Date`, `fetch`) and a test enforce this (R3.1).

#### Input Validation (R3.19)

Before scoring, the scorer rejects: a timestamp that is not a safe non-negative integer, a negative `balance`, `valueUsd` or `totalReserveUsd`, and any `NaN` or infinite number. `realizedUsd` and `unrealizedUsd` may be negative (losses) but must be finite. The first offending field path is returned. No score is produced.

#### Pillar 1: Verified Liquid Holdings (0 to 35)

1. Merge native SOL and wSOL into one holding by summing `valueUsd` (null counts as 0 only when the other side is non-null; both null stays null) and taking the larger `totalReserveUsd`.
2. A Liquid_Token has `totalReserveUsd >= 5000` and `valueUsd >= 1`, with neither null. The scorer re-checks even though the request already filtered, because the filter is a server-side hint and the audit must show the rule applied.
3. Count `n` distinct addresses. Points: `n = 0` is 0, `n = 1` is 15, `n = 2 or 3` is 25, `n >= 4` is 35.

#### Pillar 2: Temporal Entropy and Cadence (0 to 35)

1. **Events.** Group transfers and trades by `txHash`. One event per transaction, timestamp = the minimum seen. A swap appears as both a trade and transfers; grouping stops it counting twice. Let `n` be the number of events.
2. **Counterparties.** `c` is the number of distinct, non-empty addresses from transfer counterparties (not the wallet itself) and trade `poolAddress` values.
3. If `n < 2`: Pillar 2 = 5 (`FEWER_THAN_2_EVENTS`).
4. Sort event timestamps ascending. Intervals `x_i = t_{i+1} - t_i` are integers (seconds), `m = n - 1`. Compute `S = sum x_i` and `Q = sum x_i^2` as `BigInt`.
5. If `S = 0`: Pillar 2 = 5 (`ZERO_MEAN_INTERVAL`).
6. **Exact CV test.** `CV^2 = (m*Q - S^2) / S^2`. `CV < 0.15` is equivalent to `400 * (m*Q - S^2) < 9 * S^2`. This integer comparison has no rounding error. If true: Pillar 2 = 5 (`CV_BELOW_THRESHOLD`).
7. Otherwise `cv = sqrt(m*Q - S^2) / S` as a float and:

```text
g = min(1, (cv - 0.15) / 0.85)        cadence, 0..1
h = min(1, c / 10)                    counterparty breadth, 0..1
k = min(1, n / 20)                    activity depth, 0..1
raw = 5 + 10*g + 10*h + 10*k          5..35
cap = (c >= 3) ? 35 : 20
pillar2 = min(cap, raw)
```

Pillar 2 is therefore in `[5, 35]`, and in `[5, 20]` when `c < 3` (A3). `raw` never decreases when `c` rises, and `cap` never decreases when `c` rises, so the value is monotone in `c` (R3.15). The test transform for R3.15 relabels one counterparty on an existing transfer to a new unique address, which leaves timestamps, `n` and `cv` unchanged.

Anomalous trades stay in the event set. Removing them would make "flag one more trade as anomalous" able to raise Pillar 2 and break R3.16. The −20 penalty in Pillar 3 is the whole effect of the flag. This is a known weakness: wash trades can still inflate cadence. It is stated in the README.

#### Pillar 3: Organic Trading and Drawdown Resilience (−20 to +30)

| Component        | Rule                                                                                                                                                        | Points      |
| ---------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------- |
| Anomaly penalty  | Any trade has `isAnomalous = true`                                                                                                                          | −20         |
| Holding duration | A currently held Liquid_Token has an earliest inbound transfer or buy trade (`toToken` equals the token) at least 7 days (604,800 s) before `referenceTime` | +15         |
| Multi-pool PnL   | Collect tokens whose `                                                                                                                                      | realizedUsd | >= 0.01`or` | unrealizedUsd | >= 0.01`(null is 0). The set of distinct`poolAddress` values of trades that touch those tokens has size at least 2 | +15 |

Holding duration is observed only inside the 30 day window, so it cannot see holdings older than the window beyond what balances show. The PnL response has no pool or holding fields, so pools come from trades (A-D4). Both limits are in the audit trail field `limits`.

#### Total, Clamp, Round

```text
total = P1 + P2 + P3                        (P2 may be fractional)
score = clamp( floor(total + 0.5), 0, 100 ) round half up, then clamp
```

Maximum `35 + 35 + 30 = 100`. Minimum `0 + 5 - 20 = -15`, clamped to 0. The audit records `clamped: boolean` and `unclampedTotal`.

#### Verdict

`score >= 60` VERIFIED_HUMAN. `30..59` NEW_EXPLORER. `< 30` SUSPECTED_BOT. The mapping is `verdictFor(score)` in `policy.ts`, shared by the scorer and the plain-status function.

#### Audit Trail JSON

Key order is fixed by construction and serialized through `canonicalJson` (keys sorted, no whitespace, numbers rounded to 6 decimals).

```json
{
  "scorerVersion": "1.0.0",
  "referenceTime": 1796000000,
  "windowSeconds": 2588400,
  "inputs": {
    "holdings": {
      "count": 3,
      "liquid": ["So111...", "EPjF..."],
      "unvalued": ["Xyz..."],
      "solMerged": true
    },
    "events": {
      "transfers": 41,
      "trades": 12,
      "uniqueTransactions": 47,
      "counterparties": 19
    },
    "intervals": {
      "count": 46,
      "sum": 2210000,
      "sumSquares": 190000000000,
      "cv": 1.31
    },
    "pnl": { "nonZeroTokens": 4, "distinctPools": 5 },
    "anomalousTrades": 0,
    "earliestHeldTokenAgeSeconds": 1520000
  },
  "thresholds": [
    { "name": "liquidReserveUsd", "value": 5000, "met": true },
    { "name": "cvMin", "value": 0.15, "met": true },
    { "name": "counterpartiesForFullRange", "value": 3, "met": true },
    { "name": "holdingDurationSeconds", "value": 604800, "met": true },
    { "name": "pnlPoolsMin", "value": 2, "met": true }
  ],
  "pillars": {
    "p1": {
      "raw": 25,
      "applied": 25,
      "range": [0, 35],
      "rule": "2_OR_3_TOKENS"
    },
    "p2": {
      "raw": 33.4,
      "applied": 33.4,
      "range": [5, 35],
      "rule": "FULL_SCALE"
    },
    "p3": {
      "raw": 30,
      "applied": 30,
      "range": [-20, 30],
      "components": { "anomaly": 0, "holding": 15, "pools": 15 }
    }
  },
  "truncation": {
    "holdings": false,
    "transfers": false,
    "trades": false,
    "pnl": false
  },
  "limits": ["no native SOL transfers", "30 day window"],
  "total": 88.4,
  "clamped": false,
  "score": 88,
  "verdict": "VERIFIED_HUMAN"
}
```

The audit stores `sumSquares` as a decimal string when it exceeds `Number.MAX_SAFE_INTEGER`.

#### Plain Status (`src/lib/plain-status.ts`)

| Verdict        | Plain_Status                             | Icon (with text, never color alone) |
| -------------- | ---------------------------------------- | ----------------------------------- |
| VERIFIED_HUMAN | "Verified Human • Tier 1 Organic Member" | check-circle                        |
| NEW_EXPLORER   | "New Explorer • Tier 2"                  | compass                             |
| SUSPECTED_BOT  | "Extra checks needed • Tier 3"           | shield                              |

Every place that shows a score prints: "Vouch Score is calculated by Vouch from CoinGecko onchain data" (R32.2).

### Verification Service (`src/lib/verify.ts`)

```ts
export async function verifyWallet(args: {
  wallet: string
  source: 'WEB' | 'BLINK' | 'SIMULATOR' | 'WIDGET'
  requestId: string
  ipHash: string
  userId?: string
}): Promise<VerifyResult>

export type VerifyResult =
  | { status: 'ok'; proof: ProofSummary; reused: boolean }
  | {
      status: 'unavailable'
      reason: 'coingecko' | 'schema' | 'store' | 'deadline'
      requestId: string
    }
  | { status: 'busy'; retryAfterSeconds: number }
  | { status: 'rate_limited'; retryAfterSeconds: number }
```

Steps: validate the key (32 bytes), enforce limits (10 per minute per IP, 5 per hour per wallet, R24.1), look for a proof newer than `PROOF_FRESHNESS_SECONDS` (default 600), take a `VerificationLease` row for the wallet (20 s TTL, unique on wallet) or poll for the lease holder's proof for up to 10 s (R6.8), reserve budget, fetch, score, persist. An in-process `Map<wallet, Promise>` collapses concurrent calls inside one instance. The whole pipeline has a 9.5 s deadline so the 95th percentile target of 10 s (R26.10) is realistic.

The reused result carries the original `requestedAt`, which the Proof_Drawer shows as "Reused from a verification run at <timestamp>" (R5.7). Verification produces identical response shapes for known and unknown wallets (R24.8). Latency is not padded; a never-seen wallet takes the same four calls.

#### Offer Policy (`src/lib/policy.ts`)

```ts
export type PriceClass =
  'FACE' | 'SURGE' | 'BOND' | 'FACE_PLUS_BOND' | 'FACE_REFERRED'
export interface Offer {
  priceClass: PriceClass
  requiredLamports: bigint // total the wallet pays (price + bond), excluding rent and fees
  bondLamports: bigint
  priceLamports: bigint
  referralAllowed: boolean
  instructions: Array<'stake_humanity_bond' | 'claim_verified'>
}
export function decideOffer(
  verdict: Verdict,
  dropType: 'WAITLIST' | 'EVENT_PASS',
  baseLamports: bigint,
  referral: boolean,
): Offer
```

| Verdict        | Drop type  | Class                                         | Wallet pays                   | Instructions            |
| -------------- | ---------- | --------------------------------------------- | ----------------------------- | ----------------------- |
| VERIFIED_HUMAN | Waitlist   | FACE                                          | 0                             | claim                   |
| VERIFIED_HUMAN | Event pass | FACE                                          | `base`                        | claim                   |
| NEW_EXPLORER   | Waitlist   | BOND (or FACE_REFERRED with a valid referral) | 0.02 SOL (or 0)               | stake, claim (or claim) |
| NEW_EXPLORER   | Event pass | FACE_PLUS_BOND (or FACE_REFERRED)             | `base` + 0.02 SOL (or `base`) | stake, claim (or claim) |
| SUSPECTED_BOT  | Waitlist   | BOND                                          | 0.05 SOL                      | stake, claim            |
| SUSPECTED_BOT  | Event pass | SURGE                                         | `base * 10`                   | claim                   |

The surge applies only to SUSPECTED_BOT (R4.7). The same table is the Rust `derive_requirements` function (see the program section). A shared test vector file `tests/fixtures/offer-table.json` is read by both Vitest and the Anchor tests.

### Attestation and Transaction Builder

#### Message Layout (148 bytes, little endian)

| Offset | Size | Field               | Notes                                                      |
| ------ | ---- | ------------------- | ---------------------------------------------------------- |
| 0      | 8    | `magic`             | ASCII `VOUCHv1` followed by `0x00`                         |
| 8      | 32   | `program_id`        | The Vouch_Program id                                       |
| 40     | 1    | `cluster`           | 1 Devnet, 2 Mainnet-beta, 3 Localnet                       |
| 41     | 32   | `drop`              | Drop_Account address                                       |
| 73     | 32   | `wallet`            | Claimant                                                   |
| 105    | 1    | `score`             | 0..100                                                     |
| 106    | 1    | `verdict`           | 0 Bot, 1 Explorer, 2 Human                                 |
| 107    | 1    | `price_class`       | 0 FACE, 1 SURGE, 2 BOND, 3 FACE_PLUS_BOND, 4 FACE_REFERRED |
| 108    | 8    | `required_lamports` | u64                                                        |
| 116    | 8    | `issued_at`         | i64 Unix seconds                                           |
| 124    | 8    | `expiry`            | i64 Unix seconds, at most `issued_at + 120`                |
| 132    | 16   | `nonce`             | random                                                     |

`src/lib/attestation.ts` exports `encodeAttestation`, `decodeAttestation`, `signAttestation(secretKey, fields)` and `buildEd25519Instruction(pubkey, signature, message)`. The Attester signs with `tweetnacl` `sign.detached`. `ATTESTER_SECRET_KEY` is a base58 64-byte secret read only in `signAttestation`.

The ed25519 instruction is built by hand (not with a library helper whose defaults vary) with this canonical layout, 260 bytes:

```text
0      u8   num_signatures = 1
1      u8   padding = 0
2..16  offsets: signature_offset=16, signature_ix=0xFFFF, public_key_offset=80,
                public_key_ix=0xFFFF, message_offset=112, message_size=148, message_ix=0xFFFF
16..80   signature (64)
80..112  attester public key (32)
112..260 message (148)
```

Issuing an attestation inserts an `Attestation` row with the nonce. A duplicate nonce violates a unique index and the issue fails (R7.8). The `issued_at` is the server clock, `expiry = issued_at + 120`.

#### Transaction Builder (`src/lib/program-client.ts`)

`buildClaimTransaction({ wallet, drop, offer, attestation })` returns an unsigned legacy `Transaction` with: `ComputeBudgetProgram.setComputeUnitLimit(250_000)`, the ed25519 instruction, then the program instructions from `offer.instructions`. Fee payer is `wallet`. The blockhash comes from `getLatestBlockhash('confirmed')` on the Devnet RPC (R13.8). On the web path the transaction is built at Approve time (blockhash lives about 60 to 90 s, attestation TTL is 120 s) and simulated server-side first. It serializes with `requireAllSignatures: false`. Program instructions are encoded with the Anchor coder from the committed IDL (`src/lib/idl/vouch.json`), with no `Provider` and no wallet.

Before building it checks `getBalance(wallet) >= offer.requiredLamports + rentFor(receipt) + rentFor(escrow if any) + 10_000`. If short, the web path returns `insufficient_funds` and the UI shows "Not enough test funds" before any signature is requested (R9.8). The Blink path returns an `ActionError` with the same text and a link to a Devnet faucet.

Estimated transaction size for a bond claim: one signature (64) + about 12 account keys (384) + ed25519 data (260) + two program instructions with 8-byte discriminators (about 90) + compute budget and blockhash (about 60) = about 860 bytes, below the 1232-byte limit.

### Claim Pipeline (`src/lib/claim-pipeline.ts`)

```ts
export async function runClaimPipeline(args: {
  wallet: string
  dropSlug: string
  source: 'WEB' | 'BLINK'
  referralCode?: string
  requestId: string
  ipHash: string
}): Promise<ClaimPrepared | ClaimRefused>
```

1. Load Drop metadata from `getDropMeta` (cached) and the Drop_Account from chain. Refuse if not found, sold out (`claimed_count >= max_supply`) or closed.
2. Read the Claim_Receipt PDA. Refuse if it exists ("You already claimed this").
3. `verifyWallet`. Propagate `unavailable`, `busy`, `rate_limited`.
4. If a referral code is supplied and the verdict is NEW_EXPLORER, `reserveReferral` (see Referrals). Otherwise ignore it.
5. `decideOffer`, `issueAttestation`, `buildClaimTransaction`.
6. Return `{ transactionBase64, message, offer, proofId, expiresAt }`. `message` is plain English, for example "You pay 0.05 SOL of test funds as a refundable deposit. You get it back after 7 days. This applies because the wallet looks new."

### Anchor Program (`programs/vouch/src/lib.rs`)

Anchor 0.31.1, Solana CLI 2.1.x, Rust stable. The program id is generated by `anchor keys sync`, then copied to `declare_id!`, `Anchor.toml` and `NEXT_PUBLIC_VOUCH_PROGRAM_ID` (R8.8).

#### Accounts and PDAs

| Account                          | Seeds                      | Fields                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| -------------------------------- | -------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `ProgramConfig`                  | `[b"config"]`              | `authority: Pubkey`, `attester: Pubkey`, `cluster: u8`, `demo_mode: bool`, `bump: u8`                                                                                                                                                                                                                                                                                                                                                               |
| `DropAccount`                    | `[b"drop", creator, slug]` | `creator`, `slug: String(<=32)`, `drop_type: u8`, `base_price_lamports: u64`, `max_supply: u32`, `claimed_count: u32`, `humans_verified_count: u32`, `bots_blocked_count: u32`, `cashback_pool_lamports: u64`, `gated_content_hash: [u8;32]`, `created_at: i64`, `closed_at: i64` (0 while open), `cashback_snapshot_lamports: u64`, `snapshot_humans: u32`, `cashback_paid_lamports: u64`, `creator_withdrawn: bool`, `bump: u8`, `vault_bump: u8` |
| `CashbackVault` (system account) | `[b"vault", drop]`         | Holds surge surplus. No data.                                                                                                                                                                                                                                                                                                                                                                                                                       |
| `ClaimReceipt`                   | `[b"claim", drop, user]`   | `drop`, `user`, `verdict: u8`, `score: u8`, `price_class: u8`, `paid_lamports: u64`, `is_surge: bool`, `cashback_claimed: bool`, `claimed_at: i64`, `bump`                                                                                                                                                                                                                                                                                          |
| `BondEscrow`                     | `[b"bond", drop, user]`    | `staker`, `drop`, `lamports: u64`, `staked_at: i64`, `unlock_timestamp: i64`, `refunded: bool`, `bump`                                                                                                                                                                                                                                                                                                                                              |

The Bond_Escrow account holds the bond in its own lamports on top of rent. `refund_humanity_bond` closes it to the staker, which returns bond plus rent in one step. The Cashback vault is a system-owned PDA so the program moves lamports out with `system_program::transfer` and signer seeds.

#### Instructions

| Instruction            | Signer    | Arguments                                                                      | Effect                                                                                        |
| ---------------------- | --------- | ------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------- |
| `initialize_config`    | deployer  | `attester`, `cluster`                                                          | Creates `ProgramConfig` with `authority = signer`, `demo_mode = false`.                       |
| `set_attester`         | authority | `new_attester`                                                                 | Rotates the key. Old key's attestations fail immediately (R7.9).                              |
| `set_demo_mode`        | authority | `on: bool`                                                                     | With the `demo` feature, sets the flag. Without it, returns `DemoNotCompiled`.                |
| `create_drop`          | creator   | `slug`, `drop_type`, `base_price_lamports`, `max_supply`, `gated_content_hash` | Validates (below), creates `DropAccount`.                                                     |
| `claim_verified`       | claimant  | `ed25519_ix_index: u8`                                                         | Verifies the attestation, derives price, transfers, creates `ClaimReceipt`, updates counters. |
| `stake_humanity_bond`  | claimant  | `ed25519_ix_index: u8`                                                         | Verifies, derives the bond, creates `BondEscrow` and moves the bond in.                       |
| `refund_humanity_bond` | staker    | none                                                                           | Closes `BondEscrow` to the staker after unlock (or demo).                                     |
| `close_drop`           | creator   | none                                                                           | Sets `closed_at`, takes the cashback snapshot (needs `cashback_vault`).                       |
| `claim_cashback`       | fan       | none                                                                           | Pays an equal share to a Human receipt on a closed drop.                                      |
| `withdraw_cashback`    | creator   | none                                                                           | Withdraws the unclaimed remainder after the window.                                           |

No instruction takes `paid_lamports`, `bond_lamports`, `tier_score` or `is_surge`. A client cannot send a value that differs from the derived one because no field exists to carry it (R7.5).

`create_drop` rejects: slug empty, longer than 32 bytes, or any byte outside `a-z0-9-` (`InvalidSlug`); `drop_type` other than 0 or 1 (`InvalidDropType`); `max_supply == 0` (`InvalidSupply`); waitlist with `base_price_lamports != 0` or event pass with `base_price_lamports < 1_000_000` (`InvalidPrice`, G-4). A repeat creator and slug fails at account `init` because the PDA exists (R8.5).

#### Attestation Verification (`attestation.rs`)

```rust
pub fn verify_attestation(
    ix_sysvar: &AccountInfo, ed25519_ix_index: u8, config: &ProgramConfig,
    drop_key: &Pubkey, signer: &Pubkey, now: i64,
) -> Result<Attestation> {
    let ix = load_instruction_at_checked(ed25519_ix_index as usize, ix_sysvar)?;
    require_keys_eq!(ix.program_id, ed25519_program::ID, VouchError::BadAttestation);
    require!(ix.data.len() == 260, VouchError::BadAttestation);
    // Exact canonical header: 1 signature, padding 0, offsets 16/0xFFFF/80/0xFFFF/112/148/0xFFFF
    require!(ix.data[..16] == CANONICAL_HEADER, VouchError::BadAttestation);
    require!(ix.data[80..112] == config.attester.to_bytes(), VouchError::WrongAttester);
    let a = Attestation::decode(&ix.data[112..260])?;         // 148 bytes
    require!(a.magic == MAGIC, VouchError::BadAttestation);
    require_keys_eq!(a.program_id, crate::ID, VouchError::BadAttestation);
    require!(a.cluster == config.cluster, VouchError::WrongCluster);
    require_keys_eq!(a.wallet, *signer, VouchError::WrongWallet);
    require_keys_eq!(a.drop, *drop_key, VouchError::WrongDrop);
    require!(a.expiry >= now && a.issued_at <= now + 5, VouchError::Expired);
    require!(a.expiry - a.issued_at <= 120, VouchError::AttestationTooLong);   // G-3
    Ok(a)
}
```

The signature itself is checked by the precompile before the transaction reaches the program. If the signature were invalid, the whole transaction would fail. The program's job is to prove that the precompile checked _this_ public key over _this_ message. Reading the pubkey and message from the ed25519 instruction's own data, at fixed offsets, and demanding that every instruction index is `0xFFFF`, prevents the known attack where offsets point at another instruction's bytes.

#### Derivation (`math.rs`)

```rust
pub fn derive_requirements(verdict: u8, drop_type: u8, class: u8, base: u64) -> Result<Derived> {
    // (verdict, drop_type, class) must be one of the rows in the offer table, else BadPriceClass
    // price = match class { FACE|FACE_REFERRED|FACE_PLUS_BOND|BOND => base (0 on waitlist),
    //                       SURGE => base.checked_mul(10)? }
    // bond  = match (verdict, class) { (Explorer, BOND|FACE_PLUS_BOND) => 20_000_000,
    //                                  (Bot, BOND) => 50_000_000, _ => 0 }
    // required = price.checked_add(bond)?
}
```

The attested `required_lamports` must equal `derived.required` (`AmountMismatch`). A mismatch between attested class and the verdict and drop type fails with `BadPriceClass`.

#### Flows by Instruction

**`claim_verified`** (accounts: `user` signer and payer, `config`, `drop`, `creator` (must equal `drop.creator`), `cashback_vault`, `claim_receipt` (init), `bond_escrow` (PDA, read only when the class needs a bond), `instructions_sysvar`, `system_program`):

1. Reject if `drop.closed_at != 0` (`DropClosed`) or `claimed_count == max_supply` (`SoldOut`).
2. `verify_attestation`, then `derive_requirements`.
3. If the class includes a bond (BOND or FACE_PLUS_BOND), load `bond_escrow`, confirm it is owned by the program, belongs to `(drop, user)`, and `lamports == derived.bond` (`BondMissing`).
4. Transfer the price. FACE and the other non-surge classes send `base` to `creator`. SURGE sends `base` to `creator` and `9 * base` to `cashback_vault`, and adds `9 * base` to `cashback_pool_lamports`. A zero price skips the CPI.
5. Create `ClaimReceipt` with verdict, score, class, `paid_lamports = price`, `is_surge`.
6. Counters: `claimed_count += 1`. If verdict is Human, `humans_verified_count += 1`. If verdict is Bot, `bots_blocked_count += 1` (A8). All with `checked_add`.
7. If `claimed_count == max_supply` and the drop is an event pass, run `finalize_drop` (snapshot) (R11.1).
8. Emit `Claimed`.

**`stake_humanity_bond`** (accounts: `user`, `config`, `drop`, `bond_escrow` (init), `claim_receipt` (must not exist yet), `instructions_sysvar`, `system_program`): verify, derive, require class BOND or FACE_PLUS_BOND, require supply is available, require no existing receipt (blocks stake and refund loops), create the escrow with `unlock_timestamp = now + 604_800`, transfer the bond in, emit `BondStaked`.

**`refund_humanity_bond`**: `staker` must equal `bond_escrow.staker` (`NotStaker`). `now >= unlock_timestamp`, or, under `#[cfg(feature = "demo")]`, `config.demo_mode`. Otherwise `BondLocked`. Mark `refunded`, then `close = staker`. Total lamports out equal bond plus rent, so refund equals deposit (R10.9). The receipt is untouched (R10.7).

**`close_drop`**: creator only, once. Sets `closed_at = now`. `finalize_drop` records `cashback_snapshot_lamports = max(vault_lamports - rent_min(0), 0)` (the vault balance minus the rent-exempt minimum of a 0-byte system account, which stays in the vault as a reserve; 0 when the vault was never funded) and `snapshot_humans = humans_verified_count`.

**`claim_cashback`**: drop closed, `now <= closed_at + 30 days` (`CashbackWindowClosed`), receipt verdict is Human, `is_surge == false`, `cashback_claimed == false`, `snapshot_humans > 0`. `share = snapshot / snapshot_humans` (floor). Transfer `share` from the vault with signer seeds (shares never touch the reserve, so no dust sweep and no `creator` account), set `cashback_claimed`, add to `cashback_paid_lamports`.

**`withdraw_cashback`**: creator only, once. Allowed when `now > closed_at + 30 days`, and when `snapshot_humans == 0` the same 30 day grace applies (R11.5). Amount is the whole vault balance: unclaimed shares, the rounding remainder (R11.6) and the rent reserve, so the vault ends at 0 (a never-funded vault skips the transfer). Sets `creator_withdrawn`. Conservation: `paid + withdrawn == vault balance at close` (snapshot + reserve) (R11.8).

#### Replay and Nonce Protection

A consumed attestation cannot be replayed on chain because the receipt and escrow PDAs are unique per drop and wallet (R7.7). The wallet binding stops another signer from using it. The 120 second expiry stops late use. The database nonce ledger stops the server from issuing the same nonce twice. A leaked unexpired attestation can only help the wallet it names.

#### Demo Gating (R12)

```toml
# programs/vouch/Cargo.toml
[features]
default = []
demo = []
mainnet = []
```

```rust
#[cfg(all(feature = "demo", feature = "mainnet"))]
compile_error!("the `demo` feature must never be enabled for a mainnet build");
```

- Devnet requires SBPFv3 programs (SIMD-0500), and Anchor 0.31.1's `anchor build` output is rejected. Devnet builds use Agave 4.3.0: `cargo-build-sbf --arch v3 --features demo` (run in `programs/vouch`). The `anchor build` forms below describe the feature flags only.
- Devnet demo build: `anchor build -- --features demo` (see the v3 note above). Judges run `set_demo_mode(true)` through `scripts/set-demo-mode.ts` (authority key) or the README's one-line command.
- Production build: `anchor build -- --features mainnet`. `scripts/build-mainnet.sh` also greps the compiled `.so` strings for the symbol `demo_fast_unlock` and exits non-zero if found (R12.5).
- In `refund_humanity_bond` the fast-unlock branch sits inside `#[cfg(feature = "demo")]`, so the code is absent from other builds (R12.4).
- The app reads `ProgramConfig.demo_mode` from chain and shows the banner "Demo mode is on. Deposits can be refunded early." on every page when true (R12.6). No request parameter can set it (R12.8).

#### Errors and Events

| Code | Name                                                                                                                                                               | Raised when                                          |
| ---- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------- |
| 6000 | `InvalidSlug`                                                                                                                                                      | Slug empty, too long or bad characters               |
| 6001 | `InvalidDropType`                                                                                                                                                  | Not 0 or 1                                           |
| 6002 | `InvalidSupply`                                                                                                                                                    | `max_supply == 0`                                    |
| 6003 | `InvalidPrice`                                                                                                                                                     | Waitlist price not 0 or event price too low          |
| 6004 | `SoldOut`                                                                                                                                                          | `claimed_count == max_supply`                        |
| 6005 | `DropClosed`                                                                                                                                                       | Claim or stake on a closed drop                      |
| 6006 | `BadAttestation`                                                                                                                                                   | Wrong program, layout, magic or missing precompile   |
| 6007 | `WrongAttester`                                                                                                                                                    | Public key differs from `config.attester`            |
| 6008 | `WrongWallet`                                                                                                                                                      | Attested wallet differs from signer                  |
| 6009 | `WrongDrop`                                                                                                                                                        | Attested drop differs from supplied account          |
| 6010 | `WrongCluster`                                                                                                                                                     | Cluster byte mismatch                                |
| 6011 | `Expired`                                                                                                                                                          | Clock past `expiry` or `issued_at` in the future     |
| 6012 | `AttestationTooLong`                                                                                                                                               | `expiry - issued_at > 120`                           |
| 6013 | `BadPriceClass`                                                                                                                                                    | Verdict, drop type and class not in the table        |
| 6014 | `AmountMismatch`                                                                                                                                                   | Attested amount differs from derived amount          |
| 6015 | `BondMissing`                                                                                                                                                      | Class needs a bond and the escrow is absent or wrong |
| 6016 | `BondLocked`                                                                                                                                                       | Refund before unlock                                 |
| 6017 | `NotStaker`                                                                                                                                                        | Refund signer is not the staker                      |
| 6018 | `NotAuthority`                                                                                                                                                     | Config instruction by non-authority                  |
| 6019 | `DemoNotCompiled`                                                                                                                                                  | `set_demo_mode` in a non-demo build                  |
| 6020 | `NotCreator`                                                                                                                                                       | Creator-only instruction                             |
| 6021 | `NotClosed`, 6022 `CashbackWindowClosed`, 6023 `NotEligibleForCashback`, 6024 `AlreadyClaimed`, 6025 `WithdrawTooEarly`, 6026 `ReceiptExists`, 6027 `MathOverflow` | As named                                             |

Events: `ConfigInitialized`, `AttesterRotated`, `DemoModeChanged`, `DropCreated`, `Claimed`, `BondStaked`, `BondRefunded`, `DropClosed`, `CashbackClaimed`, `CashbackWithdrawn`. Each carries the drop, the wallet and the lamports. The app does not depend on events for state; it reads accounts.

### Actions and Blinks (`src/app/api/actions/drop/[slug]/route.ts`)

#### Headers (`src/lib/actions-headers.ts`)

```ts
export const ACTION_VERSION = '2.0' // lowest version covering the fields used; confirm on dial.to (A-6)
export const DEVNET_CAIP2 = 'solana:EtWTRABZaYq6iMfeYKouRu166VU2xqa1'
export const ACTIONS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET,POST,OPTIONS',
  'Access-Control-Allow-Headers':
    'Content-Type, Authorization, Content-Encoding, Accept-Encoding, X-Accept-Action-Version, X-Accept-Blockchain-Ids',
  'Access-Control-Expose-Headers': 'X-Action-Version, X-Blockchain-Ids',
  'X-Action-Version': ACTION_VERSION,
  'X-Blockchain-Ids': DEVNET_CAIP2,
  'Content-Type': 'application/json',
} as const
```

Every response from this route, including 4xx and 5xx, goes through `actionJson(body, status)` which merges these headers.

#### Handlers

| Method    | Behavior                                                                                                                                                                                                                                  |
| --------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `OPTIONS` | `204` with `ACTIONS_HEADERS`.                                                                                                                                                                                                             |
| `GET`     | Reads `getDropMeta(slug)` (cached) and the chain counts. 404 plus `ActionError` when unknown. Returns `ActionGetResponse`.                                                                                                                |
| `POST`    | Body schema `{ account: string, data?: unknown }`, max 8 KB, unknown fields rejected. Validates `account` as a 32-byte public key. Runs `runClaimPipeline({ source: 'BLINK' })`. Returns `{ type: 'transaction', transaction, message }`. |

`GET` response:

```json
{
  "type": "action",
  "icon": "https://<origin>/api/images/<sha256>",
  "title": "<drop title>",
  "description": "<drop description, max 280 chars>\n\nVouch checks this wallet's public Solana history with CoinGecko data. By continuing you agree to that check. Details: <origin>/privacy\n\nOnchain & market data powered by CoinGecko API",
  "label": "Verify Humanity & Claim",
  "links": {
    "actions": [
      {
        "type": "transaction",
        "href": "<origin>/api/actions/drop/<slug>",
        "label": "Verify Humanity & Claim"
      }
    ]
  }
}
```

The description always ends with the Attribution_Text (R13.3). A sold-out or closed drop returns `disabled: true` and `error: { message: "This drop is sold out." }`. The Gated_Secret is never read in this route (R13.14).

Errors use `{ message }` bodies with these statuses: 400 invalid account or body, 404 unknown slug, 409 already claimed or sold out, 429 rate limited with `Retry-After`, 503 verification unavailable or busy. None builds a transaction (R13.13, R6.4). The plain message names the reason and the next step.

`actions.json` in `public/`:

```json
{
  "rules": [
    { "pathPattern": "/drop/*", "apiPath": "/api/actions/drop/*" },
    { "pathPattern": "/api/actions/**", "apiPath": "/api/actions/**" }
  ]
}
```

`next.config.ts` `headers()` adds `ACTIONS_HEADERS` to `/actions.json` and `/api/actions/:path*` and nothing else carries `Access-Control-Allow-Origin: *` (R24.7).

Share URL: `https://dial.to/devnet?action=solana-action:<encoded Action URL>` is the Blink URL shown on the Create page. The exact URL form for an unregistered Devnet host is an assumption (A-7). The Create page also shows the plain `https://<origin>/drop/<slug>` link.

The Blink path uses `runClaimPipeline`, so it reaches the same scorer, the same offer table and the same Attester as the web path. Its rate limits are the same limiter keys (R13 criterion 15, R24.1).

### Other Route Handlers

| Route                          | Auth                                       | Purpose                                                                                                                                                                                                      |
| ------------------------------ | ------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `POST /api/verify`             | Session. `Origin` must equal `APP_ORIGIN`. | Zod body `{ wallet, dropSlug?, consent: true }`. The session wallet must equal `wallet` (R24.3). Returns score, verdict, plain status, offer and a proof summary.                                            |
| `POST /api/claim/prepare`      | Session, same origin                       | Calls `runClaimPipeline({ source: 'WEB' })`.                                                                                                                                                                 |
| `POST /api/claim/confirm`      | Session, same origin                       | Takes a signature, waits for confirmation, reads the receipt from chain, upserts `ClaimRecord` and `BondRecord` for the Passport index. The UI displays the chain data it returns (R9.9).                    |
| `POST /api/drops`              | Session                                    | Creates a `PENDING` Drop row. Validates fields, image (1 MB, PNG, JPEG, WebP by magic bytes), encrypts the secret. Enforces 20 drops per day per creator (R24.9). Returns the PDA seeds and a cost estimate. |
| `POST /api/drops/[id]/confirm` | Session                                    | Takes the create transaction signature. Reads the Drop_Account from chain, checks creator, slug, type, price, supply and hash. Marks `PUBLISHED` and calls `revalidateTag('drops','max')` (R14.4).           |
| `DELETE /api/drops/[id]`       | Session, creator                           | Deletes the secret and marks `DELETED` (R16.8).                                                                                                                                                              |
| `POST /api/drops/[id]/secret`  | Session                                    | Gated Content Service (below).                                                                                                                                                                               |
| `GET /api/images/[sha256]`     | None                                       | Serves image bytes with `Cache-Control: public, max-age=31536000, immutable`.                                                                                                                                |
| `POST /api/simulate`           | None                                       | Bot Simulator (R18).                                                                                                                                                                                         |
| `POST /api/referrals`          | Session                                    | Issues a referral code (R4.8).                                                                                                                                                                               |
| `POST /api/widget/nonce`       | None, rate limited                         | Issues a widget-bound SIWS nonce for a registered site and origin.                                                                                                                                           |
| `POST /api/widget/result`      | Signed nonce in body (no session)          | Issues a widget result token for a registered site and origin.                                                                                                                                               |
| `POST /api/widget/verify`      | Site secret                                | Host server confirms a token, single use.                                                                                                                                                                    |
| `GET /api/health`              | `Authorization: Bearer HEALTH_TOKEN`       | Database, last CoinGecko success, RPC and remaining budget (R28.3).                                                                                                                                          |
| `GET /api/cron/purge`          | `Authorization: Bearer CRON_SECRET`        | Retention purge. Vercel Cron, daily.                                                                                                                                                                         |

All JSON route handlers use one `parseBody(request, zodSchema, { maxBytes: 8192 })` helper (R24.4, R24.5) and one `apiError(requestId, code, status)` helper that puts the request id in the body (R28.4).

#### Gated Content Service

```mermaid
sequenceDiagram
  autonumber
  participant C as Client (signed in)
  participant G as POST /api/drops/[id]/secret
  participant DB as Postgres
  participant R as Devnet RPC

  C->>G: request (session cookie)
  G->>G: auth(), same-origin check
  G->>DB: load Drop with encrypted secret
  G->>R: getMultipleAccountsInfo(Drop_Account, Claim_Receipt PDA)
  alt RPC or DB unreachable
    G-->>C: 503 retry message (fail closed)
  else no receipt for this wallet
    G-->>C: 403, no secret material
  else receipt exists
    G->>G: decrypt AES-256-GCM (AAD = drop id)
    G->>G: sha256(secret) must equal Drop_Account.gated_content_hash
    G->>G: log release (time, drop, wallet), no content
    G-->>C: 200 secret, Cache-Control no-store
  end
```

### Referrals (R4.3, R4.8 to R4.10)

- `POST /api/referrals`: session wallet must hold a Claim_Receipt on the drop with verdict Human (read from chain). The count of the issuer's codes for the drop must be below `Drop.referralsPerHuman` (default 2). The code is 10 random characters from a base-32 alphabet. Expiry is 7 days.
- Use: during `runClaimPipeline` for a NEW_EXPLORER, `reserveReferral(code, dropId, wallet)` runs `updateMany` on `status = UNUSED` (or `RESERVED` with `reservedUntil < now`) to `RESERVED` with `reservedUntil = attestation expiry + 60 s`. A reserved code cannot be reused. `claim/confirm` marks it `CONSUMED` once the receipt exists. A reservation that lapses without a receipt returns the code to use.
- The class becomes FACE_REFERRED. The program trusts the Attester for referral validity (documented in the trust model).

### Reputation Widget (R20)

- `ReputationSite` rows hold `siteKey` (public), a hash of `siteSecret`, and `allowedOrigins`. Sites are created by a signed-in operator through a Server Action `createSite`.
- `public/vouch-widget.js` injects `<iframe src="/widget/embed?site=<key>">` into an element with `data-vouch-site`. The embed page sets `Content-Security-Policy: frame-ancestors <allowedOrigins>` from the database (R20.7) and `postMessage`s the result to the parent with an explicit `targetOrigin`.
- The embed page proves wallet ownership without cookies or an Auth.js session, so it works in a cross-site iframe (R20.4). It calls `POST /api/widget/nonce` `{ address, site, origin }`, which checks the site and origin and issues a SIWS message for the Vouch host with `Resources` lines `vouch-widget-site` and `vouch-widget-origin`. The wallet signs it, then the embed calls `POST /api/widget/result` `{ site, origin, wallet, nonce, signature }`. The server rebuilds the message with the same resources and uses `verifySignedNonce` (atomic single-use nonce, 5-minute expiry, wallet match), so a signature for one site fails on another. The embed uses its own `WalletProvider` with `autoConnect` off. The result is `{ v: 1, site, wallet, verdict, band, iat, exp, nonce }` where `band` is one of `"60-100"`, `"30-59"`, `"0-29"` (no audit trail) and `exp <= iat + 600`. The server signs the canonical JSON with the Attester key and stores a `WidgetResult` row.
- The host's server posts `{ token }` with `Authorization: Bearer <siteSecret>` to `POST /api/widget/verify`. The server checks the signature, expiry and `consumedAt IS NULL`, consumes atomically and returns the payload (R20.3).
- A verification outage returns `{ state: 'unavailable' }` with no verdict (R20.5). The widget shows the Attribution_Text (R20.6).
- A React export `<VouchReputation siteKey onResult />` wraps the same iframe.

### Bot Simulator API (R18)

`POST /api/simulate` takes `{ dropSlug?: string, wallets?: string[] }` with at most 5 addresses. The limiter allows 1 run per minute and 10 per hour per hashed IP (R18.8). With no addresses it generates 5 key pairs with `nacl.sign.keyPair()`, keeps only the public keys, and discards the secrets in the same tick. Each wallet runs `verifyWallet({ source: 'SIMULATOR' })`. A failed row returns `{ status: 'unavailable' }` and the other rows continue (R18.7). The response includes `callsUsed`, the sum of `ProofCall` rows across the run (R18.9). The code contains no literal scores, and a test asserts that every row's score equals `scoreWallet` of its stored derived inputs (R18.6). The route does not import the program client, so it cannot write to chain (R18.5).

### Client Wallet Layer

`src/components/SolanaProviders.tsx` (client) wraps `ConnectionProvider` (`NEXT_PUBLIC_SOLANA_RPC_URL`), `WalletProvider` with an empty wallet list (Wallet Standard wallets register themselves) and `WalletModalProvider`. It mounts in the root layout. Its children render inside a `<Suspense>`-safe shell, since the layout itself reads nothing dynamic.

### UI Design

#### Pages and Component Tree

```mermaid
flowchart TD
  L[RootLayout] --> SP[SolanaProviders client]
  L --> H[SiteHeader]
  H --> AS[AuthStatus in Suspense]
  L --> DB[DemoBanner in Suspense]
  L --> M[page]
  L --> F[SiteFooter: attribution, privacy link, Devnet note]
  M --> LP["/ Landing"]
  M --> CP["/create"]
  M --> DP["/drop/[slug]"]
  M --> PP["/passport"]
  M --> CN["/connect"]
  LP --> HERO[Hero]
  LP --> FEED[DropsFeed in Suspense] --> CARD[DropCard + attribution]
  LP --> SIM[BotSimulator client]
  CP --> WIZ[CreateDropWizard client]
  WIZ --> TS[TypeSelector] --> FORM[DropForm] --> COST[CostEstimate] --> SHARE[ShareLinks with copy controls]
  DP --> DH[DropHeader and SupplyMeter]
  DP --> CL[ClaimPanel client state machine]
  CL --> CON[ConsentDialog] --> PRG[ProgressSteps aria-live] --> VC[VerdictCard]
  VC --> OFF[OfferSummary] --> REF[ReferralInput]
  CL --> TQ[TokenQuotes]
  CL --> PASS[VouchPassCard]
  CL --> SEC[GatedSecretReveal]
  CL --> PD[ProofDrawer]
  PP --> SUM[PassportSummary] --> PL[PassList] --> BL[BondList + RefundButton] --> CBL[CashbackList] --> DEL[DeleteDataDialog]
```

| Page               | Rendering                                                                                                                                 | Content                                                                                                                                                                    |
| ------------------ | ----------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `/`                | Static shell. `DropsFeed` is cached 15 s. Simulator is a client island.                                                                   | One-sentence description, "Browse drops" and "Create a drop" actions, live feed with Humans Verified and Bots Blocked per card, empty state "Create the first Drop" (R17). |
| `/create`          | Protected. Dynamic island.                                                                                                                | Type choice, form, cost estimate (rent plus fee from `getMinimumBalanceForRentExemption`), share links (R14).                                                              |
| `/drop/[slug]`     | Cached shell from `getDropMeta`. Client island for claim state. `generateMetadata` uses the cached meta and the Attribution_Text (R15.9). | Title, description, type, supply, price or deposit info, counts, Attribution_Text, "Verify & Claim" (R15).                                                                 |
| `/passport`        | Protected. Dynamic.                                                                                                                       | Status and score from the latest non-expired proof, passes, perks, bonds with countdown and "Claim Refund", cashback, delete data (R19).                                   |
| `/connect`         | Public.                                                                                                                                   | Sign-in (R1).                                                                                                                                                              |
| `/privacy`         | Static.                                                                                                                                   | What is read, stored, for how long; on-chain data is public (R23.8).                                                                                                       |
| `/check/[receipt]` | Public, dynamic.                                                                                                                          | Creator-facing valid or invalid result read from chain (R15.11).                                                                                                           |
| `/widget/embed`    | Public, framable by allowed origins only.                                                                                                 | Widget flow.                                                                                                                                                               |

#### Claim State Machine (`ClaimPanel`)

States: `idle`, `consent`, `connecting`, `signing_in`, `verifying`, `result`, `unavailable`, `preparing`, `awaiting_signature`, `confirming`, `claimed`, `error`. Each transition sets the `aria-live="polite"` text: "Reading this wallet's public history", "Scoring", "Preparing your claim", "Waiting for your approval", "Confirming". `unavailable` shows "We couldn't read this wallet's history, so no result was produced. Reason: {plain reason}. [Try again]" (R15.8). `claimed` shows the Vouch_Pass_Card or the Gated_Secret, using the chain receipt fetched after confirmation.

#### Plain-English Copy Rules

1. All primary-screen strings live in `src/lib/copy.ts` or in files under `src/components/primary/`. Protocol terms are allowed only under `src/components/technical/` (the Proof_Drawer and "Technical details" disclosures).
2. Forbidden outside `technical/`: `PDA`, `lamport`, `ed25519`, `mainnet`, `devnet`, `attestation`, `nonce`, `signature` (use "approve" or "sign"), `escrow` (use "refundable deposit"), `stake` (use "put down"). A unit test scans those files and fails on a match (R26.1).
3. Money is always "x SOL of test funds" with the "Devnet test funds" badge next to it (R26.9).
4. Every verdict shows icon, text and the limitation notice: "New people can score low. You can still get in with a refundable deposit or a referral." (R4.12).
5. Errors say what happened, why, and what to do, and include the request id in small text.

#### Required Statements and Attribution Placement

| Statement                                                                                                                                       | Placement                                                                                                            |
| ----------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------- |
| "Vouch Score is calculated by Vouch from CoinGecko onchain data"                                                                                | Directly under every displayed score: VerdictCard, Passport, simulator rows, widget result                           |
| Attribution_Text "Onchain & market data powered by CoinGecko API", link `https://www.coingecko.com/en/api?utm_source=vouch&utm_medium=referral` | Global footer, each Drop card, Proof_Drawer header, Passport summary, simulator results, widget, Action descriptions |

One attribution per section, not per row, to follow the CoinGecko guide's request not to overload a page. No text says or implies partnership or endorsement (R22.5). A logo is optional; if used, it is the official asset from the CoinGecko Brand Kit, unmodified, with the text "Data powered by" beside it. The default is text only.

#### Proof Drawer

A native `<details>` element titled "Inspect Verifiable CoinGecko Proof", collapsed by default, operable by keyboard and pointer (R5.3). Two groups with separate headings (R32.4):

- **From CoinGecko**: the endpoint path and parameters (no key), request time in UTC, HTTP status, SHA-256 of each response, the Liquid_Token count and holdings, transfer and trade counts, PnL token count.
- **Calculated by Vouch**: per-pillar raw and applied values with the rule name, thresholds evaluated, clamping, final score and verdict, the scorer version.

It shows "Not available" for any value that cannot be derived (R5.5), a Devnet Explorer link when a transaction exists, the Attribution_Text, and "Reused from a verification run at <timestamp>" for cached proofs. A "Download proof" link serves the stored call list and, inside the window, the response snapshots.

#### Bot Simulator Design (Honest)

The toolbar says "Test Vouch with new wallets". The button "Simulate Bot Attack" runs `POST /api/simulate`. A short note says: "These are brand-new wallets, so they have no history. A low score for them is expected. Paste real wallets to compare." Each row shows the label "Simulated test wallet", the wallet's first and last 4 characters, the live score, Plain_Status, a link that opens that run's Proof_Drawer, and `Lookup unavailable` with a "Retry" button on failure. A footer line shows "Used N CoinGecko API calls". Simulated rows never feed the Humans Verified or Bots Blocked figures, which read only from Drop_Accounts (R18.5).

#### Accessibility (WCAG 2.2 AA)

- Colors from a token set with contrast of at least 4.5:1 for text and 3:1 for UI and focus rings. The `focus-visible` outline is 2 px with a 2 px offset.
- Interactive targets are at least 24 by 24 CSS pixels (2.5.8). The primary actions are 44 px high on mobile.
- Dialogs use the native `<dialog>` element with `showModal()`, which traps focus and restores it on close. The consent dialog's first focusable element is the "Continue" button.
- Progress and errors use `aria-live`. Form errors use `aria-describedby` and are listed in an error summary (3.3.1, 3.3.3).
- `@media (prefers-reduced-motion: reduce)` disables the Vouch_Pass_Card tilt and the progress animation and swaps them for a static state (R26.6).
- The layout is mobile-first and tested at 360 px with no horizontal scroll (R26.3).
- Tooltips (the Bots Blocked definition) use a button with `aria-describedby` and open on focus and click, not only hover (1.4.13).
- Automated checks use `vitest-axe` on each page and key component. Manual keyboard passes cover the claim flow.

#### Vouch Pass Card

`VouchPassCard.tsx` shows title, creator, plain status, claim time and a QR code that encodes `https://<origin>/check/<receiptAddress>?drop=<slug>` (R15.4). The QR is generated client-side with a small library (`qrcode`). `/check/[receipt]` reads the receipt from chain and prints "Valid pass for <title>" or "Not valid" (A11). Under reduced motion the card is static.

## Data Models

### Entity Relationships

```mermaid
erDiagram
  User ||--o{ Drop : creates
  User ||--o{ VerificationProof : has
  Drop ||--o{ ClaimRecord : has
  Drop ||--o{ BondRecord : has
  Drop ||--o{ Referral : has
  Drop }o--o| DropImage : uses
  VerificationProof ||--o{ ProofCall : lists
  VerificationProof ||--o{ Attestation : backs
  Attestation ||--o| ClaimRecord : consumed_by
  ReputationSite ||--o{ WidgetResult : issues
```

### Prisma Schema (`prisma/schema.prisma`, Prisma 7)

```prisma
generator client {
  provider = "prisma-client"
  output   = "../src/generated/prisma"
}

datasource db {
  provider = "postgresql"
}

enum Verdict        { VERIFIED_HUMAN NEW_EXPLORER SUSPECTED_BOT }
enum DropType       { WAITLIST EVENT_PASS }
enum DropStatus     { PENDING PUBLISHED CLOSED DELETED }
enum PriceClass     { FACE SURGE BOND FACE_PLUS_BOND FACE_REFERRED }
enum ProofSource    { WEB BLINK SIMULATOR WIDGET }
enum ReferralStatus { UNUSED RESERVED CONSUMED }

model User {
  id               String   @id @default(cuid())
  walletAddress    String   @unique
  createdAt        DateTime @default(now())
  lastSignInAt     DateTime?
  consentVersion   Int?
  consentAcceptedAt DateTime?
  drops            Drop[]
  proofs           VerificationProof[]
  sites            ReputationSite[]
}

model AuthNonce {
  id            String    @id @default(cuid())
  nonce         String    @unique
  walletAddress String
  issuedAt      DateTime
  expiresAt     DateTime
  consumedAt    DateTime?

  @@index([walletAddress, consumedAt])
  @@index([expiresAt])
}

model DropImage {
  sha256    String   @id
  mime      String
  size      Int
  bytes     Bytes
  createdAt DateTime @default(now())
  drops     Drop[]
}

model Drop {
  id                  String     @id @default(cuid())
  slug                String     @unique
  creatorWallet       String
  creatorId           String
  creator             User       @relation(fields: [creatorId], references: [id])
  type                DropType
  status              DropStatus @default(PENDING)
  title               String
  description         String
  imageSha256         String?
  image               DropImage? @relation(fields: [imageSha256], references: [sha256])
  basePriceLamports   BigInt
  maxSupply           Int
  gatedContentHash    String     // hex SHA-256 of the secret, equals the on-chain value
  onchainAddress      String?    @unique
  createTx            String?    @unique
  tokenQuotingEnabled Boolean    @default(false)
  referralsPerHuman   Int        @default(2)
  secretCiphertext    Bytes?
  secretIv            Bytes?
  secretTag           Bytes?
  secretKeyVersion    Int?
  lastChainState      Json?      // { claimed, humans, bots, poolLamports, closedAt }
  lastChainReadAt     DateTime?
  createdAt           DateTime   @default(now())
  pendingExpiresAt    DateTime?
  publishedAt         DateTime?
  closedAt            DateTime?
  deletedAt           DateTime?
  claims              ClaimRecord[]
  bonds               BondRecord[]
  referrals           Referral[]

  @@index([status, publishedAt])
  @@index([creatorWallet, createdAt])
  @@index([status, pendingExpiresAt])
}

model VerificationProof {
  id            String      @id @default(cuid())
  walletAddress String
  userId        String?
  user          User?       @relation(fields: [userId], references: [id], onDelete: SetNull)
  source        ProofSource
  scorerVersion String
  score         Int
  verdict       Verdict
  auditTrail    Json
  derivedInputs Json        // the exact ScorerInput, so the score can be replayed (R5.8)
  referenceTime Int         // Unix seconds
  requestedAt   DateTime    // time of the first CoinGecko call
  completedAt   DateTime
  expiresAt     DateTime    // retention
  calls         ProofCall[]
  attestations  Attestation[]

  @@index([walletAddress, completedAt(sort: Desc)])
  @@index([expiresAt])
}

model ProofCall {
  id                String   @id @default(cuid())
  proofId           String
  proof             VerificationProof @relation(fields: [proofId], references: [id], onDelete: Cascade)
  seq               Int
  endpointTemplate  String
  path              String
  query             Json
  requestedAt       DateTime
  httpStatus        Int
  durationMs        Int
  sha256            String
  bytes             Int
  bodySnapshot      Bytes?       // gzip, nulled after snapshotExpiresAt
  snapshotExpiresAt DateTime?

  @@unique([proofId, seq])
  @@index([snapshotExpiresAt])
}

model Attestation {
  id               String   @id @default(cuid())
  nonce            String   @unique   // 32 hex characters (16 bytes)
  proofId          String
  proof            VerificationProof @relation(fields: [proofId], references: [id], onDelete: Cascade)
  walletAddress    String
  dropAddress      String
  priceClass       PriceClass
  requiredLamports BigInt
  score            Int
  verdict          Verdict
  issuedAt         DateTime
  expiresAt        DateTime
  claim            ClaimRecord?

  @@index([walletAddress, issuedAt])
  @@index([expiresAt])
}

model ClaimRecord {
  id            String   @id @default(cuid())
  dropId        String
  drop          Drop     @relation(fields: [dropId], references: [id])
  walletAddress String
  attestationId String?  @unique
  attestation   Attestation? @relation(fields: [attestationId], references: [id])
  verdict       Verdict
  priceClass    PriceClass
  receiptAddress String
  txSignature   String   @unique
  paidLamports  BigInt
  confirmedAt   DateTime
  createdAt     DateTime @default(now())

  @@unique([dropId, walletAddress])
  @@index([walletAddress, createdAt])
}

model BondRecord {
  id            String   @id @default(cuid())
  dropId        String
  drop          Drop     @relation(fields: [dropId], references: [id])
  walletAddress String
  escrowAddress String
  lamports      BigInt
  stakedAt      DateTime
  unlockAt      DateTime
  refundedAt    DateTime?
  stakeTx       String   @unique
  refundTx      String?

  @@unique([dropId, walletAddress])
  @@index([walletAddress, unlockAt])
}

model Referral {
  id                String         @id @default(cuid())
  code              String         @unique
  dropId            String
  drop              Drop           @relation(fields: [dropId], references: [id], onDelete: Cascade)
  issuerWallet      String
  status            ReferralStatus @default(UNUSED)
  expiresAt         DateTime
  reservedFor       String?
  reservedUntil     DateTime?
  consumedByWallet  String?
  consumedAt        DateTime?
  createdAt         DateTime       @default(now())

  @@index([dropId, issuerWallet])
  @@index([expiresAt])
}

model RateLimitBucket {
  key         String
  windowStart DateTime
  count       Int
  expiresAt   DateTime

  @@id([key, windowStart])
  @@index([expiresAt])
}

model VerificationLease {
  walletAddress String   @id
  holderId      String
  expiresAt     DateTime
}

model VerificationEvent {
  id         String      @id @default(cuid())
  requestId  String
  walletTrunc String     // first 4 and last 4 characters
  dropId     String?
  source     ProofSource
  score      Int?
  verdict    Verdict?
  cacheHit   Boolean
  cgCalls    Int
  durationMs Int
  outcome    String      // ok, unavailable, busy, rate_limited
  createdAt  DateTime    @default(now())

  @@index([createdAt])
}

model ServiceStatus {
  key       String   @id
  value     Json
  updatedAt DateTime @updatedAt
}

model ReputationSite {
  id             String   @id @default(cuid())
  siteKey        String   @unique
  name           String
  secretHash     String
  allowedOrigins String[]
  ownerId        String
  owner          User     @relation(fields: [ownerId], references: [id])
  createdAt      DateTime @default(now())
  results        WidgetResult[]
}

model WidgetResult {
  id            String   @id            // SHA-256 of the opaque token
  siteId        String
  site          ReputationSite @relation(fields: [siteId], references: [id], onDelete: Cascade)
  walletAddress String
  verdict       Verdict
  band          String
  issuedAt      DateTime
  expiresAt     DateTime
  consumedAt    DateTime?
  signature     String

  @@index([expiresAt])
}
```

#### Notes on the Schema

- `BigInt` columns carry lamports. API responses serialize them as decimal strings.
- Prisma 7 keeps the connection URL out of `schema.prisma`; `prisma.config.ts` supplies it.
- `Drop.slug` is globally unique in the database (G-5). The on-chain seed is `[b"drop", creator, slug]`.
- `ClaimRecord` and `BondRecord` are an index for fast Passport lists. The chain is authoritative. On any mismatch the UI shows the chain value (R9.9, R19.7).
- `Attestation.nonce` has a unique index, which is the guarantee behind R7.8.
- `AuthNonce.nonce` is unique and consumed with a conditional `updateMany` (R1.4, R27.5).
- The `VerificationProof.derivedInputs` JSON stores the exact `ScorerInput`. `scoreWallet(derivedInputs)` must equal `score` and `auditTrail` (replay, R5.8).

### Index Rationale

| Index                                                | Query served                                                             |
| ---------------------------------------------------- | ------------------------------------------------------------------------ |
| `VerificationProof(walletAddress, completedAt desc)` | "Latest proof for this wallet within 10 minutes" and the Passport status |
| `Drop(status, publishedAt)`                          | The feed                                                                 |
| `Drop(creatorWallet, createdAt)`                     | The 20-per-day creator limit                                             |
| `Drop(status, pendingExpiresAt)`                     | Purge of unconfirmed drops                                               |
| `ClaimRecord(dropId, walletAddress)` unique          | One claim per wallet per drop                                            |
| `BondRecord(walletAddress, unlockAt)`                | Passport bond list                                                       |
| `RateLimitBucket(expiresAt)`                         | Purge                                                                    |
| `ProofCall(snapshotExpiresAt)`                       | Snapshot purge                                                           |

### Retention

| Data                                                        | Retention                                       | Mechanism                                                                                     |
| ----------------------------------------------------------- | ----------------------------------------------- | --------------------------------------------------------------------------------------------- |
| `VerificationProof`, `ProofCall` rows                       | 30 days (SIMULATOR proofs: 24 hours)            | `expiresAt`, purged by cron (A14, R23.4)                                                      |
| `ProofCall.bodySnapshot`                                    | `PROOF_FRESHNESS_SECONDS` (600 s)               | Never served after `snapshotExpiresAt`. Nulled by every verification write and by cron (G-9). |
| `RateLimitBucket`                                           | At most 24 hours                                | `expiresAt`, purged on write (1 in 50 writes) and by cron (R23.3)                             |
| `AuthNonce`                                                 | Expired or consumed rows removed after 24 hours | Cron                                                                                          |
| `Attestation`                                               | 7 days (audit of the nonce ledger)              | Cron                                                                                          |
| `VerificationEvent`                                         | 30 days                                         | Cron                                                                                          |
| `Drop` with `status = PENDING` and `pendingExpiresAt < now` | 24 hours                                        | Cron deletes the row and its secret (R14.9)                                                   |
| `Drop` secret fields                                        | Cleared on delete                               | `DELETE /api/drops/[id]` (R16.8)                                                              |
| `Referral`                                                  | Expired rows removed after 30 days              | Cron                                                                                          |
| `WidgetResult`                                              | 24 hours past expiry                            | Cron                                                                                          |
| `ClaimRecord`, `BondRecord`                                 | Kept. They mirror public chain data.            | "Delete my verification data" deletes proofs, referral codes and nonces only (R23.5, R23.6)   |

"Delete my verification data" (Server Action, session required) deletes `VerificationProof` (cascading to `ProofCall` and `Attestation`), `Referral` rows issued by the wallet, and `AuthNonce` rows for the wallet, inside one transaction, and revokes nothing on chain. It completes in one request, well inside the 60 second limit. It does not delete the `User` row, which holds only the wallet address.

### `prisma.config.ts` (replaces the existing file)

```ts
import { config as loadEnv } from 'dotenv'
import { defineConfig, env } from 'prisma/config'

loadEnv({ path: '.env.local' })
loadEnv({ path: '.env' })

export default defineConfig({
  schema: 'prisma/schema.prisma',
  migrations: { path: 'prisma/migrations' },
  datasource: { url: env('DATABASE_URL') },
})
```

Prisma 7 does not load `.env` by itself, so the config does. `dotenv` is a dev dependency. The old `definePrismaConfig({ skills })` block is removed (R27.11).

### Versions and Scripts

```jsonc
// package.json (changes)
{
  "dependencies": {
    "@prisma/client": "7.10.1",
    "@prisma/adapter-pg": "7.10.1",
    "@coral-xyz/anchor": "0.31.1",
    "@solana/web3.js": "^1.99.0",
    "@solana/wallet-adapter-base": "latest-v0.9",
    "@solana/wallet-adapter-react": "latest-v0.15",
    "@solana/wallet-adapter-react-ui": "latest-v0.9",
    "bs58": "^6",
    "tweetnacl": "^1.0.3",
    "zod": "^4",
    "qrcode": "^1",
    "server-only": "^0.0.1",
  },
  "devDependencies": {
    "prisma": "7.10.1",
    "dotenv": "^16",
    "@solana/actions-spec": "latest",
    "vitest": "^3",
    "fast-check": "^4",
    "vitest-axe": "latest",
    "@testing-library/react": "^16",
    "jsdom": "^26",
  },
  "scripts": {
    "postinstall": "prisma generate",
    "db:migrate": "prisma migrate dev",
    "db:deploy": "prisma migrate deploy",
    "typecheck": "tsc --noEmit",
    "test": "vitest run",
    "test:smoke": "vitest run --project smoke",
    "test:anchor": "anchor test",
    "check": "eslint && tsc --noEmit && vitest run",
  },
}
```

The `latest-v0.x` placeholders mean: pin to the highest version whose peer range includes React 19 and `@solana/web3.js` v1, found by `bun add` at scaffold time (A-8). All three Prisma packages use the same exact version, a stable 7.x release. `prisma` 8 release candidates are removed (R27.10, A26).

`tsconfig.json` adds `"exclude": ["node_modules", ".agents", ".tmp", "programs", "target"]`. `.gitignore` adds `/src/generated/prisma`, `/target`, `.tmp/`, and the rule `!.env.example` after `.env*` (R25.2).

### Migrations Workflow

1. Edit `prisma/schema.prisma`.
2. `bun run db:migrate -- --name <change>` against a development database. It writes `prisma/migrations/<timestamp>_<name>/migration.sql`. Prisma 7 does not run `generate` automatically, so run `bunx prisma generate` after (the `postinstall` script covers fresh checkouts).
3. Commit the migration folder.
4. Deploy with `bun run db:deploy` (`prisma migrate deploy`). The Vercel build command is `prisma generate && next build`. Migrations are applied by a separate, explicit step so a failed build never half-migrates production.
5. If Prisma Postgres does not allow `migrate dev` to create a shadow database, generate the first migration with `prisma migrate diff --from-empty --to-schema prisma/schema.prisma --script` into `prisma/migrations/0001_init/migration.sql` and apply it with `migrate deploy` (A-9).
6. From a clean checkout the README sequence is: `bun install`, copy `.env.example` to `.env.local`, set `DATABASE_URL`, `bun run db:deploy`, `bun dev`.

### Environment Variables (`.env.example`, no real values)

| Name                           | Purpose                                                                                                                   | Public |
| ------------------------------ | ------------------------------------------------------------------------------------------------------------------------- | ------ |
| `DATABASE_URL`                 | Postgres connection                                                                                                       | no     |
| `DATABASE_POOL_MAX`            | Pool size, default 5                                                                                                      | no     |
| `AUTH_SECRET`                  | Auth.js JWT secret                                                                                                        | no     |
| `AUTH_URL`                     | Canonical origin, source of the SIWS domain                                                                               | no     |
| `AUTH_ALLOWED_DOMAINS`         | Extra allowed SIWS hosts (previews)                                                                                       | no     |
| `COINGECKO_API_KEY`            | Pro API key                                                                                                               | no     |
| `COINGECKO_BUDGET_RPM`         | Default 300                                                                                                               | no     |
| `COINGECKO_MAX_PAGES`          | Default 3                                                                                                                 | no     |
| `PROOF_FRESHNESS_SECONDS`      | Default 600                                                                                                               | no     |
| `PROOF_STORE_SNAPSHOT`         | Default true                                                                                                              | no     |
| `ATTESTER_SECRET_KEY`          | Base58 ed25519 secret key                                                                                                 | no     |
| `GATED_SECRET_KEY`             | Base64 32-byte AES key                                                                                                    | no     |
| `HEALTH_TOKEN`, `CRON_SECRET`  | Operator bearer tokens                                                                                                    | no     |
| `SOLANA_RPC_URL`               | Server Devnet RPC                                                                                                         | no     |
| `NEXT_PUBLIC_SOLANA_RPC_URL`   | Browser Devnet RPC; same-origin `/api/rpc`, which proxies to Alchemy Devnet (the public Devnet RPC rate-limits with 429s) | yes    |
| `NEXT_PUBLIC_SOLANA_CLUSTER`   | `devnet`                                                                                                                  | yes    |
| `NEXT_PUBLIC_VOUCH_PROGRAM_ID` | Program id                                                                                                                | yes    |
| `NEXT_PUBLIC_APP_URL`          | Public origin                                                                                                             | yes    |

`src/lib/env.ts` parses `process.env` with zod lazily and memoizes. `src/instrumentation.ts` `register()` calls `assertEnv()` when the server starts. A missing or malformed variable throws `Missing environment variable: NAME` with no value in the message (R1.15, R25.4). Only `NEXT_PUBLIC_` names reach the browser, and none holds a secret (R25.5). Reading `COINGECKO_PRO_API_KEY` is not supported (A16).

### On-Chain Account Sizes

| Account         | Size with 8-byte discriminator                                                           |
| --------------- | ---------------------------------------------------------------------------------------- |
| `ProgramConfig` | 8 + 32 + 32 + 1 + 1 + 1 = 75                                                             |
| `DropAccount`   | 8 + 32 + (4 + 32) + 1 + 8 + 4 + 4 + 4 + 4 + 8 + 32 + 8 + 8 + 8 + 4 + 8 + 1 + 1 + 1 = 180 |
| `ClaimReceipt`  | 8 + 32 + 32 + 1 + 1 + 1 + 8 + 1 + 1 + 8 + 1 = 94                                         |
| `BondEscrow`    | 8 + 32 + 32 + 8 + 8 + 8 + 1 + 1 = 98                                                     |

Anchor's `#[derive(InitSpace)]` computes these in code. The numbers above are for rent estimates in the Create page.

## Correctness Properties

_A property is a characteristic or behavior that should hold true across all valid executions of a system — essentially, a formal statement about what the system should do. Properties serve as the bridge between human-readable specifications and machine-verifiable correctness guarantees._

PBT applies to the pure modules at the core of Vouch: the scorer, the message and attestation codecs, the offer/policy table, the slug and address validators, the retry scheduler, the rate-limit and budget math, and the Anchor program's pure Rust helpers (`derive_requirements`, bond and cashback math). It does not apply to on-chain account lifecycle behavior (double-claim rejection, sold-out, replay, demo gating), which is covered by Anchor integration tests with 1 to 3 representative scenarios each, or to UI rendering, which is covered by component and accessibility tests. The property reflection below removed overlapping properties (for example, the general "offer decides the right class and amount" property subsumes several of the six per-row acceptance criteria in Requirement 4, and the general "policy derivation matches between TypeScript and Rust" property subsumes repeating that check per verdict).

### Property 1: Sign-in message contains every required field

For any domain, address, nonce, issued-at time and expiry time, the built Sign-In Message contains the domain, the address, the nonce, the issued-at time and the expiry time as substrings, and contains no occurrence of the words "lamport", "PDA" or "ed25519".

**Validates: Requirements 1.2**

### Property 2: Sign-in verification accepts only an exact match and rejects every single-field mutation

For any valid nonce row and a signature produced over the exact rebuilt message, verification succeeds. For any one of {address, nonce, domain, expiry, signature bytes} mutated while holding the others fixed, verification fails with a typed, non-throwing error and no session is created.

**Validates: Requirements 1.3, 1.5**

### Property 3: A bare wallet address is never a valid credential

For any wallet address with no accompanying valid nonce and signature, `authorize` returns null and creates no session.

**Validates: Requirements 1.9**

### Property 4: Safe callback paths are a closed set

For any string passed as `callbackUrl`, `safeCallbackPath` returns either `null` or a value that starts with a single `/`, contains no `//` prefix, no backslash, and no scheme or host component, so following it can never leave the app's origin.

**Validates: Requirements 1.11**

### Property 5: Session callbacks never throw and carry only the two allowed fields

For any token and user shape, including an absent `auth` object, the `jwt` and `session` callbacks return a value without throwing, and the resulting token or session object's `id` and `walletAddress` values equal the `User`'s, with no other field copied from `user`.

**Validates: Requirements 1.12**

### Property 6: Public-route matching is segment-bounded

For any request path, `isPublicPath(path)` is true exactly when the path equals a public entry or starts with a public entry followed by `/`, so `/drop` and `/drop/abc` match a `/drop` rule and `/dropbox` never does.

**Validates: Requirements 1.13**

### Property 7: A missing environment variable is named, never valued

For any environment object missing one or more required keys, `assertEnv` throws a message that contains every missing key's name and contains none of the configured values for any key.

**Validates: Requirements 1.15, 25.4**

### Property 8: Every wallet request is well-formed and key-bearing

For any syntactically valid wallet address, each of the four wallet request builders produces a URL starting with the configured base path and a header map containing `x-cg-pro-api-key` with the configured key, and the balances request always carries `networks=solana`, `reserve_in_usd_min=5000` and `value_usd_min=1`.

**Validates: Requirements 2.1, 2.3, 2.6**

### Property 9: Pagination follows the cursor until null or the cap, and truncation is reported correctly

For any generated chain of 0 to N pages with random `next_cursor` values, the client issues exactly `min(chainLength, MAX_PAGES)` requests, concatenates all rows seen, and sets `truncated` to true exactly when a non-null cursor remained after the cap was reached.

**Validates: Requirements 2.4, 2.5, 6.9**

### Property 10: Null balance is recomputed from the raw amount

For any non-negative integer string `balance_raw` and any `decimals` in 0 to 30, when `balance` is null the computed balance equals `Number(balance_raw) / 10 ** decimals`.

**Validates: Requirements 2.7**

### Property 11: The history window is well-formed and within the 30-day limit

For any reference time, the computed `from` and `to` are both present, `to - from` equals `HISTORY_WINDOW_SECONDS`, and `HISTORY_WINDOW_SECONDS` is less than 30 days.

**Validates: Requirements 2.8**

### Property 12: A response that fails schema validation is never silently defaulted

For any valid wallet response body with one required field deleted or type-mismatched, parsing returns a typed schema error and never substitutes a default value for the missing or malformed field.

**Validates: Requirements 2.9**

### Property 13: An invalid wallet address is rejected before any network call

For any string that is not a 32-byte base58-decodable public key, `verifyWallet` and the Actions POST handler return HTTP 400 and the CoinGecko client's fetch function is never invoked.

**Validates: Requirements 2.11**

### Property 14: The API key never appears in any observable output

For any configured API key value and any outcome of a verification (success or any failure kind), the response body, the stored `VerificationProof`, the audit trail, the logged lines and any thrown error's message never contain the key's bytes.

**Validates: Requirements 2.12, 7.10, 13.14, 16.2**

### Property 15: Nullable or unvalued holdings are never counted as liquid

For any holding where `value_usd` or `total_reserve_in_usd` is null, that holding is excluded from the Liquid_Token count and appears in the audit trail's `unvalued` list, never contributing a positive or negative amount to Pillar 1.

**Validates: Requirements 2.13**

### Property 16: Native SOL and wrapped SOL never double-count as two liquid tokens

For any holdings list containing both the native SOL entry and the wrapped SOL entry, the merged economic holding contributes at most one Liquid_Token to Pillar 1, regardless of how many other holdings are present.

**Validates: Requirements 2.14**

### Property 17: The scorer is a pure, deterministic function of its input

For any two calls to `scoreWallet` with the same `ScorerInput`, the canonical JSON serialization of the two outputs is byte-identical, and the function makes no call to `Date`, `Math.random`, `crypto.randomUUID` or any network or filesystem API.

**Validates: Requirements 3.1, 3.13**

### Property 18: Score and verdict are always in bounds and mutually consistent

For any valid `ScorerInput`, the returned score is an integer between 0 and 100 inclusive, and the returned verdict equals `verdictFor(score)` using the 60/30 thresholds.

**Validates: Requirements 3.2, 3.10, 3.12**

### Property 19: Pillar 1 follows the liquid-token count table exactly

For any input whose merged holdings contain exactly `n` Liquid_Tokens, Pillar 1 equals 0 when `n = 0`, 15 when `n = 1`, 25 when `n` is 2 or 3, and 35 when `n >= 4`.

**Validates: Requirements 3.3**

### Property 20: Pillar 2's floor and range conditions hold exactly at and around the boundary

For any input with fewer than 2 events, Pillar 2 equals 5. For any input whose exact rational coefficient-of-variation test (`400 * (m*Q - S^2) < 9 * S^2`) is true, Pillar 2 equals 5. For any input where that test is false and there are at least 3 unique counterparties, Pillar 2 is in [5, 35]. For any such input with fewer than 3 unique counterparties, Pillar 2 is in [5, 20].

**Validates: Requirements 3.5, 3.6, 3.7**

### Property 21: Pillar 3 equals the sum of its three independent components

For any input, Pillar 3 equals `(-20 if any trade is anomalous else 0) + (15 if a held Liquid_Token's earliest acquisition is at least 7 days before referenceTime else 0) + (15 if at least 2 distinct pools show non-zero PnL on tokens meeting the epsilon else 0)`, with each component computed independently of the generator's other choices.

**Validates: Requirements 3.8**

### Property 22: The final score is the clamped, rounded sum of the three pillars

For any input, the final score equals `clamp(round_half_up(P1 + P2 + P3), 0, 100)`, and the audit trail's `clamped` flag is true exactly when the unclamped total fell outside [0, 100].

**Validates: Requirements 3.9**

### Property 23: The audit trail is complete and serializes losslessly

For any valid input, the produced audit trail contains every input metric used, every threshold evaluated with its pass/fail result, each pillar's raw and applied value, the clamping flag and the verdict; and parsing the canonical JSON serialization of the audit trail back into an object yields a structure deeply equal to the original (after numeric values are compared at 6 decimal places).

**Validates: Requirements 3.11, 3.18**

### Property 24: Adding a Liquid_Token never lowers the score

For any valid input and any additional holding that qualifies as a new, distinct Liquid_Token, scoring the input with that holding added yields a score greater than or equal to the original score.

**Validates: Requirements 3.14**

### Property 25: Adding a unique counterparty never lowers Pillar 2

For any valid input whose coefficient of variation is at least 0.15, relabeling one transfer's counterparty to a fresh address not already present in the input yields a Pillar 2 value greater than or equal to the original.

**Validates: Requirements 3.15**

### Property 26: Flagging one more trade as anomalous never raises the score

For any valid input with at least one non-anomalous trade, flipping exactly one such trade's `isAnomalous` from false to true yields a score less than or equal to the original score.

**Validates: Requirements 3.16**

### Property 27: The score is independent of list order

For any valid input, scoring it with its `holdings`, `transfers` and `trades` arrays independently shuffled into any permutation yields the identical score, verdict and canonical audit trail.

**Validates: Requirements 3.17**

### Property 28: Malformed input is rejected before any score is produced

For any valid input mutated so that exactly one of {a transfer or trade timestamp, a holding balance or value, a PnL amount} becomes negative where negativity is invalid, non-finite, or a non-integer timestamp, `scoreWallet` returns a typed error identifying that field and produces no score or verdict.

**Validates: Requirements 3.19**

### Property 29: The access offer is exactly the policy table, for every verdict and drop type

For any verdict, drop type and non-negative base price, `decideOffer` returns the price class, required lamports and instruction list specified by the policy table in the Components and Interfaces section, and the surge price class occurs if and only if the verdict is SUSPECTED_BOT and the drop type is Event_Pass.

**Validates: Requirements 4.1, 4.2, 4.3, 4.4, 4.5, 4.6, 4.7**

### Property 30: Referral acceptance requires all three conditions and only those three

For any referral code state (issuer's verdict on the drop, used/unused, expired/unexpired) and any current time, the code is accepted if and only if the issuer holds a VERIFIED_HUMAN Claim_Receipt for the drop, the code is unused, and the code is unexpired; accepting it always transitions its status so a second acceptance attempt fails.

**Validates: Requirements 4.8, 4.9**

### Property 31: Referral issuance never exceeds the configured per-drop limit

For any sequence of `k` issuance requests from one VERIFIED_HUMAN wallet for one drop with limit `L`, the number of codes successfully issued equals `min(k, L)`.

**Validates: Requirements 4.10**

### Property 32: A Verification_Proof's listed calls never leak the key and always carry the required fields

For any list of `CgCall` records, the proof's rendered call list contains, for each call, the endpoint path, the query parameters with no key present, the UTC request timestamp, the HTTP status and the SHA-256 hash, and contains no field not derivable from a `CgCall`.

**Validates: Requirements 5.1**

### Property 33: Every displayed metric traces to the stored proof or is marked unavailable

For any stored `VerificationProof`, every numeric value the Proof_Drawer renders is present verbatim in that proof's JSON, and any metric the proof marks as not derivable renders as the literal string "Not available".

**Validates: Requirements 5.4, 5.5**

### Property 34: The response hash is computed over the exact bytes, before parsing

For any byte sequence, including one with non-canonical JSON whitespace or byte-order variations, the stored SHA-256 hash equals an independently computed SHA-256 of those same bytes, and is computed prior to any JSON parsing of the body.

**Validates: Requirements 5.6**

### Property 35: Replaying the scorer on stored derived inputs reproduces the stored score

For any stored `VerificationProof`, serializing its `derivedInputs` to JSON, parsing it back, and calling `scoreWallet` on the result yields a score and verdict equal to the proof's stored `score` and `verdict`.

**Validates: Requirements 5.8**

### Property 36: Any CoinGecko failure yields "unavailable" with no score, for every failure kind

For any of {network error, timeout, HTTP 429, HTTP 5xx, schema validation failure} injected into any one of the four required wallet calls, `verifyWallet` returns a result with no `score` or `verdict` field and a reason naming the failure kind.

**Validates: Requirements 6.1**

### Property 37: Retry-After and backoff are honored and bounded to 2 attempts

For any sequence of up to 2 HTTP 429 responses (with or without a `Retry-After` header) followed by success or a third failure, the client waits at least `min(Retry-After, 3s)` when the header is present, otherwise an exponentially increasing backoff with jitter, retries at most twice, and then surfaces `rate_limited` if still failing.

**Validates: Requirements 6.2**

### Property 38: Every reserved call counts against the budget regardless of outcome

For any sequence of HTTP statuses (2xx, 4xx, 5xx) returned across a run of calls, the number of budget units reserved equals the number of attempts made, including retries.

**Validates: Requirements 6.6**

### Property 39: Proof reuse is exactly the freshness-window predicate

For any stored proof's completion time, current time and configured freshness window, `verifyWallet` reuses the stored proof without making any CoinGecko call if and only if `now - completedAt <= window`.

**Validates: Requirements 6.7**

### Property 40: Concurrent verifications for one wallet collapse into one call set

For any number `N >= 1` of concurrent `verifyWallet` calls for the same wallet with no fresh proof available, the underlying CoinGecko fetch function is invoked the same number of times as a single call would invoke it, not `N` times.

**Validates: Requirements 6.8**

### Property 41: The busy retry-after figure is always the exact seconds to the next window boundary

For any current time within a one-minute budget window, when the budget is exhausted the returned `retryAfterSeconds` equals `60 - secondsIntoWindow`, an integer in [1, 60].

**Validates: Requirements 6.11**

### Property 42: The monthly-credit check is rate-limited and its warning threshold is exact

For any sequence of check attempts with arbitrary timestamps, no two checks that are both honored are less than 1 hour apart, and a warning is logged if and only if the remaining-credit ratio observed at an honored check is below 0.20.

**Validates: Requirements 6.12**

### Property 43: The attestation codec round-trips and the signature verifies only for the signed bytes

For any valid attestation field set, `decodeAttestation(encodeAttestation(fields))` equals `fields`, the encoded message is exactly 148 bytes, and a signature produced by the Attester over the encoded bytes verifies against the Attester's public key and fails to verify against any single-byte mutation of the message.

**Validates: Requirements 7.1**

### Property 44: Issued attestations never exceed the 120-second time-to-live

For any issuance time, the issued attestation's `expiry - issued_at` is less than or equal to 120.

**Validates: Requirements 7.2**

### Property 45: Derived payment and bond amounts match the shared policy table in both languages

For any verdict, drop type, price class and base price accepted by the policy table, the TypeScript `decideOffer` and the Rust `derive_requirements` function produce the same `requiredLamports`, and for any value not matching a table row, both implementations reject it.

**Validates: Requirements 7.5**

### Property 46: Checked arithmetic never panics and always signals overflow as an error

For any two `u64` values close to `u64::MAX` combined by a checked add, multiply or subtract used in the program's money and counter math, the operation either returns the correct checked result or returns an overflow error, and never panics or wraps silently.

**Validates: Requirements 8.7**

### Property 47: The slug validator agrees between TypeScript and Rust and accepts exactly the valid set

For any string, the TypeScript slug validator and the Rust slug validator return the same accept/reject decision, and both accept a string if and only if it is 1 to 32 bytes long and contains only lowercase ASCII letters, digits and hyphens.

**Validates: Requirements 8.3**

### Property 48: The surge payment split always sums to the surge price and sends exactly nine times base to the vault

For any non-negative base price, splitting the Surge_Price (10 times base) into a creator share and a vault share yields `creatorShare = base`, `vaultShare = 9 * base`, and `creatorShare + vaultShare = 10 * base`.

**Validates: Requirements 9.4**

### Property 49: "Not enough test funds" is shown exactly when the balance is insufficient

For any wallet balance and any computed requirement (price plus bond plus rent plus a fee buffer), the insufficient-funds warning is shown if and only if `balance < requirement`.

**Validates: Requirements 9.8**

### Property 50: The bond unlock timestamp is always exactly 7 days after staking, computed with checked addition

For any staking timestamp representable as a valid `i64`, the computed `unlock_timestamp` equals `staked_at + 604800`, and a staking timestamp close to `i64::MAX` yields a checked-arithmetic error instead of wraparound.

**Validates: Requirements 10.2**

### Property 51: The countdown shown to the user is the non-negative time remaining until unlock

For any unlock timestamp and current time, the displayed remaining time equals `max(0, unlock_timestamp - now)`, and is shown as zero (refund available) exactly when `now >= unlock_timestamp`.

**Validates: Requirements 10.8**

### Property 52: Bond refunds always conserve lamports

For any sequence of stake and refund operations on distinct (drop, wallet) pairs, the sum of lamports returned to each staker on refund equals the lamports that staker deposited; no refund returns more or less.

**Validates: Requirements 10.9**

### Property 53: The cashback share is the floor division of the snapshot pool, and never over-allocates

For any snapshot pool amount and any positive count of VERIFIED_HUMAN receipts, the per-claimant share equals `floor(pool / count)`, and `share * count` never exceeds `pool`.

**Validates: Requirements 11.2**

### Property 54: Cashback eligibility is exactly the three-condition predicate

For any Claim_Receipt state (verdict, surge flag, cashback-claimed flag) and any drop closure state, `claim_cashback` succeeds if and only if the drop is closed, the receipt's verdict is VERIFIED_HUMAN, its surge flag is false, and its cashback-claimed flag is false.

**Validates: Requirements 11.4**

### Property 55: Total cashback payouts plus the creator's withdrawal always equal the vault balance at close

For any snapshot pool amount and any subset of eligible receipts that claim their share before the creator withdraws the remainder, the sum of all amounts paid to claimants plus the amount the creator withdraws equals the vault balance at close (snapshot plus rent reserve) exactly, every eligible Human can claim in full, and the vault ends at 0.

**Validates: Requirements 11.8**

### Property 56: The demo fast-unlock path is reachable only under both gating conditions

For any combination of {binary built with the `demo` feature or not} and {`Program_Config.demo_mode` true or false}, a refund request before `unlock_timestamp` succeeds if and only if both the feature is present and the flag is true; it fails in every other combination.

**Validates: Requirements 12.2**

### Property 57: Every Action response, regardless of outcome, carries the full required header set

For any request to the Actions route, including a 4xx or 5xx outcome, the response includes `Access-Control-Allow-Origin: *`, `Access-Control-Allow-Methods`, `Access-Control-Allow-Headers`, `Access-Control-Expose-Headers` listing both version headers, `X-Action-Version` and `X-Blockchain-Ids` set to the Devnet CAIP-2 id.

**Validates: Requirements 13.10, 13.11**

### Property 58: Every ActionGetResponse description ends with the Attribution_Text

For any Drop's title and description, the generated `ActionGetResponse.description` contains the Attribution_Text as a trailing segment.

**Validates: Requirements 13.3**

### Property 59: A Blink claim transaction's instructions exactly match the offer table, for every verdict and drop type

For any verdict, drop type and base price, decoding the transaction built by the Actions POST handler yields the ed25519 instruction followed by exactly the program instruction sequence `decideOffer` specifies for that verdict and drop type (the program locates the ed25519 instruction relative to the current instruction, so wallet-added ComputeBudget instructions before it are accepted), with the fee payer set to the requesting account and a blockhash no older than the server's last fetch.

**Validates: Requirements 13.5, 13.6, 13.7, 13.8**

### Property 60: A disqualifying drop state always refuses without building a transaction

For any Drop state where the drop is sold out, closed, or the requesting account already holds a Claim_Receipt, the Actions POST handler returns an `ActionError` and the response body contains no `transaction` field.

**Validates: Requirements 13.13**

### Property 61: Image acceptance is exactly the size-and-type predicate

For any byte buffer and its claimed content type, the image upload validator accepts it if and only if its size is at most 1,048,576 bytes and its leading magic bytes identify it as PNG, JPEG or WebP.

**Validates: Requirements 14.11**

### Property 62: `gated_content_hash` is always the SHA-256 of the exact secret, and only the hash is ever submitted on chain

For any Gated_Secret string, the value submitted as `gated_content_hash` equals the SHA-256 hex digest of that exact string, and the `create_drop` call's argument list contains no field equal to the secret itself.

**Validates: Requirements 14.6**

### Property 63: Drop publication is authorized only for the matching session wallet

For any pair of (session wallet, creator wallet) on a Drop metadata creation request, the request succeeds if and only if the two wallets are equal.

**Validates: Requirements 14.7**

### Property 64: A pending Drop older than its expiry is always purged with its secret

For any pending Drop's age relative to its 24-hour expiry, the purge job deletes the Drop row and clears its secret ciphertext if and only if the Drop is still `PENDING` and its age exceeds 24 hours.

**Validates: Requirements 14.9**

### Property 65: Publishing a Drop requires the on-chain account to match the submitted metadata in every checked field

For any mismatch introduced into exactly one of {creator, slug, drop type, base price, max supply, gated_content_hash} between the on-chain `DropAccount` and the submitted metadata, publication is refused; publication succeeds only when all fields match.

**Validates: Requirements 14.4**

### Property 66: Gated-secret release is authorized only when a session and a matching on-chain receipt both exist

For any combination of {valid session or not} and {a Claim_Receipt or Bond_Escrow exists for that wallet and drop, or not}, the Gated Content Service releases the secret if and only if both a valid session and a matching Claim_Receipt exist; every other combination returns HTTP 403 with no secret material.

**Validates: Requirements 16.3, 16.4**

### Property 67: Decrypting an encrypted Gated_Secret always recovers the original, and any tampering is detected

For any Gated_Secret string, `decrypt(encrypt(secret))` equals `secret`, and flipping any single byte of the ciphertext, the authentication tag, or the associated drop-id data causes decryption to fail rather than return altered plaintext.

**Validates: Requirements 16.1**

### Property 68: A decrypted secret is released only when its hash matches the on-chain commitment

For any decrypted secret and any on-chain `gated_content_hash`, release proceeds if and only if `sha256(secret)` equals that hash; any mismatch is refused.

**Validates: Requirements 16.6**

### Property 69: A Drop feed card's displayed counts and supply always match the chain state it was built from, or the last-known snapshot on failure

For any `DropAccount` state, the rendered card's Humans Verified, Bots Blocked and supply-remaining figures equal `humans_verified_count`, `bots_blocked_count` and `max_supply - claimed_count` from that state; when the live read fails, the card instead shows the last stored snapshot together with its timestamp.

**Validates: Requirements 15.10, 17.2, 17.4**

### Property 70: The Bot Simulator scores exactly the requested wallets, with a bounded count, and never from a fixed or random score

For any 0 to 5 supplied real wallet addresses, the simulator scores exactly those addresses; for 0 supplied addresses it generates exactly 5 fresh key pairs and scores their public keys; for more than 5 supplied addresses it rejects the request; and for any mocked CoinGecko data, each row's displayed score equals `scoreWallet` applied to that row's stored derived inputs, never a literal or a call to a random-number function in the response path.

**Validates: Requirements 18.1, 18.3, 18.6**

### Property 71: A per-row simulator failure is isolated and does not stop the other rows

For any subset of the 5 simulated lookups failing, those rows render "Lookup unavailable" with a retry control while every non-failing row still renders its live result.

**Validates: Requirements 18.7**

### Property 72: The simulator's rate limit is exactly 1 run per minute and 10 runs per hour per IP

For any sequence of simulation request timestamps from one hashed IP, the number allowed in any 60-second window is at most 1 and the number allowed in any 3600-second window is at most 10, matching a reference sliding-window model.

**Validates: Requirements 18.8**

## Error Handling

### Error Taxonomy

| Layer            | Error type                         | Carries                                                                                                                  | Surfaces as                                                                                                                                                                                                                      |
| ---------------- | ---------------------------------- | ------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| SIWS             | `SiwsError`                        | `code`: `nonce_unknown`, `nonce_expired`, `nonce_used`, `nonce_wrong_wallet`, `signature_invalid`, `service_unavailable` | Auth.js `CredentialsSignin` subtype; mapped to plain copy client-side                                                                                                                                                            |
| CoinGecko client | `CgError`                          | `kind`, `status?`, `cgCode?`, `retryAfterSeconds?`, endpoint template (never the body or key)                            | `VerifyResult.status = 'unavailable' \| 'busy'`                                                                                                                                                                                  |
| Scorer           | `ScorerError`                      | `code`, `field`                                                                                                          | HTTP 500 only if reached with already-invalid derived inputs (should not happen; logged as a bug)                                                                                                                                |
| Store            | `StoreUnavailableError`            | `op`                                                                                                                     | `VerifyResult.status = 'unavailable', reason: 'store'`; claims and gated access fail closed                                                                                                                                      |
| Program (Anchor) | Anchor custom error (6000 to 6027) | Error code and name                                                                                                      | Transaction simulation failure surfaced by the wallet; the app pre-checks the common cases (sold out, already claimed, insufficient funds) before asking for a signature, so the program error is a backstop, not the primary UX |
| Route handlers   | `ApiError`                         | `code`, `status`, `requestId`                                                                                            | `{ message, requestId }` JSON body                                                                                                                                                                                               |
| Actions route    | `ActionError`                      | `message`                                                                                                                | `{ message }` per the Actions spec, with Vouch's header set always attached                                                                                                                                                      |

### Fail-Closed Rules

1. A database outage during sign-in, claim preparation, or gated-secret release always denies, with a distinct "service unavailable" message (R1.16, R16.3, R27.8, R27.15).
2. A CoinGecko outage during verification always withholds a score; it never substitutes a cached score from a different wallet or a default value (R5.5, R6.1).
3. An RPC outage during a chain read shows the last stored snapshot with its timestamp rather than blocking the page, except for claim and gated-secret paths, which fail closed because they gate money and secrets (R17.4 versus R16.3/R27.8).
4. A demo-mode flag or any other trust-relevant flag is read only from chain or from the server's own config; it is never accepted from a request body (R12.8).

### User-Facing Error Copy

Each `ApiError.code` maps to one line of plain English and a next step, defined once in `src/lib/copy.ts`:

| Code                       | Copy                                                                                      |
| -------------------------- | ----------------------------------------------------------------------------------------- |
| `invalid_wallet`           | "That doesn't look like a Solana wallet address. Check it and try again."                 |
| `verification_unavailable` | "We couldn't read this wallet's history just now, so no result was produced. [Try again]" |
| `busy`                     | "Vouch is busy right now. Try again in {n} seconds."                                      |
| `rate_limited`             | "Too many tries. Wait {n} seconds and try again."                                         |
| `already_claimed`          | "This wallet already claimed this drop."                                                  |
| `sold_out`                 | "This drop is sold out."                                                                  |
| `insufficient_funds`       | "Not enough test funds in this wallet for this claim."                                    |
| `service_unavailable`      | "We can't reach our database right now. Try again in a minute."                           |
| `bond_locked`              | "This deposit isn't refundable yet. Time remaining: {t}."                                 |

Every body includes `requestId` (R28.4), shown in small text as "Reference: {requestId}".

### Operator Alerts (R6.3, R28.5)

`log.alert({ event, code, note })` writes a structured line with `level: 'alert'`. Triggers: HTTP 401/403 or CoinGecko error codes 10002/10005/10010/10011; CoinGecko error rate over 20 percent across the last 5 minutes with at least 10 calls; remaining monthly credits under 20 percent; the Attester's secret key failing to load at boot. No alert line contains the API key, the Attester secret, or a full wallet address (only the 4-and-4 truncated form).

## Testing Strategy

### Test Types and Tools

| Type                        | Tool                                                                                    | Scope                                                                                                                    |
| --------------------------- | --------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------ |
| Unit (examples, edge cases) | Vitest                                                                                  | Threshold boundaries, error mapping, codecs, UI copy/accessibility rules                                                 |
| Property-based              | Vitest + fast-check                                                                     | The 72 properties above, over the pure TypeScript modules                                                                |
| Rust unit and property      | `cargo test` + `proptest`                                                               | `derive_requirements`, slug validator, checked-math helpers, bond/cashback math (mirrors TS properties 45 to 55 in Rust) |
| Anchor integration          | `anchor test` against `solana-test-validator`, then again against Devnet in CI          | Every instruction's happy path and rejection path listed in R29.4                                                        |
| API/route                   | Vitest with a mocked CoinGecko fetch and a test Postgres schema                         | Verify, claim/prepare, drops, actions, gated-secret, simulate routes                                                     |
| Smoke (live CoinGecko)      | Vitest, tagged `smoke`, run manually or on a schedule, never in the default `check` run | One known active mainnet wallet, one freshly generated wallet                                                            |
| Accessibility               | `vitest-axe` + `@testing-library/react`                                                 | Landing, create, drop, passport, connect pages and the claim flow                                                        |
| Secret-leak scan            | Vitest, parametrized over every route and every failure branch                          | Property 14                                                                                                              |

### Property Test Configuration

Each of the 72 properties in the Correctness Properties section becomes exactly one `fast-check` property test, configured with `numRuns: 100` at minimum (`fc.assert(fc.property(...), { numRuns: 100 })`), tagged with a comment immediately above the test:

```ts
// Feature: vouch, Property 18: For any valid ScorerInput, the returned score is an
// integer between 0 and 100 inclusive, and the returned verdict equals verdictFor(score).
test('score and verdict are always in bounds and consistent', () => {
  fc.assert(
    fc.property(arbScorerInput(), input => {
      const result = scoreWallet(input)
      expect(result.ok).toBe(true)
      if (result.ok) {
        expect(result.value.score).toBeGreaterThanOrEqual(0)
        expect(result.value.score).toBeLessThanOrEqual(100)
        expect(result.value.verdict).toBe(verdictFor(result.value.score))
      }
    }),
    { numRuns: 100 },
  )
})
```

Rust properties use `proptest!` with the default 256-case run (configurable to 100 minimum through `PROPTEST_CASES=100`), tagged with the same comment convention in a line above each `proptest!` block.

### Arbitraries (`tests/arbitraries.ts`)

Shared `fast-check` generators: `arbSolanaAddress`, `arbHolding`, `arbTransferEvent`, `arbTradeEvent`, `arbPnlStat`, `arbScorerInput` (composes the above and can target "organic", "bot-like" or "boundary" shapes through a weighted generator so CV and counterparty boundaries are exercised, not just typical inputs), `arbCgCallList`, `arbVerdict`, `arbDropType`, `arbOffer`. A `arbScorerInputNearCvBoundary` generator deliberately produces interval sequences whose exact rational CV sits on both sides of 0.15 to stress Property 20.

### Unit Test Boundaries (R29.2)

Explicit example tests, independent of the property tests above, cover: Liquid_Token counts of 0, 1, 2, 3, 4; CV of exactly 0.149 and exactly 0.15 (constructed from an exact interval sequence, not floats); counterparty counts of 2 and 3; total scores of 29, 30, 59 and 60 constructed directly from pillar values; and pillar sums that would be below 0 or above 100 before clamping.

### Anchor Test Matrix (R29.4)

`tests/vouch.ts` runs against a local validator in CI and against Devnet before each release tag. Cases: `create_drop` success and each of its four rejections; `claim_verified` at face value; `claim_verified` at surge with the pool increment verified by account balance; double-claim rejection; attestation rejection for wrong wallet, wrong drop, expired, wrong signer, and an altered `required_lamports`; `stake_humanity_bond` success and duplicate-escrow rejection; `refund_humanity_bond` early rejection, success after `warp_to_slot`-driven clock advance, and demo-mode success in a build compiled with `--features demo`; `claim_cashback` success, double-claim rejection, and the conservation check across a multi-claimant scenario; `withdraw_cashback` before and after the window; and `SoldOut` rejection at `max_supply`.

### API and Route Tests

Each route handler test mocks `fetch` to the CoinGecko base URL (never a live call) and uses a disposable Postgres schema (`DATABASE_URL` pointed at a test database created and migrated once per test run). Covered: 429 and 5xx paths return `unavailable` with no transaction or score; the budget-exhausted path returns `busy`; oversized and malformed bodies are rejected at the boundary (R24.4, R24.5); every route under test asserts Property 14 (no key leakage) on both its success and failure branches.

### Smoke Tests (R29.3)

`tests/smoke/coingecko.smoke.test.ts` is excluded from `bun run check` and run with `bun run test:smoke`. It skips with the message `"COINGECKO_API_KEY not set, skipping smoke test"` when the key is absent. Against a known historically active mainnet wallet it asserts the balances, transfers, trades and PnL responses match their zod schemas and the wallet does not score SUSPECTED_BOT. Against a freshly generated key pair it asserts empty or near-empty responses and a score that not higher than NEW_EXPLORER's upper bound would suggest for an account with no history (documented as an expected, not strict, ordering check, since an adversarial fresh wallet is out of scope for this test).

### One Command (R29.8)

```bash
bun run check   # eslint && tsc --noEmit && vitest run
```

CI additionally runs `cargo test` and `anchor test` in the `programs/vouch` job, and `test:smoke` only on a manual workflow dispatch (never blocking a PR, since it depends on live external data and a funded key). The required Replay, Round-trip, Determinism and Bounds properties (R29.9) are Properties 35, 23, 17 and 18 above, and run inside the default `bun run check` since they need no live network.

### Accessibility Tests

`vitest-axe` runs against the rendered HTML of `/`, `/create`, `/drop/[slug]` (with a seeded test Drop), `/passport` (with a seeded session) and `/connect`, asserting zero violations at the `wcag2a` and `wcag2aa` rule sets. A manual keyboard-only pass of the claim flow and the Proof_Drawer is a release checklist item, not an automated test, since full keyboard-trap detection across async states is unreliable to automate well in the build window.

## Build Order and Risk Register

### Build Order

The order protects a working 3-minute demo at every milestone: after Phase 2 there is a working score; after Phase 4 there is a working claim; after Phase 6 there is a working Blink. Anything past Phase 7 is enhancement.

| Phase                              | Deliverable                                                                                                                                   | Depends on       |
| ---------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------- | ---------------- |
| 1. Foundation                      | Fix the 15 repository defects; `prisma/schema.prisma`; SIWS sign-in; `env.ts`/`assertEnv`; `proxy.ts` matcher; CI running `bun run check`     | Nothing          |
| 2. Scorer core                     | `entropy-scorer.ts` with all pillars and the audit trail; full property suite (Properties 17 to 28)                                           | Phase 1 types    |
| 3. CoinGecko client                | `coingecko.ts`, zod schemas, budget, retry; `verify.ts` wired to a fake scorer-only UI page for manual sanity checks                          | Phase 1, 2       |
| 4. Anchor program v1               | `initialize_config`, `set_attester`, `create_drop`, `claim_verified` (face value only), attestation verification                              | Phase 1          |
| 5. Web claim, happy path           | `/drop/[slug]`, `/api/verify`, `/api/claim/prepare`, `/api/claim/confirm`, `VouchPassCard`; face-value Human claim works end to end on Devnet | Phase 2, 3, 4    |
| 6. Surge, bond, policy             | `decideOffer`, remaining program instructions (`stake_humanity_bond`, `refund_humanity_bond`), Passport bonds list                            | Phase 5          |
| 7. Blinks                          | `actions.json`, Actions route, header set, dial.to verification                                                                               | Phase 5, 6       |
| 8. Create flow                     | `/create`, image upload, Gated Content Service, Waitlist drops                                                                                | Phase 5          |
| 9. Proof and trust surfacing       | Proof_Drawer, attribution placement, plain-status copy lint, consent dialog                                                                   | Phase 2, 3, 5    |
| 10. Bot Simulator                  | `/api/simulate`, UI rows                                                                                                                      | Phase 2, 3       |
| 11. Cashback                       | `close_drop`, `claim_cashback`, `withdraw_cashback`, UI                                                                                       | Phase 6, 7       |
| 12. Widget and referrals           | Reputation widget, referral issue/consume                                                                                                     | Phase 5, 6       |
| 13. Pay-with-any-token quoting     | Token price endpoint, quote UI                                                                                                                | Phase 5          |
| 14. Observability, privacy, polish | Health endpoint, structured logs, delete-my-data, accessibility pass, README, demo video                                                      | All prior phases |

### Risk Register

| #   | Risk                                                                                                                                  | Likelihood | Impact                                | Mitigation                                                                                                                                                                                             | Cut if time runs out                                                                                                                       |
| --- | ------------------------------------------------------------------------------------------------------------------------------------- | ---------- | ------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------ |
| 1   | Analyst-plan CoinGecko key access form (deadline 12 Dec) is not approved in time                                                      | Medium     | High, blocks everything               | Apply on day 1; build the scorer against recorded fixture responses in parallel so logic is ready the moment the key works                                                                             | Not cuttable; this is the product. If it slips, fall back to a visibly labeled "fixture mode" for the demo only, never for the submission. |
| 2   | Anchor/web3.js version drift (`npm install` resolving to v3) breaks the client or the Anchor TS tests                                 | Medium     | High                                  | Pin exact versions on day 1 (DD-2); lockfile committed early; CI fails fast on a version mismatch                                                                                                      | N/A, this is a day-1 guard                                                                                                                 |
| 3   | ed25519 precompile introspection offsets are subtly wrong, so attestations silently fail or, worse, are spoofable                     | Low-Medium | High (security)                       | Write the Anchor tamper tests (wrong wallet, wrong drop, expired, wrong signer, altered amount) before the happy path; code review the offset constants against the struct in `solana_ed25519_program` | Not cuttable                                                                                                                               |
| 4   | CoinGecko rate limits or latency make the 10-second p95 unreachable                                                                   | Medium     | Medium                                | Parallel fetch, 8 s per-request timeout, budget headroom (300 of 500 rpm); measure real latency in Phase 3 and adjust the deadline constant                                                            | Relax the UI promise to "usually under 10 seconds" and keep functioning; never fake a faster result                                        |
| 5   | Cashback and referrals add program and UI surface late in the window                                                                  | Medium     | Low to Medium                         | Build order places them in Phases 11 to 12, after the demo path is solid                                                                                                                               | Cut first: ship without cashback and referrals; NEW_EXPLORER always uses the bond path; document as a limitation                           |
| 6   | Pay-with-any-token quoting needs extra token-price plumbing with limited demo value                                                   | Low        | Low                                   | Isolated to Phase 13 behind `tokenQuotingEnabled`                                                                                                                                                      | Cut second: disable by default, keep the Devnet SOL settlement story, mention it as a stretch feature in the README                        |
| 7   | Reputation widget (third-party embed, CSP, origin allow-list) is a second product surface                                             | Medium     | Low to Medium                         | Reuses the SIWS flow and verify pipeline; isolated to Phase 12                                                                                                                                         | Cut third: ship the widget as a documented component without a live third-party embed demo, or omit the embed page and keep only the API   |
| 8   | Bot Simulator could tempt a shortcut into canned results under time pressure                                                          | Low        | High (eligibility risk, R18.6, R33.4) | Property 70 and 18.6 in CI; code review checklist item: no literal numbers in the simulator response path                                                                                              | Cut the simulator's UI polish before ever faking a number; a plain table is enough                                                         |
| 9   | Dynamic bond sizing (R4.11, A6) has no clear data source and limited time                                                             | Medium     | Low                                   | Deferred per G-11; the schema and program have no field for it                                                                                                                                         | Already cut from v1; add only if every other phase finishes early                                                                          |
| 10  | Accessibility (WCAG 2.2 AA) pass is squeezed to the end                                                                               | Medium     | Medium                                | `vitest-axe` runs from Phase 5 onward on every new page, not only at the end                                                                                                                           | Do not cut; fix violations as they are introduced instead of batching them                                                                 |
| 11  | CSP strategy (static, `unsafe-inline`) is weaker than a nonce-based policy                                                            | Accepted   | Low to Medium                         | Documented in Key Decisions (DD-14) and the README; revisit only if cacheComponents gains a per-request static+nonce pattern before submission                                                         | Accepted risk, not a cut                                                                                                                   |
| 12  | Demo video and README (R30) are easy to leave for the last day                                                                        | High       | High (disqualifying if missing)       | Phase 14 is scheduled with fixed days before the 15 Dec 23:59 UTC deadline; the script in R30.11 is written once the happy paths in Phases 5 to 7 exist, then rehearsed                                | Not cuttable; if other phases slip, cut Phases 11 to 13 to protect this phase's time                                                       |
| 13  | `cacheComponents` prerendering a page that accidentally reads `cookies()`/`headers()` at the top of a tree, blocking the static shell | Medium     | Low (performance, not correctness)    | Follow the "maximize the static shell" pattern from the Next.js docs: push `auth()`/`cookies()` reads down to leaf Server Components wrapped in `<Suspense>`                                           | Not a submission blocker; fix opportunistically                                                                                            |

### Demo Script Alignment (R30.11)

The build order's Phases 5 through 7 produce, in this sequence, every beat of the 3-minute story: a human wallet claim (Phase 5), a fresh-wallet bond or surge (Phase 6), the Proof_Drawer (Phase 9, pulled forward enough to be ready for rehearsal), and the Blink on dial.to (Phase 7). Rehearsal happens as soon as Phase 9 lands, not only in Phase 14.

## Requirement Traceability

| Requirement                                  | Design section(s)                                                                  |
| -------------------------------------------- | ---------------------------------------------------------------------------------- |
| R1 Gasless Wallet Sign-In                    | Authentication: Sign-In With Solana; Properties 1 to 7                             |
| R2 CoinGecko Wallet Data Retrieval           | CoinGecko Client; Research Findings; Properties 8 to 16                            |
| R3 Deterministic Entropy Scoring             | Scorer; Properties 17 to 28                                                        |
| R4 Verdict Tiers and Access Policy           | Shared Policy Constants; Offer Policy; Properties 29 to 31                         |
| R5 Verifiable Proof                          | Response Hashing; Proof Drawer; Properties 32 to 35                                |
| R6 Resilience, Caching, Rate-Limit Budgeting | Retry and Degradation; Budget; Verification Pipeline diagram; Properties 36 to 42  |
| R7 Server Attestation and Trust Model        | Attestation and Transaction Builder; Attestation Verification; Properties 43 to 45 |
| R8 Drop State on Chain                       | Anchor Program accounts and `create_drop`; Property 46, 47                         |
| R9 Claims and Surge Pricing                  | `claim_verified` flow; Property 48, 49                                             |
| R10 Humanity Bond                            | `stake_humanity_bond`/`refund_humanity_bond`; Property 50 to 52                    |
| R11 Cashback Pool Distribution               | `close_drop`/`claim_cashback`/`withdraw_cashback`; Property 53 to 55               |
| R12 Demo Fast-Unlock Safety                  | Demo Gating; Property 56                                                           |
| R13 Solana Actions and Blinks                | Actions and Blinks section; Property 57 to 60                                      |
| R14 Drop Creation                            | Other Route Handlers (`/api/drops*`); Create page; Property 61 to 65               |
| R15 Drop Page and One-Tap Claim              | UI Design, Claim State Machine; Property 69                                        |
| R16 Gated Secret Protection                  | Gated Content Service; Property 14, 66 to 68                                       |
| R17 Landing Page and Live Drops Feed         | Pages table, Cache Components Rules; Property 69                                   |
| R18 Honest Bot Simulator                     | Bot Simulator API and Design; Property 70 to 72                                    |
| R19 Passport                                 | Pages table; Data Models retention                                                 |
| R20 Reputation Widget                        | Reputation Widget section                                                          |
| R21 Pay-With-Any-Token Quoting               | CoinGecko Client `getTokenPrices`; Risk Register #6                                |
| R22 CoinGecko Attribution                    | Required Statements and Attribution Placement; Research Findings                   |
| R23 Privacy and Consent                      | Retention; Delete-my-data; Consent dialog                                          |
| R24 Abuse Resistance                         | Other Route Handlers; rate limiting throughout                                     |
| R25 Secrets and Repository Hygiene           | Defects table; Environment Variables; Property 7, 14                               |
| R26 Consumer UX, Accessibility               | Plain-English Copy Rules; Accessibility; Testing Strategy                          |
| R27 Persistence Durability                   | Persistence Helpers; Data Models; Migrations Workflow                              |
| R28 Observability                            | Operator Alerts; `/api/health`; `VerificationEvent` model                          |
| R29 Testing                                  | Testing Strategy section in full                                                   |
| R30 Submission, README, Track Alignment      | Build Order and Risk Register; Demo Script Alignment                               |
| R31 Stack, Networks, Developer Tooling       | Key Decisions; Dual-Network Rule; Research Findings                                |
| R32 Computed Labels Are Vouch's Own          | Plain Status; Proof Drawer groups; Required Statements                             |
| R33 Eligibility and Product Positioning      | Risk Register #8; honest Bot Simulator design                                      |
| R34 Current Repo State                       | Defects Found in the Current Repository table                                      |

## Open Assumptions Carried Into Implementation

These extend the requirements document's own Assumptions and Discrepancies list (A1 to A28) with items surfaced while writing this design. Each should be confirmed against a live key or live client before Phase 3/4 code is relied upon in the demo.

- **A-1**: `from`/`to` on the transfers and trades endpoints accept either an ISO string or a Unix timestamp; this design always sends ISO `YYYY-MM-DDTHH:MM` in UTC, which the docs call the most compatible form (G-7). **Confirmed live (task 14.3):** the wallet endpoints accept ISO `YYYY-MM-DDTHH:MM` for `from` and `to` (HTTP 200 on transfers and trades). The UTC interpretation itself was not separately measured.
- **A-2**: Balances pagination is by `page`/`per_page` (not cursor) per the live docs, which differs from the Requirements' earlier cursor assumption for balances; transfers and trades are cursor-based. The CoinGecko Client table above reflects the verified behavior.
- **A-3**: Behavior for a wallet CoinGecko has never indexed (brand-new key pair) on the wallet endpoints (empty array vs. 404) is not confirmed from the docs alone; the Bot Simulator's "generate 5 fresh key pairs" path (R18.1) depends on this. **Confirmed live (task 14.3):** unseen wallets return HTTP 200 with empty data, not 404, so the 404-to-empty mapping is not needed for this case.
- **A-4**: The exact JSON error envelope (`error.status.error_code` vs. a top-level `error_code`) for CoinGecko error responses is inferred from the general docs structure, not captured verbatim in the wallet endpoint pages fetched. `cgCode` extraction uses a tolerant regex rather than a fixed path for this reason.
- **A-5**: The `networks=solana` support on `token_price` plural-address endpoint was confirmed generically for `/onchain/simple/networks/{network}/token_price/{addresses}`; Solana-specific examples were not retrieved live. Confirm with a live Solana address before Phase 13.
- **A-6**: The Action spec version string to publish in `X-Action-Version` could not be pinned to an exact number from official sources beyond the `actions-spec` package being labeled "v2.0" in its own header comment; `2.0` is used until the installed `@solana/actions` or `@solana/actions-spec` package's own version constant is checked at install time, at which point `ACTION_VERSION` should be set to match it exactly.
- **A-7**: The exact dial.to URL query form for an unregistered Devnet action (`https://dial.to/devnet?action=...` versus a different path) was not independently verified against dial.to's own docs within this research pass; verify directly against dial.to before recording it in the README and demo script.
- **A-8**: Exact current `@solana/wallet-adapter-react`/`-base`/`-react-ui` version numbers compatible with React 19 and `@solana/web3.js` 1.99 were not pinned from a live registry query in this pass; resolve at scaffold time and commit the lockfile.
- **A-9**: Prisma Postgres may not support `prisma migrate dev`'s shadow-database requirement on the free tier; the Migrations Workflow section gives a `migrate diff --from-empty` fallback to be used if the first `migrate dev` run fails for this reason.

### Live Findings (task 14.3)

- **CoinGecko PnL totals**: `total_realized_pnl_usd` and `total_unrealized_pnl_usd` are numbers for empty wallets and strings otherwise. The zod schema accepts both.
- **CoinGecko plan**: `/key` reports plan "Other" with 500 rpm and 500,000 monthly credits.
- **Verify latency**: a fresh wallet's verify takes about 4.4 s for 4 calls. A very active wallet (`mveQ2L…`) can hit the 9.5 s deadline on `/transfers`.
- **Devnet program format**: Devnet now requires SBPFv3 programs (SIMD-0500). The `anchor build` output of 0.31.1 is rejected. The program is built with Agave 4.3.0 `cargo-build-sbf --arch v3`.
- **RPC rate limits**: the public Devnet RPC returns 429s with retries of about 12 s. The app uses Alchemy Devnet through a same-origin `/api/rpc` proxy.
- **Phantom and compute budget**: Phantom inserts ComputeBudget instructions before the program's own. The program locates the ed25519 instruction relative to the current instruction, not at a fixed index. Fixed and upgraded on Devnet (signature `3WApU2vZ1LZHYXcbjmRka3n5bBmxc4qC1V2CwPaxF3S5nLb39wx2voamhx1hf7f6VLf4w6ANXi2hpNWU2HxvppSx`).
- **SIWS**: Phantom requires the message domain to include the port (`localhost:3000`). Auth.js passes `csrfToken` and `callbackUrl` to `authorize`, so the credentials schema is not strict.
- **Stale transactions**: a blockhash lives about 60 to 90 s and an attestation TTL is 120 s. The transaction is built at Approve time and simulated server-side first.
- **End-to-end web claim (live)**: wallet `2r7qAPX1JCPphXpvjnMH3jqQCUhBtKDCuR1R4G5iHC9W`, score 5, SUSPECTED_BOT, SURGE 0.01 SOL on `demo-drop`. The pass was shown, counts 98/100, bots blocked 2.
- **A-6, A-7**: not covered by these live tests; still open.
