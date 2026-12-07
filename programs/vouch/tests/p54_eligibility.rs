// Feature: vouch, Property 54: Cashback eligibility is exactly the three-condition predicate
// **Validates: Requirements 11.4**
use proptest::prelude::*;
use vouch::constants::{CASHBACK_WINDOW_SECONDS, VERDICT_BOT, VERDICT_EXPLORER, VERDICT_HUMAN};
use vouch::instructions::check_cashback_eligibility;

fn verdicts() -> impl Strategy<Value = u8> {
    prop_oneof![Just(VERDICT_BOT), Just(VERDICT_EXPLORER), Just(VERDICT_HUMAN), any::<u8>()]
}

fn closed_ats() -> impl Strategy<Value = i64> {
    prop_oneof![Just(0i64), 1i64..=4_000_000_000i64]
}

/// `now` biased around the window edge, relative to `closed_at`.
fn offsets() -> impl Strategy<Value = i64> {
    prop_oneof![
        Just(0i64),
        Just(CASHBACK_WINDOW_SECONDS - 1),
        Just(CASHBACK_WINDOW_SECONDS),
        Just(CASHBACK_WINDOW_SECONDS + 1),
        -1_000i64..=(2 * CASHBACK_WINDOW_SECONDS),
    ]
}

proptest! {
    #![proptest_config(ProptestConfig::with_cases(100))]

    #[test]
    fn succeeds_iff_closed_in_window_human_non_surge_unclaimed(
        closed_at in closed_ats(),
        offset in offsets(),
        verdict in verdicts(),
        is_surge in any::<bool>(),
        claimed in any::<bool>(),
    ) {
        let now = closed_at + offset;
        let expected = closed_at != 0
            && now <= closed_at + CASHBACK_WINDOW_SECONDS
            && verdict == VERDICT_HUMAN
            && !is_surge
            && !claimed;
        let got = check_cashback_eligibility(closed_at, now, verdict, is_surge, claimed).is_ok();
        prop_assert_eq!(got, expected);
    }
}
