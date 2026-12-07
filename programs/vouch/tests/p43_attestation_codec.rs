// Feature: vouch, Property 43: The attestation codec round-trips and the signature verifies only for the signed bytes
// **Validates: Requirements 7.1**
//
// Rust side: the 148-byte layout decodes to the fields that were encoded, field by field at fixed
// little-endian offsets, and decode rejects any other length. Signature checking is done by the
// ed25519 precompile and covered on the TypeScript side (tests/properties/p43.test.ts).
use anchor_lang::prelude::Pubkey;
use proptest::prelude::*;
use vouch::attestation::Attestation;
use vouch::constants::{ATTESTATION_LEN, ATTESTATION_MAGIC};

fn arb_attestation() -> impl Strategy<Value = Attestation> {
    (
        any::<[u8; 32]>(),
        1u8..=3,
        any::<[u8; 32]>(),
        any::<[u8; 32]>(),
        (0u8..=100, 0u8..=2, 0u8..=4),
        any::<u64>(),
        (any::<i64>(), any::<i64>()),
        any::<[u8; 16]>(),
    )
        .prop_map(|(pid, cluster, drop, wallet, (score, verdict, class), lamports, (iat, exp), nonce)| {
            Attestation {
                magic: ATTESTATION_MAGIC,
                program_id: Pubkey::new_from_array(pid),
                cluster,
                drop: Pubkey::new_from_array(drop),
                wallet: Pubkey::new_from_array(wallet),
                score,
                verdict,
                price_class: class,
                required_lamports: lamports,
                issued_at: iat,
                expiry: exp,
                nonce,
            }
        })
}

proptest! {
    #![proptest_config(ProptestConfig::with_cases(100))]

    #[test]
    fn roundtrip_and_layout(a in arb_attestation()) {
        let m = a.encode();
        prop_assert_eq!(m.len(), 148);
        prop_assert_eq!(&m[0..8], &ATTESTATION_MAGIC[..]);
        prop_assert_eq!(&m[8..40], a.program_id.as_ref());
        prop_assert_eq!(m[40], a.cluster);
        prop_assert_eq!(&m[41..73], a.drop.as_ref());
        prop_assert_eq!(&m[73..105], a.wallet.as_ref());
        prop_assert_eq!(m[105], a.score);
        prop_assert_eq!(m[106], a.verdict);
        prop_assert_eq!(m[107], a.price_class);
        prop_assert_eq!(&m[108..116], &a.required_lamports.to_le_bytes()[..]);
        prop_assert_eq!(&m[116..124], &a.issued_at.to_le_bytes()[..]);
        prop_assert_eq!(&m[124..132], &a.expiry.to_le_bytes()[..]);
        prop_assert_eq!(&m[132..148], &a.nonce[..]);
        prop_assert_eq!(Attestation::decode(&m).unwrap(), a);
    }

    #[test]
    fn decode_rejects_other_lengths(len in 0usize..400) {
        prop_assume!(len != ATTESTATION_LEN);
        prop_assert!(Attestation::decode(&vec![0u8; len]).is_err());
    }
}
