#![allow(unexpected_cfgs)]
#![allow(clippy::too_many_arguments)]
//! Pinned Terms: pm-AMM prediction markets whose rules can change only at the
//! creator's expense. The program owns each market through a PDA (the only
//! key that can resolve it) and holds the creator's bond. Positions bought
//! through it record the rules version in force. When the creator amends a
//! clause, holders of older versions can sell to the bond at the pinned price
//! (the pool's time-weighted average before the announcement) until the
//! window closes, and resolution must cite a clause of the version in force.

use anchor_lang::prelude::*;

pub mod errors;
pub mod events;
pub mod instructions;
pub mod price;
pub mod rules;
pub mod state;

pub use instructions::*;

declare_id!("DEjwdgtfrWfa513Jb7eh3eVEysmTZ5ZgqP5fuudNuSCB");

#[program]
pub mod pinned_terms {
    use super::*;

    /// F1: create the pm-AMM market with this program's PDA as its authority
    /// and post the creator's bond.
    pub fn create_market(ctx: Context<CreateMarket>, args: CreateMarketArgs) -> Result<()> {
        instructions::create::create_market_handler(ctx, args)
    }

    /// F1: publish rules v1 (1–6 numbered clauses) and store their hash.
    pub fn publish_rules(ctx: Context<PublishRules>, clauses: Vec<String>) -> Result<()> {
        instructions::create::publish_rules_handler(ctx, clauses)
    }

    /// F1: open trading once v1 exists and the pool has liquidity.
    pub fn open_market(ctx: Context<OpenMarket>) -> Result<()> {
        instructions::create::open_market_handler(ctx)
    }

    /// F2: buy YES (side 0) or NO (side 1) through the book; the position
    /// records the rules version in force.
    pub fn buy(ctx: Context<Buy>, side: u8, usdc_in: u64, min_out: u64) -> Result<()> {
        instructions::trade::buy_handler(ctx, side, usdc_in, min_out)
    }

    /// F12: sell a position's shares back to the pool.
    pub fn sell(ctx: Context<Sell>, side: u8, shares: u64, min_out: u64) -> Result<()> {
        instructions::trade::sell_handler(ctx, side, shares, min_out)
    }

    /// F3: anyone may record the pool's price.
    pub fn sample_price(ctx: Context<SamplePrice>) -> Result<()> {
        instructions::trade::sample_price_handler(ctx)
    }

    /// F4: replace clause `clause_index` (or append one when it equals the
    /// clause count), freeze the pin and open the exit window.
    pub fn announce_amendment(
        ctx: Context<AnnounceAmendment>,
        clause_index: u8,
        text: String,
        reason: String,
    ) -> Result<()> {
        instructions::amend::announce_amendment_handler(ctx, clause_index, text, reason)
    }

    /// F5: during a window, sell an older-version position's shares to the
    /// bond at the pinned price.
    pub fn exit(ctx: Context<Exit>, side: u8, shares: u64) -> Result<()> {
        instructions::amend::exit_handler(ctx, side, shares)
    }

    /// Restore coverage by adding to the bond.
    pub fn top_up_bond(ctx: Context<TopUpBond>, amount: u64) -> Result<()> {
        instructions::amend::top_up_bond_handler(ctx, amount)
    }

    /// F7: after the end time and any window, resolve citing a clause of the
    /// version in force; the book redeems its shares.
    pub fn resolve(ctx: Context<Resolve>, outcome: u8, clause_index: u8) -> Result<()> {
        instructions::resolve::resolve_handler(ctx, outcome, clause_index)
    }

    /// F8: pay a position's winning shares and close it.
    pub fn claim(ctx: Context<Claim>) -> Result<()> {
        instructions::resolve::claim_handler(ctx)
    }

    /// F8: return the bond's balance and its winning shares to the creator.
    pub fn withdraw_bond(ctx: Context<WithdrawBond>) -> Result<()> {
        instructions::resolve::withdraw_bond_handler(ctx)
    }
}
