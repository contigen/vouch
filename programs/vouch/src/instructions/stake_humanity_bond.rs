use anchor_lang::prelude::*;
use anchor_lang::solana_program::sysvar::instructions as ix_sysvar;
use anchor_lang::system_program::{self, Transfer};

use crate::attestation::{derive_requirements, verify_attestation};
use crate::constants::*;
use crate::errors::VouchError;
use crate::events::BondStaked;
use crate::math::unlock_timestamp;
use crate::state::{BondEscrow, DropAccount, ProgramConfig};

#[derive(Accounts)]
pub struct StakeHumanityBond<'info> {
    #[account(mut)]
    pub user: Signer<'info>,
    #[account(seeds = [CONFIG_SEED], bump = config.bump)]
    pub config: Account<'info, ProgramConfig>,
    #[account(seeds = [DROP_SEED, drop.creator.as_ref(), drop.slug.as_bytes()], bump = drop.bump)]
    pub drop: Account<'info, DropAccount>,
    // A second stake for the same wallet and drop fails here because the PDA already exists.
    #[account(
        init,
        payer = user,
        space = 8 + BondEscrow::INIT_SPACE,
        seeds = [BOND_SEED, drop.key().as_ref(), user.key().as_ref()],
        bump
    )]
    pub bond_escrow: Account<'info, BondEscrow>,
    /// CHECK: PDA `[b"claim", drop, user]`; must not exist yet (blocks stake and refund loops).
    #[account(seeds = [CLAIM_SEED, drop.key().as_ref(), user.key().as_ref()], bump)]
    pub claim_receipt: UncheckedAccount<'info>,
    /// CHECK: address-checked to the instructions sysvar.
    #[account(address = ix_sysvar::ID)]
    pub instructions_sysvar: UncheckedAccount<'info>,
    pub system_program: Program<'info, System>,
}

pub fn stake_humanity_bond_handler(
    ctx: Context<StakeHumanityBond>,
    ed25519_ix_index: u8,
) -> Result<()> {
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
    // No receipt yet: an account with data or lamports at the receipt PDA means a prior claim.
    {
        let r = ctx.accounts.claim_receipt.to_account_info();
        require!(
            r.lamports() == 0 && r.data_is_empty(),
            VouchError::ReceiptExists
        );
    }

    let a = verify_attestation(
        &ctx.accounts.instructions_sysvar.to_account_info(),
        &ctx.accounts.config,
        &drop_key,
        &user_key,
        now,
    )?;
    let d = derive_requirements(
        a.verdict,
        ctx.accounts.drop.drop_type,
        a.price_class,
        ctx.accounts.drop.base_price_lamports,
    )?;
    require!(a.required_lamports == d.required, VouchError::AmountMismatch);
    require!(
        (a.price_class == CLASS_BOND || a.price_class == CLASS_FACE_PLUS_BOND) && d.bond > 0,
        VouchError::BadPriceClass
    );

    let unlock = unlock_timestamp(now)?;
    let b = &mut ctx.accounts.bond_escrow;
    b.staker = user_key;
    b.drop = drop_key;
    b.lamports = d.bond;
    b.staked_at = now;
    b.unlock_timestamp = unlock;
    b.refunded = false;
    b.bump = ctx.bumps.bond_escrow;

    system_program::transfer(
        CpiContext::new(
            ctx.accounts.system_program.to_account_info(),
            Transfer {
                from: ctx.accounts.user.to_account_info(),
                to: ctx.accounts.bond_escrow.to_account_info(),
            },
        ),
        d.bond,
    )?;

    emit!(BondStaked {
        drop: drop_key,
        wallet: user_key,
        lamports: d.bond,
        unlock_timestamp: unlock,
    });
    Ok(())
}
