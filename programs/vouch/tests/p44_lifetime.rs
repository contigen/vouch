// Feature: vouch, Property 44: Issued attestations never exceed the 120-second time-to-live
// **Validates: Requirements 7.2**
use anchor_lang::prelude::Pubkey;
use proptest::prelude::*;
use vouch::attestation::{verify_attestation_data, Attestation, CANONICAL_HEADER};
use vouch::constants::*;

const ATTESTER: Pubkey = Pubkey::new_from_array([7; 32]);
const WALLET: Pubkey = Pubkey::new_from_array([8; 32]);
const DROP: Pubkey = Pubkey::new_from_array([9; 32]);

fn ix_data(issued_at: i64, expiry: i64) -> Vec<u8> {
    let a = Attestation {
        magic: ATTESTATION_MAGIC,
        program_id: vouch::ID,
        cluster: CLUSTER_DEVNET,
        drop: DROP,
        wallet: WALLET,
        score: 70,
        verdict: VERDICT_HUMAN,
        price_class: CLASS_FACE,
        required_lamports: 0,
        issued_at,
        expiry,
        nonce: [3; 16],
    };
    let mut d = vec![0u8; ED25519_IX_LEN];
    d[..16].copy_from_slice(&CANONICAL_HEADER);
    d[16..80].copy_from_slice(&[1; 64]);
    d[80..112].copy_from_slice(ATTESTER.as_ref());
    d[112..].copy_from_slice(&a.encode());
    d
}

fn verify(issued_at: i64, expiry: i64, now: i64) -> bool {
    verify_attestation_data(
        &ix_data(issued_at, expiry),
        &ATTESTER,
        CLUSTER_DEVNET,
        &DROP,
        &WALLET,
        now,
    )
    .is_ok()
}

proptest! {
    #![proptest_config(ProptestConfig::with_cases(100))]

    // Any lifetime in [0, 120] verifies when the clock is inside the window.
    #[test]
    fn accepts_lifetime_up_to_ttl(issued in 0i64..8_000_000_000, life in 0i64..=ATTESTATION_TTL_SECONDS, off in 0i64..=ATTESTATION_TTL_SECONDS) {
        let expiry = issued + life;
        let now = issued + off.min(life);
        prop_assert!(verify(issued, expiry, now));
    }

    // Any lifetime above 120 is refused, even when otherwise valid and unexpired.
    #[test]
    fn rejects_lifetime_over_ttl(issued in 0i64..8_000_000_000, extra in 1i64..1_000_000) {
        let expiry = issued + ATTESTATION_TTL_SECONDS + extra;
        prop_assert!(!verify(issued, expiry, issued));
    }

    // Extreme timestamps never panic and never verify with a lifetime above the TTL.
    #[test]
    fn extreme_timestamps_never_panic_or_exceed(issued in any::<i64>(), expiry in any::<i64>(), now in any::<i64>()) {
        if verify(issued, expiry, now) {
            let life = expiry.checked_sub(issued);
            prop_assert!(matches!(life, Some(l) if (0..=ATTESTATION_TTL_SECONDS).contains(&l)));
        }
    }
}
