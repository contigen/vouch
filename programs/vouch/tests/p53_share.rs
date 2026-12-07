// Feature: vouch, Property 53: The cashback share is the floor division of the snapshot pool, and never over-allocates
// **Validates: Requirements 11.2**
use proptest::prelude::*;
use vouch::instructions::{cashback_share, cashback_snapshot};

fn pools() -> impl Strategy<Value = u64> {
    prop_oneof![Just(0u64), Just(1u64), Just(u64::MAX), any::<u64>()]
}

fn humans() -> impl Strategy<Value = u32> {
    prop_oneof![Just(1u32), Just(2u32), Just(u32::MAX), 1u32..=u32::MAX]
}

proptest! {
    #![proptest_config(ProptestConfig::with_cases(100))]

    #[test]
    fn share_is_floor_division_and_never_over_allocates(snapshot in pools(), n in humans()) {
        let share = cashback_share(snapshot, n).expect("humans > 0 must succeed");
        prop_assert_eq!(share, snapshot / n as u64);
        // Total allocated never exceeds the pool (u128 avoids overflow in the check itself).
        let total = share as u128 * n as u128;
        prop_assert!(total <= snapshot as u128);
        // The remainder is strictly less than the divisor: the share is the largest equal split.
        prop_assert!((snapshot as u128 - total) < n as u128);
    }

    #[test]
    fn zero_humans_is_an_error(snapshot in pools()) {
        prop_assert!(cashback_share(snapshot, 0).is_err());
    }

    #[test]
    fn snapshot_is_vault_minus_reserve_floored_at_zero(vault in pools(), rent in 0u64..=2_000_000) {
        let snap = cashback_snapshot(vault, rent);
        prop_assert_eq!(snap as u128 + rent.min(vault) as u128, vault as u128);
        prop_assert!(snap <= vault);
    }
}
