# Vouch demo video script

Total length: 2:53 (hard limit 3:00). Record on Devnet against `https://use-vouch.vercel.app` with live results only.

## Ground rules

- Show only live results. Never fake, edit, or replay a result, and never paste a mock-up as a feature (Requirements 33.4, 33.2).
- Say once, out loud, that the score, tier, verdict, surge price, and bond decision are Vouch's own labels, calculated from CoinGecko onchain data. They are not CoinGecko fields (Requirement 32.3).
- Say "test funds" when money moves. Everything you sign is on Devnet.
- If a step fails on camera, stop, fix it, and re-record that beat. Do not cut in a result from another take.

## Timed script

| Time | On screen | What you say |
| --- | --- | --- |
| 0:00 to 0:15 | Landing page (`use-vouch.vercel.app`), then `/connect` | "Bots and scalpers grab drops before real fans can. Vouch checks who is claiming and prices the drop to match. I'll sign in with my wallet." Click **Connect**, approve the wallet, sign the sign-in message. Show that no transaction or fee is involved. |
| 0:15 to 0:42 | Live drop page (`/drop/<slug>`) with live counts | "This is a drop. The counts here are live: how many have claimed, how many are left, and how many bots were blocked." Point at the counts. Click **Claim** with the established human wallet. Show the status line (for example "Verified Human • Tier 1 Organic Member"), the score, and the verdict. Read the line next to the score: "Vouch Score is calculated by Vouch from CoinGecko onchain data." Approve the signature (say "test funds") and show the claim succeed at face price. |
| 0:42 to 1:02 | Proof drawer on the claim result | Open **Inspect Verifiable CoinGecko Proof**. "Anyone can check the work. The top group is what CoinGecko returned: the endpoints, the times, and the hashes. The bottom group is what Vouch calculated from it, including the score and verdict." Scroll to the CoinGecko attribution inside the drawer. |
| 1:02 to 1:25 | Same drop, switch to a bot-looking wallet | "Now a wallet that behaves like a bot." Claim with it. Show the 10x surge price. "The creator still gets the normal price. The 9x extra goes into a cashback pool for verified humans." Open the cashback panel on the drop page and show the pool total. |
| 1:25 to 1:45 | Same drop, switch to a brand-new wallet | "A wallet with no history is not treated as a bot. It can post a refundable bond instead." Show the bond price and unlock time. "If it is a real person, the bond comes back." Switch back to a verified wallet and show **Invite a friend**: "Or a verified human can share a one-time referral code so a friend claims without a deposit." Copy a code. |
| 1:45 to 2:00 | Landing page, **Bot test** section | "Anyone can try the checks without connecting a wallet." Click to run the five test wallets. Show each wallet's verdict and the price it would pay. Say: "These results are a demonstration. They do not change any drop." |
| 2:00 to 2:18 | **Spool** (`spool-action.vercel.app`) with the drop's Blink link | Open the drop's Blink link in Spool (`https://spool-action.vercel.app/?action=solana-action:https://use-vouch.vercel.app/api/actions/drop/<slug>`). "The same drop works as a Solana Blink, so fans can claim from a link in one click. Because dial.to was offline, we built Spool as an open-source Blink runner for Devnet and Mainnet." Show the card unfurl and the claim button. |
| 2:18 to 2:35 | **Claude** with Vouch connected (`/api/mcp`) | Switch to Claude (with `https://use-vouch.vercel.app/api/mcp` already added under `Plugins → Add → Add custom connector`). Ask: `Show me the live Vouch drops`. "Vouch also ships as an MCP App. Inside Claude, you get interactive drop cards, wallet score checks, and pass lookups right in chat, while signing still happens in your own wallet." Point at the **Claim drop** and **Open Blink** buttons. |
| 2:35 to 2:47 | `/passport` | "The Passport shows everything this wallet holds: passes, bonds with time left, and cashback." Show a bond with its remaining time, then click **Claim cashback** on a closed drop. |
| 2:47 to 2:53 | `/create` (show the form, do not fill it all in) | "Creators publish a drop in about 30 seconds: pick a name, supply, and type, sign once, and get a web page, a Blink, and live MCP discovery." Close on the footer: "Onchain & market data powered by CoinGecko API." |

Word budget: the spoken lines above run about 375 words. At a relaxed pace of 140 words a minute that is about 2:40, leaving room for clicks and live responses under the 3:00 cap.

### Optional beat (only if time allows)

Live token quotes are in the build on event passes. Add this only if you trim 10 seconds from the Bot test and Passport beats. Open the quotes panel on the drop page and show a live price. Skip this beat if it shows an error or "Not available".

## Fallbacks during recording

- **If Spool is slow to unfurl:** Open the raw Solana Actions URL (`https://use-vouch.vercel.app/api/actions/drop/<slug>`) in a browser tab and show the live JSON with title, description, and claim action. Say clearly on camera that you are showing the raw Actions v2 response directly.
- **If Claude rate-limits or stalls on the MCP card:** Open `https://use-vouch.vercel.app/ai` to show the connection address and assistant setup, or run the same prompt in Antigravity with the Vouch plugin active. Never cut in an earlier screenshot or take as if it were live.

## Rehearsal checklist

Do all of this at least once, end to end, within 24 hours of recording.

**Accounts and funds**

- [ ] Three Devnet wallets are ready: an established human wallet, a bot-looking wallet, and a brand-new wallet. Each has enough Devnet SOL for the price, bond, and fees.
- [ ] Wallet extension (Phantom or Solflare) is on Devnet. The "Devnet test funds" badge is visible in the app.
- [ ] Each wallet gives the expected result on the live app: Tier 1 verified, 10x surge, and refundable bond.
- [ ] A fresh drop exists with enough supply. Its page shows live counts.
- [ ] At least one drop is closed with a cashback pool above zero, so `/passport` has cashback to claim.

**App, Blinks, and MCP**

- [ ] Production (`https://use-vouch.vercel.app`) is running against the live CoinGecko API key (not fixture mode) and renders PP Neue Montreal cleanly.
- [ ] No result on screen comes from a fixture or cached earlier take. Check the "Reused from a verification run at ..." note in the proof drawer and avoid clips that show it unless you explain it.
- [ ] The demo banner is not showing, or you say why.
- [ ] The proof drawer opens, shows both groups, and shows the CoinGecko attribution.
- [ ] The Bot test runs and returns five rows with no "Not available".
- [ ] The Spool Blink URL (`https://spool-action.vercel.app/?action=solana-action:https://use-vouch.vercel.app/api/actions/drop/<slug>`) is pre-tested in a tab and unfurls cleanly on Devnet.
- [ ] Vouch (`https://use-vouch.vercel.app/api/mcp`) is already connected in Claude (`Plugins → Add → Add custom connector`) and tested on `Show me the live Vouch drops` (showing the updated `Open Blink` button).
- [ ] A referral code is created and unused.

**Recording**

- [ ] Browser zoom is large enough to read on a phone. Notifications are off. No secrets, keys, or private tabs show. The `.env` file is never on screen.
- [ ] Narration states that Vouch's labels are its own, and the CoinGecko attribution shows at least once.
- [ ] Total runtime is under 3:00 with a timer running. If it runs over, trim the Bot test or Passport beat first.
- [ ] The finished video is uploaded so anyone with the link can view it. Test the link in a private window.

## Attribution and wording

- Attribution text, exactly: "Onchain & market data powered by CoinGecko API". It appears in the app footer, the proof drawer, and the MCP App footer. Do not say or imply a partnership with CoinGecko.
- Say "Vouch Score" and "Vouch's verdict". Never say "CoinGecko's score" or "CoinGecko says this wallet is a bot".
- Keep the language plain. Avoid "PDA", "lamports", "ed25519", and "attestation" in narration. Technical terms belong only in the proof drawer.
