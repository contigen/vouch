/** User-facing error copy. Plain English only. Placeholders: {n} seconds (shown as a human duration), {t} time. */
export const ERROR_COPY = {
  invalid_wallet:
    "That doesn't look like a Solana wallet address. Check it and try again.",
  verification_unavailable:
    "We couldn't read this wallet's history just now, so no result was produced. Try again.",
  busy: 'Vouch is busy right now. Try again in {w}.',
  rate_limited: 'Too many tries. Try again in {w}.',
  already_claimed: 'This wallet already claimed this drop.',
  sold_out: 'This drop is sold out.',
  insufficient_funds: 'Not enough test funds in this wallet for this claim.',
  service_unavailable:
    "We can't reach our database right now. Try again in a minute.",
  bond_locked: "This deposit isn't refundable yet. Time remaining: {t}.",
} as const

export type ErrorCode = keyof typeof ERROR_COPY

/** Messages for sign-in (SIWS) failures. */
export const SIWS_COPY = {
  nonce_unknown: 'This sign-in request was not recognised. Start again.',
  nonce_expired: 'This sign-in request has expired. Start again.',
  nonce_used: 'This sign-in request was already used. Start again.',
  nonce_wrong_wallet:
    'This sign-in request was made for a different wallet. Start again.',
  signature_invalid: "We couldn't confirm that approval. Try signing again.",
  service_unavailable:
    "We can't reach our database right now. Try again in a minute.",
} as const

export type SiwsErrorCode = keyof typeof SIWS_COPY

/** Seconds as plain words: "5 seconds", "a minute", "about 45 minutes", "about an hour". */
export function humanWait(seconds: number): string {
  const s = Math.max(1, Math.ceil(seconds))
  if (s < 60) return s === 1 ? 'a second' : `${s} seconds`
  if (s < 90) return 'a minute'
  const minutes = Math.round(s / 60)
  if (minutes < 60) return `about ${minutes} minutes`
  const hours = Math.round(s / 3600)
  return hours <= 1 ? 'about an hour' : `about ${hours} hours`
}

export function errorCopy(
  code: ErrorCode,
  vars: { n?: number | string; t?: string } = {},
): string {
  return ERROR_COPY[code]
    .replace(
      '{w}',
      vars.n === undefined ? 'a moment' : humanWait(Number(vars.n)),
    )
    .replace('{t}', vars.t ?? '')
}

export function siwsCopy(code: string): string {
  return code in SIWS_COPY
    ? SIWS_COPY[code as SiwsErrorCode]
    : "We couldn't sign you in. Try again."
}

/** Labels for Computed_Labels and the network a number comes from (R32, R4.12, R26.5, R31.5). */
export const LABEL_COPY = {
  /** Shown next to every Score (R32.2). */
  scoreAttribution:
    'Vouch Score is calculated by Vouch from CoinGecko onchain data',
  /** Shown with any Vouch-made label, tier, verdict or decision (R32.1). */
  calculatedByVouch: 'Calculated by Vouch',
  /** Shown when the result is not Verified Human (R4.12). */
  limitation:
    'New people can score low, even when they are real. You can still get in with a refundable deposit or a referral.',
  networkHistory: 'Mainnet history (CoinGecko)',
  networkTestFunds: 'Devnet test funds',
  networkHistoryHint:
    'Your score is based on real wallet history, not test activity.',
  networkTestFundsHint:
    'Deposits and claims use test funds with no real value.',
  scoreLabel: 'Vouch Score',
  verdictLabel: 'Result',
} as const

/** Wallet control and wallet picker (header, connect, claim, create, widget). */
export const WALLET_COPY = {
  connect: 'Connect wallet',
  connectItem: 'Connect',
  pickerTitle: 'Choose a wallet',
  pickerDescription: 'Pick the wallet you want to use with Vouch.',
  cancel: 'Cancel',
  emptyTitle: 'No wallet found',
  emptyBody:
    'Get a Solana wallet such as Phantom or Solflare, then reload this page.',
  connectFailed:
    "We couldn't connect to that wallet. Open it, unlock it and try again.",
  passport: 'Your passport',
  disconnect: 'Disconnect',
} as const
