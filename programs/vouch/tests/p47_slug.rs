// Feature: vouch, Property 47: The slug validator agrees between TypeScript and Rust and accepts exactly the valid set
// **Validates: Requirements 8.3**
// The TypeScript side lives in tests/properties/p47.test.ts and uses the same vectors.
use proptest::prelude::*;
use vouch::math::is_valid_slug;

const VALID: [&str; 6] = [
    "a",
    "0",
    "-",
    "a-b-0",
    "abcdefghijklmnopqrstuvwxyz012345",
    "--------------------------------",
];
const INVALID: [&str; 13] = [
    "",
    "A",
    "a b",
    "a_b",
    "a\n",
    "\na",
    "a.b",
    "é",
    "日本",
    "abcdefghijklmnopqrstuvwxyz0123456",
    "a\u{0}",
    "a/b",
    "ａ",
];

fn oracle(s: &str) -> bool {
    let n = s.len();
    (1..=32).contains(&n)
        && s.bytes()
            .all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b == b'-')
}

proptest! {
    #![proptest_config(ProptestConfig::with_cases(500))]

    #[test]
    fn accepts_exactly_the_valid_set(s in prop_oneof![
        "[a-z0-9-]{0,40}",
        "[a-zA-Z0-9 _.\\-]{0,40}",
        ".{0,40}",
        "[a-z0-9-]{0,16}[A _é日\n][a-z0-9-]{0,16}",
    ]) {
        prop_assert_eq!(is_valid_slug(&s), oracle(&s));
    }
}

#[test]
fn shared_vectors() {
    for s in VALID {
        assert!(is_valid_slug(s), "{s:?}");
    }
    for s in INVALID {
        assert!(!is_valid_slug(s), "{s:?}");
    }
}
