use anchor_lang::prelude::*;

use crate::constants::*;
use crate::errors::VouchError;
use crate::events::DropClosed;
use crate::state::DropAccount;

#[derive(Accounts)]
pub struct CloseDrop<'info> {
    #[account(mut)]
    pub creator: Signer<'info>,
    #[account(
        mut,
        seeds = [DROP_SEED, drop.creator.as_ref(), drop.slug.as_bytes()],
        bump = drop.bump,
        constraint = drop.creator == creator.key() @ VouchError::NotCreator
    )]
    pub drop: Account<'info, DropAccount>,
    /// CHECK: system-owned cashback vault PDA; read only, for its balance.
    #[account(seeds = [VAULT_SEED, drop.key().as_ref()], bump = drop.vault_bump)]
    pub cashback_vault: UncheckedAccount<'info>,
}

/// Distributable cashback: the vault balance minus the rent reserve that keeps the vault open
/// until the creator's final withdrawal. Floors at 0 (an unfunded vault snapshots 0).
pub fn cashback_snapshot(vault_lamports: u64, rent_min: u64) -> u64 {
    vault_lamports.saturating_sub(rent_min)
}

/// Closes the drop and records the cashback snapshot (distributable lamports and Human receipt
/// count). Shared by `close_drop` and the sell-out path in `claim_verified`.
pub fn finalize_drop(drop: &mut DropAccount, now: i64, vault_lamports: u64, rent_min: u64) {
    drop.closed_at = now;
    drop.cashback_snapshot_lamports = cashback_snapshot(vault_lamports, rent_min);
    drop.snapshot_humans = drop.humans_verified_count;
}

pub fn close_drop_handler(ctx: Context<CloseDrop>) -> Result<()> {
    let now = Clock::get()?.unix_timestamp;
    let drop_key = ctx.accounts.drop.key();
    let creator_key = ctx.accounts.creator.key();
    let vault_lamports = ctx.accounts.cashback_vault.lamports();
    let rent_min = Rent::get()?.minimum_balance(0);
    let d = &mut ctx.accounts.drop;
    require!(d.closed_at == 0, VouchError::DropClosed);
    finalize_drop(d, now, vault_lamports, rent_min);
    emit!(DropClosed {
        drop: drop_key,
        wallet: creator_key,
        lamports: d.cashback_snapshot_lamports,
    });
    Ok(())
}
