//! Policy constants. Mirrors `POLICY` in `src/lib/policy.ts`; a parity test fails on drift.

use anchor_lang::prelude::*;

#[constant]
pub const VERIFIED_MIN: u8 = 60;
#[constant]
pub const EXPLORER_MIN: u8 = 30;
pub const SURGE_MULTIPLIER: u64 = 10;
pub const BOND_EXPLORER_LAMPORTS: u64 = 20_000_000;
pub const BOND_BOT_LAMPORTS: u64 = 50_000_000;
pub const BOND_LOCK_SECONDS: i64 = 604_800;
pub const ATTESTATION_TTL_SECONDS: i64 = 120;
/// Allowed clock skew for `issued_at` being in the future.
pub const ATTESTATION_FUTURE_SKEW_SECONDS: i64 = 5;
pub const MIN_EVENT_BASE_LAMPORTS: u64 = 1_000_000;
pub const CASHBACK_WINDOW_SECONDS: i64 = 2_592_000;
pub const CASHBACK_ZERO_HUMANS_GRACE_SECONDS: i64 = 2_592_000;

pub const MAX_SLUG_LEN: usize = 32;

// Seeds
pub const CONFIG_SEED: &[u8] = b"config";
pub const DROP_SEED: &[u8] = b"drop";
pub const VAULT_SEED: &[u8] = b"vault";
pub const CLAIM_SEED: &[u8] = b"claim";
pub const BOND_SEED: &[u8] = b"bond";

// Drop types
pub const DROP_TYPE_WAITLIST: u8 = 0;
pub const DROP_TYPE_EVENT_PASS: u8 = 1;

// Verdicts (attestation byte 106)
pub const VERDICT_BOT: u8 = 0;
pub const VERDICT_EXPLORER: u8 = 1;
pub const VERDICT_HUMAN: u8 = 2;

// Price classes (attestation byte 107)
pub const CLASS_FACE: u8 = 0;
pub const CLASS_SURGE: u8 = 1;
pub const CLASS_BOND: u8 = 2;
pub const CLASS_FACE_PLUS_BOND: u8 = 3;
pub const CLASS_FACE_REFERRED: u8 = 4;

// Clusters (attestation byte 40)
pub const CLUSTER_DEVNET: u8 = 1;
pub const CLUSTER_MAINNET: u8 = 2;
pub const CLUSTER_LOCALNET: u8 = 3;

// Attestation layout
pub const ATTESTATION_LEN: usize = 148;
pub const ED25519_IX_LEN: usize = 260;
/// ASCII `VOUCHv1` followed by 0x00.
pub const ATTESTATION_MAGIC: [u8; 8] = *b"VOUCHv1\0";
