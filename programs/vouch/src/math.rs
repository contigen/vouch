//! Checked arithmetic helpers, the slug validator and the unlock timestamp.
//! Every helper returns `VouchError::MathOverflow` instead of panicking.

use anchor_lang::prelude::*;

use crate::constants::{BOND_LOCK_SECONDS, MAX_SLUG_LEN};
use crate::errors::VouchError;

pub fn checked_add_u64(a: u64, b: u64) -> Result<u64> {
    a.checked_add(b).ok_or_else(|| error!(VouchError::MathOverflow))
}

pub fn checked_sub_u64(a: u64, b: u64) -> Result<u64> {
    a.checked_sub(b).ok_or_else(|| error!(VouchError::MathOverflow))
}

pub fn checked_mul_u64(a: u64, b: u64) -> Result<u64> {
    a.checked_mul(b).ok_or_else(|| error!(VouchError::MathOverflow))
}

pub fn checked_div_u64(a: u64, b: u64) -> Result<u64> {
    a.checked_div(b).ok_or_else(|| error!(VouchError::MathOverflow))
}

pub fn checked_add_u32(a: u32, b: u32) -> Result<u32> {
    a.checked_add(b).ok_or_else(|| error!(VouchError::MathOverflow))
}

pub fn checked_add_i64(a: i64, b: i64) -> Result<i64> {
    a.checked_add(b).ok_or_else(|| error!(VouchError::MathOverflow))
}

pub fn checked_sub_i64(a: i64, b: i64) -> Result<i64> {
    a.checked_sub(b).ok_or_else(|| error!(VouchError::MathOverflow))
}

/// True when `slug` is 1 to 32 bytes, all in `a-z`, `0-9` or `-`.
pub fn is_valid_slug(slug: &str) -> bool {
    let bytes = slug.as_bytes();
    !bytes.is_empty()
        && bytes.len() <= MAX_SLUG_LEN
        && bytes
            .iter()
            .all(|b| matches!(b, b'a'..=b'z' | b'0'..=b'9' | b'-'))
}

pub fn validate_slug(slug: &str) -> Result<()> {
    require!(is_valid_slug(slug), VouchError::InvalidSlug);
    Ok(())
}

/// Bond unlock time: exactly `staked_at + 7 days`, with checked addition.
pub fn unlock_timestamp(staked_at: i64) -> Result<i64> {
    checked_add_i64(staked_at, BOND_LOCK_SECONDS)
}
