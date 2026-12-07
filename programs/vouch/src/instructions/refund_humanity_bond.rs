use anchor_lang::prelude::*;

use crate::constants::*;
use crate::errors::VouchError;
use crate::events::BondRefunded;
use crate::state::{BondEscrow, ProgramConfig};

#[derive(Accounts)]
pub struct RefundHumanityBond<'info> {
    #[account(mut)]
    pub staker: Signer<'info>,
    #[account(seeds = [CONFIG_SEED], bump = config.bump)]
    pub config: Account<'info, ProgramConfig>,
    // `close` returns bond plus rent to the staker. The claim receipt is untouched (R10.7).
    #[account(
        mut,
        close = staker,
        seeds = [BOND_SEED, bond_escrow.drop.as_ref(), bond_escrow.staker.as_ref()],
        bump = bond_escrow.bump,
        constraint = bond_escrow.staker == staker.key() @ VouchError::NotStaker
    )]
    pub bond_escrow: Account<'info, BondEscrow>,
}

/// Present only in `demo` builds, so the symbol is absent from every other binary (R12.4, R12.5).
#[cfg(feature = "demo")]
#[inline(never)]
fn demo_fast_unlock(config: &ProgramConfig) -> bool {
    config.demo_mode
}

#[cfg(not(feature = "demo"))]
#[inline(always)]
fn fast_unlock(_config: &ProgramConfig) -> bool {
    false
}

#[cfg(feature = "demo")]
#[inline(always)]
fn fast_unlock(config: &ProgramConfig) -> bool {
    demo_fast_unlock(config)
}

/// Refund gate: the lock has passed, or the demo fast-unlock applies (R10.3, R12.2).
fn refund_permitted(now: i64, unlock_timestamp: i64, config: &ProgramConfig) -> bool {
    now >= unlock_timestamp || fast_unlock(config)
}

pub fn refund_humanity_bond_handler(ctx: Context<RefundHumanityBond>) -> Result<()> {
    let now = Clock::get()?.unix_timestamp;
    require!(
        refund_permitted(now, ctx.accounts.bond_escrow.unlock_timestamp, &ctx.accounts.config),
        VouchError::BondLocked
    );

    let b = &mut ctx.accounts.bond_escrow;
    b.refunded = true;
    emit!(BondRefunded {
        drop: b.drop,
        wallet: b.staker,
        lamports: b.lamports,
    });
    Ok(())
}

// Property 56 (Task 12.8, R12.2): before unlock, a refund is permitted iff the `demo` feature is
// compiled in AND demo_mode is true. Run without and with `--features demo` to cover both builds.
#[cfg(test)]
mod tests {
    use super::*;
    use proptest::prelude::*;

    fn config(demo_mode: bool) -> ProgramConfig {
        ProgramConfig {
            authority: Pubkey::new_from_array([1; 32]),
            attester: Pubkey::new_from_array([2; 32]),
            cluster: 3,
            demo_mode,
            bump: 255,
        }
    }

    proptest! {
        #[test]
        fn early_refund_only_with_feature_and_flag(
            demo_mode in any::<bool>(),
            unlock in 1i64..i64::MAX,
            gap in 1i64..1_000_000,
        ) {
            let now = unlock.saturating_sub(gap);
            prop_assume!(now < unlock);
            prop_assert_eq!(
                refund_permitted(now, unlock, &config(demo_mode)),
                cfg!(feature = "demo") && demo_mode
            );
        }

        #[test]
        fn after_unlock_refund_is_always_permitted(
            demo_mode in any::<bool>(),
            unlock in 0i64..i64::MAX / 2,
            extra in 0i64..1_000_000,
        ) {
            prop_assert!(refund_permitted(unlock + extra, unlock, &config(demo_mode)));
        }
    }
}
