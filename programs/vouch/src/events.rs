use anchor_lang::prelude::*;

// Each event carries the drop, the wallet and the lamports. The app reads accounts, not events.

#[event]
pub struct ConfigInitialized {
    pub authority: Pubkey,
    pub attester: Pubkey,
    pub cluster: u8,
}

#[event]
pub struct AttesterRotated {
    pub old_attester: Pubkey,
    pub new_attester: Pubkey,
}

#[event]
pub struct DemoModeChanged {
    pub authority: Pubkey,
    pub demo_mode: bool,
}

#[event]
pub struct DropCreated {
    pub drop: Pubkey,
    pub wallet: Pubkey,
    pub lamports: u64,
}

#[event]
pub struct Claimed {
    pub drop: Pubkey,
    pub wallet: Pubkey,
    pub lamports: u64,
    pub verdict: u8,
    pub price_class: u8,
}

#[event]
pub struct BondStaked {
    pub drop: Pubkey,
    pub wallet: Pubkey,
    pub lamports: u64,
    pub unlock_timestamp: i64,
}

#[event]
pub struct BondRefunded {
    pub drop: Pubkey,
    pub wallet: Pubkey,
    pub lamports: u64,
}

#[event]
pub struct DropClosed {
    pub drop: Pubkey,
    pub wallet: Pubkey,
    pub lamports: u64,
}

#[event]
pub struct CashbackClaimed {
    pub drop: Pubkey,
    pub wallet: Pubkey,
    pub lamports: u64,
}

#[event]
pub struct CashbackWithdrawn {
    pub drop: Pubkey,
    pub wallet: Pubkey,
    pub lamports: u64,
}
