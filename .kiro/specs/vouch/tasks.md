# Implementation Plan: Vouch

## Overview

This plan builds Vouch in the order set by the design's Build Order and Risk Register, aimed at the submission deadline of 15 Dec 2026, 23:59 UTC. The order protects the 3-minute demo story.

- A working score exists after Task 8 (auth, scorer, live CoinGecko verification).
- A working Devnet claim exists after Task 11 (Anchor program, web claim).
- A working Blink exists after Task 13, and Task 15 is the end-to-end slice gate (auth, scorer, Blink claim on Devnet).
- Create flow, proof surfacing, Bot Simulator and hardening follow (Tasks 16 to 19).
- Cut-first features come last and every sub-task in them is optional (Tasks 21 to 24): cashback, referrals, the embeddable widget and token quoting.
- README, manual release steps and the final audit close the plan (Tasks 26 to 29).

Conventions used by every task:

- Language and stack: TypeScript (Next.js 16.5, App Router, `cacheComponents`), Rust (Anchor 0.31.1) for the program. Read the relevant guide in `node_modules/next/dist/docs/` before writing code that uses a Next.js API (AGENTS.md, R31.1).
- Property tests live one per file at `tests/properties/pNN.test.ts` (TypeScript, Vitest + fast-check, `numRuns: 100`) or `programs/vouch/tests/pNN_*.rs` (Rust, `proptest`). Each file starts with the comment `// Feature: vouch, Property N: <text>`. One file per property means parallel tasks never write the same file.
- Workspace rules: never use `/tmp` or any path outside the repository. Scratch files go only under `./.tmp/` (gitignored). Use `web_fetch`, not `curl`. Prefer file tools over shell commands.
- Tasks titled **MANUAL** are human-only. The orchestrator MUST NOT try to run them. It should list them for the user and continue with code tasks. Code tasks that need a live key, funded wallet or deployed program say so and skip live steps with a clear message.

## Tasks

- [x] 1. Repository hygiene, environment and tooling
  - [x] 1.1 Fix `.gitignore`
    - Keep the existing `.env*` rule and add `!.env.example` after it.
    - Add `.tmp/`, `src/generated/prisma/`, `target/`, `.anchor/`, `test-ledger/`, `node_modules/` and `.next/` if missing.
    - Do not ignore `public/actions.json`, `prisma/migrations/` or `Cargo.lock`.
    - _Requirements: 25.1, 25.2, 25.9, 27.12_

  - [x] 1.2 Create `.env.example`
    - List every variable name with a placeholder value and no real secret: `DATABASE_URL`, `DATABASE_POOL_MAX`, `AUTH_SECRET`, `AUTH_URL`, `AUTH_ALLOWED_DOMAINS`, `COINGECKO_API_KEY`, `CG_BUDGET_PER_MINUTE`, `CG_FRESHNESS_SECONDS`, `CG_MAX_PAGES`, `ATTESTER_SECRET_KEY`, `GATED_SECRET_KEY`, `NEXT_PUBLIC_VOUCH_PROGRAM_ID`, `NEXT_PUBLIC_SOLANA_RPC_URL`, `NEXT_PUBLIC_SOLANA_CLUSTER`, `HEALTH_TOKEN`, `CRON_SECRET`.
    - Add one comment line per variable. Use `COINGECKO_API_KEY`, never `COINGECKO_PRO_API_KEY`. Only public values use the `NEXT_PUBLIC_` prefix.
    - _Requirements: 25.1, 25.3, 25.5, 30.14_

  - [x] 1.3 Add and pin dependencies and scripts in `package.json`
    - Add `@solana/web3.js@^1.99.0`, `@coral-xyz/anchor@0.31.x`, `@solana/wallet-adapter-base`, `-react`, `-react-ui`, `-wallets`, `@solana/actions-spec`, `tweetnacl`, `bs58`, `zod`, `qrcode`, `server-only`.
    - Add dev dependencies `vitest`, `fast-check`, `vitest-axe`, `@testing-library/react`, `jsdom`.
    - Add scripts `check` (`eslint . && tsc --noEmit && vitest run`), `test`, `test:smoke`. Do not add Prisma packages here (Task 3.1 pins them).
    - Resolve wallet-adapter versions compatible with React 19 and web3.js 1.99 (A-8). Do not run an install; the operator installs and commits the lockfile.
    - _Requirements: 29.8, 31.3, DD-2, DD-12_

  - [x] 1.4 Fix `tsconfig.json`, add Vitest config and CI
    - Add `.agents`, `.tmp`, `programs`, `target`, `tests/smoke` to `exclude` in `tsconfig.json` so they are not type-checked.
    - Create `vitest.config.ts` with the `@/` alias, `jsdom` for component tests, and the `smoke` tag excluded from the default run.
    - Create `.github/workflows/ci.yml` running `bun run check` on pull requests, plus a `programs/vouch` job running `cargo test` and `anchor test`. Smoke tests run only on manual dispatch.
    - _Requirements: 25.8, 29.8, 34.5_

  - [x] 1.5 Implement `env.ts`, `assertEnv`, `instrumentation.ts`, `log.ts` and `request.ts`
    - `src/lib/env.ts`: zod-validated typed `env()` and `assertEnv(source)` that throws a message naming each missing variable and never its value.
    - `src/instrumentation.ts`: call `assertEnv` at server start; fail if `AUTH_SECRET` or `DATABASE_URL` is missing.
    - `src/lib/log.ts`: structured JSON logger with `info`, `warn`, `error`, `alert`. Truncate wallets to first 4 and last 4 characters. Never log headers, key material or response bodies.
    - `src/lib/request.ts`: request id generation (call `await connection()` first), `ApiError` with `code`, `status`, `requestId`, and a JSON error helper that includes `requestId`.
    - _Requirements: 1.15, 25.4, 25.7, 28.1, 28.2, 28.4_

  - [x] 1.6 Write property test for missing environment variables
    - **Property 7: A missing environment variable is named, never valued**
    - **Validates: Requirements 1.15, 25.4**

  - [x] 1.7 Add shared policy, canonical JSON and copy modules
    - `src/lib/policy.ts`: the `POLICY` constants exactly as in the design (thresholds 60 and 30, bond and surge amounts, TTLs, CV rational constants, window seconds).
    - `src/lib/canonical-json.ts`: stable key-order serializer used for audit trails and proofs.
    - `src/lib/copy.ts`: the full error-copy table from the design (`invalid_wallet`, `verification_unavailable`, `busy`, `rate_limited`, `already_claimed`, `sold_out`, `insufficient_funds`, `service_unavailable`, `bond_locked`) and the SIWS error messages (`nonce_unknown`, `nonce_expired`, `nonce_used`, `nonce_wrong_wallet`, `signature_invalid`, `service_unavailable`). Plain English only.
    - _Requirements: 4.13, 1.5, 1.16, 26.1, 26.7_

- [x] 2. MANUAL (human-only, do not execute): secrets, key access and toolchain
  - [x] 2.1 MANUAL: Rotate the exposed database credential
    - In the Prisma console, rotate the credential that was pasted into a chat session. Treat the old one as compromised.
    - Put the new `DATABASE_URL` only in `.env.local`. It must not appear in any spec or committed file.
    - _Requirements: 25.9, 25.10_

  - [x] 2.2 MANUAL: Confirm CoinGecko Analyst-plan key access
    - Confirm the Analyst-plan access form was approved (form deadline 12 Dec). Put the key in `.env.local` as `COINGECKO_API_KEY`.
    - Note the key expires 31 Dec 2026. If access slips, the build continues against fixtures; a fixture-mode demo must never be used for the submission.
    - _Requirements: 2.16, 30.12, Risk 1_

  - [x] 2.3 MANUAL: Generate local secrets
    - Generate `AUTH_SECRET`, `GATED_SECRET_KEY` (32 bytes) and the Attester ed25519 key pair. Store the secrets only in `.env.local`. Keep the Attester public key for Task 10.
    - _Requirements: 7.10, 16.1, 25.3_

  - [x] 2.4 MANUAL: Install the toolchain
    - Install Bun, Rust stable, Solana CLI 2.1.x and Anchor 0.31.1. Run `bun install` and commit the lockfile on day one (Risk 2).
    - _Requirements: 31.1, 31.3, Risk 2_

- [x] 3. Prisma 7 pin, config, schema, migrations and client
  - [x] 3.1 Pin Prisma 7 in `package.json`
    - Pin `prisma`, `@prisma/client` and `@prisma/adapter-pg` to one stable Prisma 7 line. Remove the Prisma 8 release candidate.
    - Replace the `postinstall` script (`prisma skills sync`) with `prisma generate`.
    - _Requirements: 27.9, 27.10, 27.12, 34.6_

  - [x] 3.2 Replace `prisma.config.ts`
    - Use `defineConfig` from `prisma/config` with the schema path, the migrations path and the datasource url read from `DATABASE_URL`. Remove the `definePrismaConfig` skills-only block.
    - _Requirements: 27.11, 34.1_

  - [x] 3.3 Write `prisma/schema.prisma`
    - Generator output `src/generated/prisma`. Models per the design's Data Models: `User` (unique `walletAddress`), `AuthNonce`, `Drop`, `VerificationProof` (with `source`, retention and derived inputs), `VerificationEvent`, `ClaimRecord`, `BondRecord`, `Referral`, `AttestationNonce`, rate-limit and budget counters, `DropImage` (`bytea`), `WidgetSite` and any lease or snapshot tables the design lists.
    - Add the indexes and unique constraints the design names (globally unique slug, unique nonce).
    - _Requirements: 27.1, 27.2, 27.5, 27.14, 34.1_

  - [x] 3.4 Create migrations
    - Commit versioned SQL under `prisma/migrations/`. If `prisma migrate dev` fails on the shadow-database requirement, use the `prisma migrate diff --from-empty` fallback (A-9).
    - Applying migrations to the hosted database is a manual step (Task 27.2).
    - _Requirements: 27.4, 27.7_

  - [x] 3.5 Implement the Prisma client singleton and DB result helper
    - `src/lib/prisma.ts` with `PrismaPg` adapter, one client per process, cached on `globalThis` in development, imported from `@/generated/prisma/client`.
    - `src/lib/db.ts` with `StoreUnavailableError`, `DbResult<T>` and `dbTry`. Delete `withTryCatch`.
    - Fix `src/lib/db-queries.ts`: single import path, remove the unused `Prisma` import, return `DbResult` so a database failure is never the same as "not found".
    - _Requirements: 27.13, 27.15, 27.8, 34.5, 34.6_

  - [x] 3.6 Write unit tests for `dbTry`
    - A thrown error yields `ok: false` with `StoreUnavailableError`. A missing row yields `ok: true` with `null`. No query text or values reach the log.
    - _Requirements: 27.15, 28.2_

- [x] 4. Sign-In With Solana authentication and `/connect`
  - [x] 4.1 Implement `safeCallbackPath`
    - `src/lib/safe-redirect.ts` exactly as in the design: same-origin path only, reject `//`, backslash, scheme and host.
    - _Requirements: 1.11_

  - [x] 4.2 Implement `src/lib/siws.ts`
    - `buildSignInMessage` (domain from `AUTH_URL`, never the `Host` header; statement in plain English), `issueNonce` (16 random bytes as 32 hex characters, expiry at most 5 minutes), `verifySignIn` following the `authorize` algorithm: zod parse, load nonce, wallet match, expiry, rebuild message, `tweetnacl` verify, then atomic consume with `updateMany`, then upsert `User`.
    - `SiwsError` extends `CredentialsSignin` with the six codes. A database error maps to `service_unavailable`, distinct from `signature_invalid`.
    - _Requirements: 1.1, 1.2, 1.3, 1.4, 1.5, 1.7, 1.16, 27.5_

  - [x] 4.3 Split auth config and fix the defects
    - `src/auth.config.ts`: `PUBLIC_EXACT`, `PUBLIC_PREFIX`, segment-bounded `isPublicPath`, `authorized` with optional chaining, `jwt` that copies only `id` and `walletAddress`, `session` callback, 24 hour JWT, pages pointing to `/connect`. No Prisma import.
    - `src/types/next-auth.d.ts`: typed `Session`, `User`, `JWT` as in the design.
    - Remove `/pay`, `/status` and the unused `JWT` import.
    - _Requirements: 1.6, 1.12, 1.13, 1.14, 34.3, 34.5_

  - [x] 4.4 Replace the credential check in `src/auth.ts` and rename the route directory
    - `NextAuth({ ...authConfig, providers: [Credentials(...)] })` calling `verifySignIn`. Reject a bare wallet address as a credential.
    - Rename `src/app/api/auth/[...next-auth]` to `[...nextauth]` and export `{ GET, POST }` from `handlers`.
    - _Requirements: 1.9, 1.10, 34.3, 34.4_

  - [x] 4.5 Update `src/proxy.ts`
    - `export const proxy = NextAuth(authConfig).auth` and the matcher from the design that excludes `api`, static assets, `actions.json`, `robots.txt`, `sitemap.xml` and `vouch-widget.js`.
    - _Requirements: 1.13, 1.14, 13.1_

  - [x] 4.6 Implement `POST /api/siws/nonce`
    - Validate the address, rate limit by IP (20 per minute), issue the nonce, return `{ nonce, message, expiresAt }`. A database outage returns "service unavailable", not "invalid".
    - _Requirements: 1.1, 1.16, 24.4, 24.5_

  - [x] 4.7 Build wallet providers and the `/connect` page
    - Wallet adapter provider (Wallet Standard auto-detect), server shell page and client `ConnectPanel` with the states idle, connecting, waiting for signature, verifying, signed in, error, and an `aria-live="polite"` region.
    - Heading "Prove you're a person, for free", the Ledger note, navigate with `safeCallbackPath(callbackUrl) ?? '/'`. Map `code` to plain copy from `copy.ts`.
    - _Requirements: 1.7, 26.4, 26.7, 26.8, 34.2_

  - [x] 4.8 Fix `src/app/actions.ts`
    - Add `getUserSession()`, `requireUserSession()`, `getUserId()` and `signOutAction()` (`signOut({ redirectTo: '/connect' })`). Every Server Action checks the session itself. Remove the unused `getBaseUrl`. Wire the wallet-disconnect handler to sign out.
    - _Requirements: 1.8, 1.12, 34.5_

  - [x] 4.9 Write property test for the sign-in message
    - **Property 1: Sign-in message contains every required field**
    - **Validates: Requirements 1.2**

  - [x] 4.10 Write property test for sign-in verification mutations
    - **Property 2: Sign-in verification accepts only an exact match and rejects every single-field mutation**
    - **Validates: Requirements 1.3, 1.5**

  - [x] 4.11 Write property test for bare-address credentials
    - **Property 3: A bare wallet address is never a valid credential**
    - **Validates: Requirements 1.9**

  - [x] 4.12 Write property test for safe callback paths
    - **Property 4: Safe callback paths are a closed set**
    - **Validates: Requirements 1.11**

  - [x] 4.13 Write property test for session callbacks
    - **Property 5: Session callbacks never throw and carry only the two allowed fields**
    - **Validates: Requirements 1.12**

  - [x] 4.14 Write property test for public-route matching
    - **Property 6: Public-route matching is segment-bounded**
    - **Validates: Requirements 1.13**

- [x] 5. Checkpoint A - Foundation complete
  - Ensure all tests pass, ask the user if questions arise.

- [x] 6. Entropy scorer (pure core)
  - [x] 6.1 Implement scorer types, input validation and Pillar 1
    - `src/lib/entropy-scorer.ts`: `ScorerInput`, `ScorerOutput`, typed `ScorerError` (code and field) for malformed timestamps, negative amounts and non-finite numbers. No clock, no randomness, no I/O.
    - Pillar 1 from the Liquid_Token count (0, 15, 25, 35). Merge native SOL (`11111111111111111111111111111111`) with wrapped SOL (`So11111111111111111111111111111111111111112`) so they count at most once. Holdings with null `value_usd` or reserve go to the audit trail's `unvalued` list.
    - _Requirements: 3.1, 3.2, 3.3, 3.19, 2.13, 2.14_

  - [x] 6.2 Create shared arbitraries
    - `tests/arbitraries.ts`: `arbSolanaAddress`, `arbHolding`, `arbTransferEvent`, `arbTradeEvent`, `arbPnlStat`, `arbScorerInput` (weighted organic, bot-like and boundary shapes), `arbScorerInputNearCvBoundary`, `arbCgCallList`, `arbVerdict`, `arbDropType`, `arbOffer`.
    - _Requirements: 29.1_

  - [x] 6.3 Implement Pillar 2
    - Integer seconds and BigInt sums. Exact rational CV test `400 * (m*Q - S^2) < 9 * S^2` for CV below 0.15. Fewer than 2 events gives 5. A documented monotone formula gives 5 to 35 with 3 or more unique counterparties, and 5 to 20 with fewer (A3).
    - _Requirements: 3.4, 3.5, 3.6, 3.7, 3.15_

  - [x] 6.4 Implement Pillar 3, clamping, verdict and the audit trail
    - Pillar 3 is the sum of three independent components: minus 20 for any anomalous trade, plus 15 for holding duration over 7 days, plus 15 for non-zero PnL across at least 2 distinct pools (epsilon from `POLICY`).
    - Final score is `clamp(round_half_up(P1+P2+P3), 0, 100)`. `verdictFor(score)` uses 60 and 30. The audit trail records every input metric, threshold result, raw and applied pillar values, the `clamped` flag and the verdict, serialized with canonical JSON.
    - _Requirements: 3.8, 3.9, 3.10, 3.11, 3.2_

  - [x] 6.5 Implement `plain-status.ts`
    - Map verdict and score to Plain_Status strings such as "Verified Human • Tier 1 Organic Member", "New Explorer • Tier 2", "Extra checks needed • Tier 3". No jargon.
    - _Requirements: 26.1, 26.2, 26.5_

  - [x] 6.6 Record test fixtures
    - Add `tests/fixtures/cg/` with recorded-shape CoinGecko wallet responses (balances, transfers, trades, PnL) for an organic wallet, a bot-like wallet and an empty wallet. Fixtures are used only in tests and never shown as live results.
    - _Requirements: 29.5, 33.4, Risk 1_

  - [x] 6.7 Write boundary unit tests
    - `tests/scorer.boundaries.test.ts`: 0, 1, 2, 3, 4 Liquid_Tokens; CV 0.149 and 0.15 from exact interval sequences; 2 and 3 unique counterparties; scores 29, 30, 59, 60; totals below 0 and above 100.
    - _Requirements: 29.2, 3.5, 3.6, 3.10_

  - [x] 6.8 Write property test for unvalued holdings
    - **Property 15: Nullable or unvalued holdings are never counted as liquid**
    - **Validates: Requirements 2.13**

  - [x] 6.9 Write property test for SOL and wrapped SOL
    - **Property 16: Native SOL and wrapped SOL never double-count as two liquid tokens**
    - **Validates: Requirements 2.14**

  - [x] 6.10 Write property test for scorer purity
    - **Property 17: The scorer is a pure, deterministic function of its input**
    - **Validates: Requirements 3.1, 3.13**

  - [x] 6.11 Write property test for score bounds
    - **Property 18: Score and verdict are always in bounds and mutually consistent**
    - **Validates: Requirements 3.2, 3.10, 3.12**

  - [x] 6.12 Write property test for Pillar 1
    - **Property 19: Pillar 1 follows the liquid-token count table exactly**
    - **Validates: Requirements 3.3**

  - [x] 6.13 Write property test for the Pillar 2 boundary
    - **Property 20: Pillar 2's floor and range conditions hold exactly at and around the boundary**
    - **Validates: Requirements 3.5, 3.6, 3.7**

  - [x] 6.14 Write property test for Pillar 3
    - **Property 21: Pillar 3 equals the sum of its three independent components**
    - **Validates: Requirements 3.8**

  - [x] 6.15 Write property test for clamping and rounding
    - **Property 22: The final score is the clamped, rounded sum of the three pillars**
    - **Validates: Requirements 3.9**

  - [x] 6.16 Write property test for the audit trail round trip
    - **Property 23: The audit trail is complete and serializes losslessly**
    - **Validates: Requirements 3.11, 3.18**

  - [x] 6.17 Write property test for liquid-token monotonicity
    - **Property 24: Adding a Liquid_Token never lowers the score**
    - **Validates: Requirements 3.14**

  - [x] 6.18 Write property test for counterparty monotonicity
    - **Property 25: Adding a unique counterparty never lowers Pillar 2**
    - **Validates: Requirements 3.15**

  - [x] 6.19 Write property test for anomalous-trade monotonicity
    - **Property 26: Flagging one more trade as anomalous never raises the score**
    - **Validates: Requirements 3.16**

  - [x] 6.20 Write property test for order independence
    - **Property 27: The score is independent of list order**
    - **Validates: Requirements 3.17**

  - [x] 6.21 Write property test for malformed input
    - **Property 28: Malformed input is rejected before any score is produced**
    - **Validates: Requirements 3.19**

- [x] 7. CoinGecko client, budget and verification pipeline
  - [x] 7.1 Write zod schemas
    - `src/lib/coingecko-schemas.ts` for balances, transfers, trades, PnL, token price, key usage and SOL price. Mark nullable fields as the CoinGecko docs state. A schema failure is a typed data error, never a default value.
    - _Requirements: 2.9, 2.13_

  - [x] 7.2 Implement the request budget
    - `src/lib/budget.ts`: Postgres fixed-window counter with atomic upsert, default 300 per minute (env-configurable), reserve per attempt including retries and 4xx and 5xx, and `retryAfterSeconds = 60 - secondsIntoWindow`.
    - _Requirements: 6.5, 6.6, 6.11, 27.2_

  - [x] 7.3 Implement rate limiting
    - `src/lib/rate-limit.ts`: Postgres fixed-window counters keyed by hashed IP or wallet, atomic upsert, 24 hour maximum counter lifetime, `Retry-After` value.
    - _Requirements: 24.1, 24.2, 23.3, 27.2_

  - [x] 7.4 Implement the CoinGecko request core
    - `src/lib/coingecko.ts` (`server-only`): base URL `https://pro-api.coingecko.com/api/v3`, header `x-cg-pro-api-key`, 8 second timeout, SHA-256 of the decoded body bytes before parsing, `CgCall` records without the key, `CgError` kinds, 429 handling with `Retry-After` and exponential backoff with jitter up to 2 retries, tolerant error-code extraction (A-4).
    - Alerts via `log.alert` for HTTP 401, 403 and codes 10002, 10005, 10010, 10011, for an error rate above 20 percent over 5 minutes, and for monthly credits under 20 percent (checked at most once per hour through `GET /key`).
    - Keep the 404-to-empty mapping disabled until A-3 is confirmed.
    - _Requirements: 2.1, 2.2, 2.12, 5.1, 5.6, 6.2, 6.3, 6.6, 6.10, 6.12, 28.5_

  - [x] 7.5 Implement the wallet endpoint methods
    - Balances (`networks=solana`, `reserve_in_usd_min=5000`, `value_usd_min=1`, page-based, null balance recomputed from `balance_raw`), transfers and trades (cursor-based, `include_anomalous=true`, `from` and `to` sent together, window `30 days minus 1 hour`, page cap default 3 with `truncated`), PnL (`networks=solana`), and `verifyFetch` running all four with `Promise.all` and a shared `AbortController`. Add `getSolUsd`.
    - _Requirements: 2.3, 2.4, 2.5, 2.6, 2.7, 2.8, 2.10, 6.9, 21.5_

  - [x] 7.6 Derive scorer input from parsed responses
    - `src/lib/derive-inputs.ts`: convert parsed CoinGecko data into `ScorerInput` (liquid holdings, event timestamps, counterparties, anomalous flags, holding duration, distinct pools with non-zero PnL). Record in the audit trail any metric that could not be derived, shown later as "Not available".
    - _Requirements: 5.4, 5.5, 3.8, 3.1_

  - [x] 7.7 Implement the `verifyWallet` pipeline
    - `src/lib/verify.ts`: validate the 32-byte base58 key before any call, rate limit, reuse a proof within the freshness window (default 10 minutes), a per-wallet lease so concurrent callers share one call set (poll up to 10 seconds), budget check, fetch, hash, parse, derive, score, store proof and `VerificationEvent`, delete expired snapshots on each write.
    - Return `unavailable` or `busy` with no score on any failure. Never return a score from another wallet or a default. Source `SIMULATOR` proofs retain 24 hours.
    - _Requirements: 2.11, 5.1, 5.7, 6.1, 6.7, 6.8, 6.11, 23.2, 23.3, 28.1_

  - [x] 7.8 Implement `POST /api/verify`
    - Zod schema with unknown fields rejected, 8 KB body limit, session required, request id in every error, response shape identical for known and unknown wallets, includes the proof summary and the plain status.
    - _Requirements: 24.3, 24.4, 24.5, 24.8, 28.4, 26.10_

  - [x] 7.9 Write the live smoke test
    - `tests/smoke/coingecko.smoke.test.ts`: a known active wallet (not SUSPECTED_BOT) and a fresh generated wallet. Skip with "COINGECKO_API_KEY not set, skipping smoke test" when the key is absent. Use it to confirm A-1 and A-3 and record the results. Excluded from `bun run check`.
    - _Requirements: 29.3_

  - [x] 7.10 Write property test for request builders
    - **Property 8: Every wallet request is well-formed and key-bearing**
    - **Validates: Requirements 2.1, 2.3, 2.6**

  - [x] 7.11 Write property test for pagination
    - **Property 9: Pagination follows the cursor until null or the cap, and truncation is reported correctly**
    - **Validates: Requirements 2.4, 2.5, 6.9**

  - [x] 7.12 Write property test for balance recomputation
    - **Property 10: Null balance is recomputed from the raw amount**
    - **Validates: Requirements 2.7**

  - [x] 7.13 Write property test for the history window
    - **Property 11: The history window is well-formed and within the 30-day limit**
    - **Validates: Requirements 2.8**

  - [x] 7.14 Write property test for schema failures
    - **Property 12: A response that fails schema validation is never silently defaulted**
    - **Validates: Requirements 2.9**

  - [x] 7.15 Write property test for response hashing
    - **Property 34: The response hash is computed over the exact bytes, before parsing**
    - **Validates: Requirements 5.6**

  - [x] 7.16 Write property test for retry and backoff
    - **Property 37: Retry-After and backoff are honored and bounded to 2 attempts**
    - **Validates: Requirements 6.2**

  - [x] 7.17 Write property test for budget accounting
    - **Property 38: Every reserved call counts against the budget regardless of outcome**
    - **Validates: Requirements 6.6**

  - [x] 7.18 Write property test for the busy retry-after figure
    - **Property 41: The busy retry-after figure is always the exact seconds to the next window boundary**
    - **Validates: Requirements 6.11**

  - [x] 7.19 Write property test for the monthly-credit check
    - **Property 42: The monthly-credit check is rate-limited and its warning threshold is exact**
    - **Validates: Requirements 6.12**

  - [x] 7.20 Write property test for invalid wallet rejection
    - **Property 13: An invalid wallet address is rejected before any network call**
    - **Validates: Requirements 2.11**

  - [x] 7.21 Write property test for failure handling
    - **Property 36: Any CoinGecko failure yields "unavailable" with no score, for every failure kind**
    - **Validates: Requirements 6.1**

  - [x] 7.22 Write property test for proof reuse
    - **Property 39: Proof reuse is exactly the freshness-window predicate**
    - **Validates: Requirements 6.7**

  - [x] 7.23 Write property test for concurrent verification
    - **Property 40: Concurrent verifications for one wallet collapse into one call set**
    - **Validates: Requirements 6.8**

  - [x] 7.24 Write property test for score replay
    - **Property 35: Replaying the scorer on stored derived inputs reproduces the stored score**
    - **Validates: Requirements 5.8, 29.9**

  - [x] 7.25 Write property test for key non-disclosure
    - **Property 14: The API key never appears in any observable output**
    - Cover responses, stored proofs, audit trails, log lines and thrown errors for success and every failure kind. Later tasks extend coverage through the route sweep in Task 19.5.
    - **Validates: Requirements 2.12, 7.10, 13.14, 16.2, 29.6**

- [x] 8. Checkpoint B - Live score works end to end
  - Ensure all tests pass, ask the user if questions arise.

- [x] 9. Anchor program v1, attestation and offer policy
  - [x] 9.1 Scaffold the Anchor workspace
    - `Anchor.toml`, root `Cargo.toml`, `programs/vouch/Cargo.toml` with the `demo` feature (off by default) and a build guard that fails a Mainnet build when `demo` is enabled.
    - `constants.rs` mirroring `POLICY`, `errors.rs` (codes 6000 to 6027), `state.rs` (`ProgramConfig`, `DropAccount`, `ClaimReceipt`, `BondEscrow`), `events.rs`, `math.rs` (checked arithmetic helpers, slug validator, unlock timestamp), skeleton `lib.rs`.
    - _Requirements: 8.2, 8.7, 12.1, 12.4, 12.5, 4.13_

  - [x] 9.2 Implement attestation verification in Rust
    - `attestation.rs`: the 148-byte little-endian layout, ed25519 precompile introspection with exact offset checks (all instruction indexes must point to the same instruction, canonical offsets only), signer equals Program_Config attester, wallet equals transaction signer, Drop matches, `expiry - issued_at <= 120`, not expired by the on-chain clock, cluster byte.
    - `derive_requirements(verdict, drop_type, price_class, base_price)` implementing the policy table, rejecting values not in the table.
    - _Requirements: 7.3, 7.4, 7.5, 7.6, 7.2, 7.7_

  - [x] 9.3 Implement config and drop instructions
    - `initialize_config`, `set_attester` (authority only), `set_demo_mode` (authority only), `create_drop` (slug 1 to 32 bytes of lowercase letters, digits and hyphen, `drop_type` 0 or 1, `max_supply > 0`, duplicate rejected, Waitlist base price 0, Event pass at least 1,000,000 lamports). Wire into `lib.rs`.
    - _Requirements: 8.1, 8.2, 8.3, 8.4, 8.5, 7.9, 12.3, G-4_

  - [x] 9.4 Implement `claim_verified` (face value)
    - Create the `ClaimReceipt` PDA `[b"claim", drop, user]`, transfer `base_price_lamports` to the creator, increment `claimed_count`, reject at `max_supply`, reject a second claim, derive the amount from the attestation and ignore client-supplied money values.
    - _Requirements: 9.1, 9.2, 9.3, 9.5, 9.7, 8.6, 7.5, 7.7_

  - [x] 9.5 Implement the TypeScript attestation module
    - `src/lib/attestation.ts`: `encodeAttestation`, `decodeAttestation` (exactly 148 bytes), Attester signing with `tweetnacl`, nonce recorded in `AttestationNonce` (a second issue with the same nonce is refused), TTL at most 120 seconds, the ed25519 precompile instruction builder. The Attester secret loads only server-side, and a load failure raises an alert.
    - _Requirements: 7.1, 7.2, 7.8, 7.10_

  - [x] 9.6 Implement the offer policy and slug validator
    - `src/lib/offer.ts` with `decideOffer(verdict, dropType, basePrice, referralValid)` returning price class, required lamports and the program instruction list per the policy table (surge only for SUSPECTED_BOT on an Event pass). Create `tests/fixtures/offer-table.json` shared with the Anchor tests.
    - `src/lib/slug.ts`: slug validator matching the Rust rule.
    - _Requirements: 4.1, 4.2, 4.3, 4.4, 4.5, 4.6, 4.7, 8.3_

  - [x] 9.7 Write Anchor tests for v1
    - `tests/vouch.ts`, tamper tests first: wrong wallet, wrong Drop, expired, wrong signer, altered `required_lamports`, offset tricks. Then `create_drop` success and each rejection, face-value claim, double-claim rejection and sold-out rejection. Read `tests/fixtures/offer-table.json`.
    - _Requirements: 29.4, 7.4, 7.5, 8.3, 8.4, 8.5, 9.2, 8.6, Risk 3_

  - [x] 9.8 Generate the IDL and implement `solana.ts` and `program-client.ts`
    - Run `anchor build` to produce the IDL. `src/lib/solana.ts`: Devnet connection, PDA derivation, `getAccountInfo` readers, balance check. `src/lib/program-client.ts`: typed account fetchers and instruction builders for `create_drop` and `claim_verified`.
    - _Requirements: 8.8, 9.9, 31.3, 31.4_

  - [x] 9.9 Write property test for the offer table
    - **Property 29: The access offer is exactly the policy table, for every verdict and drop type**
    - **Validates: Requirements 4.1, 4.2, 4.3, 4.4, 4.5, 4.6, 4.7**

  - [x] 9.10 Write property test for the attestation codec
    - **Property 43: The attestation codec round-trips and the signature verifies only for the signed bytes**
    - **Validates: Requirements 7.1**

  - [x] 9.11 Write property test for attestation lifetime
    - **Property 44: Issued attestations never exceed the 120-second time-to-live**
    - **Validates: Requirements 7.2**

  - [x] 9.12 Write Rust property test for checked arithmetic
    - `programs/vouch/tests/p46_checked_math.rs`
    - **Property 46: Checked arithmetic never panics and always signals overflow as an error**
    - **Validates: Requirements 8.7**

  - [x] 9.13 Write property test for the slug validator
    - `tests/properties/p47.test.ts` plus `programs/vouch/tests/p47_slug.rs`
    - **Property 47: The slug validator agrees between TypeScript and Rust and accepts exactly the valid set**
    - **Validates: Requirements 8.3**

  - [x] 9.14 Write property test for the surge split
    - **Property 48: The surge payment split always sums to the surge price and sends exactly nine times base to the vault**
    - **Validates: Requirements 9.4**

  - [x] 9.15 Write Rust property test for the unlock timestamp
    - `programs/vouch/tests/p50_unlock.rs`
    - **Property 50: The bond unlock timestamp is always exactly 7 days after staking, computed with checked addition**
    - **Validates: Requirements 10.2**

- [x] 10. MANUAL (human-only, do not execute): Devnet deployment and funding
  - [x] 10.1 MANUAL: Fund wallets and deploy the program to Devnet
    - Fund the deployer, Creator and at least two claimant test wallets with Devnet SOL from a faucet. Run `anchor keys sync`, `anchor build` and `anchor deploy --provider.cluster devnet`.
    - Copy the program id into `declare_id!`, `Anchor.toml` and `NEXT_PUBLIC_VOUCH_PROGRAM_ID`.
    - _Requirements: 8.8_

  - [x] 10.2 MANUAL: Initialize the config and run Anchor tests on Devnet
    - Call `initialize_config` with the Attester public key from Task 2.3 using the authority wallet. Run `anchor test` against Devnet.
    - _Requirements: 7.6, 29.4_

- [x] 11. Web claim, happy path
  - [x] 11.1 Implement the shared claim pipeline
    - `src/lib/claim-pipeline.ts`: `runClaimPipeline(account, drop, source)` that reads the Drop and receipt from chain, checks sold-out and already-claimed, checks balance versus requirement (price, rent, fee buffer) in `lib/funds.ts`, calls `verifyWallet`, `decideOffer`, signs the attestation and builds `[ed25519, claim_verified]`. Returns `{ transactionBase64, message, offer, proofId, expiresAt }` with plain-English `message`.
    - Fail closed when the database or RPC is unavailable.
    - _Requirements: 9.8, 9.3, 7.1, 27.8, 4.1, 4.2_

  - [x] 11.2 Create the Drop seed script
    - `scripts/seed-drop.ts`: creates a Drop on Devnet with a Creator keypair from env and inserts the matching `Drop` row and encrypted secret placeholder, so the slice can run before the Create flow exists. The operator runs it (Task 14).
    - _Requirements: 8.1, 14.4_

  - [x] 11.3 Implement `POST /api/claim/prepare`
    - Session required, zod body (`proofId`, `dropSlug`, optional `referral`), rate limits, calls `runClaimPipeline`, returns the unsigned transaction and message.
    - _Requirements: 24.3, 24.4, 24.5, 9.3_

  - [x] 11.4 Implement `POST /api/claim/confirm`
    - Fetch the `ClaimReceipt` from the chain, store a `ClaimRecord`, return the on-chain record to the client. Never trust client-side state.
    - _Requirements: 9.9, 15.4_

  - [x] 11.5 Build `VouchPassCard` and `/check/[receipt]`
    - `src/components/VouchPassCard.tsx`: title, creator, plain status, claim time, QR (`qrcode`) encoding `https://<origin>/check/<receiptAddress>?drop=<slug>`. Static under `prefers-reduced-motion`.
    - `/check/[receipt]` reads the receipt on chain and prints "Valid pass for <title>" or "Not valid".
    - _Requirements: 15.4, 15.11, 26.6_

  - [x] 11.6 Build the `/drop/[slug]` page shell
    - Static shell with `getDropMeta` using `use cache` (`cacheLife` and `cacheTag('drop:' + slug)`), `generateStaticParams` returning an empty list, Open Graph metadata that includes the title and the Attribution_Text, supply remaining, price or bond info, Humans Verified and Bots Blocked from the Drop_Account. Session-dependent parts sit under `<Suspense>`.
    - _Requirements: 15.1, 15.9, 15.10, 31.2_

  - [x] 11.7 Build the claim client island
    - `ClaimPanel.tsx`: the state machine (idle, consent, connect, sign in, verifying with named steps and `aria-live`, offer, signing, confirming, done, unavailable with "Try again"). One wallet signature for the transaction. Shows `VouchPassCard` on Event passes. Shows the "Not enough test funds" message before the signature request. Shows "Devnet test funds" next to every amount.
    - _Requirements: 15.2, 15.3, 15.4, 15.7, 15.8, 9.8, 26.7, 26.9_

  - [x] 11.8 Add accessibility tests for the connect and drop pages
    - `vitest-axe` with `wcag2a` and `wcag2aa` on `/connect` and `/drop/[slug]` with a seeded Drop.
    - _Requirements: 29.7, 26.4_

  - [x] 11.9 Write property test for the insufficient-funds rule
    - **Property 49: "Not enough test funds" is shown exactly when the balance is insufficient**
    - **Validates: Requirements 9.8**

- [x] 12. Surge, bond and refund
  - [x] 12.1 Extend the program for surge, bond and refund
    - `claim_verified` for the five price classes (FACE, SURGE, BOND, FACE_PLUS_BOND, FACE_REFERRED): surge sends base to the creator and 9x to the cashback vault, updates `cashback_pool_lamports`, increments `bots_blocked_count` for SUSPECTED_BOT.
    - `stake_humanity_bond` creates `[b"bond", drop, user]` with `unlock_timestamp = staked_at + 604800` via checked addition. `refund_humanity_bond` is staker-only, enforces the lock, returns all lamports and closes the escrow, and does not revoke access. Fast unlock exists only with the Cargo feature `demo` and `demo_mode`.
    - _Requirements: 9.4, 9.6, 10.1, 10.2, 10.3, 10.4, 10.5, 10.6, 10.7, 12.1, 12.2, 12.4_

  - [x] 12.2 Extend the Anchor tests
    - Surge claim with pool increment checked by account balance, `stake_humanity_bond` success and duplicate rejection, early refund rejection, refund after the clock is advanced, demo-mode refund in a build with `--features demo`, non-staker refund rejection.
    - _Requirements: 29.4, 10.3, 10.5, 10.6, 12.2_

  - [x] 12.3 Update the pipeline and client for bonds and surge
    - Bond transaction shape `[ed25519, stake_humanity_bond, claim_verified]` in one transaction. Add the instruction builders to `program-client.ts`. Plain-English `message` for each case ("You pay 0.05 SOL of test funds as a refundable deposit...").
    - _Requirements: 13.7, 4.3, 4.4, 4.5, 4.6, 9.3, G-2_

  - [x] 12.4 Build the Passport page
    - `/passport` (session required): latest Plain_Status and score, passes with `VouchPassCard`, unlocked perks, active bonds with amount, unlock time from `unlock_timestamp`, a countdown helper `lib/time.ts` (`max(0, unlock - now)`), and "Claim Refund" with one signature. Disabled with remaining time while locked unless demo mode is on. Empty state points to the feed. Derive everything from on-chain accounts.
    - _Requirements: 19.1, 19.2, 19.3, 19.4, 19.5, 19.6, 19.7, 19.9, 10.8_

  - [x] 12.5 Add the demo-mode banner component
    - `src/components/DemoBanner.tsx` reads `demo_mode` from the on-chain Program_Config (never from a request) and shows a persistent banner when true. Mounted in the layout in Task 16.7.
    - _Requirements: 12.6, 12.8_

  - [x] 12.6 Write property test for TypeScript and Rust policy parity
    - Compare `decideOffer` with Rust `derive_requirements` through the shared fixture, and check a policy-constants parity test of `policy.ts` against `constants.rs`.
    - **Property 45: Derived payment and bond amounts match the shared policy table in both languages**
    - **Validates: Requirements 7.5**

  - [x] 12.7 Write property test for bond conservation
    - `tests/bond-conservation.ts` (Anchor test)
    - **Property 52: Bond refunds always conserve lamports**
    - **Validates: Requirements 10.9**

  - [x] 12.8 Write property test for demo gating
    - `tests/demo-mode.ts` (Anchor test, both build variants)
    - **Property 56: The demo fast-unlock path is reachable only under both gating conditions**
    - **Validates: Requirements 12.2**

  - [x] 12.9 Write property test for the countdown
    - **Property 51: The countdown shown to the user is the non-negative time remaining until unlock**
    - **Validates: Requirements 10.8**

- [x] 13. Solana Actions and Blinks
  - [x] 13.1 Add Actions headers and `actions.json`
    - `src/lib/actions-headers.ts`: `X-Action-Version` (value from the installed actions package constant, A-6), `X-Blockchain-Ids` set to `solana:EtWTRABZaYq6iMfeYKouRu166VU2xqa1`, `Access-Control-Allow-Origin: *`, `Allow-Methods: GET,POST,OPTIONS`, `Allow-Headers` with the four required headers plus `X-Accept-Action-Version` and `X-Accept-Blockchain-Ids`, and `Expose-Headers` listing both version headers.
    - `public/actions.json` mapping `/drop/*` to `/api/actions/drop/*`.
    - _Requirements: 13.1, 13.10, 13.11, G-6_

  - [x] 13.2 Implement `/api/actions/drop/[slug]`
    - `OPTIONS` returns 204. `GET` returns an `ActionGetResponse` (type "action", icon, title, label "Verify Humanity & Claim", description ending with the Attribution_Text and the consent notice, no Gated_Secret). `POST` validates `account`, rate limits by IP and account, calls `runClaimPipeline`, returns `{ type: "transaction", transaction, message }`.
    - 404 for an unknown slug. `ActionError` with no transaction for sold out, closed, already claimed or verification unavailable. Headers attached to every response, including errors. Do not export `dynamic`, `revalidate` or `runtime`.
    - _Requirements: 13.2, 13.3, 13.4, 13.5, 13.6, 13.7, 13.8, 13.9, 13.12, 13.13, 13.14, 13.15, 6.4, G-10_

  - [x] 13.3 Write property test for Action headers
    - **Property 57: Every Action response, regardless of outcome, carries the full required header set**
    - **Validates: Requirements 13.10, 13.11**

  - [x] 13.4 Write property test for the Action description
    - **Property 58: Every ActionGetResponse description ends with the Attribution_Text**
    - **Validates: Requirements 13.3**

  - [x] 13.5 Write property test for Blink transaction shape
    - **Property 59: A Blink claim transaction's instructions exactly match the offer table, for every verdict and drop type**
    - **Validates: Requirements 13.5, 13.6, 13.7, 13.8**

  - [x] 13.6 Write property test for disqualifying Drop states
    - **Property 60: A disqualifying drop state always refuses without building a transaction**
    - **Validates: Requirements 13.13**

  - [x] 13.7 Write Actions API tests
    - `tests/api/actions.test.ts` with mocked CoinGecko: 429 and 5xx return `ActionError` with no transaction, 404 for an unknown slug, OPTIONS preflight.
    - _Requirements: 29.5, 6.4, 13.12_

- [x] 14. MANUAL (human-only, do not execute): verify the end-to-end slice on Devnet
  - [x] 14.1 MANUAL: Seed a Drop and claim from the web
    - Run `scripts/seed-drop.ts`, then claim with a wallet that has real mainnet activity (human path) and a fresh wallet (bond or surge path). Check the pass card and Proof data.
    - _Requirements: 15.2, 15.4, 9.9_

  - [x] 14.2 MANUAL: Open the Blink on dial.to
    - Verify the Devnet Blink URL form against dial.to docs (A-7), confirm the claim signs and lands on Devnet. Confirm the proxy does not redirect `/actions.json` and the headers survive.
    - _Requirements: 13.1, 13.4, 13.11, 30.11_

  - [x] 14.3 MANUAL: Record live-API findings
    - Confirm A-1 (UTC handling of `from` and `to`), A-3 (empty response or 404 for a never-indexed wallet) and A-6 (action version). Note the result so later tasks set the final constants.
    - Result: A-1 confirmed (ISO `YYYY-MM-DDTHH:MM` accepted, HTTP 200). A-3 confirmed (unseen wallet returns 200 with empty data, not 404). A-6 not exercised. Full findings are in design.md under "Live Findings (task 14.3)".
    - _Requirements: 2.8, 18.1, 13.11_

- [x] 15. Checkpoint C - End-to-end slice: auth, scorer, Blink claim on Devnet
  - Ensure all tests pass, ask the user if questions arise.

- [x] 16. Create flow, gated content, landing page and layout
  - [x] 16.1 Implement the gated-secret cipher
    - `src/lib/crypto.ts`: AES-256-GCM with `GATED_SECRET_KEY`, drop id as additional authenticated data, random IV, `encrypt` and `decrypt`, plus SHA-256 helper.
    - _Requirements: 16.1, 14.6_

  - [x] 16.2 Implement image storage and validation
    - `src/lib/images.ts` (magic-byte check for PNG, JPEG and WebP, max 1,048,576 bytes, content-hash id) and `GET /api/images/[sha256]` serving from the `DropImage` table with long cache headers.
    - _Requirements: 14.11, 27.3_

  - [x] 16.3 Implement the Drops domain library
    - `src/lib/drops.ts`: input validation, per-creator daily limit (default 20), `publishMatches(onchain, metadata)` over creator, slug, drop type, base price, max supply and `gated_content_hash`, pending-drop expiry (24 hours), globally unique slug.
    - _Requirements: 14.2, 14.4, 14.9, 24.9, G-5_

  - [x] 16.4 Implement the Drops API
    - `POST /api/drops` (session wallet must equal the creator wallet, encrypt the secret, create a `PENDING` row, image upload), `POST /api/drops/[id]/confirm` (read the Drop_Account on chain, require `publishMatches`, then publish and `revalidateTag(tag, 'max')`), and delete (removes the secret). Zod body, 8 KB limit for JSON.
    - _Requirements: 14.4, 14.7, 14.9, 16.8, 24.4, 24.5_

  - [x] 16.5 Implement the Gated Content Service
    - `GET /api/drops/[id]/secret`: session required, read the `ClaimReceipt` from Devnet (a Bond_Escrow alone grants nothing, DD-6), decrypt, require SHA-256 equal to the on-chain `gated_content_hash`, set `Cache-Control: no-store`, log the release without secret content, return 403 with no secret material otherwise. Fail closed on database or RPC errors.
    - _Requirements: 16.2, 16.3, 16.4, 16.5, 16.6, 16.7, 27.8, G-1_

  - [x] 16.6 Implement the purge cron
    - `GET /api/cron/purge` (protected by `CRON_SECRET`) and `vercel.json` daily schedule: delete pending Drops older than 24 hours with their secrets, Verification_Proofs after 30 days, simulator proofs after 24 hours, expired raw snapshots, expired rate-limit and nonce rows.
    - _Requirements: 14.9, 23.3, 23.4, G-9_

  - [x] 16.7 Update the layout, footer and shared attribution
    - `src/components/Attribution.tsx`: the exact text "Onchain & market data powered by CoinGecko API" linked to CoinGecko (optional `utm_source=vouch&utm_medium=referral`), no partnership wording.
    - `src/app/layout.tsx`: global footer with attribution and a link to `/privacy`, persistent "Devnet test funds" indicator, mount `DemoBanner`, no third-party analytics.
    - _Requirements: 17.5, 22.1, 22.3, 22.5, 23.8, 23.9, 12.6, 26.9_

  - [x] 16.8 Build the `/create` page
    - Session required. Type choice ("Gated Waitlist / Secret Link / Perk" or "Anti-Scalper Event / Merch Pass"), fields with errors shown beside the failing field, estimate of the Devnet cost before signing, SHA-256 of the secret as `gated_content_hash` (only the hash goes on chain), one `create_drop` signature, then confirm and output the Drop URL and the dial.to Blink URL with copy controls.
    - _Requirements: 14.1, 14.2, 14.3, 14.5, 14.6, 14.8, 14.10, 26.7_

  - [x] 16.9 Build the landing page and live feed
    - `/` with a one-sentence description, calls to action, `getFeed()` using `use cache` (`cacheTag('drops')`), Drop cards with type, supply remaining, Humans Verified, Bots Blocked (tooltip text from R17.3) and attribution. On RPC failure show the last stored counts with their timestamp. Empty state "Create the first Drop".
    - _Requirements: 17.1, 17.2, 17.3, 17.4, 17.6, 17.7, 22.1_

  - [x] 16.10 Write property test for image validation
    - **Property 61: Image acceptance is exactly the size-and-type predicate**
    - **Validates: Requirements 14.11**

  - [x] 16.11 Write property test for the secret cipher
    - **Property 67: Decrypting an encrypted Gated_Secret always recovers the original, and any tampering is detected**
    - **Validates: Requirements 16.1**

  - [x] 16.12 Write property test for publication matching
    - **Property 65: Publishing a Drop requires the on-chain account to match the submitted metadata in every checked field**
    - **Validates: Requirements 14.4**

  - [x] 16.13 Write property test for publication authorization
    - **Property 63: Drop publication is authorized only for the matching session wallet**
    - **Validates: Requirements 14.7**

  - [x] 16.14 Write property test for pending-drop purge
    - **Property 64: A pending Drop older than its expiry is always purged with its secret**
    - **Validates: Requirements 14.9**

  - [x] 16.15 Write property test for secret release authorization
    - **Property 66: Gated-secret release is authorized only when a session and a matching on-chain receipt both exist**
    - **Validates: Requirements 16.3, 16.4**

  - [x] 16.16 Write property test for the hash commitment
    - **Property 68: A decrypted secret is released only when its hash matches the on-chain commitment**
    - **Validates: Requirements 16.6**

  - [x] 16.17 Write property test for the gated content hash
    - **Property 62: `gated_content_hash` is always the SHA-256 of the exact secret, and only the hash is ever submitted on chain**
    - **Validates: Requirements 14.6**

  - [x] 16.18 Write property test for feed counts
    - **Property 69: A Drop feed card's displayed counts and supply always match the chain state it was built from, or the last-known snapshot on failure**
    - **Validates: Requirements 15.10, 17.2, 17.4**

- [x] 17. Proof surfacing, privacy and plain-English copy
  - [x] 17.1 Build `ProofDrawer.tsx`
    - Titled "Inspect Verifiable CoinGecko Proof", collapsed by default, keyboard and pointer operable. Two clearly separated groups: CoinGecko-provided inputs (endpoints, query parameters without the key, UTC timestamps, HTTP status, SHA-256 hashes, Liquid_Token count) and Vouch-computed values (per-pillar breakdown, score, verdict). Metrics that cannot be derived show "Not available". Reused proofs show "Reused from a verification run at <timestamp>". Includes the Attribution_Text and a Devnet Explorer link when a transaction exists. Technical terms are allowed only here.
    - _Requirements: 5.2, 5.3, 5.5, 5.7, 22.1, 32.4, 26.1_

  - [x] 17.2 Build the consent dialog and privacy page
    - `ConsentDialog.tsx` shown before the first verification: what is read, what is stored, for how long, and accept or decline. Proceed only on accept.
    - `/privacy` page: data stored, 30 day proof retention, 24 hour rate-limit counters, deletion, "on-chain receipts and bonds are public and cannot be deleted", no sale or sharing of wallet analysis.
    - _Requirements: 23.1, 23.2, 23.3, 23.4, 23.6, 23.7, 23.8_

  - [x] 17.3 Build the Computed_Label components
    - `src/components/primary/ScoreBadge.tsx`: verdict shown with icon and text (never color alone), the statement "Vouch Score is calculated by Vouch from CoinGecko onchain data", and the limitation notice about new legitimate users and the refundable bond or referral.
    - Network labels "Mainnet history (CoinGecko)" and "Devnet test funds" where the distinction matters. Extend `copy.ts` with the needed strings, plain English only.
    - _Requirements: 32.1, 32.2, 32.3, 4.12, 26.5, 31.5_

  - [x] 17.4 Wire the proof and labels into the claim flow and Passport
    - Mount `ConsentDialog`, `ScoreBadge` and `ProofDrawer` in `ClaimPanel.tsx` and the Passport page. Show attribution on the Passport page.
    - _Requirements: 15.6, 22.1, 23.1, 19.2, 32.2_

  - [x] 17.5 Write a copy lint test
    - `tests/copy-lint.test.ts` fails if `src/components/primary/` or primary pages contain "PDA", "lamports", "ed25519", "mainnet", "devnet" or "attestation" outside the Proof_Drawer and "Technical details" areas. The "Devnet test funds" indicator is the only allowed exception.
    - _Requirements: 26.1_

  - [x] 17.6 Write property test for proof call lists
    - **Property 32: A Verification_Proof's listed calls never leak the key and always carry the required fields**
    - **Validates: Requirements 5.1**

  - [x] 17.7 Write property test for displayed metrics
    - **Property 33: Every displayed metric traces to the stored proof or is marked unavailable**
    - **Validates: Requirements 5.4, 5.5**

  - [x] 17.8 Add accessibility tests for the main pages
    - `vitest-axe` on `/`, `/create`, `/drop/[slug]`, `/passport` and `/connect` at `wcag2a` and `wcag2aa`.
    - _Requirements: 29.7, 26.4_

- [x] 18. Honest Bot Simulator
  - [x] 18.1 Implement `POST /api/simulate`
    - Per-IP limits (1 per minute, 10 per hour, hashed IP). With no addresses, generate 5 fresh key pairs and keep only the public keys. With 1 to 5 supplied real addresses, score those. More than 5 is rejected. Run `verifyWallet` with source `SIMULATOR` and no attestation, in parallel. Each row is isolated: a failed lookup returns "Lookup unavailable" and the rest continue. Return score, verdict, plain status, `proofId` and the number of CoinGecko calls used. Never build a transaction or touch Drop counters. No literal or random scores in the response path.
    - _Requirements: 18.1, 18.3, 18.5, 18.6, 18.7, 18.8, 18.9_

  - [x] 18.2 Build `BotSimulator.tsx`
    - "Simulate Bot Attack" toolbar, optional input for up to 5 addresses, a row per wallet labeled "Simulated test wallet" with score, verdict, plain status, a link to the Proof_Drawer, a retry control on failed rows, the call count and the Attribution_Text. A plain accessible table is enough.
    - _Requirements: 18.2, 18.4, 18.7, 18.9, 22.1_

  - [x] 18.3 Mount the simulator on the landing page
    - Add `BotSimulator` to `src/app/page.tsx` with the Drop selector. Simulated rows never feed the Humans Verified or Bots Blocked displays.
    - _Requirements: 18.1, 18.5_

  - [x] 18.4 Write property test for simulator wallet selection
    - **Property 70: The Bot Simulator scores exactly the requested wallets, with a bounded count, and never from a fixed or random score**
    - **Validates: Requirements 18.1, 18.3, 18.6**

  - [x] 18.5 Write property test for row isolation
    - **Property 71: A per-row simulator failure is isolated and does not stop the other rows**
    - **Validates: Requirements 18.7**

  - [x] 18.6 Write property test for the simulator rate limit
    - **Property 72: The simulator's rate limit is exactly 1 run per minute and 10 runs per hour per IP**
    - **Validates: Requirements 18.8**

- [x] 19. Security, rate limiting and observability
  - [x] 19.1 Add security headers in `next.config.ts`
    - One static CSP (`'unsafe-inline'` for scripts, DD-14), `X-Content-Type-Options`, `Referrer-Policy`, frame restrictions on every page except `/widget/*`. CORS `*` only on `/api/actions/*` and `/actions.json`. Keep the existing `cacheComponents` settings.
    - _Requirements: 24.6, 24.7, 31.2_

  - [x] 19.2 Harden every route handler
    - Apply `rate-limit.ts` (10 per minute per IP, 5 verifications per hour per wallet), the 8 KB body cap, zod validation and unknown-field rejection to `/api/verify`, `/api/claim/*`, `/api/actions/*`, `/api/simulate`, `/api/siws/nonce`, `/api/drops*`. A 429 includes `Retry-After`. Every error body carries the request id. Fail closed on database outages.
    - _Requirements: 24.1, 24.2, 24.4, 24.5, 24.8, 28.4, 27.8_

  - [x] 19.3 Implement `/api/health`
    - Authenticated by `HEALTH_TOKEN`. Reports store reachability, last successful CoinGecko call time, RPC reachability and remaining request budget. No secret or key material in the body.
    - _Requirements: 28.3_

  - [x] 19.4 Implement "Delete my verification data"
    - Server Action in `app/actions.ts` (checks the session) deleting that wallet's proofs, referral codes and nonces within 60 seconds, plus the button on the Passport page and the notice that on-chain records cannot be deleted.
    - _Requirements: 19.8, 23.5, 23.6_

  - [x] 19.5 Write the route-wide key-leak sweep
    - `tests/api/no-key-leak.test.ts` runs every route handler on success and every failure branch with a sentinel API key and asserts the key never appears in a response, log line or error.
    - _Requirements: 29.6, 2.12_

- [x] 20. Checkpoint D - Core product complete
  - Ensure all tests pass, ask the user if questions arise.

- [x] 21. Cashback pool (cut-first, optional)
  - [x] 21.1 Implement cashback instructions in the program
    - `close_drop` (creator closes or supply reached; snapshot of `cashback_pool_lamports` and the VERIFIED_HUMAN receipt count), `claim_cashback` (equal floor share, once per receipt, rejected for non-human or surge receipts), `withdraw_cashback` (creator after the 30 day window, or after the grace period with zero humans, plus rounding remainder).
    - _Requirements: 11.1, 11.2, 11.3, 11.4, 11.5, 11.6_

  - [x] 21.2 Extend the Anchor tests for cashback
    - `claim_cashback` success and double-claim rejection, `withdraw_cashback` before and after the window, and a multi-claimant conservation check.
    - _Requirements: 29.4, 11.3, 11.8_

  - [x] 21.3 Build the cashback UI
    - `CashbackPanel.tsx` showing the live pool and, after closure, each eligible fan's claimable amount with one signature to claim. Mount on the Drop page and the Passport page. Add builders to `program-client.ts`.
    - _Requirements: 11.7, 19.3_

  - [x] 21.4 Write property test for the cashback share
    - `programs/vouch/tests/p53_share.rs`
    - **Property 53: The cashback share is the floor division of the snapshot pool, and never over-allocates**
    - **Validates: Requirements 11.2**

  - [x] 21.5 Write property test for cashback eligibility
    - `programs/vouch/tests/p54_eligibility.rs`
    - **Property 54: Cashback eligibility is exactly the three-condition predicate**
    - **Validates: Requirements 11.4**

  - [x] 21.6 Write property test for cashback conservation
    - `programs/vouch/tests/p55_conservation.rs`
    - **Property 55: Total cashback payouts plus the creator's withdrawal always equal the snapshot pool**
    - **Validates: Requirements 11.8**

- [x] 22. Referrals (cut-first, optional)
  - [x] 22.1 Implement referral issuance and consumption
    - `src/lib/referrals.ts` and `/api/referrals`: issue codes only to a wallet that holds a VERIFIED_HUMAN `ClaimReceipt` for the Drop, per-Drop limit (default 2), expiry, single use with atomic consumption.
    - _Requirements: 4.8, 4.9, 4.10_

  - [x] 22.2 Integrate referrals into the pipeline
    - Pass a validated referral into `decideOffer` so NEW_EXPLORER gets the FACE_REFERRED class. When referrals are not shipped, NEW_EXPLORER keeps the bond path.
    - _Requirements: 4.3, 4.4, 4.8_

  - [x] 22.3 Build the referral UI
    - `ReferralPanel.tsx`: issue and copy a code for humans, enter a code for explorers. Mount in `ClaimPanel.tsx`.
    - _Requirements: 4.3, 4.10_

  - [x] 22.4 Write property test for referral acceptance
    - **Property 30: Referral acceptance requires all three conditions and only those three**
    - **Validates: Requirements 4.8, 4.9**

  - [x] 22.5 Write property test for the referral limit
    - **Property 31: Referral issuance never exceeds the configured per-drop limit**
    - **Validates: Requirements 4.10**

- [x] 23. Embeddable Reputation Widget (cut-first, optional)
  - [x] 23.1 Implement the widget API
    - `/api/widget/result` and `/api/widget/verify`: signed result with wallet, verdict, score band (not the full audit trail), issued-at, expiry of at most 10 minutes and nonce. Single-use confirmation for the host's server. Origin must be registered for the site id in `WidgetSite`. Verification unavailable returns a distinct "unavailable" state with no verdict.
    - _Requirements: 20.2, 20.3, 20.5, 20.7, 20.9_

  - [x] 23.2 Build the embed script and page
    - `public/vouch-widget.js` and `/widget/embed` using the same SIWS flow. Update the `next.config.ts` frame rule so only the widget page can be framed.
    - _Requirements: 20.1, 20.4, 24.6_

  - [x] 23.3 Build the React component
    - A `VouchReputation` component with keyboard operation, accessible names and the Attribution_Text.
    - _Requirements: 20.1, 20.6, 20.8, 22.1_

  - [x] 23.4 Write widget API tests
    - Tests for expiry, single use, unregistered origin and the unavailable state.
    - _Requirements: 20.3, 20.5, 20.7_

- [x] 24. Pay-with-any-token quoting (cut-first, optional)
  - [x] 24.1 Implement token price quoting
    - Add `getTokenPrices` to `coingecko.ts` (`/onchain/simple/networks/solana/token_price/{addresses}`, `include_total_reserve_in_usd=true`, up to 100 addresses; confirm Solana support, A-5) and `src/lib/quotes.ts` computing quotes from the live SOL price. Offer a token only when `total_reserve_in_usd` is at least 20 times the ticket USD price.
    - _Requirements: 21.2, 21.3, 21.4, 21.5_

  - [x] 24.2 Build the quote component
    - `TokenQuotes.tsx` with quote timestamp, "Not enough market depth", "Quotes unavailable" on failure, stale marking after 60 seconds, and the note that settlement uses Devnet SOL.
    - _Requirements: 21.1, 21.4, 21.6, 21.7, 21.8_

  - [x] 24.3 Wire quoting behind `tokenQuotingEnabled`
    - Add the Creator toggle to `CreateForm` and mount `TokenQuotes` in `ClaimPanel.tsx`. Disabled by default.
    - _Requirements: 21.1, Risk 6_

  - [x] 24.4 Write quote unit tests
    - Depth rule at exactly 20x, stale quote after 60 seconds, failure fallback.
    - _Requirements: 21.3, 21.7, 21.8_

- [x] 25. Checkpoint E - Feature set final
  - Ensure all tests pass, ask the user if questions arise.

- [x] 26. README, demo script and environment docs
  - [x] 26.1 Write `README.md`
    - Setup steps a judge can follow from a clean checkout, including provisioning the database and running migrations.
    - Sections: "How CoinGecko API is used" (each endpoint, purpose, effect on the score, and that scores, labels and decisions are Vouch's own) and "How Solana is used" (Actions and Blinks, wallet adapter, program accounts and instructions, attestation, Devnet and Mainnet split).
    - Also: trust model and Attester key compromise, demo mode and how a judge triggers the early refund (absent from production builds), honest limitations (false positives for new legitimate users, 30 days of history, no native SOL transfers, CoinGecko coverage, Attester trust), mapping of each judging criterion to features, CoinGecko attribution and API terms link, Consumer track only, note that operation after 31 Dec 2026 needs a CoinGecko plan with the wallet endpoints, pointer to `.env.example` (the Builder Kit calls it `env.example`), and the line that the initial commit is dated 5 December 2026 with a list of what was built from 1 December 2026.
    - Reserve 2 to 4 screenshot links under `docs/screenshots/`. No claim of CoinGecko partnership.
    - _Requirements: 30.1, 30.2, 30.3, 30.5, 30.6, 30.9, 30.12, 30.13, 30.14, 7.11, 12.7, 22.6, 27.7, 32.5_

  - [x] 26.2 Write the demo video script
    - `docs/demo-script.md`: a timed script of at most 3 minutes: a human wallet claim, a fresh-wallet bond or surge, the Proof_Drawer, the Blink on dial.to, the Bot Simulator, and, only if shipped, token quotes and the widget. Show only live results, state that Vouch's labels are its own, and include a rehearsal checklist.
    - _Requirements: 30.11, 33.4, 33.5, 32.3_

  - [x] 26.3 Sync `.env.example` with the final variable set
    - Add any variable introduced after Task 1.2 and confirm no real value is present.
    - _Requirements: 25.1, 30.10_

- [ ] 27. MANUAL (human-only, do not execute): release and submission
  - [ ] 27.1 MANUAL: Deploy to a host
    - Deploy the app (for example Vercel), set every environment variable in the host's secret store, set the cron secret, and confirm the free tier keeps running cost at $0.
    - _Requirements: 27.6, 31.6, 30.7_

  - [-] 27.2 MANUAL: Apply migrations to the hosted database
    - Run `prisma migrate deploy` against the hosted database using the rotated credential.
    - _Requirements: 27.4, 27.7_

  - [ ] 27.3 MANUAL: Capture 2 to 4 screenshots or GIFs
    - Save them under `docs/screenshots/`, link them in the README and add the live app URL to the README.
    - _Requirements: 30.4, 33.6_

  - [ ] 27.4 MANUAL: Record the demo video
    - Record at most 3 minutes following `docs/demo-script.md`, using live results only. Upload it so anyone with the link can view it.
    - _Requirements: 30.7, 33.4, 33.5_

  - [ ] 27.5 MANUAL: Confirm the initial commit date and submit
    - Confirm the repository is public and that the first commit date matches the README note. Submit one project in the Consumer track (repository, live URL, video) before 15 December 2026, 23:59 UTC.
    - _Requirements: 30.5, 30.7, 30.8, 30.15_

- [ ] 28. Final audit
  - [ ] 28.1 Audit git state and secrets
    - Run `git status` and confirm it is clean. Search the working tree and git history for any string beginning with "CG-", for the values of the configured secrets and for any database credential. Confirm `.env.local` and `.env` are untracked and no spec file contains a connection string.
    - _Requirements: 25.6, 25.9, 33.3_

  - [ ] 28.2 Run lint, type-check, tests and build
    - Run `bun run lint`, `bun run check` and `next build`, plus `cargo test` and `anchor test` where the toolchain is present. All must pass with no errors.
    - _Requirements: 25.6, 25.8, 29.8, 29.9_

  - [ ] 28.3 Verify required files and README content
    - Confirm the files listed in R30.10 exist, the README has the required sections and 2 to 4 images, `.env.example` is present, the program id matches in README, `Anchor.toml` and env, and a response sweep shows no secret in any route.
    - _Requirements: 30.1, 30.4, 30.10, 30.13, 8.8_

- [ ] 29. Final checkpoint - Ensure all tests pass
  - Ensure all tests pass, ask the user if questions arise.

## Notes

- Tasks marked with `*` are optional and can be skipped for a faster MVP. All of Tasks 21 to 24 are optional because they are the cut-first features (cut order: cashback and referrals, then token quoting, then the widget). If cut, document them as limitations in the README.
- Required (not optional) property tests: scorer Properties 15 to 28, Property 35 (replay), Property 14 (key non-disclosure), Property 29 (offer table), attestation Properties 43 to 45 and Property 70 (honest simulator). All other property tests are optional.
- MANUAL tasks (2, 10, 14, 27) cannot be done by a coding agent. They appear in the dependency graph only so the plan stays complete. The orchestrator must hand them to the user and must not try to run them. Live-network steps in code tasks skip with a clear message when a key or funded wallet is missing.
- Wallet history is read from Solana mainnet through CoinGecko, and every write runs on Devnet (the Dual-Network Rule).
- Property test files are one per property, so tasks in the same wave never write the same file.
- Each task references requirements for traceability. Checkpoints ensure incremental validation.

## Task Dependency Graph

```json
{
  "waves": [
    {
      "id": 0,
      "tasks": ["1.1", "1.2", "1.3", "1.4", "2.1", "2.2", "2.3", "2.4"]
    },
    { "id": 1, "tasks": ["1.5", "1.7", "3.1", "3.2", "4.1"] },
    { "id": 2, "tasks": ["1.6", "3.3", "4.3", "4.12"] },
    { "id": 3, "tasks": ["3.4", "3.5", "4.2", "4.5", "4.13", "4.14"] },
    { "id": 4, "tasks": ["3.6", "4.4", "4.6", "4.9", "4.10"] },
    { "id": 5, "tasks": ["4.7", "4.8", "4.11"] },
    { "id": 6, "tasks": ["5"] },
    { "id": 7, "tasks": ["6.1", "6.2", "6.5", "6.6"] },
    { "id": 8, "tasks": ["6.3"] },
    { "id": 9, "tasks": ["6.4"] },
    {
      "id": 10,
      "tasks": [
        "6.7",
        "6.8",
        "6.9",
        "6.10",
        "6.11",
        "6.12",
        "6.13",
        "6.14",
        "6.15",
        "6.16",
        "6.17",
        "6.18",
        "6.19",
        "6.20",
        "6.21"
      ]
    },
    { "id": 11, "tasks": ["7.1", "7.2", "7.3"] },
    { "id": 12, "tasks": ["7.4", "7.6"] },
    { "id": 13, "tasks": ["7.5"] },
    {
      "id": 14,
      "tasks": [
        "7.7",
        "7.10",
        "7.11",
        "7.12",
        "7.13",
        "7.14",
        "7.15",
        "7.16",
        "7.17",
        "7.18",
        "7.19"
      ]
    },
    {
      "id": 15,
      "tasks": ["7.8", "7.9", "7.20", "7.21", "7.22", "7.23", "7.24"]
    },
    { "id": 16, "tasks": ["7.25"] },
    { "id": 17, "tasks": ["8"] },
    { "id": 18, "tasks": ["9.1"] },
    { "id": 19, "tasks": ["9.2", "9.3", "9.5", "9.6"] },
    { "id": 20, "tasks": ["9.4", "9.9", "9.10", "9.11"] },
    { "id": 21, "tasks": ["9.7", "9.8", "9.12", "9.13", "9.14", "9.15"] },
    { "id": 22, "tasks": ["10.1", "11.1", "11.2"] },
    { "id": 23, "tasks": ["10.2", "11.3", "11.4", "11.5", "11.9"] },
    { "id": 24, "tasks": ["11.6", "11.7"] },
    { "id": 25, "tasks": ["11.8", "12.1"] },
    { "id": 26, "tasks": ["12.2", "12.3"] },
    { "id": 27, "tasks": ["12.4", "12.5", "12.6", "12.7", "12.8", "13.1"] },
    { "id": 28, "tasks": ["12.9", "13.2"] },
    { "id": 29, "tasks": ["13.3", "13.4", "13.5", "13.6", "13.7"] },
    { "id": 30, "tasks": ["14.1", "14.2", "14.3"] },
    { "id": 31, "tasks": ["15"] },
    { "id": 32, "tasks": ["16.1", "16.2", "16.3"] },
    {
      "id": 33,
      "tasks": ["16.4", "16.5", "16.6", "16.7", "16.10", "16.11", "16.12"]
    },
    { "id": 34, "tasks": ["16.8", "16.9", "16.13", "16.14", "16.15", "16.16"] },
    { "id": 35, "tasks": ["16.17", "16.18", "17.1", "17.2", "17.3"] },
    {
      "id": 36,
      "tasks": ["17.4", "17.5", "17.6", "17.7", "18.1", "19.1", "19.3"]
    },
    { "id": 37, "tasks": ["17.8", "18.2", "18.4", "18.6"] },
    { "id": 38, "tasks": ["18.3", "18.5"] },
    { "id": 39, "tasks": ["19.2", "19.4", "19.5"] },
    { "id": 40, "tasks": ["20"] },
    { "id": 41, "tasks": ["21.1", "22.1", "23.1", "24.1"] },
    {
      "id": 42,
      "tasks": [
        "21.2",
        "21.4",
        "21.5",
        "21.6",
        "22.2",
        "22.4",
        "22.5",
        "23.2",
        "24.2",
        "24.4"
      ]
    },
    { "id": 43, "tasks": ["21.3", "23.3"] },
    { "id": 44, "tasks": ["22.3", "23.4"] },
    { "id": 45, "tasks": ["24.3"] },
    { "id": 46, "tasks": ["25"] },
    { "id": 47, "tasks": ["26.1", "26.2", "26.3"] },
    { "id": 48, "tasks": ["27.1", "27.2", "27.3", "27.4", "27.5"] },
    { "id": 49, "tasks": ["28.1", "28.2", "28.3"] },
    { "id": 50, "tasks": ["29"] }
  ]
}
```
