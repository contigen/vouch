# Requirements Document

## Introduction

Vouch is a consumer product that replaces CAPTCHAs and ticket-scalper queues with a proof of human attention derived from a wallet's real onchain history. A person signs a gasless message. The Vouch backend reads that wallet's public Solana mainnet history through the CoinGecko onchain wallet endpoints (balances, transfers, trades, PnL), scores it deterministically from 0 to 100, and routes the person to one of three outcomes: instant access or face-value purchase (Verified Human), a small refundable Humanity Bond (New Explorer), or a larger bond or a 10x Anti-Scalper Surge Price (Suspected Bot).

Creators publish a Human-Verified Drop in about 30 seconds. A drop is either a Gated Waitlist (secret link or perk) or a Limited Event or Merch Pass with anti-scalper pricing. Every drop is published as a web page and as a shareable Solana Blink. State changes execute on Solana Devnet through a deployed Anchor program that holds Drop State accounts, Claim Receipts and Humanity Bond Escrows.

Vouch is built as a product, not a throwaway demo. It is also an entry in the Superteam Earn x CoinGecko API "Long Tail: Consumer Apps with CoinGecko Data" track (Solana). The build window is 1 to 15 December 2026, submissions close 15 December 2026, 23:59 UTC, and winners are announced 22 December 2026. Entry is one project per track, and Vouch enters the Consumer Apps track. Judging criteria are usefulness (a real problem for a specific user; "would someone use it next week"), CoinGecko data at work, execution (a judge can run it from the README), Solana integration (onchain data, wallets, payments, programs, Actions or Blinks), and design and demo (clear UX and a clear 3-minute story). The track's lens is "could someone new to crypto use it without help?". Requirement 30 traces each criterion to the requirements below.

Vouch's demo story ties to the track's "Pay with any token" and "Blinks and widgets" ideas: a Blink that verifies a person and prices a pass by their reputation, plus a quote of the pass price in tokens the person already holds. Vouch does not copy or reskin the Builder Kit consumer-wallet recipe (Requirement 33).

### Source Material and Verification Status

- The Superteam Earn listing page was read in full. The hackathon landing page rendered only its shell (build window 1 to 15 December, results 22 December, 25 winners across five tracks).
- The Long Tail Builder Kit text was supplied by the user and is now incorporated: the dates, judging lens, submission contents, attribution rule, ineligibility rules, wallet endpoint facts and the CoinGecko TypeScript SDK are reflected in Requirements 2, 22, 30, 32 and 33 and in Assumptions A-D8 and A24 to A27.
- CoinGecko endpoint paths and parameters were verified against the live CoinGecko docs (docs.coingecko.com, OpenAPI excerpts for each endpoint). Differences from the user's spec are recorded in the Assumptions and Discrepancies section.
- The Solana Actions specification could only be partially verified (the compatibility sRFC 31 was read; the main Actions guide returned HTTP 429). Remaining items are recorded as assumptions to confirm with the Solana MCP during design.
- Next.js in this workspace is version 16.5.0 with `cacheComponents`, `partialPrefetching` and `reactCompiler` enabled in `next.config.ts`. AGENTS.md states this version has breaking changes and directs implementers to read `node_modules/next/dist/docs/` before writing code.

## Glossary

- **Vouch_App**: The Next.js App Router web application, including pages, route handlers and the embeddable widget.
- **Drop**: A creator-published item that is either a Gated Waitlist or an Event Pass. Identified by a slug unique per creator.
- **Waitlist_Drop**: A Drop of type 0 (WaitlistGate) that gates a secret link or perk.
- **Event_Pass_Drop**: A Drop of type 1 (EventPass) for a limited event or merch pass with a face-value price and a maximum supply.
- **Creator**: The wallet owner who creates a Drop.
- **Visitor**: Any person using Vouch to verify or claim, whether or not a wallet is connected.
- **Claimant**: A Visitor whose wallet is being verified for a specific Drop.
- **Vouch_Program**: The Anchor (Rust) program deployed to Solana Devnet, located at `programs/vouch/src/lib.rs`.
- **Drop_Account**: The Vouch_Program PDA holding Drop state, with seeds `[b"drop", creator, slug]`.
- **Claim_Receipt**: The Vouch_Program PDA with seeds `[b"claim", drop, user]` that records one claim per Claimant per Drop.
- **Bond_Escrow**: The Vouch_Program PDA with seeds `[b"bond", drop, user]` that holds a Humanity Bond.
- **Program_Config**: A Vouch_Program PDA that stores the authorized Attester public key, the authority, and the demo-mode setting (see Assumption A7).
- **Humanity_Bond**: A refundable Devnet SOL deposit locked in a Bond_Escrow for 7 days.
- **Surge_Price**: 10 times the Drop's base price, charged to a Suspected_Bot on an Event_Pass_Drop.
- **Cashback_Pool**: Lamports accumulated in a Drop's cashback vault from surge surplus (Surge_Price minus base price).
- **CoinGecko_Client**: The server-side module (`src/lib/coingecko.ts`) that calls the CoinGecko Pro API.
- **Scoring_Engine**: The pure function module (`src/lib/entropy-scorer.ts`) that converts wallet data into a Score, a Verdict and an Audit_Trail.
- **Score**: Integer from 0 to 100 produced by the Scoring_Engine.
- **Verdict**: One of VERIFIED_HUMAN (Score 60 to 100), NEW_EXPLORER (Score 30 to 59), SUSPECTED_BOT (Score 0 to 29).
- **Audit_Trail**: JSON object listing every input metric, every pillar sub-score, rule thresholds applied, clamping, and the final Score and Verdict.
- **Verification_Proof**: Record of one verification containing, for each CoinGecko call, the endpoint path, query parameters (with no API key), request timestamp, HTTP status, and the SHA-256 hash of the exact response body bytes, plus the Audit_Trail.
- **Proof_Drawer**: The expandable UI component (`ProofDrawer.tsx`) titled "Inspect Verifiable CoinGecko Proof" that displays a Verification_Proof.
- **Attestation**: An ed25519-signed message from the Vouch backend binding wallet, Drop_Account, Score, Verdict, price class, expiry and nonce.
- **Attester_Key**: The server-held ed25519 key pair whose public key is registered in the Program_Config.
- **Verify_API**: The route handler at `src/app/api/verify/route.ts`.
- **Drops_API**: The route handler at `src/app/api/drops/route.ts`.
- **Actions_API**: The route handler at `src/app/api/actions/drop/[slug]/route.ts` implementing Solana Actions.
- **Blink**: A shareable Solana Action URL for a Drop, viewable through a Blink client such as dial.to.
- **Auth_Service**: The Sign-In With Solana implementation built on Auth.js (`next-auth` v5 beta, already installed) with a Credentials provider, configured in `src/auth.ts` and served by the route handler at `src/app/api/auth/[...nextauth]/route.ts`.
- **Session**: An Auth.js JWT session carried in an httpOnly cookie, created after a valid sign-in message signature, whose token carries the user id.
- **Sign_In_Message**: A structured, human-readable message signed with the wallet (no transaction, no fee) that includes domain, wallet address, nonce, issued-at and expiry.
- **Auth_Nonce**: A single-use, short-TTL nonce stored in the database (`AuthNonce`) and bound to a wallet address.
- **Computed_Label**: Any score, tier, Verdict, surge decision or other label that Vouch computes itself, including the Vouch Score. A Computed_Label is not a CoinGecko field.
- **Prisma_Client**: The Prisma ORM client generated to `src/generated/prisma`, using the `@prisma/adapter-pg` driver adapter against PostgreSQL.
- **Reputation_Widget**: The drop-in "Sign in with Solana Reputation" component for third-party sites.
- **Bot_Simulator**: The landing-page demo toolbar (`BotSimulator.tsx`).
- **Vouch_Pass_Card**: The animated pass component (`VouchPassCard.tsx`) shown after a successful claim.
- **Drop_Store**: The durable persistence layer (PostgreSQL on Prisma Postgres, accessed through the Prisma_Client) for Drop metadata, encrypted gated secrets, cached Verification_Proofs, nonces, rate-limit counters and verification events.
- **Gated_Secret**: The secret link or perk text a Creator attaches to a Waitlist_Drop.
- **Gated Content Service**: The server-side route handler that releases a Gated_Secret after on-chain claim checks (Requirement 16).
- **Attribution_Text**: The exact text "Onchain & market data powered by CoinGecko API", linked to CoinGecko.
- **Liquid_Token**: A token holding with `total_reserve_in_usd` of at least 5000 and `value_usd` of at least 1.00.
- **Devnet**: The Solana Devnet cluster (CAIP-2 id `solana:EtWTRABZaYq6iMfeYKouRu166VU2xqa1`).
- **Mainnet_Read**: A read of Solana mainnet wallet history through CoinGecko with `network=solana`.
- **Plain_Status**: Consumer-facing status text with no crypto jargon, such as "Verified Human • Tier 1 Organic Member".

## Requirements

### Requirement 1: Gasless Wallet Sign-In

**User Story:** As a Visitor, I want to prove I own my wallet by signing a message that costs nothing, so that I can use Vouch without spending money or sending a transaction.

#### Acceptance Criteria

1. WHEN a Visitor requests to sign in, THE Auth_Service SHALL store a single-use Auth_Nonce in the Drop_Store with an expiry of at most 5 minutes and return the Sign_In_Message text for the wallet address supplied.
2. THE Sign_In_Message SHALL contain the Vouch_App domain, the wallet address, the nonce, the issued-at time, the expiry time and a plain-English statement of what the signature allows.
3. WHEN the Visitor submits a signature over the Sign_In_Message, THE Auth_Service SHALL verify the ed25519 signature, the domain, the nonce and the expiry against the wallet address and the stored Auth_Nonce before creating a Session.
4. WHEN the signature, domain, nonce and expiry are valid, THE Auth_Service SHALL consume the Auth_Nonce atomically and then upsert the User by wallet address, so that the nonce cannot be accepted a second time.
5. IF the nonce is unknown, expired, already consumed or bound to a different wallet, or the signature or domain is invalid, THEN THE Auth_Service SHALL reject the sign-in with a plain-English error message and SHALL NOT create a Session.
6. THE Vouch_App SHALL store the Session only in an httpOnly, Secure, SameSite cookie with a maximum lifetime of 24 hours.
7. THE Vouch_App SHALL NOT request a transaction signature or any fee payment during sign-in.
8. WHEN a Visitor disconnects the wallet or selects "Sign out", THE Vouch_App SHALL end the Session and clear the session cookie.
9. THE Auth_Service SHALL NOT accept a bare wallet address as a credential, and the current behavior in `src/auth.ts` that accepts a bare address SHALL be replaced as a security fix (see Requirement 34).
10. THE Auth_Service SHALL use the Auth.js Credentials provider and SHALL expose its route handler from a directory named `[...nextauth]`.
11. WHEN a sign-in request carries a `callbackUrl`, THE Auth_Service SHALL follow the `callbackUrl` only when it is a same-origin path and SHALL otherwise redirect to the default landing path.
12. THE Auth_Service SHALL carry the user id in the JWT, SHALL declare the user id on the typed Session, and SHALL handle an absent Session without throwing.
13. THE Vouch_App SHALL match public routes in the proxy by exact path or path-segment boundary, so that a path such as `/dropbox` does not match the public route `/drop`.
14. THE Vouch_App SHALL serve `/api/actions/*` and `/actions.json` without a Session and with the CORS headers in Requirement 13.
15. WHEN the Vouch_App starts, THE Vouch_App SHALL validate that `AUTH_SECRET` and `DATABASE_URL` are present and SHALL fail with an error that names the missing variable and not its value.
16. IF the Drop_Store is unreachable during sign-in, THEN THE Auth_Service SHALL return a "service unavailable" result that is distinct from the "invalid credentials" result.

### Requirement 2: CoinGecko Wallet Data Retrieval

**User Story:** As a Vouch operator, I want all wallet history to come from live CoinGecko responses fetched on the server, so that every score is grounded in real data and the API key stays private.

#### Acceptance Criteria

1. THE CoinGecko_Client SHALL call the CoinGecko Pro API at the base URL `https://pro-api.coingecko.com/api/v3` and authenticate with the `x-cg-pro-api-key` request header.
2. THE CoinGecko_Client SHALL read the key from the environment variable `COINGECKO_API_KEY` and SHALL run only in server-side code.
3. WHEN a verification is requested, THE CoinGecko_Client SHALL request balances from `GET /onchain/wallets/{address}/balances` with `networks=solana`, `reserve_in_usd_min=5000` and `value_usd_min=1`.
4. WHEN a verification is requested, THE CoinGecko_Client SHALL request transfers from `GET /onchain/networks/solana/wallets/{address}/transfers` and follow `meta.next_cursor` until it is null or until the configured page cap is reached.
5. WHEN a verification is requested, THE CoinGecko_Client SHALL request trades from `GET /onchain/networks/solana/wallets/{address}/trades` with `include_anomalous=true` and follow `meta.next_cursor` until it is null or until the configured page cap is reached.
6. WHEN a verification is requested, THE CoinGecko_Client SHALL request PnL from `GET /onchain/wallets/{address}/pnl` with `networks=solana`.
7. WHEN a balance entry has a null `balance`, THE CoinGecko_Client SHALL compute the balance as `Number(balance_raw) / 10^decimals`.
8. WHEN a transfers or trades request includes `from` or `to`, THE CoinGecko_Client SHALL send both values and keep the window at or below 30 days.
9. THE CoinGecko_Client SHALL parse each response into typed objects and SHALL treat a field that fails schema validation as a data error rather than substituting a default value.
10. THE CoinGecko_Client SHALL issue the balances, transfers, trades and PnL requests for one wallet concurrently.
11. IF a wallet address is not a valid base58 Solana public key of 32 bytes, THEN THE Verify_API SHALL reject the request with HTTP 400 before any CoinGecko call is made.
12. THE Vouch_App SHALL NOT include the CoinGecko API key in any client bundle, HTML response, API response body, log line, error message or Verification_Proof.
13. THE CoinGecko_Client SHALL treat a balances response as the top 50 holdings by value, including native SOL at address `11111111111111111111111111111111`, and SHALL treat a null `value_usd` as a token that could not be valued.
14. THE CoinGecko_Client SHALL identify wrapped SOL by the address `So11111111111111111111111111111111111111112` and native SOL by the address in criterion 13, and THE design phase SHALL document how the Scoring_Engine counts the two.
15. THE design phase SHALL decide between the `@coingecko/coingecko-typescript` SDK (constructed with `new Coingecko({ proAPIKey, environment: "pro" })`) and a thin typed fetch client, and SHALL verify any SDK method names against the CoinGecko Docs MCP before use (see Assumption A24).
16. THE Vouch_App SHALL treat the wallet balances, transfers, PnL and trades endpoints as Analyst-plan endpoints with limits of 500,000 calls and 500 requests per minute, and with an API key that expires on 31 December 2026.

### Requirement 3: Deterministic Entropy Scoring

**User Story:** As a Vouch operator, I want a pure, explainable scoring function, so that the same wallet data always yields the same Score and anyone can audit how it was reached.

#### Acceptance Criteria

1. THE Scoring_Engine SHALL be a pure function of its typed input (balances, transfers, trades, PnL and a reference time), with no network access, no randomness and no reads of the system clock.
2. THE Scoring_Engine SHALL return an integer Score from 0 to 100, a Verdict and an Audit_Trail.
3. THE Scoring_Engine SHALL compute Pillar 1 (Verified Liquid Holdings, 0 to 35 points) from the count of Liquid_Tokens: 0 tokens = 0, 1 token = 15, 2 or 3 tokens = 25, 4 or more tokens = 35.
4. THE Scoring_Engine SHALL compute Pillar 2 (Transfer Temporal Entropy and Cadence, 0 to 35 points) from the timestamps of transfers and trades, using the standard deviation and the coefficient of variation (CV = standard deviation divided by mean) of inter-event intervals, and the count of unique counterparties.
5. WHEN fewer than 2 events exist, THE Scoring_Engine SHALL award exactly 5 points for Pillar 2.
6. WHEN the CV of inter-event intervals is below 0.15, THE Scoring_Engine SHALL award exactly 5 points for Pillar 2.
7. WHEN the CV is at least 0.15 and at least 3 unique counterparties exist, THE Scoring_Engine SHALL award between 5 and 35 points for Pillar 2 using the documented scaling formula (see Assumption A3).
8. THE Scoring_Engine SHALL compute Pillar 3 (Organic Trading and Drawdown Resilience) as the sum of: minus 20 points when any trade has `is_anomalous` set to true, plus 15 points when holding duration exceeds 7 days, and plus 15 points when realized or unrealized PnL is non-zero across at least 2 distinct pools.
9. THE Scoring_Engine SHALL compute the final Score as the sum of the three pillar values, clamped to the range 0 to 100 and rounded to an integer by a documented rounding rule.
10. THE Scoring_Engine SHALL assign Verdict VERIFIED_HUMAN for Score 60 or higher, NEW_EXPLORER for Score 30 to 59 inclusive, and SUSPECTED_BOT for Score below 30.
11. THE Audit_Trail SHALL record every input metric used, every threshold evaluated, each pillar's raw and applied value, whether clamping changed the total, and the Verdict, in a JSON structure that is stable across runs.
12. FOR ALL valid inputs, THE Scoring_Engine SHALL return a Score between 0 and 100 inclusive and a Verdict consistent with that Score (bounds property).
13. FOR ALL valid inputs, calling THE Scoring_Engine twice with identical input SHALL produce byte-identical serialized output (determinism property).
14. FOR ALL valid inputs, adding one Liquid_Token to the input while holding all other inputs constant SHALL NOT decrease the Score (monotonicity property).
15. FOR ALL valid inputs, adding one unique counterparty to an organic-cadence input SHALL NOT decrease the Pillar 2 value (monotonicity property).
16. FOR ALL valid inputs, flagging one additional trade as anomalous SHALL NOT increase the Score (monotonicity property).
17. FOR ALL valid inputs, reordering the transfer and trade lists SHALL NOT change the Score (order-independence property).
18. FOR ALL Audit_Trails, serializing to JSON and parsing back SHALL produce a structure equal to the original (round-trip property).
19. IF the input contains a malformed timestamp, a negative amount, or a non-finite number, THEN THE Scoring_Engine SHALL return a typed error and no Score.

### Requirement 4: Verdict Tiers and Access Policy

**User Story:** As a Creator, I want clear rules for what each Verdict can do on my Drop, so that humans get through without friction and bots face a real cost.

#### Acceptance Criteria

1. WHEN the Verdict is VERIFIED_HUMAN on a Waitlist_Drop, THE Vouch_App SHALL grant access with no deposit.
2. WHEN the Verdict is VERIFIED_HUMAN on an Event_Pass_Drop, THE Vouch_App SHALL offer the pass at the Drop's base price.
3. WHEN the Verdict is NEW_EXPLORER on a Waitlist_Drop, THE Vouch_App SHALL offer access either through a Humanity_Bond of 0.02 Devnet SOL or through a valid referral code issued by a VERIFIED_HUMAN (see Assumption A1).
4. WHEN the Verdict is NEW_EXPLORER on an Event_Pass_Drop, THE Vouch_App SHALL offer the pass at the base price either with a Humanity_Bond of 0.02 Devnet SOL staked in the same transaction or through a valid referral code (see Assumption A2).
5. WHEN the Verdict is SUSPECTED_BOT on a Waitlist_Drop, THE Vouch_App SHALL require a Humanity_Bond of 0.05 Devnet SOL before granting access.
6. WHEN the Verdict is SUSPECTED_BOT on an Event_Pass_Drop, THE Vouch_App SHALL charge the Surge_Price of 10 times the base price.
7. THE Vouch_App SHALL apply the Surge_Price only to the SUSPECTED_BOT Verdict.
8. WHEN a referral code is submitted, THE Verify_API SHALL accept the code only if the issuing wallet holds a Claim_Receipt for the same Drop with Verdict VERIFIED_HUMAN, the code is unused, and the code is unexpired.
9. WHEN a referral code is accepted, THE Verify_API SHALL mark the code as consumed so that the code cannot be reused.
10. THE Vouch_App SHALL limit each VERIFIED_HUMAN wallet to a Creator-configured number of referral codes per Drop, with a default of 2.
11. WHERE the Creator enables dynamic bond sizing for a Drop, THE Vouch_App SHALL scale the Humanity_Bond amount by a multiplier that is derived from live CoinGecko SOL price volatility, is never below 1.0, and never exceeds the maximum documented in the design (see Assumption A6).
12. THE Vouch_App SHALL display, next to every Verdict, a plain-English limitation notice stating that new legitimate users can score low and can still gain access through a refundable bond or a referral.
13. THE Vouch_App SHALL define the Verdict thresholds (60 and 30) and bond and surge amounts as named configuration constants in one module, shared by the Scoring_Engine, Verify_API, Actions_API and Vouch_Program parameters.

### Requirement 5: Verifiable Proof

**User Story:** As a Visitor, I want to see exactly what data produced my result, so that I can trust the verdict was not invented.

#### Acceptance Criteria

1. WHEN a verification completes, THE Vouch_App SHALL create a Verification_Proof listing each CoinGecko endpoint path called, its query parameters excluding the API key, the request timestamp in UTC, the HTTP status, and the SHA-256 hash of the exact response body bytes.
2. THE Proof_Drawer SHALL show the endpoints called, the Liquid_Token count, the per-pillar score breakdown, the SHA-256 response hashes, the Attribution_Text and a link to the Devnet Explorer for the related transaction when one exists.
3. THE Proof_Drawer SHALL be collapsed by default, expandable by keyboard and pointer, and labeled "Inspect Verifiable CoinGecko Proof".
4. THE Vouch_App SHALL derive every displayed Score, price, liquidity figure and transfer metric from a stored Verification_Proof built from live CoinGecko responses.
5. IF a metric cannot be derived from a live CoinGecko response, THEN THE Vouch_App SHALL display "Not available" for that metric and SHALL NOT substitute an estimate, a cached value from another wallet, or a placeholder number.
6. THE Vouch_App SHALL hash the response body before parsing, so that a reviewer holding the same response bytes can reproduce the SHA-256 value.
7. WHERE a stored Verification_Proof is reused from cache, THE Proof_Drawer SHALL show the original request timestamp and the label "Reused from a verification run at <timestamp>".
8. FOR ALL stored Verification_Proofs, recomputing the Score by running the Scoring_Engine on the stored derived inputs SHALL produce the stored Score (replay property).

### Requirement 6: Resilience, Caching and Rate-Limit Budgeting

**User Story:** As a Vouch operator, I want the product to behave honestly and stay inside API limits when CoinGecko is slow, limited or down, so that users never get a fake result and the key is not exhausted.

#### Acceptance Criteria

1. IF any required CoinGecko request fails with a network error, a timeout, HTTP 429, HTTP 5xx or a schema validation error, THEN THE Verify_API SHALL return a "verification unavailable" result with a retry control and SHALL NOT return a Score or Verdict.
2. IF CoinGecko returns HTTP 429, THEN THE CoinGecko_Client SHALL honor the `Retry-After` header when present, retry with exponential backoff and jitter up to 2 times, and then fail as in criterion 1.
3. IF CoinGecko returns HTTP 401, HTTP 403, or error code 10002, 10005, 10010 or 10011, THEN THE Vouch_App SHALL show a generic "service unavailable" message to Visitors and SHALL log an operator alert that names the error code and no key material.
4. IF verification is unavailable, THEN THE Actions_API SHALL return an ActionError response and SHALL NOT return a transaction.
5. THE CoinGecko_Client SHALL enforce a global request budget below the plan limit, configurable through an environment variable, with a default of 300 requests per minute against the Analyst limit of 500 requests per minute (see Assumption A9).
6. THE CoinGecko_Client SHALL count requests that return 4xx or 5xx status against the budget.
7. WHEN a verification for the same wallet is requested within a configurable freshness window (default 10 minutes), THE Verify_API SHALL reuse the stored Verification_Proof instead of calling CoinGecko again.
8. WHEN concurrent verifications for the same wallet are in flight, THE Verify_API SHALL share one set of CoinGecko calls among them.
9. THE CoinGecko_Client SHALL cap pagination at a configurable maximum number of pages per endpoint (default 3) and SHALL record in the Audit_Trail when the cap truncated the data.
10. THE CoinGecko_Client SHALL apply a per-request timeout of at most 8 seconds.
11. WHILE the global budget is exhausted, THE Verify_API SHALL return a "busy, try again shortly" result with the number of seconds until the budget refills.
12. THE Vouch_App SHALL monitor the remaining monthly credits through CoinGecko's API usage endpoint at most once per hour and SHALL log a warning when less than 20 percent of monthly credits remain.

### Requirement 7: Server Attestation and Trust Model

**User Story:** As a Creator, I want the program to accept only scores my backend actually computed, so that no client can claim to be a verified human or dodge the surge price.

#### Acceptance Criteria

1. WHEN a verification yields a Verdict for a wallet and a Drop, THE Verify_API SHALL produce an Attestation signed with the Attester_Key over: program id, cluster id, Drop_Account address, wallet address, Score, Verdict, price class (face value, surge, or bond), required lamports, expiry timestamp and a 16-byte random nonce.
2. THE Attestation SHALL expire no later than 120 seconds after issue.
3. THE Vouch_Program SHALL verify the Attestation signature through the Solana ed25519 signature-verification precompile instruction included in the same transaction, and SHALL read it through instruction introspection.
4. THE Vouch_Program SHALL reject an instruction when the attested wallet differs from the transaction signer, when the attested Drop_Account differs from the supplied account, or when the Attestation is expired by the on-chain clock.
5. THE Vouch_Program SHALL derive the required payment and bond amounts from the attested Verdict and the Drop_Account's `base_price_lamports`, and SHALL reject any client-supplied `paid_lamports`, `bond_lamports`, `tier_score` or `is_surge` value that differs from the derived value.
6. THE Vouch_Program SHALL accept an Attestation signature only from the Attester_Key registered in the Program_Config.
7. THE Vouch_Program SHALL prevent replay of a consumed Attestation because the Claim_Receipt and Bond_Escrow PDAs are unique per Drop and wallet and cannot be created twice.
8. THE Verify_API SHALL record each issued nonce in the Drop_Store and SHALL refuse to issue a second Attestation with the same nonce.
9. IF the Attester_Key is rotated, THEN THE Vouch_Program SHALL accept a new key only from the Program_Config authority and SHALL reject Attestations from the previous key.
10. THE Vouch_App SHALL hold the Attester_Key secret only in a server-side secret store or environment variable, and SHALL NOT expose the Attester_Key in any client bundle, log or API response.
11. THE Vouch_App SHALL document in the README the trust model, including that the Attester is a trusted off-chain signer, and the effect of Attester_Key compromise.

### Requirement 8: Drop State on Chain

**User Story:** As a Creator, I want my Drop recorded on Solana, so that supply, claims and blocked bots are transparent and tamper-resistant.

#### Acceptance Criteria

1. WHEN a Creator signs `create_drop(slug, drop_type, base_price_lamports, max_supply, gated_content_hash)`, THE Vouch_Program SHALL create a Drop_Account PDA with seeds `[b"drop", creator, slug]`.
2. THE Drop_Account SHALL store creator, slug, drop_type (0 = WaitlistGate, 1 = EventPass), base_price_lamports, max_supply, claimed_count, bots_blocked_count, cashback_pool_lamports, gated_content_hash and the creation timestamp.
3. IF the slug is longer than 32 bytes or contains characters outside lowercase letters, digits and hyphen, THEN THE Vouch_Program SHALL reject `create_drop`.
4. IF `drop_type` is not 0 or 1, or `max_supply` is 0, THEN THE Vouch_Program SHALL reject `create_drop`.
5. IF a Drop_Account for the same creator and slug already exists, THEN THE Vouch_Program SHALL reject `create_drop`.
6. WHEN `claimed_count` equals `max_supply`, THE Vouch_Program SHALL reject further claims for that Drop.
7. THE Vouch_Program SHALL use checked arithmetic for every lamport and counter calculation and SHALL reject an operation that would overflow.
8. THE Vouch_Program SHALL be deployed to Devnet and its program id SHALL be recorded in the README, `Anchor.toml` and the Vouch_App configuration.

### Requirement 9: Claims and Surge Pricing

**User Story:** As a Claimant, I want to claim at the right price in one tap, so that humans pay face value and scalpers pay the surge.

#### Acceptance Criteria

1. WHEN a Claimant submits `claim_verified` with a valid Attestation, THE Vouch_Program SHALL create a Claim_Receipt PDA with seeds `[b"claim", drop, user]` recording the Verdict, Score, paid lamports, surge flag and timestamp.
2. IF a Claim_Receipt already exists for the same Drop and user, THEN THE Vouch_Program SHALL reject the claim.
3. WHEN the attested price class is face value, THE Vouch_Program SHALL transfer `base_price_lamports` from the Claimant to the Creator.
4. WHEN the attested price class is surge, THE Vouch_Program SHALL transfer `base_price_lamports` to the Creator, transfer the remainder of the Surge_Price into the Drop's cashback vault, and add the remainder to `cashback_pool_lamports`.
5. WHEN a claim succeeds, THE Vouch_Program SHALL increment `claimed_count` by 1.
6. WHEN a claim or bond is processed for the SUSPECTED_BOT Verdict, THE Vouch_Program SHALL increment `bots_blocked_count` by 1 (see Assumption A8).
7. WHERE the Drop is a Waitlist_Drop, THE Vouch_Program SHALL accept `claim_verified` with price class face value and `paid_lamports` of 0 for VERIFIED_HUMAN.
8. IF the Claimant's account balance cannot cover the required lamports plus rent, THEN THE Vouch_App SHALL show a plain-English "Not enough test funds" message before the Claimant is asked to sign.
9. WHEN a transaction is confirmed, THE Vouch_App SHALL fetch the Claim_Receipt from the chain and display the result from the on-chain record rather than from the client's local state.

### Requirement 10: Humanity Bond

**User Story:** As a new but legitimate user, I want a refundable deposit path, so that a low score does not lock me out.

#### Acceptance Criteria

1. WHEN a Claimant submits `stake_humanity_bond` with a valid Attestation, THE Vouch_Program SHALL transfer the attested bond amount into a Bond_Escrow PDA with seeds `[b"bond", drop, user]`.
2. THE Bond_Escrow SHALL record the staker, the Drop, the lamports, the staked-at timestamp, the `unlock_timestamp` equal to staked-at plus 7 days (604800 seconds), and a refunded flag.
3. IF a Bond_Escrow already exists for the same Drop and user, THEN THE Vouch_Program SHALL reject the stake.
4. WHEN the on-chain clock is at or after `unlock_timestamp`, AND the staker signs `refund_humanity_bond`, THE Vouch_Program SHALL return 100 percent of the escrowed lamports to the staker and close the Bond_Escrow, returning rent to the staker.
5. IF the on-chain clock is before `unlock_timestamp` and demo mode is not active, THEN THE Vouch_Program SHALL reject `refund_humanity_bond`.
6. IF the signer of `refund_humanity_bond` is not the recorded staker, THEN THE Vouch_Program SHALL reject the refund.
7. WHEN a Bond_Escrow is refunded, THE Vouch_Program SHALL NOT revoke the Claimant's access to the Drop already granted.
8. THE Vouch_App SHALL display the time remaining until each bond unlocks on the Passport page using the on-chain `unlock_timestamp`.
9. FOR ALL Bond_Escrows, the sum of lamports returned to the staker on refund SHALL equal the lamports deposited (conservation property).

### Requirement 11: Cashback Pool Distribution

**User Story:** As a Verified Human who bought at face value, I want a share of the surge surplus, so that scalper pressure benefits real fans.

#### Acceptance Criteria

1. WHEN an Event_Pass_Drop's `claimed_count` reaches `max_supply` or the Creator closes the Drop, THE Vouch_Program SHALL record a cashback snapshot containing the final `cashback_pool_lamports` and the count of Claim_Receipts with Verdict VERIFIED_HUMAN (see Assumption A5).
2. WHEN a Claimant holding a VERIFIED_HUMAN Claim_Receipt for a closed Drop signs `claim_cashback`, THE Vouch_Program SHALL transfer an equal share of the snapshot pool, equal to the pool divided by the VERIFIED_HUMAN receipt count rounded down, to the Claimant.
3. THE Vouch_Program SHALL mark each Claim_Receipt as cashback-claimed so that the Claimant cannot claim cashback twice.
4. IF the Claimant's Claim_Receipt has a Verdict other than VERIFIED_HUMAN or a surge flag of true, THEN THE Vouch_Program SHALL reject `claim_cashback`.
5. IF the Drop has zero VERIFIED_HUMAN receipts at closure, THEN THE Vouch_Program SHALL allow the Creator to withdraw the pool after a 30-day grace period.
6. AFTER the cashback claim window of 30 days closes, THE Vouch_Program SHALL allow the Creator to withdraw the remaining pool and rounding remainder.
7. THE Vouch_App SHALL display the live Cashback_Pool amount and, after closure, each eligible fan's claimable amount on the Drop page and the Passport page.
8. FOR ALL closed Drops, the sum of cashback paid to fans plus the Creator withdrawal SHALL equal the snapshot pool (conservation property).

### Requirement 12: Demo Fast-Unlock Safety

**User Story:** As a hackathon judge, I want to test bond refunds without waiting 7 days, and as an operator I want that shortcut to be impossible in production.

#### Acceptance Criteria

1. WHERE the Vouch_Program is built with the Cargo feature `demo`, THE Vouch_Program SHALL include a code path that allows refunds before `unlock_timestamp`.
2. THE Vouch_Program SHALL honor the demo fast-unlock path only when the Program_Config `demo_mode` value is true.
3. THE Vouch_Program SHALL allow only the Program_Config authority to set `demo_mode`.
4. WHERE the Vouch_Program is built without the Cargo feature `demo`, THE Vouch_Program SHALL exclude the fast-unlock code path from the compiled binary.
5. IF a build targets Mainnet, THEN THE build tooling SHALL fail unless the `demo` feature is disabled.
6. WHILE `demo_mode` is true, THE Vouch_App SHALL display a persistent banner stating that demo mode is active and that bonds can be refunded early.
7. THE README SHALL document how a judge triggers the demo refund and state that the fast-unlock path is absent from production builds.
8. THE Vouch_App SHALL NOT accept a Visitor-supplied demo flag in any request.

### Requirement 13: Solana Actions and Blinks

**User Story:** As a Creator, I want each Drop to work as a Blink, so that people can verify and claim from a link shared anywhere.

#### Acceptance Criteria

1. THE Vouch_App SHALL serve `public/actions.json` mapping `/drop/*` to `/api/actions/drop/*`.
2. WHEN the Actions_API receives GET `/api/actions/drop/{slug}`, THE Actions_API SHALL return an ActionGetResponse with type "action", icon, title, description, label "Verify Humanity & Claim", and `links.actions`.
3. THE description of every ActionGetResponse SHALL include the Attribution_Text.
4. WHEN the Actions_API receives POST with a body containing `account`, THE Actions_API SHALL validate `account` as a Solana public key, run the verification, and return `{ transaction, message }` with a base64-serialized unsigned Devnet transaction.
5. WHEN the Verdict is VERIFIED_HUMAN, THE Actions_API SHALL build a `claim_verified` transaction at face value.
6. WHEN the Verdict is SUSPECTED_BOT on an Event_Pass_Drop, THE Actions_API SHALL build a `claim_verified` transaction at the Surge_Price.
7. WHEN the Verdict is SUSPECTED_BOT or NEW_EXPLORER on a Waitlist_Drop, THE Actions_API SHALL build a `stake_humanity_bond` transaction for the bond amount defined in Requirement 4.
8. THE Actions_API SHALL include in each built transaction the ed25519 instruction that carries the Attestation, set the fee payer to `account`, and use a recent Devnet blockhash.
9. THE Actions_API SHALL include in the `message` field a plain-English statement of the price or bond amount and why it applies.
10. THE Actions_API SHALL answer OPTIONS requests and set `Access-Control-Allow-Origin: *`, `Access-Control-Allow-Methods: GET,POST,OPTIONS` and `Access-Control-Allow-Headers: Content-Type, Authorization, Content-Encoding, Accept-Encoding` on every response.
11. THE Actions_API SHALL set the headers `X-Action-Version` and `X-Blockchain-Ids` (Devnet CAIP-2 identifier) and `Access-Control-Expose-Headers` listing both, on every response (see Assumption A10).
12. IF the slug does not match an existing Drop, THEN THE Actions_API SHALL return HTTP 404 with an ActionError.
13. IF the Drop is sold out, closed or the Claimant already holds a Claim_Receipt, THEN THE Actions_API SHALL return an ActionError with a plain-English message and SHALL NOT build a transaction.
14. THE Actions_API SHALL NOT include the Gated_Secret in any response.
15. THE Actions_API SHALL be subject to the same rate limits and fail-closed behavior as the Verify_API.

### Requirement 14: Drop Creation

**User Story:** As a Creator, I want to publish a protected Drop in about 30 seconds, so that I can share it right away.

#### Acceptance Criteria

1. THE Vouch_App SHALL provide a `/create` page that lets a Creator choose "Gated Waitlist / Secret Link / Perk" or "Anti-Scalper Event / Merch Pass".
2. THE Create page SHALL collect title, description, image, slug, and, for Waitlist_Drops, the Gated_Secret, and, for Event_Pass_Drops, base price in SOL and maximum supply.
3. WHEN a Creator submits valid input, THE Vouch_App SHALL request the Creator's wallet signature on a `create_drop` Devnet transaction.
4. WHEN the `create_drop` transaction is confirmed, THE Drops_API SHALL verify the Drop_Account on chain and then publish the Drop in the Drop_Store and in the public feed.
5. THE Create page SHALL output the shareable Drop URL and the dial.to Blink URL for the Drop, each with a copy control.
6. THE Vouch_App SHALL compute `gated_content_hash` as the SHA-256 of the Gated_Secret and submit only the hash on chain.
7. THE Drops_API SHALL accept Drop metadata creation only from a request with a valid Session whose wallet equals the Creator wallet.
8. IF validation fails, THEN THE Create page SHALL show the error next to the field that failed, in plain English.
9. IF the Creator abandons the flow before on-chain confirmation, THEN THE Drops_API SHALL delete the unconfirmed Drop metadata and any stored Gated_Secret within 24 hours.
10. THE Create page SHALL show an estimate of the Devnet transaction cost before the Creator signs.
11. THE Drops_API SHALL limit the uploaded image to 1 MB and an allow-list of PNG, JPEG and WebP types.

### Requirement 15: Drop Page and One-Tap Claim

**User Story:** As a Claimant, I want a single "Verify & Claim" button with no CAPTCHA, so that I get in quickly and see why.

#### Acceptance Criteria

1. THE Vouch_App SHALL serve a `/drop/[slug]` page showing the Drop title, description, type, supply remaining, price or bond information, Humans Verified count, Bots Blocked count and the Attribution_Text.
2. WHEN a Claimant selects "Verify & Claim", THE Drop page SHALL request the wallet connection, ask for the gasless Sign_In_Message if no Session exists, run verification, and present the outcome with a Plain_Status.
3. WHEN the outcome requires a transaction, THE Drop page SHALL present the price or bond amount in plain English and request a single wallet signature.
4. WHEN a claim succeeds on an Event_Pass_Drop, THE Drop page SHALL show the Vouch_Pass_Card with a QR code that encodes the Claim_Receipt address and Drop slug.
5. WHEN a claim succeeds on a Waitlist_Drop, THE Drop page SHALL show the unlocked Gated_Secret received from the Gated Content Service (Requirement 16).
6. THE Drop page SHALL include the Proof_Drawer for the Claimant's latest Verification_Proof.
7. WHILE verification is running, THE Drop page SHALL show a progress state that names the current step in plain English and includes an accessible live-region announcement.
8. IF verification is unavailable (Requirement 6), THEN THE Drop page SHALL show a message that no result was produced, why, and a "Try again" button.
9. THE Drop page SHALL render useful Open Graph metadata that includes the Drop title and the Attribution_Text.
10. THE Drop page SHALL show humans-verified and bots-blocked counts read from the Drop_Account on chain.
11. WHEN a Claim_Receipt is verified for a QR scan, THE Vouch_App SHALL provide a creator-facing check that reads the Claim_Receipt on chain and reports valid or invalid (see Assumption A11).

### Requirement 16: Gated Secret Protection

**User Story:** As a Creator, I want my secret link or perk released only to people who actually claimed, so that it cannot be scraped.

#### Acceptance Criteria

1. THE Drops_API SHALL store each Gated_Secret encrypted at rest with authenticated encryption, using a key held outside the Drop_Store.
2. THE Vouch_App SHALL NOT include any Gated_Secret in static pages, client bundles, public API responses, Open Graph tags, Blink responses or logs.
3. WHEN a request asks for a Gated_Secret, THE Gated Content Service SHALL verify a valid Session, then read the Claim_Receipt or Bond_Escrow for that wallet and Drop from Devnet, and release the secret only if one exists.
4. IF the wallet has no Claim_Receipt or Bond_Escrow for the Drop, THEN THE Gated Content Service SHALL respond with HTTP 403 and no secret material.
5. THE Gated Content Service SHALL send the secret with `Cache-Control: no-store`.
6. THE Gated Content Service SHALL verify that SHA-256 of the decrypted secret equals `gated_content_hash` on chain before release.
7. THE Gated Content Service SHALL log each release with timestamp, Drop and wallet, and no secret content.
8. WHEN a Creator deletes a Drop, THE Drops_API SHALL delete the stored secret.

### Requirement 17: Landing Page and Live Drops Feed

**User Story:** As a new Visitor, I want to understand Vouch in seconds and see live Drops, so that I know it is real and active.

#### Acceptance Criteria

1. THE Vouch_App SHALL serve `/` with a one-sentence plain-English description of Vouch, a primary call to action to browse or create a Drop, and a live Drops feed.
2. THE Drops feed SHALL show for each Drop the title, type, supply remaining, a "Humans Verified" count and a "Bots Blocked" count, each read from the Drop_Account.
3. THE Vouch_App SHALL define "Bots Blocked" in a tooltip as "Wallets that looked like automated accounts and were asked for a refundable deposit or a higher price".
4. IF the chain RPC is unreachable, THEN THE feed SHALL show the last known counts with the timestamp of the last successful read.
5. THE Vouch_App SHALL show the Attribution_Text in the global footer on every page.
6. THE Vouch_App SHALL show the Attribution_Text on every Drop card.
7. WHEN the feed contains no Drops, THE Vouch_App SHALL show an empty state with a "Create the first Drop" call to action.

### Requirement 18: Honest Bot Simulator

**User Story:** As a judge or prospective Creator, I want to watch Vouch score fresh bot-like wallets live, so that I can see it works without trusting canned numbers.

#### Acceptance Criteria

1. WHEN a Visitor selects "Simulate Bot Attack" for a Drop, THE Bot_Simulator SHALL generate 5 new random Solana key pairs and score each through the same Verify_API pipeline used for real Claimants.
2. THE Bot_Simulator SHALL display, for each wallet, the live CoinGecko-derived Score, Verdict, Plain_Status and a link to the Proof_Drawer.
3. WHERE the Visitor supplies up to 5 real fresh wallet addresses, THE Bot_Simulator SHALL score those addresses instead of generated ones.
4. THE Bot_Simulator SHALL label every simulated result "Simulated test wallet" and SHALL NOT present a simulated result as a real claim.
5. THE Bot_Simulator SHALL NOT write simulated results to the on-chain `bots_blocked_count` or `claimed_count` and SHALL NOT add simulated results to the Bots Blocked or Humans Verified displays.
6. THE Bot_Simulator SHALL NOT use hard-coded, pre-recorded or randomly generated Scores.
7. IF any lookup fails, THEN THE Bot_Simulator SHALL show that row as "Lookup unavailable" with a retry control and SHALL continue with the remaining rows.
8. THE Bot_Simulator SHALL limit each IP address to one simulation run per minute and 10 runs per hour.
9. THE Bot_Simulator SHALL show the number of CoinGecko API calls the run used.

### Requirement 19: Passport

**User Story:** As a returning user, I want one place to see my status, passes, perks and bonds, so that I can manage them without technical knowledge.

#### Acceptance Criteria

1. THE Vouch_App SHALL serve `/passport`, which requires a connected wallet and a Session.
2. THE Passport page SHALL show the user's latest Plain_Status and Score from the most recent non-expired Verification_Proof.
3. THE Passport page SHALL list claimed passes with their Vouch_Pass_Cards, unlocked perks, and Drops where cashback is claimable.
4. THE Passport page SHALL list active Humanity_Bonds with amount, unlock time and a "Claim Refund" button.
5. WHEN the user selects "Claim Refund" on a bond whose unlock time has passed, THE Passport page SHALL request one wallet signature for `refund_humanity_bond` and show the confirmed result.
6. WHILE a bond's unlock time has not passed and demo mode is not active, THE Passport page SHALL disable "Claim Refund" and show the remaining time.
7. THE Passport page SHALL derive passes, bonds and receipts from on-chain accounts owned by the Vouch_Program for the user's wallet.
8. THE Passport page SHALL offer "Delete my verification data" as defined in Requirement 23.
9. WHEN a user has no passes or bonds, THE Passport page SHALL show an empty state that points to the live Drops feed.

### Requirement 20: Embeddable "Sign in with Solana Reputation" Widget

**User Story:** As a developer of another site, I want a drop-in widget that replaces our CAPTCHA, so that real people pass and bots are slowed down.

#### Acceptance Criteria

1. THE Vouch_App SHALL provide a Reputation_Widget that a host site can embed with a script tag or a React component and a public site identifier.
2. WHEN a Visitor completes the widget flow, THE Reputation_Widget SHALL return to the host a signed result containing wallet, Verdict, Score band (not the full Audit_Trail), issued-at, expiry of at most 10 minutes and a nonce.
3. THE Vouch_App SHALL expose a verification endpoint that lets the host's server confirm a widget result's signature, expiry and single use.
4. THE Reputation_Widget SHALL use the same gasless Sign_In_Message flow as Requirement 1.
5. IF verification is unavailable, THEN THE Reputation_Widget SHALL return a distinct "unavailable" state to the host and SHALL NOT return a Verdict.
6. THE Reputation_Widget SHALL show the Attribution_Text.
7. THE Vouch_App SHALL restrict widget results to hosts whose origin is registered for the site identifier.
8. THE Reputation_Widget SHALL be keyboard-operable and expose accessible names for every control.
9. THE Reputation_Widget SHALL not store or transmit any data beyond what Requirement 23 allows.

### Requirement 21: Pay-With-Any-Token Quoting

**User Story:** As a Claimant holding a liquid token, I want to see what a pass costs in that token, so that I understand the price in my own terms.

#### Acceptance Criteria

1. WHERE the Creator enables token quoting for an Event_Pass_Drop, THE Drop page SHALL show the ticket price quoted in each Liquid_Token held by the Claimant.
2. THE CoinGecko_Client SHALL request token prices from `GET /onchain/simple/networks/solana/token_price/{addresses}` with `include_total_reserve_in_usd=true`.
3. THE Drop page SHALL offer a token as a quote only when the token's `total_reserve_in_usd` is at least 20 times the ticket price in USD.
4. IF a token's pool liquidity is below 20 times the ticket price, THEN THE Drop page SHALL show the token as "Not enough market depth" and SHALL NOT show a quote for it.
5. THE Drop page SHALL derive the ticket price in USD from the live CoinGecko SOL price at quote time and show the quote timestamp.
6. THE Drop page SHALL state that quotes are informational and that settlement on this Devnet release uses Devnet SOL (see Assumption A12).
7. WHEN the quote is older than 60 seconds, THE Drop page SHALL refresh or mark the quote stale before the Claimant signs.
8. IF the token price request fails, THEN THE Drop page SHALL hide the token quotes and show "Quotes unavailable".

### Requirement 22: CoinGecko Attribution

**User Story:** As the product owner, I want CoinGecko credited wherever its data appears, so that Vouch complies with the hackathon rules and the CoinGecko attribution guide.

#### Acceptance Criteria

1. THE Vouch_App SHALL display the Attribution_Text in the global footer, on every Drop card, in the Proof_Drawer, on the Passport page, in Bot_Simulator results and in the Reputation_Widget.
2. THE Actions_API SHALL include the Attribution_Text in the description of every ActionGetResponse.
3. THE Attribution_Text SHALL link to CoinGecko.
4. THE Vouch_App SHALL follow the CoinGecko Brand Guidelines for logo, color and placement when a logo is shown (see Assumption A13).
5. THE Vouch_App SHALL NOT state or imply that CoinGecko partners with, endorses or operates Vouch.
6. THE README SHALL state that data is provided by CoinGecko and link to the CoinGecko API terms.
7. THE Vouch_App SHALL attribute CoinGecko data wherever the data is shown, following https://brand.coingecko.com/resources/attribution-guide.

### Requirement 23: Privacy and Consent

**User Story:** As a Visitor, I want to know what is analysed and kept, so that I can decide whether to proceed.

#### Acceptance Criteria

1. WHEN a Visitor starts a first verification, THE Vouch_App SHALL show a plain-English consent notice stating that Vouch reads the wallet's public history, what is stored, and for how long, and SHALL proceed only after the Visitor accepts.
2. THE Drop_Store SHALL store per verification only: wallet address, Drop identifier, Score, Verdict, Audit_Trail, per-endpoint response hashes and timestamps, and the derived metrics required to replay the Score.
3. THE Drop_Store SHALL NOT store raw CoinGecko response bodies beyond the freshness window defined in Requirement 6, and SHALL NOT store IP addresses beyond rate-limit counters with a lifetime of at most 24 hours.
4. THE Drop_Store SHALL delete Verification_Proofs 30 days after creation (see Assumption A14).
5. WHEN a user selects "Delete my verification data" with a valid Session, THE Vouch_App SHALL delete that wallet's stored Verification_Proofs, referral codes and nonces within 60 seconds.
6. THE Vouch_App SHALL tell the user that on-chain Claim_Receipts and Bond_Escrows are public and cannot be deleted.
7. THE Vouch_App SHALL NOT sell, share or use wallet analysis for advertising or profiling beyond the Verdict for the Drop requested.
8. THE Vouch_App SHALL publish a privacy page linked from the footer.
9. THE Vouch_App SHALL NOT load third-party analytics scripts that receive wallet addresses.

### Requirement 24: Abuse Resistance

**User Story:** As an operator, I want the verification endpoints hardened, so that attackers cannot drain my CoinGecko budget or farm verdicts.

#### Acceptance Criteria

1. THE Verify_API and Actions_API SHALL rate-limit requests by IP address and by wallet address, with defaults of 10 requests per minute per IP and 5 verifications per hour per wallet.
2. IF a rate limit is exceeded, THEN THE Verify_API SHALL return HTTP 429 with a `Retry-After` header.
3. THE Verify_API SHALL require a valid Session for browser-initiated verification, and THE Actions_API SHALL rely on the Claimant's transaction signature as proof of wallet control.
4. THE Verify_API SHALL reject request bodies larger than 8 KB and reject unexpected fields.
5. THE Verify_API SHALL validate every input with a schema at the route boundary.
6. THE Vouch_App SHALL set security headers including Content-Security-Policy, X-Content-Type-Options, Referrer-Policy and frame restrictions on pages other than the widget frame.
7. THE Vouch_App SHALL set CORS `Access-Control-Allow-Origin: *` only on the Actions_API routes and `public/actions.json`.
8. THE Verify_API SHALL return the same response shape and comparable latency for unknown and known wallets so that wallet existence is not leaked by error differences beyond the Score itself.
9. THE Vouch_App SHALL limit each Creator wallet to a configurable number of new Drops per day (default 20).

### Requirement 25: Secrets and Repository Hygiene

**User Story:** As the product owner, I want no secret ever committed, so that the key and the entry stay valid.

#### Acceptance Criteria

1. THE repository SHALL contain `.env.example` listing every environment variable name with placeholder values and no real secret.
2. THE repository `.gitignore` SHALL ignore `.env` and `.env.local` and SHALL un-ignore `.env.example` by adding the rule `!.env.example` after the existing `.env*` rule (see Assumption A15).
3. THE Vouch_App SHALL read the CoinGecko key from `COINGECKO_API_KEY` and SHALL NOT use `COINGECKO_PRO_API_KEY` (see Assumption A16).
4. THE Vouch_App SHALL validate at server start that required environment variables are present and SHALL fail with an error that names the variable but not its value.
5. THE Vouch_App SHALL expose to the browser only environment variables prefixed `NEXT_PUBLIC_`, and no secret SHALL use that prefix.
6. WHEN the final audit runs, THE audit SHALL confirm that `git status` is clean, that a search of the working tree and git history finds no string beginning "CG-" and no value of the configured secrets, and that `next build` completes without errors.
7. THE Vouch_App SHALL NOT log request headers that contain the API key.
8. THE Vouch_App SHALL pass `bun run lint` with no errors.
9. THE repository SHALL NOT contain the value of `DATABASE_URL`, including its credentials, in any specification document or committed file, and SHALL keep that value only in `.env.local` or `.env`, which are gitignored.
10. THE operator SHALL treat the `DATABASE_URL` credential that was pasted into a chat session as exposed and SHALL rotate it in the Prisma console before any deployment (see Assumption A25).

### Requirement 26: Consumer UX, Accessibility and Responsiveness

**User Story:** As a person new to crypto, I want clear words and a usable interface on my phone, so that I can use Vouch without help.

#### Acceptance Criteria

1. THE Vouch_App SHALL use plain-English wording on primary screens and SHALL NOT show the terms "PDA", "lamports", "ed25519", "mainnet", "devnet" or "attestation" on primary screens outside the Proof_Drawer and a clearly marked "Technical details" area.
2. THE Vouch_App SHALL present statuses as Plain_Status strings such as "Verified Human • Tier 1 Organic Member", "New Explorer • Tier 2", "Extra checks needed • Tier 3" and "142 Bot Attempts Blocked".
3. THE Vouch_App SHALL be designed mobile-first and remain fully usable at a viewport width of 360 CSS pixels with no horizontal scroll.
4. THE Vouch_App SHALL meet WCAG 2.2 level AA for color contrast, focus visibility, keyboard operation and labeling on all pages in this specification.
5. THE Vouch_App SHALL not convey a Verdict by color alone and SHALL pair each Verdict with text and an icon.
6. WHEN the user prefers reduced motion, THE Vouch_Pass_Card and progress animations SHALL be disabled or replaced with static equivalents.
7. WHILE any asynchronous operation runs, THE Vouch_App SHALL show a loading state, and WHEN the operation fails, THE Vouch_App SHALL show a plain-English error with a next step.
8. WHERE the wallet is a mobile wallet, THE Vouch_App SHALL support connection through the Wallet Standard and Solana wallet adapter.
9. THE Vouch_App SHALL show a persistent "Devnet test funds" indicator wherever money amounts are shown, so that a user cannot confuse test SOL with real value.
10. THE Vouch_App SHALL show a verification result within 10 seconds at the 95th percentile under normal CoinGecko response times (see Assumption A17).

### Requirement 27: Persistence Durability

**User Story:** As an operator, I want data to survive restarts and redeploys, so that Drops, secrets and nonces are not lost.

#### Acceptance Criteria

1. THE Drop_Store SHALL persist data across process restarts, redeploys and serverless instance recycling.
2. THE Drop_Store SHALL be reachable from all deployed instances of the Vouch_App with consistent reads of nonces, rate-limit counters and consumed referral codes.
3. THE Drop_Store SHALL NOT depend on the local filesystem of a serverless instance for any durable data.
4. THE Drop_Store SHALL apply versioned schema migrations that are committed to the repository and run with `prisma migrate`.
5. WHEN a nonce is consumed, THE Drop_Store SHALL make the consumption atomic so that two concurrent requests cannot both succeed.
6. THE Drop_Store SHALL run on a free tier of its hosting provider so that the total running cost remains $0 (see Assumption A18).
7. THE README SHALL document how to provision the Drop_Store and run migrations from a clean checkout.
8. IF the Drop_Store is unreachable, THEN THE Vouch_App SHALL fail closed on claims and gated-secret release and show a retry message.
9. THE Drop_Store SHALL be PostgreSQL (Prisma Postgres) referenced by `DATABASE_URL` and accessed through the Prisma_Client with the `@prisma/adapter-pg` driver adapter.
10. THE repository SHALL pin `prisma`, `@prisma/client` and `@prisma/adapter-pg` to one stable Prisma 7 line and SHALL NOT use a Prisma 8 release candidate (see Assumption A26).
11. THE repository SHALL provide `prisma.config.ts` at the repository root that exports `defineConfig` from `prisma/config` with the schema path, the migrations path and the datasource url read from `DATABASE_URL`, and SHALL replace the existing `definePrismaConfig` skills-only configuration.
12. THE repository SHALL generate the Prisma_Client to `src/generated/prisma`, imported as `@/generated/prisma/client`, and SHALL either gitignore that directory and run `prisma generate` on `postinstall`, or commit it, with the first choice as the default.
13. THE Vouch_App SHALL create exactly one Prisma_Client per server process and cache it on `globalThis` in development.
14. THE Drop_Store schema SHALL define at least these models: User (id, unique walletAddress), AuthNonce, Drop, VerificationProof (endpoint, timestamp, sha256, response snapshot with a retention period), ClaimRecord, BondRecord and Referral.
15. THE Vouch_App SHALL distinguish a database error from a null result, so that the `withTryCatch` helper does not turn a database failure into the same value as "not found" or "invalid credentials" on authentication paths.

### Requirement 28: Observability

**User Story:** As an operator, I want structured logs and metrics, so that I can see failures and budget use.

#### Acceptance Criteria

1. THE Vouch_App SHALL emit structured JSON logs for each verification with a request id, a truncated wallet address (first 4 and last 4 characters), Drop, Score, Verdict, cache hit or miss, CoinGecko call count and duration.
2. THE Vouch_App SHALL log each CoinGecko request with endpoint template, status code and duration, and without the API key, full wallet address or response body.
3. THE Vouch_App SHALL expose an authenticated health endpoint reporting Drop_Store reachability, last successful CoinGecko call time, RPC reachability and remaining request budget.
4. THE Vouch_App SHALL include the request id in user-facing error messages so that users can report it.
5. WHEN the CoinGecko error rate exceeds 20 percent over 5 minutes, THE Vouch_App SHALL log an operator alert.

### Requirement 29: Testing

**User Story:** As a maintainer, I want automated tests across the scorer, API and program, so that changes do not silently break trust guarantees.

#### Acceptance Criteria

1. THE repository SHALL include property-based tests for the Scoring_Engine covering the properties in Requirement 3 criteria 12 to 18.
2. THE repository SHALL include example-based unit tests for every threshold boundary: 0, 1, 2, 3 and 4 Liquid_Tokens; CV of 0.149 and 0.15; 2 and 3 unique counterparties; Score 29, 30, 59 and 60; and total sums below 0 and above 100.
3. THE repository SHALL include smoke tests that call the live CoinGecko_Client against a known active Solana wallet and a freshly generated empty wallet and assert on response shape and Verdict ordering, and these tests SHALL skip with a clear message when `COINGECKO_API_KEY` is absent.
4. THE repository SHALL include `tests/vouch.ts` Anchor tests that pass on a local validator and on Devnet for: create_drop success and each rejection in Requirement 8; claim at face value; claim at surge with the pool increment; double-claim rejection; attestation rejection for wrong wallet, wrong Drop, expired, wrong signer and altered amounts; bond stake; early refund rejection; refund after unlock; demo-mode refund; cashback claim and conservation; and sold-out rejection.
5. THE repository SHALL include API tests for the Verify_API, Actions_API and Gated Content Service that mock CoinGecko responses for error and 429 paths.
6. THE repository SHALL include tests that assert no response from any route contains the CoinGecko API key value.
7. THE repository SHALL include accessibility checks of the main pages with an automated tool.
8. THE repository SHALL run lint, type-check, unit and property tests in one command that exits non-zero on failure.
9. THE Verification_Proof round-trip, bounds, determinism and replay properties SHALL run in the standard test command.

### Requirement 30: Submission, README and Track Alignment

**User Story:** As a hackathon entrant, I want everything judges require delivered and traceable, so that Vouch is eligible and scored on its strengths.

#### Acceptance Criteria

1. THE repository SHALL be public on GitHub and SHALL contain a README with setup steps that a judge can follow to run the app from a clean checkout.
2. THE README SHALL contain a section "How CoinGecko API is used" listing each endpoint, its purpose and how the response influences the Score.
3. THE README SHALL contain a section "How Solana is used" covering Actions and Blinks, the wallet adapter, the Anchor program accounts and instructions, the attestation, and the Devnet and Mainnet split.
4. THE README SHALL include between 2 and 4 screenshots or GIFs.
5. THE README SHALL state that the repository's initial commit is dated 5 December 2026 and SHALL list what was built from 1 December 2026 for an existing project.
6. THE README SHALL list honest limitations: false positives for new legitimate users, only 30 days of transfer and trade history available, no native SOL transfer data, reliance on CoinGecko data coverage, and the Attester trust assumption.
7. THE submission SHALL include a live app or demo URL, a demo video of at most 3 minutes viewable by anyone with the link, and the repository link, all before 15 December 2026, 23:59 UTC.
8. THE Vouch_App SHALL be entered in the Consumer track only.
9. THE README SHALL map each judging criterion (usefulness, CoinGecko data at work, execution, Solana integration, design and demo) to the features that satisfy it.
10. THE repository SHALL contain the files listed in the repository layout: `programs/vouch/src/lib.rs`, `tests/vouch.ts`, `public/actions.json`, `src/app/page.tsx`, `src/app/create`, `src/app/drop/[slug]`, `src/app/passport`, `src/app/api/verify/route.ts`, `src/app/api/drops/route.ts`, `src/app/api/actions/drop/[slug]/route.ts`, `src/lib/coingecko.ts`, `src/lib/entropy-scorer.ts`, `src/lib/solana.ts`, `src/components/VouchPassCard.tsx`, `src/components/ProofDrawer.tsx`, `src/components/BotSimulator.tsx`, `.env.example` and `README.md`.
11. THE README SHALL document the demo script for the 3-minute story: a human wallet claim, a fresh-wallet bond or surge, the Proof_Drawer, and the Blink on dial.to.
12. THE README SHALL state that continued operation after 31 December 2026 requires a CoinGecko plan that includes the wallet endpoints (Assumption A9).
13. THE submission SHALL include a public GitHub repository, a README containing setup steps and `.env.example`, and the sections "How CoinGecko API is used" and "How Solana is used".
14. THE README SHALL make the `.env.example` file easy to find, and SHALL note that the Builder Kit refers to it as `env.example` (see Assumption A27).
15. THE submission SHALL be made one project per track, by the deadline of 15 December 2026, 23:59 UTC, with winners announced on 22 December 2026.

### Requirement 31: Stack, Networks and Developer Tooling

**User Story:** As a developer, I want the stack and lookup tools fixed up front, so that implementation uses current APIs and costs nothing.

#### Acceptance Criteria

1. THE Vouch_App SHALL use Next.js App Router with TypeScript and Tailwind CSS on the versions in `package.json`, and implementers SHALL read the relevant guides in `node_modules/next/dist/docs/` before writing code that uses a Next.js API (per AGENTS.md).
2. THE Vouch_App SHALL conform to the existing `next.config.ts` settings, including `cacheComponents`, and SHALL ensure that wallet-specific and secret-bearing responses are not cached across users.
3. THE Vouch_App SHALL use Auth.js (`next-auth` v5 beta) for sign-in and Prisma 7 with PostgreSQL for persistence (Requirements 1 and 27), and SHALL use `@solana/web3.js`, `@coral-xyz/anchor`, `@solana/wallet-adapter-react` and `@solana/actions`, with exact versions pinned in the lockfile and chosen during design for mutual compatibility.
4. THE Vouch_App SHALL perform Mainnet_Reads through CoinGecko with `network=solana` and SHALL execute every write on Devnet.
5. THE Vouch_App SHALL display which network each data item came from wherever the distinction affects meaning (Mainnet history versus Devnet test funds).
6. THE total running cost of the system SHALL be $0 for the hackathon period using free tiers only.
7. THE implementers SHALL use these sanctioned lookup tools for current API facts during implementation: the CoinGecko agent skill (`npx skills add coingecko/skills -g -y`), the CoinGecko MCP (`https://mcp.pro-api.coingecko.com/mcp`), the CoinGecko Docs MCP (`https://docs.coingecko.com/mcp`), the Solana dev skill (`npx skills add https://github.com/solana-foundation/solana-dev-skill`) and the Solana MCP (`https://mcp.solana.com/mcp`).
8. THE spec phase SHALL NOT install any of these tools.
9. THE Vouch_App SHALL NOT use CoinGecko webhooks, which are not included in hackathon access.
10. WHERE streaming data is required, THE Vouch_App SHALL use the CoinGecko REST or WebSocket API and SHALL keep any WebSocket connection server-side.

### Requirement 32: Computed Labels Are Vouch's Own

**User Story:** As a Visitor, I want to know which numbers come from CoinGecko and which Vouch calculated, so that I do not mistake Vouch's judgment for CoinGecko data.

#### Acceptance Criteria

1. THE Vouch_App SHALL label every Computed_Label as calculated by Vouch, including the Score, tier, Verdict, surge decision and bond decision.
2. THE Vouch_App SHALL show next to the Score the text "Vouch Score is calculated by Vouch from CoinGecko onchain data".
3. THE Vouch_App SHALL NOT present a Computed_Label as a field returned by CoinGecko in any page, Blink response, README or demo video.
4. THE Proof_Drawer SHALL separate CoinGecko-provided inputs from Vouch-computed values.
5. THE README section "How CoinGecko API is used" SHALL state that scores, labels and decisions are Vouch's own.

### Requirement 33: Eligibility and Product Positioning

**User Story:** As a hackathon entrant, I want to avoid anything the track rules exclude, so that Vouch is eligible to win.

#### Acceptance Criteria

1. THE Vouch_App SHALL NOT be a reskin of a Builder Kit recipe, including the consumer-wallet recipe.
2. THE Vouch_App SHALL ship working functionality and SHALL NOT present mock-ups as features.
3. THE repository SHALL NOT contain a leaked API key or secret in the working tree or git history.
4. THE Vouch_App and the demo video SHALL NOT present fabricated results as live results.
5. THE demo video SHALL show a story of at most 3 minutes that ties Vouch to the track ideas "Pay with any token" (Requirement 21) and "Blinks and widgets" (Requirements 13 and 20).
6. THE submission SHALL include 2 to 4 screenshots or GIFs, a live app or demo link, and a demo video of at most 3 minutes.

### Requirement 34: Current Repo State (Work To Be Done)

**User Story:** As a developer, I want the gaps between the repository and this specification listed, so that implementation starts from known facts.

#### Acceptance Criteria

1. THE implementation SHALL add the Prisma schema, `prisma/schema.prisma`, and generate the Prisma_Client, because neither the schema nor a generated client exists in the repository today.
2. THE implementation SHALL add the `/connect` page, because the page does not exist in the repository today.
3. THE implementation SHALL replace the bare-address credential check in `src/auth.ts` with the Sign-In With Solana flow in Requirement 1.
4. THE implementation SHALL rename the route handler directory `src/app/api/auth/[...next-auth]` to `[...nextauth]`.
5. THE implementation SHALL remove or use the unused helper and the unused type import that currently exist in the source.
6. THE implementation SHALL align the Prisma CLI, client and adapter versions as described in Requirement 27.

## Assumptions and Discrepancies

Each item below is an explicit decision or a verified difference from the supplied spec. Items marked "Decided" were resolved by the user choosing the ideal option and need no further confirmation.

### Tier and Scoring Decisions

- **A1 (Decided): Resolving "score < 60" against the three tiers.** The vision says any Score below 60 gets a bond or surge. The tier table splits 30 to 59 from below 30. Resolution: VERIFIED_HUMAN is 60 and above. NEW_EXPLORER is 30 to 59 and receives a 0.02 Devnet SOL refundable bond or a referral unlock, never the surge. SUSPECTED_BOT is below 30 and receives the 0.05 bond on waitlists or the 10x surge on event passes. The tier bounds (60, 30) are assumptions drawn from the user's rubric and are named constants (Requirement 4, criterion 13).
- **A2 (Decided): NEW_EXPLORER on Event Passes is not defined in the spec.** Resolution: the pass is sold at the base price with a 0.02 SOL bond staked atomically in the same transaction, or at base price with a referral. The surge is reserved for SUSPECTED_BOT to limit harm to legitimate new users.
- **A3: Pillar 2 scaling formula.** The spec fixes the endpoints (5 points for under 2 events or CV below 0.15) and the maximum (35) but not the scale between. The design phase SHALL define a documented, monotone formula with a value from 5 to 35 for CV at or above 0.15 and 3 or more unique counterparties, and a value from 5 to 20 for CV at or above 0.15 with fewer than 3 counterparties. Requirement 3 criteria 7 and 15 constrain it.
- **A4: Clamping.** Pillar 3 ranges from minus 20 to plus 30, so the pillar sum can be negative. The final Score is the sum of all pillars clamped to 0 to 100. The minus 20 penalty therefore reduces points from Pillars 1 and 2. The Audit_Trail records when clamping applies.
- **A5 (Decided): Cashback distribution.** The spec leaves distribution open. Resolution: pull-based equal shares to VERIFIED_HUMAN face-value claimants after the Drop closes, with a 30-day claim window and a creator withdrawal of any remainder. This needs a snapshot and `claim_cashback` instruction (an addition to the four listed instructions). Dust from rounding goes to the Creator.
- **A6: Dynamic bond sizing.** The spec mentions live network congestion and volatility "where feasible". CoinGecko documents no congestion data. Volatility can be derived from CoinGecko SOL price data. Congestion would need Solana RPC priority-fee data, which is not CoinGecko. Resolution: bond sizing is optional, off by default, volatility-based only, bounded (never below base amounts), and its inputs appear in the Proof_Drawer.
- **A7 (Decided): Additional program instructions.** Trust and safety need `initialize_config` and `set_attester` (Program_Config), a Drop closure instruction and `claim_cashback`. The spec lists four instructions. The Anchor program therefore has more than four instructions, and tests cover all of them. Also decided: the ed25519 Attestation model (Requirement 7), and demo fast-unlock that requires both the Cargo feature `demo` and the Program_Config `demo_mode` flag (Requirement 12).
- **A8: Meaning of Bots Blocked.** The spec increments `bots_blocked_count` on surge claims. Resolution: the counter increments whenever a SUSPECTED_BOT verdict is consumed on chain (surge claim or bond stake). The UI definition says "asked for a refundable deposit or a higher price", not "denied".

### CoinGecko Verification Results

Checked against docs.coingecko.com on the date of this spec.

- **A9: Plan and limits.** The four wallet endpoints are available on Analyst plan and above. The hackathon Analyst key provides 500,000 calls and 500 requests per minute, and expires on 31 December 2026. Each verification needs at least 4 calls. At the default budget of 300 requests per minute, the sustained ceiling is about 75 verifications per minute. All requests count toward rate limits, including 4xx and 5xx. Production after 31 December needs a paid plan with these endpoints. The access form deadline is 12 December, 23:59 UTC.
- **A-D1: Balances.** Path and parameters match: `GET /onchain/wallets/{address}/balances`, `networks` (required, one VM family per request), `reserve_in_usd_min`, `value_usd_min`, `per_page` (1 to 100, default 50). `balance` can be null, and the fallback is correct. `price_usd`, `value_usd` and `total_reserve_in_usd` can also be null, so the Scoring_Engine treats null as "not a Liquid_Token".
- **A-D2: Transfers.** Path matches. `per_page` default is 100 and maximum 300. Pagination uses `cursor`, not page numbers. `from` and `to` must be provided together with a window of at most 30 days; the default is the last 7 days. Native SOL transfers are not supported, so a wallet that only moves SOL has no transfer events. This is a known false-positive source and is stated in the README.
- **A-D3: Trades.** Path matches. `per_page` default is 100 and maximum 300 (the spec said 50). `include_anomalous` defaults to false, so anomalous trades are hidden unless the request sets `include_anomalous=true` (Requirement 2, criterion 5). The `is_anomalous` flag is the only wash-trade signal found.
- **A-D4: PnL.** Path matches. The response has totals and per-token stats (buy and sell counts, USD amounts, realized and unrealized PnL). It has no anomaly flag, no pool address and no holding-duration field. Resolution: wash flags come from trades `is_anomalous`; "distinct pools" is counted from trade `pool_address`; holding duration is derived from trade timestamps within the 30-day window and, therefore, cannot detect holdings older than 30 days beyond what balances show. The design SHALL document the exact derivation and its limit.
- **A-D5: Token price.** The correct path is `GET /onchain/simple/networks/{network}/token_price/{addresses}` (matches the spec). The parameter `include_liquidity_reserve` does not exist. The documented parameter is `include_total_reserve_in_usd=true`. Requirement 21 uses the documented name.
- **A-D6: Circular sender clusters.** No endpoint for circular sender clusters was found in the documentation index. Requirement 3 relies only on the trade-level `is_anomalous` flag.
- **A-D7: Authentication.** Header `x-cg-pro-api-key` is confirmed. A query parameter `x_cg_pro_api_key` also exists, but Vouch uses only the header so keys do not appear in URLs and logs.
- **A-D8: Builder Kit.** The Builder Kit text was supplied by the user and is incorporated (see Introduction and Requirements 2, 22, 30, 32 and 33). The kit's wallet endpoint facts match the endpoints in Requirement 2.
- **A19: Webhooks.** Not included in hackathon access. Vouch does not use them.

### Solana Actions Verification Results

- **A10: Actions headers and version.** sRFC 31 defines the response headers `X-Action-Version` and `X-Blockchain-Ids` (CAIP-2). For Devnet the identifier is `solana:EtWTRABZaYq6iMfeYKouRu166VU2xqa1`. Browsers also need `Access-Control-Expose-Headers` for both. The sRFC says clients treat a missing `X-Blockchain-Ids` as Mainnet, so Vouch must send it or Blink clients will treat the Drop as a Mainnet action. The spec's CORS header list omits these, and sRFC 31 mentions future request headers `X-Accept-Action-Version` and `X-Accept-Blockchain-Ids`. The design phase SHALL confirm through the Solana MCP whether to add them to `Access-Control-Allow-Headers`. The label "Blinks v2" could not be confirmed in official sources, and the design SHALL pin the spec version that the installed `@solana/actions` implements.
- **A11: QR verification.** The spec does not define how a venue verifies a Vouch Pass. Resolution: the QR encodes the Claim_Receipt address, and a creator-facing check reads the receipt on chain.
- **A20: Blink client allow-listing and Devnet support.** Blink clients can require registration of the action host, and Devnet Actions may need a client option to unfurl. Vouch's dial.to URL is for demonstration. The design SHALL verify the exact dial.to URL form for an unregistered Devnet action. Identity and chained actions are optional in the spec and are out of scope for this release.
- **A21: Ownership proof on the Blink path.** The Actions POST carries only `account`, with no message signature. Any caller can request a transaction for any account, but only the account holder can sign it. Verification results for an arbitrary account use public data and are therefore rate-limited by IP and account (Requirement 24).

### Product Decisions

- **A12: Pay-with-any-token is quote-only on Devnet.** Tokens that CoinGecko prices exist on Mainnet and not on Devnet. Settlement is Devnet SOL. The ticket's USD reference uses the live Mainnet SOL price and is labeled informational.
- **A13: Brand guidelines.** CoinGecko brand guidance says to place "Data powered by" or "Price data provided by" text next to the logo and not to imply partnership or endorsement. The user-specified text "Onchain & market data powered by CoinGecko API" is used. The design SHALL check the guide at brand.coingecko.com for logo assets.
- **A14: Retention.** The 30-day retention for Verification_Proofs and 24-hour retention for rate-limit counters are product decisions, not external requirements.
- **A15: `.gitignore` conflict.** The current `.gitignore` line `.env*` also ignores `.env.example`. A negation rule is required so `.env.example` can be committed.
- **A16: Key variable name.** The user's `.env` contains `COINGECKO_API_KEY`, `AUTH_SECRET` and `DATABASE_URL` (a `postgres://` URL). The spec text mentioning `COINGECKO_PRO_API_KEY` is superseded by `COINGECKO_API_KEY`. The spec asks for `.env.local`; Next.js loads both `.env` and `.env.local`, both are gitignored, and `.env.example` documents all names. No secret values were copied into this document.
- **A17: Latency target.** The 10-second 95th-percentile target is an assumption. It depends on CoinGecko latency, which was not measured in this phase. The design SHALL measure and adjust.
- **A18 (Decided): Persistence.** PostgreSQL on Prisma Postgres, already provisioned and referenced by `DATABASE_URL`, accessed through Prisma ORM with the `@prisma/adapter-pg` driver adapter. SQLite and Supabase are not used (Requirement 27).
- **A22: Referral codes.** Referral-based unlock for NEW_EXPLORER is in the user's spec but the mechanism is not. Resolution: single-use, per-Drop, server-issued codes with the limits in Requirement 4 criteria 8 to 10.
- **A23: Gasless sign-in versus Blink flow.** Message sign-in applies to the web app and widget. The Blink flow uses transaction signing as proof (A21).
- **A24 (Decided): CoinGecko client.** The SDK `@coingecko/coingecko-typescript` exists. Implementation chooses between the SDK and a thin typed fetch client and verifies SDK method names against the Docs MCP (Requirement 2, criterion 15).
- **A25 (Decided): Exposed database credential.** A live `DATABASE_URL` with credentials was pasted into chat. It is treated as exposed and must be rotated in the Prisma console. The value is not recorded in any spec or committed file and lives only in `.env.local` or `.env` (Requirement 25, criteria 9 and 10).
- **A26 (Decided): Prisma version.** The repository has `prisma` ^8.0.0-rc.40 with `@prisma/client` and `@prisma/adapter-pg` ^7.10.1, and `prisma migrate dev` fails under Prisma 8 with "Prisma 7 command, not available in Prisma 8". All three packages are pinned to one stable Prisma 7 line because a release candidate is the wrong base for a product. Migrations use `prisma migrate` and `prisma generate`, and the Prisma 7 CLI reads `prisma.config.ts` (Requirement 27).
- **A27 (Decided): Env example file name.** The Builder Kit says to commit an `env.example`. This specification keeps `.env.example`, and the README makes the file obvious (Requirement 30, criterion 14).
- **A28 (Decided): Sign-in method.** Sign-In With Solana through Auth.js with a Credentials provider, using a database-stored single-use nonce (Requirement 1). This replaces the earlier open wording about the sign-in mechanism.

## Out of Scope

- Mainnet deployment of the Anchor program and real-money settlement.
- Swapping or settling in tokens other than Devnet SOL.
- CoinGecko webhooks.
- Chained actions and Actions identity.
- Machine-learning scoring. The score stays rule-based and deterministic.
- Native mobile apps (the Seeker Mobile Apps track is separate).
