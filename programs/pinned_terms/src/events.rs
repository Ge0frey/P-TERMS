use anchor_lang::prelude::*;

#[event]
pub struct MarketCreated {
    pub pinned_market: Pubkey,
    pub pm_market: Pubkey,
    pub creator: Pubkey,
    pub kind: u8,
    pub judge: Pubkey,
    pub bond: u64,
    pub end_ts: i64,
    pub ts: i64,
}

#[event]
pub struct RulesPublished {
    pub pinned_market: Pubkey,
    pub version: u16,
    pub hash: [u8; 32],
    pub ts: i64,
}

#[event]
pub struct MarketOpened {
    pub pinned_market: Pubkey,
    pub price: u64,
    pub ts: i64,
}

#[event]
pub struct Bought {
    pub pinned_market: Pubkey,
    pub owner: Pubkey,
    pub version: u16,
    pub side: u8,
    pub usdc_in: u64,
    pub shares: u64,
    pub price_after: u64,
    pub ts: i64,
}

#[event]
pub struct Sold {
    pub pinned_market: Pubkey,
    pub owner: Pubkey,
    pub version: u16,
    pub side: u8,
    pub shares: u64,
    pub usdc_out: u64,
    pub price_after: u64,
    pub ts: i64,
}

#[event]
pub struct PriceSampled {
    pub pinned_market: Pubkey,
    pub price: u64,
    pub ts: i64,
}

#[event]
pub struct AmendmentAnnounced {
    pub pinned_market: Pubkey,
    pub version: u16,
    pub changed_clause: u8,
    pub pin_yes: u64,
    pub market_price: u64,
    pub window_end: i64,
    pub hash: [u8; 32],
    pub ts: i64,
}

#[event]
pub struct Exited {
    pub pinned_market: Pubkey,
    pub owner: Pubkey,
    pub version: u16,
    pub window_version: u16,
    pub side: u8,
    pub shares: u64,
    pub pin_yes: u64,
    pub paid: u64,
    pub ts: i64,
}

#[event]
pub struct Resolved {
    pub pinned_market: Pubkey,
    pub outcome: u8,
    pub version: u16,
    pub clause: u8,
    pub clause_hash: [u8; 32],
    pub book_redeemed: u64,
    pub ts: i64,
}

#[event]
pub struct Claimed {
    pub pinned_market: Pubkey,
    pub owner: Pubkey,
    pub version: u16,
    pub paid: u64,
    pub ts: i64,
}

#[event]
pub struct BondWithdrawn {
    pub pinned_market: Pubkey,
    pub bond_balance: u64,
    pub winning_shares: u64,
    pub ts: i64,
}

#[event]
pub struct BondToppedUp {
    pub pinned_market: Pubkey,
    pub amount: u64,
    pub ts: i64,
}
