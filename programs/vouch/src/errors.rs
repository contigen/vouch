use anchor_lang::prelude::*;

/// Codes start at 6000 and follow the order in the design document.
#[error_code]
pub enum VouchError {
    #[msg("Slug must be 1 to 32 characters from a-z, 0-9 and hyphen")]
    InvalidSlug, // 6000
    #[msg("Drop type must be 0 (waitlist) or 1 (event pass)")]
    InvalidDropType, // 6001
    #[msg("Max supply must be greater than zero")]
    InvalidSupply, // 6002
    #[msg("Price is not allowed for this drop type")]
    InvalidPrice, // 6003
    #[msg("This drop is sold out")]
    SoldOut, // 6004
    #[msg("This drop is closed")]
    DropClosed, // 6005
    #[msg("Attestation is malformed or the ed25519 instruction is missing")]
    BadAttestation, // 6006
    #[msg("Attestation was not signed by the configured attester")]
    WrongAttester, // 6007
    #[msg("Attestation names a different wallet")]
    WrongWallet, // 6008
    #[msg("Attestation names a different drop")]
    WrongDrop, // 6009
    #[msg("Attestation is for a different cluster")]
    WrongCluster, // 6010
    #[msg("Attestation has expired or is not yet valid")]
    Expired, // 6011
    #[msg("Attestation lifetime exceeds 120 seconds")]
    AttestationTooLong, // 6012
    #[msg("Verdict, drop type and price class are not an allowed combination")]
    BadPriceClass, // 6013
    #[msg("Attested amount differs from the derived amount")]
    AmountMismatch, // 6014
    #[msg("A matching bond escrow is required")]
    BondMissing, // 6015
    #[msg("The bond is still locked")]
    BondLocked, // 6016
    #[msg("Signer is not the staker")]
    NotStaker, // 6017
    #[msg("Signer is not the program authority")]
    NotAuthority, // 6018
    #[msg("Demo mode is not compiled into this build")]
    DemoNotCompiled, // 6019
    #[msg("Signer is not the drop creator")]
    NotCreator, // 6020
    #[msg("The drop is not closed")]
    NotClosed, // 6021
    #[msg("The cashback window has closed")]
    CashbackWindowClosed, // 6022
    #[msg("This receipt is not eligible for cashback")]
    NotEligibleForCashback, // 6023
    #[msg("Already claimed")]
    AlreadyClaimed, // 6024
    #[msg("The creator cannot withdraw yet")]
    WithdrawTooEarly, // 6025
    #[msg("A claim receipt already exists for this wallet and drop")]
    ReceiptExists, // 6026
    #[msg("Arithmetic overflow")]
    MathOverflow, // 6027
}
