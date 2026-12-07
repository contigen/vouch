use anchor_lang::prelude::*;
use anchor_lang::system_program::{self, Transfer};

use crate::constants::*;
use crate::errors::VouchError;
use crate::events::CashbackClaimed;
use crate::math::{checked_add_i64, checked_add_u64, checked_div_u64};
use crate::state::{ClaimReceipt, DropAccount};

#[derive(Accounts)]
pub struct ClaimCashback<'info> {
    #[account(mut)]
    pub user: Signer<'info>,
    #[account(mut, seeds = [DROP_SEED, drop.creator.as_ref(), drop.slug.as_bytes()], bump = drop.bump)]
    pub drop: Account<'info, DropAccount>,
    /// CHECK: system-owned cashback vault PDA; lamports leave via signer seeds.
    #[account(mut, seeds = [VAULT_SEED, drop.key().as_ref()], bump = drop.vault_bump)]
    pub cashback_vault: UncheckedAccount<'info>,
    #[account(
        mut,
        seeds = [CLAIM_SEED, drop.key().as_ref(), user.key().as_ref()],
        bump = claim_receipt.bump,
        constraint = claim_receipt.user == user.key() && claim_receipt.drop == drop.key()
            @ VouchError::NotEligibleForCashback
    )]
    pub claim_receipt: Account<'info, ClaimReceipt>,
    pub system_program: Program<'info, System>,
}

/// Equal floor share of the snapshot. Errors with `NotEligibleForCashback` when nobody is eligible.
pub fn cashback_share(snapshot: u64, humans: u32) -> Result<u64> {
    require!(humans > 0, VouchError::NotEligibleForCashback);
    checked_div_u64(snapshot, humans as u64)
}

/// Pure eligibility check, in the handler's original error order: closed, within the window,
/// Human and non-surge, then not yet claimed.
pub fn check_cashback_eligibility(
    closed_at: i64,
    now: i64,
    verdict: u8,
    is_surge: bool,
    cashback_claimed: bool,
) -> Result<()> {
    require!(closed_at != 0, VouchError::NotClosed);
    require!(
        now <= checked_add_i64(closed_at, CASHBACK_WINDOW_SECONDS)?,
        VouchError::CashbackWindowClosed
    );
    require!(verdict == VERDICT_HUMAN && !is_surge, VouchError::NotEligibleForCashback);
    require!(!cashback_claimed, VouchError::AlreadyClaimed);
    Ok(())
}

pub fn claim_cashback_handler(ctx: Context<ClaimCashback>) -> Result<()> {
    let now = Clock::get()?.unix_timestamp;
    let drop_key = ctx.accounts.drop.key();
    let user_key = ctx.accounts.user.key();

    let d = &ctx.accounts.drop;
    let r = &ctx.accounts.claim_receipt;
    check_cashback_eligibility(d.closed_at, now, r.verdict, r.is_surge, r.cashback_claimed)?;
    let share = cashback_share(d.cashback_snapshot_lamports, d.snapshot_humans)?;

    let vault_info = ctx.accounts.cashback_vault.to_account_info();

    let bump = [ctx.accounts.drop.vault_bump];
    let seeds: &[&[u8]] = &[VAULT_SEED, drop_key.as_ref(), &bump];
    let signer = &[seeds];
    if share > 0 {
        system_program::transfer(
            CpiContext::new_with_signer(
                ctx.accounts.system_program.to_account_info(),
                Transfer { from: vault_info, to: ctx.accounts.user.to_account_info() },
                signer,
            ),
            share,
        )?;
    }
    let d = &mut ctx.accounts.drop;
    d.cashback_paid_lamports = checked_add_u64(d.cashback_paid_lamports, share)?;
    ctx.accounts.claim_receipt.cashback_claimed = true;
    emit!(CashbackClaimed { drop: drop_key, wallet: user_key, lamports: share });
    Ok(())
}
