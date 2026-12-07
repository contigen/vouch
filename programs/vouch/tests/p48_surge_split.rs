// Feature: vouch, Property 48: The surge payment split always sums to the surge price and sends exactly nine times base to the vault
// **Validates: Requirements 9.4**
use proptest::prelude::*;
use vouch::attestation::derive_requirements;
use vouch::constants::*;
use vouch::instructions::claim_verified::split_payment;

proptest! {
    #[test]
    fn surge_split(base in 0u64..=(u64::MAX / SURGE_MULTIPLIER)) {
        let d = derive_requirements(VERDICT_BOT, DROP_TYPE_EVENT_PASS, CLASS_SURGE, base).unwrap();
        prop_assert_eq!(d.price, base * 10);
        let (creator, vault) = split_payment(true, d.price, base).unwrap();
        prop_assert_eq!(creator, base);
        prop_assert_eq!(vault, base * 9);
        prop_assert_eq!(creator + vault, d.price);
    }

    #[test]
    fn non_surge_pays_creator_only(price in any::<u64>(), base in any::<u64>()) {
        prop_assert_eq!(split_payment(false, price, base).unwrap(), (price, 0));
    }
}
