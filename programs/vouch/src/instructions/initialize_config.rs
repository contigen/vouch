use anchor_lang::prelude::*;

use crate::constants::{CLUSTER_DEVNET, CLUSTER_LOCALNET, CLUSTER_MAINNET, CONFIG_SEED};
use crate::errors::VouchError;
use crate::events::ConfigInitialized;
use crate::state::ProgramConfig;

#[derive(Accounts)]
pub struct InitializeConfig<'info> {
    /// The deployer becomes the program authority.
    #[account(mut)]
    pub authority: Signer<'info>,
    #[account(
        init,
        payer = authority,
        space = 8 + ProgramConfig::INIT_SPACE,
        seeds = [CONFIG_SEED],
        bump
    )]
    pub config: Account<'info, ProgramConfig>,
    pub system_program: Program<'info, System>,
}

pub fn initialize_config_handler(
    ctx: Context<InitializeConfig>,
    attester: Pubkey,
    cluster: u8,
) -> Result<()> {
    require!(
        matches!(cluster, CLUSTER_DEVNET | CLUSTER_MAINNET | CLUSTER_LOCALNET),
        VouchError::WrongCluster
    );
    let config = &mut ctx.accounts.config;
    config.authority = ctx.accounts.authority.key();
    config.attester = attester;
    config.cluster = cluster;
    config.demo_mode = false;
    config.bump = ctx.bumps.config;
    emit!(ConfigInitialized {
        authority: config.authority,
        attester,
        cluster,
    });
    Ok(())
}
