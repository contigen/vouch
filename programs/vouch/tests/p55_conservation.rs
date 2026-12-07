// Feature: vouch, Property 55: Total cashback payouts plus the creator's withdrawal always equal the vault balance at close
// **Validates: Requirements 11.8**
use proptest::prelude::*;
use vouch::instructions::{cashback_share, cashback_snapshot};

/// Rent-exempt minimum for a zero-data system account on current clusters.
const RENT_MIN: u64 = 890_880;

/// Pure model of the cashback vault after close: it holds `vault_at_close`, claims pay equal
/// shares of the snapshot (vault minus the rent reserve), and the withdraw sends everything left.
struct Model {
    vault: u64,
    to_claimants: u64,
    to_creator: u64,
}

impl Model {
    fn new(vault_at_close: u64) -> Self {
        Model { vault: vault_at_close, to_claimants: 0, to_creator: 0 }
    }
    /// A claim never touches the reserve, so it must always be covered.
    fn claim(&mut self, snapshot: u64, humans: u32) {
        let share = cashback_share(snapshot, humans).unwrap();
        assert!(self.vault >= share, "vault cannot cover a share");
        self.vault -= share;
        self.to_claimants += share;
    }
    fn withdraw(&mut self) -> u64 {
        let amount = self.vault;
        self.vault = 0;
        self.to_creator += amount;
        amount
    }
}

proptest! {
    #![proptest_config(ProptestConfig::with_cases(100))]
    #[test]
    fn payouts_plus_withdrawal_equal_vault_at_close(
        vault_at_close in prop_oneof![Just(0u64), Just(RENT_MIN), Just(u64::MAX), 0u64..=50_000_000, any::<u64>()],
        humans in prop_oneof![Just(1u32), Just(2u32), 1u32..=64],
        claims in 0u32..=64,
        rent_min in prop_oneof![Just(RENT_MIN), 1u64..=2_000_000],
    ) {
        let snapshot = cashback_snapshot(vault_at_close, rent_min);
        let mut m = Model::new(vault_at_close);
        for _ in 0..claims.min(humans) {
            m.claim(snapshot, humans);
        }
        m.withdraw();
        // Conservation: paid + withdrawn == vault balance at close (snapshot + reserve).
        prop_assert_eq!(
            m.to_claimants as u128 + m.to_creator as u128,
            vault_at_close as u128
        );
        prop_assert_eq!(m.vault, 0);
        // The reserve always reaches the creator, never a claimant.
        prop_assert!(m.to_creator >= vault_at_close.min(rent_min));
    }

    #[test]
    fn small_pool_every_human_can_claim_then_vault_ends_empty(
        humans in 1u32..=64,
        pool in 0u64..=5_000_000,
    ) {
        // Includes the reported case: 1.5M lamports of pool and 2 humans.
        let vault_at_close = pool + RENT_MIN;
        let snapshot = cashback_snapshot(vault_at_close, RENT_MIN);
        prop_assert_eq!(snapshot, pool);
        let mut m = Model::new(vault_at_close);
        for _ in 0..humans {
            m.claim(snapshot, humans); // panics if any claim is underfunded
        }
        prop_assert_eq!(m.to_claimants, (pool / humans as u64) * humans as u64);
        m.withdraw();
        prop_assert_eq!(m.vault, 0);
    }
}

#[test]
fn reported_case_two_humans_one_and_a_half_million() {
    let vault = 1_500_000 + RENT_MIN;
    let snapshot = cashback_snapshot(vault, RENT_MIN);
    let mut m = Model::new(vault);
    m.claim(snapshot, 2);
    m.claim(snapshot, 2);
    assert_eq!(m.to_claimants, 1_500_000);
    assert_eq!(m.withdraw(), RENT_MIN);
    assert_eq!(m.vault, 0);
}

#[test]
fn unfunded_vault_closes_and_withdraws_zero() {
    assert_eq!(cashback_snapshot(0, RENT_MIN), 0);
    let mut m = Model::new(0);
    assert_eq!(m.withdraw(), 0);
}
