use anchor_lang::prelude::*;

use crate::constants::{
    DROP_SEED, DROP_TYPE_EVENT_PASS, DROP_TYPE_WAITLIST, MIN_EVENT_BASE_LAMPORTS, VAULT_SEED,
};
use crate::errors::VouchError;
use crate::events::DropCreated;
use crate::math::is_valid_slug;
use crate::state::DropAccount;

#[derive(Accounts)]
#[instruction(slug: String, drop_type: u8, base_price_lamports: u64, max_supply: u32, gated_content_hash: [u8; 32])]
pub struct CreateDrop<'info> {
    // Declared first so a malformed slug fails with InvalidSlug before the
    // PDA seed derivation below sees an over-long seed.
    #[account(mut, constraint = is_valid_slug(&slug) @ VouchError::InvalidSlug)]
    pub creator: Signer<'info>,
    #[account(
        init,
        payer = creator,
        space = 8 + DropAccount::INIT_SPACE,
        seeds = [DROP_SEED, creator.key().as_ref(), slug.as_bytes()],
        bump
    )]
    pub drop: Account<'info, DropAccount>,
    pub system_program: Program<'info, System>,
}

pub fn create_drop_handler(
    ctx: Context<CreateDrop>,
    slug: String,
    drop_type: u8,
    base_price_lamports: u64,
    max_supply: u32,
    gated_content_hash: [u8; 32],
) -> Result<()> {
    match drop_type {
        DROP_TYPE_WAITLIST => require!(base_price_lamports == 0, VouchError::InvalidPrice),
        DROP_TYPE_EVENT_PASS => require!(
            base_price_lamports >= MIN_EVENT_BASE_LAMPORTS,
            VouchError::InvalidPrice
        ),
        _ => return err!(VouchError::InvalidDropType),
    }
    require!(max_supply > 0, VouchError::InvalidSupply);

    let drop_key = ctx.accounts.drop.key();
    let (_, vault_bump) = Pubkey::find_program_address(&[VAULT_SEED, drop_key.as_ref()], ctx.program_id);

    let d = &mut ctx.accounts.drop;
    d.creator = ctx.accounts.creator.key();
    d.slug = slug;
    d.drop_type = drop_type;
    d.base_price_lamports = base_price_lamports;
    d.max_supply = max_supply;
    d.claimed_count = 0;
    d.humans_verified_count = 0;
    d.bots_blocked_count = 0;
    d.cashback_pool_lamports = 0;
    d.gated_content_hash = gated_content_hash;
    d.created_at = Clock::get()?.unix_timestamp;
    d.closed_at = 0;
    d.cashback_snapshot_lamports = 0;
    d.snapshot_humans = 0;
    d.cashback_paid_lamports = 0;
    d.creator_withdrawn = false;
    d.bump = ctx.bumps.drop;
    d.vault_bump = vault_bump;

    emit!(DropCreated {
        drop: drop_key,
        wallet: d.creator,
        lamports: base_price_lamports,
    });
    Ok(())
}
