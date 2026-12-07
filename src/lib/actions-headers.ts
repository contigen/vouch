// Solana Actions response headers (sRFC 31 / actions-spec v2.0).
// `@solana/actions-spec` is types-only and exports no version constant. Its
// index.d.ts is headed "v2.0", so 2.0 is the lowest version covering the
// fields Vouch uses (design A-6).
export const ACTION_VERSION = "2.0";
export const DEVNET_CAIP2 = "solana:EtWTRABZaYq6iMfeYKouRu166VU2xqa1";

export const ACTIONS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET,POST,OPTIONS",
  "Access-Control-Allow-Headers":
    "Content-Type, Authorization, Content-Encoding, Accept-Encoding, X-Accept-Action-Version, X-Accept-Blockchain-Ids",
  "Access-Control-Expose-Headers": "X-Action-Version, X-Blockchain-Ids",
  "X-Action-Version": ACTION_VERSION,
  "X-Blockchain-Ids": DEVNET_CAIP2,
  "Content-Type": "application/json",
} as const;
