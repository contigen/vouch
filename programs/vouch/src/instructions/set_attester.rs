use anchor_lang::prelude::*;

use crate::constants::CONFIG_SEED;
use crate::errors::VouchError;
use crate::events::AttesterRotated;
use crate::state::ProgramConfig;

#[derive(Accounts)]
pub struct SetAttester<'info> {
    #[account(constraint = authority.key() == config.authority @ VouchError::NotAuthority)]
    pub authority: Signer<'info>,
    #[account(mut, seeds = [CONFIG_SEED], bump = config.bump)]
    pub config: Account<'info, ProgramConfig>,
}

pub fn set_attester_handler(ctx: Context<SetAttester>, new_attester: Pubkey) -> Result<()> {
    let config = &mut ctx.accounts.config;
    let old_attester = config.attester;
    config.attester = new_attester;
    emit!(AttesterRotated {
        old_attester,
        new_attester,
    });
    Ok(())
}
