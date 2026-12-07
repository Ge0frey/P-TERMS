use anchor_lang::prelude::*;

/// Prices are stored in millionths: 617_000 is 61.7¢ (0.617 mUSDC per share).
pub const PRICE_SCALE: u64 = 1_000_000;

pub const PINNED_SEED: &[u8] = b"pinned";
pub const AUTHORITY_SEED: &[u8] = b"authority";
pub const BOOK_SEED: &[u8] = b"book";
pub const RULES_SEED: &[u8] = b"rules";
pub const POSITION_SEED: &[u8] = b"position";

pub const MAX_NAME_LEN: usize = 64;
pub const MAX_CLAUSES: usize = 6;
pub const MAX_CLAUSE_LEN: usize = 200;
pub const MAX_REASON_LEN: usize = 120;
/// The seed price must stay within 20–80%: far from 50% the pm-AMM's first
/// deposit can exceed the compute limit.
pub const MIN_SEED_PRICE_BPS: u16 = 2_000;
pub const MAX_SEED_PRICE_BPS: u16 = 8_000;
pub const MIN_WINDOW_SECS: i64 = 60;
pub const MAX_WINDOW_SECS: i64 = 30 * 24 * 60 * 60;
pub const RING_LEN: usize = 32;

pub const SIDE_YES: u8 = 0;
pub const SIDE_NO: u8 = 1;

pub const OUTCOME_YES: u8 = 1;
pub const OUTCOME_NO: u8 = 2;

pub const KIND_STANDARD: u8 = 0;
pub const KIND_JUDGE: u8 = 1;
pub const KIND_SHOWCASE: u8 = 2;

/// Marks a version that changed no clause (v1).
pub const NO_CLAUSE: u8 = u8::MAX;

#[derive(AnchorSerialize, AnchorDeserialize, Clone, Copy, PartialEq, Eq, Debug, InitSpace)]
pub enum MarketStatus {
    /// Created with its bond; rules and liquidity not yet in place.
    Created,
    /// Trading. A change window may be open (see `window_end`).
    Open,
    /// Resolved citing a clause; holders claim.
    Resolved,
    /// The creator withdrew the bond's remainder.
    Settled,
}

#[derive(AnchorSerialize, AnchorDeserialize, Clone, Copy, Default, PartialEq, Eq, Debug, InitSpace)]
pub struct PriceEntry {
    pub ts: i64,
    /// Running sum of price × seconds at `ts` (price in millionths).
    pub acc: u128,
}

#[account]
#[derive(InitSpace)]
pub struct PinnedMarket {
    pub market_id: u64,
    pub creator: Pubkey,
    pub pm_market: Pubkey,
    pub collateral_mint: Pubkey,
    pub yes_mint: Pubkey,
    pub no_mint: Pubkey,
    pub kind: u8,
    /// The burner a judge market was opened for (default otherwise).
    pub judge: Pubkey,
    pub status: MarketStatus,
    pub created_ts: i64,
    pub end_ts: i64,
    pub exit_window_secs: i64,
    pub twap_window_secs: i64,
    /// mUSDC posted into the bond by the creator (initial bond plus top-ups).
    pub bond_posted: u64,
    pub current_version: u16,

    /// The change window of the latest amendment (version 0 = none yet).
    pub window_version: u16,
    pub window_start: i64,
    pub window_end: i64,
    pub pin_yes: u64,

    /// Shares held by positions in the book, by side. The bond must cover the
    /// larger of the two, because each share pays at most 1 mUSDC.
    pub pinned_yes: u64,
    pub pinned_no: u64,
    /// Shares the bond bought from exiting holders; it holds them to resolution.
    pub bond_held_yes: u64,
    pub bond_held_no: u64,
    pub exits_paid: u64,

    /// Price record: the last observed pool price and a time-weighted sum.
    pub last_price: u64,
    pub last_ts: i64,
    pub acc: u128,
    pub ring_head: u8,
    pub ring_len: u8,
    pub ring: [PriceEntry; RING_LEN],

    pub outcome: u8,
    pub resolved_version: u16,
    pub resolved_clause: u8,
    pub resolved_clause_hash: [u8; 32],
    pub resolved_ts: i64,
    /// mUSDC the book received when its winning shares were redeemed.
    pub book_redeemed: u64,

    pub bump: u8,
    pub authority_bump: u8,
    pub book_bump: u8,
}

impl PinnedMarket {
    pub fn window_open(&self, now: i64) -> bool {
        self.window_version > 0 && now < self.window_end
    }

    pub fn covered_by(&self, bond_balance: u64) -> bool {
        bond_balance >= self.pinned_yes.max(self.pinned_no)
    }

    /// Records the pool price at `now`. The interval since the last observation
    /// is credited at the price that held during it; `price` is the new level.
    pub fn observe(&mut self, now: i64, price: u64) {
        if now > self.last_ts && self.ring_len > 0 {
            self.acc += self.last_price as u128 * (now - self.last_ts) as u128;
        }
        self.last_price = price;
        if now > self.last_ts || self.ring_len == 0 {
            self.last_ts = now;
        }
        let interval = (self.twap_window_secs / (RING_LEN as i64 - 1)).max(1);
        let push = self.ring_len == 0 || now - self.ring[self.ring_head as usize].ts >= interval;
        if push {
            let next = if self.ring_len == 0 {
                0
            } else {
                (self.ring_head as usize + 1) % RING_LEN
            };
            self.ring[next] = PriceEntry { ts: now, acc: self.acc };
            self.ring_head = next as u8;
            if (self.ring_len as usize) < RING_LEN {
                self.ring_len += 1;
            }
        }
    }

    /// The time-weighted average price from the newest ring entry at least
    /// `twap_window_secs` old (or the oldest entry) up to `now`. Call right
    /// after `observe(now, …)`.
    pub fn pin(&self, now: i64) -> u64 {
        let chosen = self.twap_anchor(now);
        if chosen.ts >= now {
            return self.last_price;
        }
        ((self.acc - chosen.acc) / (now - chosen.ts) as u128) as u64
    }

    fn twap_anchor(&self, now: i64) -> PriceEntry {
        let target = now - self.twap_window_secs;
        let len = self.ring_len as usize;
        let mut oldest = self.ring[self.ring_head as usize];
        for i in 0..len {
            let idx = (self.ring_head as usize + RING_LEN - i) % RING_LEN;
            let e = self.ring[idx];
            if e.ts <= target {
                return e;
            }
            oldest = e;
        }
        oldest
    }
}

#[account]
pub struct RulesVersion {
    pub pinned_market: Pubkey,
    pub version: u16,
    /// Index of the clause this version replaced or added (`NO_CLAUSE` for v1).
    pub changed_clause: u8,
    pub clauses: Vec<String>,
    pub reason: String,
    /// sha256 of the clause set (see `rules::clauses_hash`).
    pub hash: [u8; 32],
    pub announced_ts: i64,
    pub window_end: i64,
    pub pin_yes: u64,
    pub bump: u8,
}

impl RulesVersion {
    pub fn space(clauses: &[String], reason_len: usize) -> usize {
        8 + 32
            + 2
            + 1
            + 4
            + clauses.iter().map(|c| 4 + c.len()).sum::<usize>()
            + 4
            + reason_len
            + 32
            + 8
            + 8
            + 8
            + 1
    }

    /// Space for the version that applies `text` at `index` to `prev`.
    pub fn space_after(prev: &[String], index: u8, text: &str, reason: &str) -> usize {
        let i = index as usize;
        let mut lens: usize = prev.iter().map(|c| 4 + c.len()).sum();
        if i < prev.len() {
            lens = lens - prev[i].len() + text.len();
        } else {
            lens += 4 + text.len();
        }
        8 + 32 + 2 + 1 + 4 + lens + 4 + reason.len() + 32 + 8 + 8 + 8 + 1
    }
}

#[account]
#[derive(InitSpace)]
pub struct Position {
    pub pinned_market: Pubkey,
    pub owner: Pubkey,
    /// The rules version this position was bought under.
    pub version: u16,
    pub yes: u64,
    pub no: u64,
    /// mUSDC paid in, for the average cost shown to the holder.
    pub cost_yes: u64,
    pub cost_no: u64,
    pub exit_paid: u64,
    pub bump: u8,
}
