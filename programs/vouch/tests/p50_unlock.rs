// Feature: vouch, Property 50: The bond unlock timestamp is always exactly 7 days after staking, computed with checked addition
// **Validates: Requirements 10.2**
use anchor_lang::error::Error;
use proptest::prelude::*;
use vouch::constants::BOND_LOCK_SECONDS;
use vouch::errors::VouchError;
use vouch::math::unlock_timestamp;

const SEVEN_DAYS: i64 = 7 * 24 * 60 * 60;

fn i64s() -> impl Strategy<Value = i64> {
    prop_oneof![
        Just(0i64),
        Just(i64::MAX),
        Just(i64::MIN),
        Just(i64::MAX - SEVEN_DAYS),
        Just(i64::MAX - SEVEN_DAYS + 1),
        any::<i64>()
    ]
}

#[test]
fn lock_constant_is_seven_days() {
    assert_eq!(BOND_LOCK_SECONDS, SEVEN_DAYS);
}

proptest! {
    #![proptest_config(ProptestConfig::with_cases(100))]

    #[test]
    fn unlock_is_exactly_seven_days_after_stake(staked_at in i64s()) {
        match staked_at.checked_add(SEVEN_DAYS) {
            Some(expected) => {
                prop_assert_eq!(unlock_timestamp(staked_at).unwrap(), expected);
                prop_assert_eq!(expected - staked_at, SEVEN_DAYS);
            }
            None => match unlock_timestamp(staked_at) {
                Err(Error::AnchorError(e)) => prop_assert_eq!(
                    e.error_code_number,
                    u32::from(VouchError::MathOverflow)
                ),
                other => prop_assert!(false, "expected MathOverflow, got {:?}", other),
            },
        }
    }
}
