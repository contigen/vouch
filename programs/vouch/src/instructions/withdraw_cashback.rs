use anchor_lang::prelude::*;
use anchor_lang::system_program::{self, Transfer};

use crate::constants::*;
use crate::errors::VouchError;
use crate::events::CashbackWithdrawn;
use crate::math::{checked_add_i64, checked_add_u64};
use crate::state::DropAccount;

#[derive(Accounts)]
pub struct WithdrawCashback<'info> {
    #[account(mut)]
    pub creator: Signer<'info>,
    #[account(
        mut,
        seeds = [DROP_SEED, drop.creator.as_ref(), drop.slug.as_bytes()],
        bump = drop.bump,
        constraint = drop.creator == creator.key() @ VouchError::NotCreator
    )]
    pub drop: Account<'info, DropAccount>,
    /// CHECK: system-owned cashback vault PDA; lamports leave via signer seeds.
    #[account(mut, seeds = [VAULT_SEED, drop.key().as_ref()], bump = drop.vault_bump)]
    pub cashback_vault: UncheckedAccount<'info>,
    pub system_program: Program<'info, System>,
}

/// Seconds after `closed_at` before the creator may withdraw. With zero Humans the grace period
/// applies instead of the claim window (R11.5).
pub fn withdraw_delay(snapshot_humans: u32) -> i64 {
    if snapshot_humans == 0 {
        CASHBACK_ZERO_HUMANS_GRACE_SECONDS
    } else {
        CASHBACK_WINDOW_SECONDS
    }
}

pub fn withdraw_cashback_handler(ctx: Context<WithdrawCashback>) -> Result<()> {
    let now = Clock::get()?.unix_timestamp;
    let drop_key = ctx.accounts.drop.key();
    let creator_key = ctx.accounts.creator.key();

    let d = &ctx.accounts.drop;
    require!(d.closed_at != 0, VouchError::NotClosed);
    require!(!d.creator_withdrawn, VouchError::AlreadyClaimed);
    let ready_at = checked_add_i64(d.closed_at, withdraw_delay(d.snapshot_humans))?;
    require!(now > ready_at, VouchError::WithdrawTooEarly);
    // Everything left in the vault: unclaimed shares, the rounding remainder and the rent
    // reserve (R11.6). A never-funded vault holds 0 and the transfer is skipped.
    let amount = ctx.accounts.cashback_vault.lamports();

    if amount > 0 {
        let bump = [d.vault_bump];
        let seeds: &[&[u8]] = &[VAULT_SEED, drop_key.as_ref(), &bump];
        system_program::transfer(
            CpiContext::new_with_signer(
                ctx.accounts.system_program.to_account_info(),
                Transfer {
                    from: ctx.accounts.cashback_vault.to_account_info(),
                    to: ctx.accounts.creator.to_account_info(),
                },
                &[seeds],
            ),
            amount,
        )?;
    }

    let d = &mut ctx.accounts.drop;
    d.cashback_paid_lamports = checked_add_u64(d.cashback_paid_lamports, amount)?;
    d.creator_withdrawn = true;
    emit!(CashbackWithdrawn { drop: drop_key, wallet: creator_key, lamports: amount });
    Ok(())
}
