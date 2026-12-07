use anchor_lang::prelude::*;
use anchor_lang::solana_program::sysvar::instructions as ix_sysvar;
use anchor_lang::system_program::{self, Transfer};

use crate::attestation::{derive_requirements, verify_attestation};
use crate::constants::*;
use crate::errors::VouchError;
use crate::events::Claimed;
use crate::instructions::close_drop::finalize_drop;
use crate::math::{checked_add_u32, checked_add_u64, checked_sub_u64};
use crate::state::{BondEscrow, ClaimReceipt, DropAccount, ProgramConfig};

#[derive(Accounts)]
pub struct ClaimVerified<'info> {
    #[account(mut)]
    pub user: Signer<'info>,
    #[account(seeds = [CONFIG_SEED], bump = config.bump)]
    pub config: Account<'info, ProgramConfig>,
    #[account(mut, seeds = [DROP_SEED, drop.creator.as_ref(), drop.slug.as_bytes()], bump = drop.bump)]
    pub drop: Account<'info, DropAccount>,
    /// CHECK: must equal `drop.creator`; receives the price.
    #[account(mut, address = drop.creator)]
    pub creator: UncheckedAccount<'info>,
    /// CHECK: system-owned cashback vault PDA; only receives lamports.
    #[account(mut, seeds = [VAULT_SEED, drop.key().as_ref()], bump = drop.vault_bump)]
    pub cashback_vault: UncheckedAccount<'info>,
    // A second claim by the same wallet fails here because the PDA already exists.
    #[account(
        init,
        payer = user,
        space = 8 + ClaimReceipt::INIT_SPACE,
        seeds = [CLAIM_SEED, drop.key().as_ref(), user.key().as_ref()],
        bump
    )]
    pub claim_receipt: Account<'info, ClaimReceipt>,
    /// CHECK: PDA `[b"bond", drop, user]`; read only when the price class needs a bond.
    #[account(seeds = [BOND_SEED, drop.key().as_ref(), user.key().as_ref()], bump)]
    pub bond_escrow: UncheckedAccount<'info>,
    /// CHECK: address-checked to the instructions sysvar.
    #[account(address = ix_sysvar::ID)]
    pub instructions_sysvar: UncheckedAccount<'info>,
    pub system_program: Program<'info, System>,
}

pub fn claim_verified_handler(ctx: Context<ClaimVerified>, ed25519_ix_index: u8) -> Result<()> {
    // Ignored: the ed25519 instruction is located relative to this instruction (wallets may
    // insert instructions and shift absolute indexes). Kept in the signature for compatibility.
    let _ = ed25519_ix_index;
    let now = Clock::get()?.unix_timestamp;
    let drop_key = ctx.accounts.drop.key();
    let user_key = ctx.accounts.user.key();

    require!(ctx.accounts.drop.closed_at == 0, VouchError::DropClosed);
    require!(
        ctx.accounts.drop.claimed_count < ctx.accounts.drop.max_supply,
        VouchError::SoldOut
    );

    let a = verify_attestation(
        &ctx.accounts.instructions_sysvar.to_account_info(),
        &ctx.accounts.config,
        &drop_key,
        &user_key,
        now,
    )?;
    // The amount comes from the offer table, never from the client.
    let d = derive_requirements(
        a.verdict,
        ctx.accounts.drop.drop_type,
        a.price_class,
        ctx.accounts.drop.base_price_lamports,
    )?;
    require!(a.required_lamports == d.required, VouchError::AmountMismatch);

    if a.price_class == CLASS_BOND || a.price_class == CLASS_FACE_PLUS_BOND {
        let info = ctx.accounts.bond_escrow.to_account_info();
        require_keys_eq!(*info.owner, crate::ID, VouchError::BondMissing);
        let data = info.try_borrow_data()?;
        let mut slice: &[u8] = &data;
        let bond = BondEscrow::try_deserialize(&mut slice)
            .map_err(|_| error!(VouchError::BondMissing))?;
        require_keys_eq!(bond.staker, user_key, VouchError::BondMissing);
        require_keys_eq!(bond.drop, drop_key, VouchError::BondMissing);
        require!(bond.lamports == d.bond, VouchError::BondMissing);
    }

    let is_surge = a.price_class == CLASS_SURGE;
    let base = ctx.accounts.drop.base_price_lamports;
    let (to_creator, to_vault) = split_payment(is_surge, d.price, base)?;
    if to_creator > 0 {
        system_program::transfer(
            CpiContext::new(
                ctx.accounts.system_program.to_account_info(),
                Transfer {
                    from: ctx.accounts.user.to_account_info(),
                    to: ctx.accounts.creator.to_account_info(),
                },
            ),
            to_creator,
        )?;
    }
    if to_vault > 0 {
        system_program::transfer(
            CpiContext::new(
                ctx.accounts.system_program.to_account_info(),
                Transfer {
                    from: ctx.accounts.user.to_account_info(),
                    to: ctx.accounts.cashback_vault.to_account_info(),
                },
            ),
            to_vault,
        )?;
    }

    let r = &mut ctx.accounts.claim_receipt;
    r.drop = drop_key;
    r.user = user_key;
    r.verdict = a.verdict;
    r.score = a.score;
    r.price_class = a.price_class;
    r.paid_lamports = d.price;
    r.is_surge = is_surge;
    r.cashback_claimed = false;
    r.claimed_at = now;
    r.bump = ctx.bumps.claim_receipt;

    let vault_lamports = ctx.accounts.cashback_vault.lamports();
    let rent_min = Rent::get()?.minimum_balance(0);
    let dr = &mut ctx.accounts.drop;
    dr.claimed_count = checked_add_u32(dr.claimed_count, 1)?;
    if a.verdict == VERDICT_HUMAN {
        dr.humans_verified_count = checked_add_u32(dr.humans_verified_count, 1)?;
    }
    if a.verdict == VERDICT_BOT {
        dr.bots_blocked_count = checked_add_u32(dr.bots_blocked_count, 1)?;
    }
    if to_vault > 0 {
        dr.cashback_pool_lamports = checked_add_u64(dr.cashback_pool_lamports, to_vault)?;
    }
    // Sell-out of an event pass closes the drop and takes the cashback snapshot (R11.1).
    if dr.claimed_count == dr.max_supply && dr.drop_type == DROP_TYPE_EVENT_PASS {
        finalize_drop(dr, now, vault_lamports, rent_min);
    }

    emit!(Claimed {
        drop: drop_key,
        wallet: user_key,
        lamports: d.price,
        verdict: a.verdict,
        price_class: a.price_class,
    });
    Ok(())
}

/// Splits a claim payment into (creator share, vault share). Non-surge classes pay `price` to the
/// creator. Surge pays `base` to the creator and the remainder (`price - base`) to the cashback vault.
pub fn split_payment(is_surge: bool, price: u64, base: u64) -> Result<(u64, u64)> {
    if is_surge {
        Ok((base, checked_sub_u64(price, base)?))
    } else {
        Ok((price, 0))
    }
}
