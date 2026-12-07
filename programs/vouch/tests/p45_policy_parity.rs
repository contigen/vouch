// Feature: vouch, Property 45: Derived payment and bond amounts match the shared policy table in both languages
// **Validates: Requirements 7.5**
use proptest::prelude::*;
use vouch::attestation::derive_requirements;
use vouch::constants::*;

/// Fixture rows as string maps. The fixture is pretty-printed JSON with flat case objects, so a
/// line parser avoids adding a JSON dependency (no lockfile change).
fn fixture_cases() -> Vec<std::collections::HashMap<String, String>> {
    let path = concat!(env!("CARGO_MANIFEST_DIR"), "/../../tests/fixtures/offer-table.json");
    let text = std::fs::read_to_string(path).expect("read offer-table.json");
    let body = &text[text.find("\"cases\"").expect("cases key")..];
    let mut cases = Vec::new();
    let mut cur: Option<std::collections::HashMap<String, String>> = None;
    let mut in_instructions = false;
    for line in body.lines().skip(1) {
        let l = line.trim().trim_end_matches(',');
        if l == "{" {
            cur = Some(Default::default());
        } else if l == "}" {
            cases.extend(cur.take());
        } else if in_instructions {
            if l.starts_with(']') {
                in_instructions = false;
            }
        } else if let Some(c) = cur.as_mut() {
            if let Some((k, v)) = l.split_once(':') {
                let k = k.trim().trim_matches('"').to_string();
                let v = v.trim();
                if v == "[" {
                    in_instructions = true;
                } else {
                    c.insert(k, v.trim_matches('"').to_string());
                }
            }
        }
    }
    cases
}

fn verdict_code(s: &str) -> u8 {
    match s {
        "VERIFIED_HUMAN" => VERDICT_HUMAN,
        "NEW_EXPLORER" => VERDICT_EXPLORER,
        "SUSPECTED_BOT" => VERDICT_BOT,
        _ => panic!("unknown verdict {s}"),
    }
}

fn drop_code(s: &str) -> u8 {
    match s {
        "WAITLIST" => DROP_TYPE_WAITLIST,
        "EVENT_PASS" => DROP_TYPE_EVENT_PASS,
        _ => panic!("unknown drop type {s}"),
    }
}

fn class_code(s: &str) -> u8 {
    match s {
        "FACE" => CLASS_FACE,
        "SURGE" => CLASS_SURGE,
        "BOND" => CLASS_BOND,
        "FACE_PLUS_BOND" => CLASS_FACE_PLUS_BOND,
        "FACE_REFERRED" => CLASS_FACE_REFERRED,
        _ => panic!("unknown class {s}"),
    }
}

#[test]
fn derive_requirements_reproduces_every_fixture_row() {
    let cases = fixture_cases();
    assert!(cases.len() >= 18, "fixture parsed too few rows: {}", cases.len());
    for c in &cases {
        let u = |k: &str| c[k].parse::<u64>().unwrap();
        let d = derive_requirements(
            verdict_code(&c["verdict"]),
            drop_code(&c["dropType"]),
            class_code(&c["priceClass"]),
            u("baseLamports"),
        )
        .unwrap_or_else(|_| panic!("row rejected: {c:?}"));
        assert_eq!(d.price, u("priceLamports"), "price {c:?}");
        assert_eq!(d.bond, u("bondLamports"), "bond {c:?}");
        assert_eq!(d.required, u("requiredLamports"), "required {c:?}");
    }
}

proptest! {
    /// For any base, the Rust amounts follow the table, and `required = price + bond`.
    #[test]
    fn amounts_follow_table(base in 0u64..=(u64::MAX / SURGE_MULTIPLIER)) {
        let ev = DROP_TYPE_EVENT_PASS;
        let wl = DROP_TYPE_WAITLIST;
        let d = derive_requirements(VERDICT_HUMAN, ev, CLASS_FACE, base).unwrap();
        prop_assert_eq!((d.price, d.bond), (base, 0));
        let d = derive_requirements(VERDICT_HUMAN, wl, CLASS_FACE, base).unwrap();
        prop_assert_eq!((d.price, d.bond), (0, 0));
        let d = derive_requirements(VERDICT_EXPLORER, ev, CLASS_FACE_PLUS_BOND, base).unwrap();
        prop_assert_eq!((d.price, d.bond, d.required), (base, 20_000_000, base + 20_000_000));
        let d = derive_requirements(VERDICT_EXPLORER, wl, CLASS_BOND, base).unwrap();
        prop_assert_eq!((d.price, d.bond), (0, 20_000_000));
        let d = derive_requirements(VERDICT_EXPLORER, ev, CLASS_FACE_REFERRED, base).unwrap();
        prop_assert_eq!((d.price, d.bond), (base, 0));
        let d = derive_requirements(VERDICT_BOT, ev, CLASS_SURGE, base).unwrap();
        prop_assert_eq!((d.price, d.bond, d.required), (base * 10, 0, base * 10));
        let d = derive_requirements(VERDICT_BOT, wl, CLASS_BOND, base).unwrap();
        prop_assert_eq!((d.price, d.bond, d.required), (0, 50_000_000, 50_000_000));
    }
}
