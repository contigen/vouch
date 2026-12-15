# Vouch demo video script

Total length: 2:48 (hard limit 3:00). Record on Devnet against `https://use-vouch.vercel.app` with live results only. Tailored for two zero-mainnet Devnet wallets (`Creator` + `Claimant`) plus live public mainnet addresses in Bot test and Claude MCP.

## Ground rules

- Show only live results. Never fake, edit, or replay a result, and never paste a mock-up as a feature.
- Say once, out loud, that the Vouch Score, tier, verdict, surge price, and bond decision are Vouch's own labels, calculated from CoinGecko onchain data. They are not CoinGecko fields.
- Say "test funds" when money moves. Everything you sign is on Devnet.
- If a step fails on camera, stop, fix it, and re-record that beat. Do not cut in a result from another take.

## Timed script

| Time | On screen | What you say |
| --- | --- | --- |
| 0:00 to 0:15 | Homepage (`use-vouch.vercel.app`) | "Bots and scalpers grab drops before real fans can. Vouch reads a wallet's public Solana history through the CoinGecko API and prices each claim to match. Real fans pay face value; suspected bots pay a 10x surge that funds cashback for verified humans." Show the live drops, click **Connect wallet** (`Claimant` wallet), and approve the single free sign-in message. |
| 0:15 to 0:48 | Event Pass drop (`/drop/summit-afterparty`) | Open **Solana Summit Afterparty Pass** (`0.005 SOL` base price, live artwork, live counts). Click **Verify and claim** with the fresh Devnet wallet. Show the live result (`5/100`, `Extra checks needed · Tier 3`). Say: "The Vouch Score, verdict, surge price, and deposit decision are Vouch's own labels, calculated from CoinGecko onchain data." Point at the **10x surge (`0.05 SOL` of test funds)** and the **live CoinGecko token price guides (USDC, USDT, JUP)**. Click **Approve and claim** in Phantom. Once confirmed, scroll to the **Cashback** panel showing `0.045 SOL` (the 9x surplus) now locked on-chain for verified humans. |
| 0:48 to 1:10 | Proof drawer on the claim result | Click **Inspect Verifiable CoinGecko Proof**. "Anyone can check the work. The top section shows what CoinGecko returned: every endpoint, timestamp, HTTP status, and SHA-256 response hash. The bottom section shows Vouch's three-pillar score calculation." Scroll to the CoinGecko attribution. |
| 1:10 to 1:32 | Homepage **Bot test** (`#bot-test`) | Pick **Solana Summit Afterparty Pass**. Paste `86xCnPeV69n6t3DnyGvkKobf9FdN2H9oiVDdaMpo2MMY` alongside a fresh address and click **Run the bot test**. "Anyone can test live wallets without connecting. Here an active mainnet wallet scores 85 out of 100 — Verified Human — and pays the 0.005 SOL face price, while fresh wallets score 5 and trigger the 10x surge. These results are a demonstration and do not change any drop." |
| 1:32 to 1:55 | **Spool** (`spool-action.vercel.app`) with Waitlist Blink | Open `https://spool-action.vercel.app/?action=solana-action:https://use-vouch.vercel.app/api/actions/drop/solana-summer-early`. "Every drop also works as a Solana Blink. Because dial.to was offline, we built Spool as an open-source Actions v2 runner for Devnet and Mainnet. On a free waitlist, an unverified wallet is not hard-blocked: it posts a refundable 0.05 SOL deposit for 7 days instead." Show the pass artwork and live Blink claim (or confirmed receipt + Explorer link). |
| 1:55 to 2:18 | **Claude** connected to `https://use-vouch.vercel.app/api/mcp` | Switch to Claude (`Plugins → Add → Add custom connector`). Show `Show me the live Vouch drops` rendering interactive cards with `Claim drop` and `Open Blink`, then `Check Vouch reputation for 86xCnPeV69n6t3DnyGvkKobf9FdN2H9oiVDdaMpo2MMY` showing the `85/100` Verified Human card and SHA-256 proof. "Vouch also ships as an MCP App. You can browse live drops and check wallet scores right inside Claude, while signing always stays in your own wallet." |
| 2:18 to 2:35 | `/passport` (as `Claimant` wallet) | "The Passport shows everything this wallet holds: verified passes, the encrypted secret perk unlocked only after claiming on-chain, and refundable deposits with time remaining." Show both claimed passes, the unlocked invite link, and the `0.05 SOL` deposit countdown. |
| 2:35 to 2:48 | `/create` (or Creator drop view) + footer | Show `/create` briefly (do not fill it in). "Creators publish in about 30 seconds: pick a waitlist or event pass, sign one Devnet transaction, and get a web page, a Solana Blink, and live MCP discovery." Close on the footer: "Onchain & market data powered by CoinGecko API." |

Word budget: about 365 spoken words (~2:35 at 140 wpm), leaving room for live clicks and confirmations under the 3:00 hard cap.

## Fallbacks during recording

- **If Spool is slow to unfurl:** Open `https://use-vouch.vercel.app/api/actions/drop/solana-summer-early` in a browser tab and show the live Actions v2 JSON with the drop artwork URL, description, and claim action. State on camera that you are showing the raw Actions response.
- **If Claude stalls on the MCP card:** Open `https://use-vouch.vercel.app/ai` to show the connection address and setup guide, or run the same prompt in Antigravity with the Vouch plugin active.

## Rehearsal checklist

**Accounts and drops**

- [ ] **Creator wallet (`2r7q...HC9W`)** created both `solana-summer-early` (Waitlist with artwork + secret perk) and `summit-afterparty` (Event Pass, `0.005 SOL`, artwork, `Show token price guides` enabled) on **`https://use-vouch.vercel.app`**.
- [ ] **Claimant wallet (`P1Rf...8dH7`)** is in Phantom **Testnet Mode (Solana Devnet)** with at least `0.2` Devnet SOL and has NOT yet claimed `summit-afterparty` (so you can claim it live on camera and watch the Cashback Pool jump to `0.045 SOL`).
- [ ] If you want to click **Verify Humanity & Claim** live inside Spool too, have a fresh 3rd Phantom account funded with `0.1` Devnet SOL on `solana-summer-early`.

**App, Blinks, and MCP**

- [ ] `https://use-vouch.vercel.app` renders PP Neue Montreal cleanly and uses the live CoinGecko API key.
- [ ] Copy `86xCnPeV69n6t3DnyGvkKobf9FdN2H9oiVDdaMpo2MMY` into a scratch note so you can paste it fast into **Bot test**.
- [ ] Pre-open Spool tab (`https://spool-action.vercel.app/?action=solana-action:https://use-vouch.vercel.app/api/actions/drop/solana-summer-early`) with Phantom Devnet connected.
- [ ] Pre-connect Vouch (`https://use-vouch.vercel.app/api/mcp`) in Claude (`Plugins → Add → Add custom connector`) and verify the `Open Blink` button renders.

**Recording**

- [ ] Browser zoom is comfortable to read on a phone. Notifications off. No `.env` or private keys ever visible.
- [ ] Say "test funds" when Devnet SOL moves, and state that Vouch Score / verdict / surge / deposit are Vouch's own labels calculated from CoinGecko onchain data.
- [ ] Total runtime under 3:00. Upload publicly/unlisted and test the link in an incognito window before submitting.

## Attribution and wording

- Attribution text, exactly: "Onchain & market data powered by CoinGecko API". Do not imply a partnership with CoinGecko.
- Say "Vouch Score" and "Vouch's verdict". Never say "CoinGecko's score" or "CoinGecko says this wallet is a bot".
- Keep narration plain. Avoid "PDA", "lamports", "ed25519", and "attestation" out loud (they stay inside the Proof Drawer).
