# Vouch demo video script

Total length: 2:55 (hard limit 3:00). Record on Devnet with live results only.

## Ground rules

- Show only live results. Never fake, edit or replay a result, and never paste a mock-up as a feature (Requirements 33.4, 33.2).
- Say once, out loud, that the score, tier, verdict, surge price and bond decision are Vouch's own labels, calculated from CoinGecko onchain data. They are not CoinGecko fields (Requirement 32.3).
- Say "test funds" when money moves. Everything you sign is on Devnet.
- If a step fails on camera, stop, fix it and re-record that beat. Do not cut in a result from another take.

## Timed script

| Time | On screen | What you say |
| --- | --- | --- |
| 0:00 to 0:15 | Landing page, then `/connect` | "Bots and scalpers grab drops before real fans can. Vouch checks who is claiming and prices the drop to match. I'll sign in with my wallet." Click **Connect**, approve the wallet, sign the sign-in message. Show that no transaction or fee is involved. |
| 0:15 to 0:45 | A live drop page (`/drop/<slug>`) with the live counts | "This is a drop. The counts here are live: how many have claimed, how many are left, how many bots were blocked." Point at the counts. Click **Claim** with the established human wallet. Show the status line (for example "Verified Human • Tier 1 Organic Member"), the score and the verdict. Read the line next to the score: "Vouch Score is calculated by Vouch from CoinGecko onchain data." Approve the signature and show the claim succeed at face price. |
| 0:45 to 1:10 | Proof drawer on the claim result | Open **Inspect Verifiable CoinGecko Proof**. "Anyone can check the work. The top group is what CoinGecko returned: the endpoints, the times and the hashes. The bottom group is what Vouch calculated from it, including the score and verdict." Scroll to the CoinGecko attribution inside the drawer. |
| 1:10 to 1:35 | Same drop, switch to a bot-looking wallet | "Now a wallet that behaves like a bot." Claim with it. Show the surge price. "The creator still gets the normal price. The extra goes into a cashback pool for verified humans." Open the cashback panel on the drop page and show the pool total. |
| 1:35 to 1:55 | Same drop, switch to a brand-new wallet | "A wallet with no history is not treated as a bot. It can post a refundable bond instead." Show the bond price and the unlock time. "If it is a real person, the bond comes back." Then show the **Invite a friend** panel on a verified wallet: "A friend who is new to this wallet can use a one-time referral code to claim without a deposit." Copy a code. |
| 1:55 to 2:15 | Landing page, **Bot test** section | "No wallet needed to try the checks." Click the button to run the five test wallets. Show each wallet's verdict and the price it would pay. Say: "These results are a demonstration. They do not change any drop." |
| 2:15 to 2:35 | `dial.to` with the drop's Blink link | Paste the **Blink link** from the create-drop page or the drop page into `dial.to`. "The same drop works as a Blink, so fans can claim inside a post." Show the card load and the claim button. If it works, claim once. |
| 2:35 to 2:50 | `/passport` | "The Passport shows everything this wallet holds: passes, bonds with time left, and cashback." Show a bond with its remaining time, then **Claim cashback** on a closed drop. |
| 2:50 to 2:55 | `/create` (show the form, do not fill it all in) | "A creator publishes a drop in about 30 seconds: pick a name, supply and type, sign once, and get both a web page and a Blink." Close on the footer: "Onchain & market data powered by CoinGecko API." |

Word budget: the spoken lines above run about 370 words. At a relaxed pace of 140 words a minute that is about 2:40, which leaves room for clicks.

### Optional beat (only if it is live in the build you record)

Token quotes and the embeddable widget are both in the build. Add them only if you can show a real result, and only by trimming 10 seconds from the Bot test and Passport beats. Open the quotes panel on the drop page and show a live price. Then open `/widget/embed` and run one check. Skip this beat if either one shows an error or "Not available".

## If `dial.to` is down

`dial.to` is a third-party service and may be down or slow on the day. Pick the first option that works and say which one you used.

1. Retry once after reloading. Try the `dial.to` Blink inspector (`https://dial.to/?action=solana-action:<your-blink-url>`).
2. Open the raw Blink URL (`/api/actions/drop/<slug>`) in a browser tab. Show the live JSON with the title, description and claim action. Say: "dial.to is unavailable right now, so here is the Blink response it would show."
3. Use another Blink-aware client you have already tested, such as a wallet or social app that unfurls Blinks.

Do not show a screenshot or a recording of an earlier `dial.to` session as if it were live. If you use a fallback, say so on camera.

## Rehearsal checklist

Do all of this at least once, end to end, within 24 hours of recording.

**Accounts and funds**

- [ ] Three Devnet wallets are ready: an established human wallet, a bot-looking wallet and a brand-new wallet. Each has enough Devnet SOL for the price, the bond and fees.
- [ ] Wallet extension is on Devnet. The "Devnet test funds" indicator is visible in the app.
- [ ] Each wallet gives the expected result on the live app: Tier 1 verified, surge, and bond.
- [ ] A fresh drop exists with enough supply. Its page shows live counts.
- [ ] At least one drop is closed with a cashback pool above zero, so the Passport has cashback to claim.

**App and data**

- [ ] The app is running against the real CoinGecko key. It is not in fixture mode. The key has not expired.
- [ ] No result on screen comes from a fixture or a cached earlier take. Check the "Reused from a verification run at ..." note in the drawer and avoid clips that show it unless you explain it.
- [ ] The demo banner is not showing, or you say why. The early refund is not part of the video.
- [ ] The proof drawer opens, shows both groups and shows the CoinGecko attribution.
- [ ] The Bot test runs and returns five rows with no "Not available".
- [ ] The Blink link is copied and ready. `dial.to` loads, or the fallback above is ready.
- [ ] A referral code is created and unused.

**Recording**

- [ ] Browser zoom is large enough to read on a phone. Notifications are off. No secrets, keys or private tabs show. The `.env` file is never on screen.
- [ ] Narration says that Vouch's labels are its own, and the CoinGecko attribution shows at least once.
- [ ] Total runtime is under 3:00 with the timer running. If it runs over, cut the optional beat first, then shorten the Passport beat.
- [ ] The finished video is uploaded so anyone with the link can view it. Test the link in a private window.

## Attribution and wording

- Attribution text, exactly: "Onchain & market data powered by CoinGecko API". It appears in the app footer and the proof drawer. Do not say or imply a partnership with CoinGecko.
- Say "Vouch Score" and "Vouch's verdict". Never say "CoinGecko's score" or "CoinGecko says this wallet is a bot".
- Keep the language plain. Avoid "PDA", "lamports", "ed25519" and "attestation" in narration. Technical terms belong only in the proof drawer.
