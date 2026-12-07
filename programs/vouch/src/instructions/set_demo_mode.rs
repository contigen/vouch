use anchor_lang::prelude::*;

use crate::constants::CONFIG_SEED;
use crate::errors::VouchError;
use crate::state::ProgramConfig;

#[derive(Accounts)]
pub struct SetDemoMode<'info> {
    #[account(constraint = authority.key() == config.authority @ VouchError::NotAuthority)]
    pub authority: Signer<'info>,
    #[account(mut, seeds = [CONFIG_SEED], bump = config.bump)]
    pub config: Account<'info, ProgramConfig>,
}

#[cfg(feature = "demo")]
pub fn set_demo_mode_handler(ctx: Context<SetDemoMode>, on: bool) -> Result<()> {
    use crate::events::DemoModeChanged;
    ctx.accounts.config.demo_mode = on;
    emit!(DemoModeChanged {
        authority: ctx.accounts.authority.key(),
        demo_mode: on,
    });
    Ok(())
}

/// Without the `demo` feature the flag can never be set.
#[cfg(not(feature = "demo"))]
pub fn set_demo_mode_handler(_ctx: Context<SetDemoMode>, _on: bool) -> Result<()> {
    err!(VouchError::DemoNotCompiled)
}
