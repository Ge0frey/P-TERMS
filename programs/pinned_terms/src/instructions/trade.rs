use anchor_lang::prelude::*;
use anchor_spl::associated_token::get_associated_token_address;
use anchor_spl::token::{self, Token, TokenAccount, Transfer};
use pm_amm::program::PmAmm;
use pm_amm::SwapDirection;

use crate::errors::PinnedError;
use crate::events::{Bought, PriceSampled, Sold};
use crate::price::{load_market, pool_price, token_amount};
use crate::state::*;

/// The accounts every routed swap needs: the pm-AMM market, its mints and
/// vault, the book (the swapper) and the bond (the creator's fee account).
#[derive(Accounts)]
pub struct Route<'info> {
    /// CHECK: matched to the pinned market; checked by the pm-AMM.
    #[account(mut)]
    pub pm_market: UncheckedAccount<'info>,
    /// CHECK: matched to the pinned market; checked by the pm-AMM.
    pub collateral_mint: UncheckedAccount<'info>,
    /// CHECK: matched to the pinned market; checked by the pm-AMM.
    #[account(mut)]
    pub yes_mint: UncheckedAccount<'info>,
    /// CHECK: matched to the pinned market; checked by the pm-AMM.
    #[account(mut)]
    pub no_mint: UncheckedAccount<'info>,
    /// CHECK: the pm-AMM checks it against the market.
    #[account(mut)]
    pub vault: UncheckedAccount<'info>,
    /// CHECK: system-owned PDA of this program, checked against the pinned
    /// market. Writable because the pm-AMM marks its swap signer writable.
    #[account(mut)]
    pub book: UncheckedAccount<'info>,
    /// CHECK: the book's collateral account, checked against its address.
    #[account(mut)]
    pub book_collateral: UncheckedAccount<'info>,
    /// CHECK: the book's YES account, checked against its address.
    #[account(mut)]
    pub book_yes: UncheckedAccount<'info>,
    /// CHECK: the book's NO account, checked against its address.
    #[account(mut)]
    pub book_no: UncheckedAccount<'info>,
    /// CHECK: the protocol DAO's collateral account; checked by the pm-AMM.
    #[account(mut)]
    pub dao_collateral: UncheckedAccount<'info>,
    /// CHECK: the bond, checked against the authority PDA's associated account.
    #[account(mut)]
    pub bond: UncheckedAccount<'info>,
    pub pm_amm_program: Program<'info, PmAmm>,
    pub token_program: Program<'info, Token>,
}

impl<'info> Route<'info> {
    pub fn check(&self, pm: &Account<'info, PinnedMarket>, program_id: &Pubkey) -> Result<()> {
        let pm_key = pm.key();
        require_keys_eq!(self.pm_market.key(), pm.pm_market, PinnedError::WrongAccount);
        require_keys_eq!(self.collateral_mint.key(), pm.collateral_mint, PinnedError::WrongAccount);
        require_keys_eq!(self.yes_mint.key(), pm.yes_mint, PinnedError::WrongAccount);
        require_keys_eq!(self.no_mint.key(), pm.no_mint, PinnedError::WrongAccount);
        let book = Pubkey::create_program_address(
            &[BOOK_SEED, pm_key.as_ref(), &[pm.book_bump]],
            program_id,
        )
        .map_err(|_| error!(PinnedError::WrongAccount))?;
        require_keys_eq!(self.book.key(), book, PinnedError::WrongAccount);
        require_keys_eq!(
            self.book_collateral.key(),
            get_associated_token_address(&book, &pm.collateral_mint),
            PinnedError::WrongAccount
        );
        require_keys_eq!(
            self.book_yes.key(),
            get_associated_token_address(&book, &pm.yes_mint),
            PinnedError::WrongAccount
        );
        require_keys_eq!(
            self.book_no.key(),
            get_associated_token_address(&book, &pm.no_mint),
            PinnedError::WrongAccount
        );
        let authority = Pubkey::create_program_address(
            &[AUTHORITY_SEED, pm_key.as_ref(), &[pm.authority_bump]],
            program_id,
        )
        .map_err(|_| error!(PinnedError::WrongAccount))?;
        require_keys_eq!(
            self.bond.key(),
            get_associated_token_address(&authority, &pm.collateral_mint),
            PinnedError::WrongAccount
        );
        Ok(())
    }

    /// Swaps through the pm-AMM with the book as the signer and the bond as
    /// the creator's fee account.
    pub fn swap(
        &self,
        pinned_key: &Pubkey,
        book_bump: u8,
        direction: SwapDirection,
        amount_in: u64,
        min_out: u64,
    ) -> Result<()> {
        let seeds: &[&[u8]] = &[BOOK_SEED, pinned_key.as_ref(), &[book_bump]];
        pm_amm::cpi::swap(
            CpiContext::new_with_signer(
                self.pm_amm_program.key(),
                pm_amm::cpi::accounts::Swap {
                    signer: self.book.to_account_info(),
                    market: self.pm_market.to_account_info(),
                    collateral_mint: self.collateral_mint.to_account_info(),
                    yes_mint: self.yes_mint.to_account_info(),
                    no_mint: self.no_mint.to_account_info(),
                    vault: self.vault.to_account_info(),
                    user_collateral: self.book_collateral.to_account_info(),
                    user_yes: self.book_yes.to_account_info(),
                    user_no: self.book_no.to_account_info(),
                    dao_usdc: self.dao_collateral.to_account_info(),
                    creator_usdc: Some(self.bond.to_account_info()),
                    token_program: self.token_program.to_account_info(),
                },
                &[seeds],
            ),
            direction,
            amount_in,
            min_out,
        )
    }

    pub fn bond_balance(&self) -> Result<u64> {
        token_amount(&self.bond)
    }
}

fn side_is_yes(side: u8) -> Result<bool> {
    match side {
        SIDE_YES => Ok(true),
        SIDE_NO => Ok(false),
        _ => err!(PinnedError::InvalidSide),
    }
}

#[derive(Accounts)]
pub struct Buy<'info> {
    #[account(mut)]
    pub trader: Signer<'info>,
    #[account(mut)]
    pub pinned_market: Box<Account<'info, PinnedMarket>>,
    /// The position for the rules version in force now (the new version
    /// during a change window).
    #[account(
        init_if_needed,
        payer = trader,
        space = 8 + Position::INIT_SPACE,
        seeds = [
            POSITION_SEED,
            pinned_market.key().as_ref(),
            trader.key().as_ref(),
            &pinned_market.current_version.to_le_bytes(),
        ],
        bump,
    )]
    pub position: Box<Account<'info, Position>>,
    #[account(
        mut,
        token::mint = pinned_market.collateral_mint,
        token::authority = trader,
    )]
    pub trader_collateral: Box<Account<'info, TokenAccount>>,
    pub route: Route<'info>,
    pub system_program: Program<'info, System>,
}

pub fn buy_handler(ctx: Context<Buy>, side: u8, usdc_in: u64, min_out: u64) -> Result<()> {
    let now = Clock::get()?.unix_timestamp;
    let yes = side_is_yes(side)?;
    let pm = &ctx.accounts.pinned_market;
    require!(pm.status == MarketStatus::Open, PinnedError::NotOpen);
    require!(now < pm.end_ts, PinnedError::MarketEnded);
    require!(usdc_in > 0, PinnedError::ZeroAmount);
    ctx.accounts.route.check(pm, ctx.program_id)?;
    let pinned_key = pm.key();
    let book_bump = pm.book_bump;
    let version = pm.current_version;

    token::transfer(
        CpiContext::new(
            ctx.accounts.route.token_program.key(),
            Transfer {
                from: ctx.accounts.trader_collateral.to_account_info(),
                to: ctx.accounts.route.book_collateral.to_account_info(),
                authority: ctx.accounts.trader.to_account_info(),
            },
        ),
        usdc_in,
    )?;

    let book_side = if yes {
        ctx.accounts.route.book_yes.to_account_info()
    } else {
        ctx.accounts.route.book_no.to_account_info()
    };
    let before = token_amount(&book_side)?;
    let direction = if yes { SwapDirection::UsdcToYes } else { SwapDirection::UsdcToNo };
    ctx.accounts.route.swap(&pinned_key, book_bump, direction, usdc_in, min_out)?;
    let after = token_amount(&book_side)?;
    let shares = after.checked_sub(before).ok_or(PinnedError::MathOverflow)?;

    let position = &mut ctx.accounts.position;
    if position.owner == Pubkey::default() {
        position.pinned_market = pinned_key;
        position.owner = ctx.accounts.trader.key();
        position.version = version;
        position.bump = ctx.bumps.position;
    }
    if yes {
        position.yes = position.yes.checked_add(shares).ok_or(PinnedError::MathOverflow)?;
        position.cost_yes = position.cost_yes.saturating_add(usdc_in);
    } else {
        position.no = position.no.checked_add(shares).ok_or(PinnedError::MathOverflow)?;
        position.cost_no = position.cost_no.saturating_add(usdc_in);
    }

    let bond_balance = ctx.accounts.route.bond_balance()?;
    let market = load_market(&ctx.accounts.route.pm_market.to_account_info())?;
    let price = pool_price(&market)?;
    let pm = &mut ctx.accounts.pinned_market;
    if yes {
        pm.pinned_yes = pm.pinned_yes.checked_add(shares).ok_or(PinnedError::MathOverflow)?;
    } else {
        pm.pinned_no = pm.pinned_no.checked_add(shares).ok_or(PinnedError::MathOverflow)?;
    }
    // F2: every share pays at most 1 mUSDC, so the bond must cover the larger side.
    require!(pm.covered_by(bond_balance), PinnedError::CoverageExceeded);
    pm.observe(now, price);

    emit!(Bought {
        pinned_market: pinned_key,
        owner: ctx.accounts.trader.key(),
        version,
        side,
        usdc_in,
        shares,
        price_after: price,
        ts: now,
    });
    Ok(())
}

#[derive(Accounts)]
pub struct Sell<'info> {
    #[account(mut)]
    pub trader: Signer<'info>,
    #[account(mut)]
    pub pinned_market: Box<Account<'info, PinnedMarket>>,
    #[account(
        mut,
        has_one = pinned_market @ PinnedError::WrongAccount,
        constraint = position.owner == trader.key() @ PinnedError::WrongAccount,
    )]
    pub position: Box<Account<'info, Position>>,
    #[account(
        mut,
        token::mint = pinned_market.collateral_mint,
    )]
    pub trader_collateral: Box<Account<'info, TokenAccount>>,
    pub route: Route<'info>,
}

pub fn sell_handler(ctx: Context<Sell>, side: u8, shares: u64, min_out: u64) -> Result<()> {
    let now = Clock::get()?.unix_timestamp;
    let yes = side_is_yes(side)?;
    let pm = &ctx.accounts.pinned_market;
    require!(pm.status == MarketStatus::Open, PinnedError::NotOpen);
    require!(now < pm.end_ts, PinnedError::MarketEnded);
    require!(shares > 0, PinnedError::ZeroAmount);
    ctx.accounts.route.check(pm, ctx.program_id)?;
    let held = if yes { ctx.accounts.position.yes } else { ctx.accounts.position.no };
    require!(shares <= held, PinnedError::InsufficientShares);
    let pinned_key = pm.key();
    let book_bump = pm.book_bump;

    let book_collateral = ctx.accounts.route.book_collateral.to_account_info();
    let before = token_amount(&book_collateral)?;
    let direction = if yes { SwapDirection::YesToUsdc } else { SwapDirection::NoToUsdc };
    ctx.accounts.route.swap(&pinned_key, book_bump, direction, shares, min_out)?;
    let usdc_out = token_amount(&book_collateral)?
        .checked_sub(before)
        .ok_or(PinnedError::MathOverflow)?;

    let seeds: &[&[u8]] = &[BOOK_SEED, pinned_key.as_ref(), &[book_bump]];
    token::transfer(
        CpiContext::new_with_signer(
            ctx.accounts.route.token_program.key(),
            Transfer {
                from: ctx.accounts.route.book_collateral.to_account_info(),
                to: ctx.accounts.trader_collateral.to_account_info(),
                authority: ctx.accounts.route.book.to_account_info(),
            },
            &[seeds],
        ),
        usdc_out,
    )?;

    let position = &mut ctx.accounts.position;
    if yes {
        position.yes -= shares;
    } else {
        position.no -= shares;
    }
    let version = position.version;
    let market = load_market(&ctx.accounts.route.pm_market.to_account_info())?;
    let price = pool_price(&market)?;
    let pm = &mut ctx.accounts.pinned_market;
    if yes {
        pm.pinned_yes -= shares;
    } else {
        pm.pinned_no -= shares;
    }
    pm.observe(now, price);

    emit!(Sold {
        pinned_market: pinned_key,
        owner: ctx.accounts.trader.key(),
        version,
        side,
        shares,
        usdc_out,
        price_after: price,
        ts: now,
    });
    Ok(())
}

#[derive(Accounts)]
pub struct SamplePrice<'info> {
    #[account(mut, has_one = pm_market @ PinnedError::WrongAccount)]
    pub pinned_market: Box<Account<'info, PinnedMarket>>,
    /// CHECK: owner and discriminator checked when read.
    pub pm_market: UncheckedAccount<'info>,
}

pub fn sample_price_handler(ctx: Context<SamplePrice>) -> Result<()> {
    let now = Clock::get()?.unix_timestamp;
    let pm = &mut ctx.accounts.pinned_market;
    require!(pm.status == MarketStatus::Open, PinnedError::NotOpen);
    require!(now < pm.end_ts, PinnedError::MarketEnded);
    let market = load_market(&ctx.accounts.pm_market.to_account_info())?;
    let price = pool_price(&market)?;
    pm.observe(now, price);
    emit!(PriceSampled {
        pinned_market: pm.key(),
        price,
        ts: now,
    });
    Ok(())
}
