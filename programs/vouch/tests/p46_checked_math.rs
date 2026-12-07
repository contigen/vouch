// Feature: vouch, Property 46: Checked arithmetic never panics and always signals overflow as an error
// **Validates: Requirements 8.7**
use anchor_lang::error::Error;
use proptest::prelude::*;
use vouch::constants::BOND_LOCK_SECONDS;
use vouch::errors::VouchError;
use vouch::math::*;

fn is_overflow<T: std::fmt::Debug>(r: anchor_lang::Result<T>) -> bool {
    match r {
        Err(Error::AnchorError(e)) => {
            e.error_code_number == u32::from(VouchError::MathOverflow)
        }
        _ => false,
    }
}

/// Mix of edge values and arbitrary values so overflow paths are hit often.
fn u64s() -> impl Strategy<Value = u64> {
    prop_oneof![
        Just(0u64),
        Just(1u64),
        Just(u64::MAX),
        Just(u64::MAX - 1),
        any::<u64>()
    ]
}

fn i64s() -> impl Strategy<Value = i64> {
    prop_oneof![
        Just(0i64),
        Just(i64::MAX),
        Just(i64::MIN),
        Just(-1i64),
        any::<i64>()
    ]
}

proptest! {
    #![proptest_config(ProptestConfig::with_cases(100))]

    #[test]
    fn u64_ops_match_checked_std(a in u64s(), b in u64s()) {
        match a.checked_add(b) {
            Some(v) => prop_assert_eq!(checked_add_u64(a, b).unwrap(), v),
            None => prop_assert!(is_overflow(checked_add_u64(a, b))),
        }
        match a.checked_sub(b) {
            Some(v) => prop_assert_eq!(checked_sub_u64(a, b).unwrap(), v),
            None => prop_assert!(is_overflow(checked_sub_u64(a, b))),
        }
        match a.checked_mul(b) {
            Some(v) => prop_assert_eq!(checked_mul_u64(a, b).unwrap(), v),
            None => prop_assert!(is_overflow(checked_mul_u64(a, b))),
        }
        match a.checked_div(b) {
            Some(v) => prop_assert_eq!(checked_div_u64(a, b).unwrap(), v),
            None => prop_assert!(is_overflow(checked_div_u64(a, b))),
        }
    }

    #[test]
    fn u32_add_matches_checked_std(a in any::<u32>(), b in prop_oneof![Just(u32::MAX), any::<u32>()]) {
        match a.checked_add(b) {
            Some(v) => prop_assert_eq!(checked_add_u32(a, b).unwrap(), v),
            None => prop_assert!(is_overflow(checked_add_u32(a, b))),
        }
    }

    #[test]
    fn i64_ops_match_checked_std(a in i64s(), b in i64s()) {
        match a.checked_add(b) {
            Some(v) => prop_assert_eq!(checked_add_i64(a, b).unwrap(), v),
            None => prop_assert!(is_overflow(checked_add_i64(a, b))),
        }
        match a.checked_sub(b) {
            Some(v) => prop_assert_eq!(checked_sub_i64(a, b).unwrap(), v),
            None => prop_assert!(is_overflow(checked_sub_i64(a, b))),
        }
    }

    #[test]
    fn unlock_timestamp_is_staked_at_plus_lock(t in i64s()) {
        match t.checked_add(BOND_LOCK_SECONDS) {
            Some(v) => prop_assert_eq!(unlock_timestamp(t).unwrap(), v),
            None => prop_assert!(is_overflow(unlock_timestamp(t))),
        }
    }
}

#[test]
fn explicit_overflow_examples() {
    assert!(is_overflow(checked_add_u64(u64::MAX, 1)));
    assert!(is_overflow(checked_sub_u64(0, 1)));
    assert!(is_overflow(checked_mul_u64(u64::MAX, 2)));
    assert!(is_overflow(checked_div_u64(1, 0)));
    assert!(is_overflow(checked_add_u32(u32::MAX, 1)));
    assert!(is_overflow(checked_add_i64(i64::MAX, 1)));
    assert!(is_overflow(checked_sub_i64(i64::MIN, 1)));
    assert!(is_overflow(unlock_timestamp(i64::MAX)));
}
