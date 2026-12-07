import { POLICY, type Verdict } from './policy'

export type PriceClass = 'FACE' | 'SURGE' | 'BOND' | 'FACE_PLUS_BOND' | 'FACE_REFERRED'
export type DropType = 'WAITLIST' | 'EVENT_PASS'
export type OfferInstruction = 'stake_humanity_bond' | 'claim_verified'

export interface Offer {
  priceClass: PriceClass
  /** Total the wallet pays (price + bond), excluding rent and fees. */
  requiredLamports: bigint
  bondLamports: bigint
  priceLamports: bigint
  referralAllowed: boolean
  instructions: OfferInstruction[]
}

/** Price class codes used in the 148-byte attestation message. */
export const PRICE_CLASS_CODE: Record<PriceClass, number> = {
  FACE: 0,
  SURGE: 1,
  BOND: 2,
  FACE_PLUS_BOND: 3,
  FACE_REFERRED: 4,
}

/**
 * Offer policy table (design.md). Mirrors the Rust `derive_requirements`.
 * A valid referral only applies to NEW_EXPLORER. Surge applies only to
 * SUSPECTED_BOT on an Event pass.
 */
export function decideOffer(
  verdict: Verdict,
  dropType: DropType,
  baseLamports: bigint,
  referralValid: boolean,
): Offer {
  const base = dropType === 'EVENT_PASS' ? baseLamports : 0n
  const claim: OfferInstruction[] = ['claim_verified']
  const stakeClaim: OfferInstruction[] = ['stake_humanity_bond', 'claim_verified']

  if (verdict === 'VERIFIED_HUMAN') {
    return { priceClass: 'FACE', requiredLamports: base, bondLamports: 0n, priceLamports: base, referralAllowed: false, instructions: claim }
  }
  if (verdict === 'NEW_EXPLORER') {
    if (referralValid) {
      return { priceClass: 'FACE_REFERRED', requiredLamports: base, bondLamports: 0n, priceLamports: base, referralAllowed: true, instructions: claim }
    }
    const bond = POLICY.BOND_EXPLORER_LAMPORTS
    return {
      priceClass: dropType === 'EVENT_PASS' ? 'FACE_PLUS_BOND' : 'BOND',
      requiredLamports: base + bond,
      bondLamports: bond,
      priceLamports: base,
      referralAllowed: true,
      instructions: stakeClaim,
    }
  }
  if (dropType === 'EVENT_PASS') {
    const price = base * POLICY.SURGE_MULTIPLIER
    return { priceClass: 'SURGE', requiredLamports: price, bondLamports: 0n, priceLamports: price, referralAllowed: false, instructions: claim }
  }
  const bond = POLICY.BOND_BOT_LAMPORTS
  return { priceClass: 'BOND', requiredLamports: bond, bondLamports: bond, priceLamports: 0n, referralAllowed: false, instructions: stakeClaim }
}
