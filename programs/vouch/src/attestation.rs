//! Attestation verification (R7) and the offer-table derivation.
//!
//! The ed25519 precompile verifies the signature before the program runs. This module proves the
//! precompile checked *this* attester key over *this* 148-byte message, by reading both from the
//! instruction's own data at canonical offsets and rejecting any other layout.

use anchor_lang::prelude::*;
use anchor_lang::solana_program::ed25519_program;
use anchor_lang::solana_program::sysvar::instructions::{
    load_current_index_checked, load_instruction_at_checked,
};

use crate::constants::*;
use crate::errors::VouchError;
use crate::math::{checked_add_u64, checked_mul_u64};
use crate::state::ProgramConfig;

/// Canonical 16-byte ed25519 instruction header (little endian):
/// 1 signature, padding 0, then signature_offset=16, signature_ix=0xFFFF, public_key_offset=80,
/// public_key_ix=0xFFFF, message_offset=112, message_size=148, message_ix=0xFFFF.
pub const CANONICAL_HEADER: [u8; 16] = [
    1, 0, // num_signatures, padding
    16, 0, // signature_offset
    0xFF, 0xFF, // signature_instruction_index
    80, 0, // public_key_offset
    0xFF, 0xFF, // public_key_instruction_index
    112, 0, // message_data_offset
    148, 0, // message_data_size
    0xFF, 0xFF, // message_instruction_index
];

const PUBKEY_OFFSET: usize = 80;
const MESSAGE_OFFSET: usize = 112;

/// Decoded 148-byte attestation message.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Attestation {
    pub magic: [u8; 8],
    pub program_id: Pubkey,
    pub cluster: u8,
    pub drop: Pubkey,
    pub wallet: Pubkey,
    pub score: u8,
    pub verdict: u8,
    pub price_class: u8,
    pub required_lamports: u64,
    pub issued_at: i64,
    pub expiry: i64,
    pub nonce: [u8; 16],
}

fn arr<const N: usize>(b: &[u8]) -> [u8; N] {
    let mut out = [0u8; N];
    out.copy_from_slice(&b[..N]);
    out
}

impl Attestation {
    /// Decodes the fixed layout. Fails unless `data` is exactly 148 bytes.
    pub fn decode(data: &[u8]) -> Result<Self> {
        require!(data.len() == ATTESTATION_LEN, VouchError::BadAttestation);
        Ok(Self {
            magic: arr(&data[0..8]),
            program_id: Pubkey::new_from_array(arr(&data[8..40])),
            cluster: data[40],
            drop: Pubkey::new_from_array(arr(&data[41..73])),
            wallet: Pubkey::new_from_array(arr(&data[73..105])),
            score: data[105],
            verdict: data[106],
            price_class: data[107],
            required_lamports: u64::from_le_bytes(arr(&data[108..116])),
            issued_at: i64::from_le_bytes(arr(&data[116..124])),
            expiry: i64::from_le_bytes(arr(&data[124..132])),
            nonce: arr(&data[132..148]),
        })
    }

    /// Inverse of `decode`; used by tests.
    pub fn encode(&self) -> [u8; ATTESTATION_LEN] {
        let mut out = [0u8; ATTESTATION_LEN];
        out[0..8].copy_from_slice(&self.magic);
        out[8..40].copy_from_slice(self.program_id.as_ref());
        out[40] = self.cluster;
        out[41..73].copy_from_slice(self.drop.as_ref());
        out[73..105].copy_from_slice(self.wallet.as_ref());
        out[105] = self.score;
        out[106] = self.verdict;
        out[107] = self.price_class;
        out[108..116].copy_from_slice(&self.required_lamports.to_le_bytes());
        out[116..124].copy_from_slice(&self.issued_at.to_le_bytes());
        out[124..132].copy_from_slice(&self.expiry.to_le_bytes());
        out[132..148].copy_from_slice(&self.nonce);
        out
    }
}

/// Checks the ed25519 instruction data and the attestation fields. Pure; no sysvar access.
pub fn verify_attestation_data(
    ix_data: &[u8],
    attester: &Pubkey,
    cluster: u8,
    drop_key: &Pubkey,
    signer: &Pubkey,
    now: i64,
) -> Result<Attestation> {
    require!(ix_data.len() == ED25519_IX_LEN, VouchError::BadAttestation);
    require!(ix_data[..16] == CANONICAL_HEADER, VouchError::BadAttestation);
    require!(
        ix_data[PUBKEY_OFFSET..MESSAGE_OFFSET] == *attester.as_ref(),
        VouchError::WrongAttester
    );
    let a = Attestation::decode(&ix_data[MESSAGE_OFFSET..ED25519_IX_LEN])?;
    require!(a.magic == ATTESTATION_MAGIC, VouchError::BadAttestation);
    require_keys_eq!(a.program_id, crate::ID, VouchError::BadAttestation);
    require!(a.cluster == cluster, VouchError::WrongCluster);
    require_keys_eq!(a.wallet, *signer, VouchError::WrongWallet);
    require_keys_eq!(a.drop, *drop_key, VouchError::WrongDrop);
    let latest_issue = now
        .checked_add(ATTESTATION_FUTURE_SKEW_SECONDS)
        .ok_or_else(|| error!(VouchError::MathOverflow))?;
    require!(a.expiry >= now && a.issued_at <= latest_issue, VouchError::Expired);
    let lifetime = a
        .expiry
        .checked_sub(a.issued_at)
        .ok_or_else(|| error!(VouchError::BadAttestation))?;
    require!(lifetime >= 0, VouchError::BadAttestation);
    require!(lifetime <= ATTESTATION_TTL_SECONDS, VouchError::AttestationTooLong); // G-3
    Ok(a)
}

/// Upper bound on instructions scanned; a transaction cannot hold more than this many in practice.
const MAX_SCANNED_INSTRUCTIONS: usize = 64;

/// Picks the ed25519 instruction for the instruction at `current`, given which top-level
/// instructions are ed25519 program instructions. Requires exactly one ed25519 instruction in the
/// whole transaction, and it must come before `current`. Wallets may insert instructions (compute
/// budget, guards) anywhere, so no absolute index is trusted.
pub fn locate_ed25519(is_ed25519: &[bool], current: usize) -> Result<usize> {
    let mut found: Option<usize> = None;
    for (i, is) in is_ed25519.iter().enumerate() {
        if *is {
            require!(found.is_none(), VouchError::BadAttestation);
            found = Some(i);
        }
    }
    match found {
        Some(i) if i < current => Ok(i),
        _ => err!(VouchError::BadAttestation),
    }
}

/// Finds the single ed25519 instruction that precedes the running instruction and verifies it
/// (R7.3 to R7.6). The ed25519 header pins every offset to 0xFFFF (same-instruction data), so
/// no other instruction can supply the signed bytes.
pub fn verify_attestation(
    ix_sysvar: &AccountInfo,
    config: &ProgramConfig,
    drop_key: &Pubkey,
    signer: &Pubkey,
    now: i64,
) -> Result<Attestation> {
    let current = load_current_index_checked(ix_sysvar)
        .map_err(|_| error!(VouchError::BadAttestation))? as usize;
    let mut flags: Vec<bool> = Vec::new();
    for i in 0..MAX_SCANNED_INSTRUCTIONS {
        match load_instruction_at_checked(i, ix_sysvar) {
            Ok(ix) => flags.push(ix.program_id == ed25519_program::ID),
            Err(_) => break,
        }
    }
    let idx = locate_ed25519(&flags, current)?;
    let ix = load_instruction_at_checked(idx, ix_sysvar)
        .map_err(|_| error!(VouchError::BadAttestation))?;
    require_keys_eq!(ix.program_id, ed25519_program::ID, VouchError::BadAttestation);
    require!(ix.accounts.is_empty(), VouchError::BadAttestation);
    verify_attestation_data(&ix.data, &config.attester, config.cluster, drop_key, signer, now)
}

/// Amounts derived from the offer table.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Derived {
    /// Paid to the creator (and, for surge, the cashback vault).
    pub price: u64,
    pub bond: u64,
    /// `price + bond`.
    pub required: u64,
}

/// Implements the offer table. Rejects any (verdict, drop type, class) not in the table with
/// `BadPriceClass`, and any unknown drop type with `InvalidDropType`.
pub fn derive_requirements(verdict: u8, drop_type: u8, class: u8, base: u64) -> Result<Derived> {
    require!(
        drop_type == DROP_TYPE_WAITLIST || drop_type == DROP_TYPE_EVENT_PASS,
        VouchError::InvalidDropType
    );
    let event = drop_type == DROP_TYPE_EVENT_PASS;
    let allowed = match (verdict, event) {
        (VERDICT_HUMAN, _) => class == CLASS_FACE,
        (VERDICT_EXPLORER, false) => class == CLASS_BOND || class == CLASS_FACE_REFERRED,
        (VERDICT_EXPLORER, true) => class == CLASS_FACE_PLUS_BOND || class == CLASS_FACE_REFERRED,
        (VERDICT_BOT, false) => class == CLASS_BOND,
        (VERDICT_BOT, true) => class == CLASS_SURGE,
        _ => false,
    };
    require!(allowed, VouchError::BadPriceClass);

    // Waitlist drops are free regardless of the stored base price.
    let face = if event { base } else { 0 };
    let price = if class == CLASS_SURGE {
        checked_mul_u64(face, SURGE_MULTIPLIER)?
    } else {
        face
    };
    let bond = match (verdict, class) {
        (VERDICT_EXPLORER, CLASS_BOND) | (VERDICT_EXPLORER, CLASS_FACE_PLUS_BOND) => {
            BOND_EXPLORER_LAMPORTS
        }
        (VERDICT_BOT, CLASS_BOND) => BOND_BOT_LAMPORTS,
        _ => 0,
    };
    Ok(Derived { price, bond, required: checked_add_u64(price, bond)? })
}

#[cfg(test)]
mod tests {
    use super::*;

    const ATTESTER: Pubkey = Pubkey::new_from_array([7; 32]);
    const WALLET: Pubkey = Pubkey::new_from_array([8; 32]);
    const DROP: Pubkey = Pubkey::new_from_array([9; 32]);
    const NOW: i64 = 1_000_000;

    fn att() -> Attestation {
        Attestation {
            magic: ATTESTATION_MAGIC,
            program_id: crate::ID,
            cluster: CLUSTER_DEVNET,
            drop: DROP,
            wallet: WALLET,
            score: 70,
            verdict: VERDICT_HUMAN,
            price_class: CLASS_FACE,
            required_lamports: 0,
            issued_at: NOW,
            expiry: NOW + 120,
            nonce: [3; 16],
        }
    }

    fn ix_data(a: &Attestation) -> Vec<u8> {
        let mut d = vec![0u8; ED25519_IX_LEN];
        d[..16].copy_from_slice(&CANONICAL_HEADER);
        d[16..80].copy_from_slice(&[1; 64]);
        d[80..112].copy_from_slice(ATTESTER.as_ref());
        d[112..].copy_from_slice(&a.encode());
        d
    }

    fn check(d: &[u8]) -> Result<Attestation> {
        verify_attestation_data(d, &ATTESTER, CLUSTER_DEVNET, &DROP, &WALLET, NOW)
    }

    fn code(r: Result<Attestation>) -> u32 {
        match r.unwrap_err() {
            anchor_lang::error::Error::AnchorError(e) => e.error_code_number,
            _ => panic!("not an anchor error"),
        }
    }

    const BASE: u32 = anchor_lang::error::ERROR_CODE_OFFSET;

    #[test]
    fn roundtrip_and_accept() {
        let a = att();
        assert_eq!(Attestation::decode(&a.encode()).unwrap(), a);
        assert_eq!(check(&ix_data(&a)).unwrap(), a);
    }

    #[test]
    fn rejects_wrong_wallet_drop_cluster_attester() {
        let mut a = att();
        a.wallet = Pubkey::new_from_array([1; 32]);
        assert_eq!(code(check(&ix_data(&a))), BASE + 8);
        let mut a = att();
        a.drop = Pubkey::new_from_array([1; 32]);
        assert_eq!(code(check(&ix_data(&a))), BASE + 9);
        let mut a = att();
        a.cluster = CLUSTER_MAINNET;
        assert_eq!(code(check(&ix_data(&a))), BASE + 10);
        let mut d = ix_data(&att());
        d[80] ^= 1;
        assert_eq!(code(check(&d)), BASE + 7);
    }

    #[test]
    fn rejects_time_violations() {
        let mut a = att();
        a.issued_at = NOW - 200;
        a.expiry = NOW - 100;
        assert_eq!(code(check(&ix_data(&a))), BASE + 11);
        let mut a = att();
        a.expiry = NOW + 121;
        assert_eq!(code(check(&ix_data(&a))), BASE + 12);
        let mut a = att();
        a.issued_at = NOW + 6;
        a.expiry = NOW + 10;
        assert_eq!(code(check(&ix_data(&a))), BASE + 11);
        let mut a = att();
        a.issued_at = NOW + 5;
        a.expiry = NOW + 5 + 120;
        assert!(check(&ix_data(&a)).is_ok());
    }

    #[test]
    fn rejects_offset_tricks_and_bad_layout() {
        // Every header byte is pinned.
        for i in 0..16 {
            let mut d = ix_data(&att());
            d[i] ^= 1;
            assert_eq!(code(check(&d)), BASE + 6, "header byte {i}");
        }
        let mut d = ix_data(&att());
        d.push(0);
        assert_eq!(code(check(&d)), BASE + 6);
        let mut d = ix_data(&att());
        d.pop();
        assert_eq!(code(check(&d)), BASE + 6);
        let mut a = att();
        a.magic[0] = b'X';
        assert_eq!(code(check(&ix_data(&a))), BASE + 6);
        let mut a = att();
        a.program_id = Pubkey::new_from_array([2; 32]);
        assert_eq!(code(check(&ix_data(&a))), BASE + 6);
    }

    #[test]
    fn locates_single_preceding_ed25519() {
        // [compute budget, ed25519, claim]
        assert_eq!(locate_ed25519(&[false, true, false], 2).unwrap(), 1);
        // Wallet inserted instructions before and after: [price, limit, ed25519, claim, guard]
        assert_eq!(locate_ed25519(&[false, false, true, false, false], 3).unwrap(), 2);
        // Bond shape: both program instructions find the same ed25519.
        assert_eq!(locate_ed25519(&[false, true, false, false], 2).unwrap(), 1);
        assert_eq!(locate_ed25519(&[false, true, false, false], 3).unwrap(), 1);
    }

    #[test]
    fn rejects_missing_duplicate_or_following_ed25519() {
        assert_eq!(code_of(locate_ed25519(&[false, false, false], 2)), BASE + 6);
        assert_eq!(code_of(locate_ed25519(&[true, true, false], 2)), BASE + 6);
        assert_eq!(code_of(locate_ed25519(&[true, false, true], 1)), BASE + 6);
        // ed25519 after the current instruction does not count.
        assert_eq!(code_of(locate_ed25519(&[false, false, true], 1)), BASE + 6);
        assert_eq!(code_of(locate_ed25519(&[true], 0)), BASE + 6);
    }

    fn code_of(r: Result<usize>) -> u32 {
        match r.unwrap_err() {
            anchor_lang::error::Error::AnchorError(e) => e.error_code_number,
            _ => panic!("not an anchor error"),
        }
    }

    #[test]
    fn derive_table() {
        let b = 2_000_000u64;
        let d = |v, t, c, base| derive_requirements(v, t, c, base).map(|x| x.required);
        assert_eq!(d(VERDICT_HUMAN, 0, CLASS_FACE, 0).unwrap(), 0);
        assert_eq!(d(VERDICT_HUMAN, 1, CLASS_FACE, b).unwrap(), b);
        assert_eq!(d(VERDICT_EXPLORER, 0, CLASS_BOND, 0).unwrap(), 20_000_000);
        assert_eq!(d(VERDICT_EXPLORER, 0, CLASS_FACE_REFERRED, 0).unwrap(), 0);
        assert_eq!(d(VERDICT_EXPLORER, 1, CLASS_FACE_PLUS_BOND, b).unwrap(), b + 20_000_000);
        assert_eq!(d(VERDICT_EXPLORER, 1, CLASS_FACE_REFERRED, b).unwrap(), b);
        assert_eq!(d(VERDICT_BOT, 0, CLASS_BOND, 0).unwrap(), 50_000_000);
        assert_eq!(d(VERDICT_BOT, 1, CLASS_SURGE, b).unwrap(), b * 10);
        // Rows not in the table.
        assert!(d(VERDICT_HUMAN, 1, CLASS_SURGE, b).is_err());
        assert!(d(VERDICT_BOT, 0, CLASS_SURGE, 0).is_err());
        assert!(d(VERDICT_BOT, 1, CLASS_BOND, b).is_err());
        assert!(d(VERDICT_EXPLORER, 0, CLASS_FACE_PLUS_BOND, 0).is_err());
        assert!(d(3, 0, CLASS_FACE, 0).is_err());
        assert!(d(VERDICT_HUMAN, 2, CLASS_FACE, 0).is_err());
        assert!(d(VERDICT_HUMAN, 0, 5, 0).is_err());
        // Overflow is an error, not a panic.
        assert!(d(VERDICT_BOT, 1, CLASS_SURGE, u64::MAX).is_err());
    }
}
