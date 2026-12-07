use anchor_lang::prelude::*;

use crate::constants::MAX_SLUG_LEN;

/// Seeds: `[b"config"]`
#[account]
#[derive(InitSpace)]
pub struct ProgramConfig {
    pub authority: Pubkey,
    pub attester: Pubkey,
    pub cluster: u8,
    pub demo_mode: bool,
    pub bump: u8,
}

/// Seeds: `[b"drop", creator, slug]`
#[account]
#[derive(InitSpace)]
pub struct DropAccount {
    pub creator: Pubkey,
    #[max_len(MAX_SLUG_LEN)]
    pub slug: String,
    pub drop_type: u8,
    pub base_price_lamports: u64,
    pub max_supply: u32,
    pub claimed_count: u32,
    pub humans_verified_count: u32,
    pub bots_blocked_count: u32,
    pub cashback_pool_lamports: u64,
    pub gated_content_hash: [u8; 32],
    pub created_at: i64,
    /// 0 while open.
    pub closed_at: i64,
    pub cashback_snapshot_lamports: u64,
    pub snapshot_humans: u32,
    pub cashback_paid_lamports: u64,
    pub creator_withdrawn: bool,
    pub bump: u8,
    /// Bump of the system-owned cashback vault PDA `[b"vault", drop]`.
    pub vault_bump: u8,
}

/// Seeds: `[b"claim", drop, user]`
#[account]
#[derive(InitSpace)]
pub struct ClaimReceipt {
    pub drop: Pubkey,
    pub user: Pubkey,
    pub verdict: u8,
    pub score: u8,
    pub price_class: u8,
    pub paid_lamports: u64,
    pub is_surge: bool,
    pub cashback_claimed: bool,
    pub claimed_at: i64,
    pub bump: u8,
}

/// Seeds: `[b"bond", drop, user]`. Holds the bond in its own lamports on top of rent.
#[account]
#[derive(InitSpace)]
pub struct BondEscrow {
    pub staker: Pubkey,
    pub drop: Pubkey,
    pub lamports: u64,
    pub staked_at: i64,
    pub unlock_timestamp: i64,
    pub refunded: bool,
    pub bump: u8,
}
