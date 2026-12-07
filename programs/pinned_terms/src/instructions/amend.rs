use anchor_lang::prelude::*;
use anchor_spl::associated_token::get_associated_token_address;
use anchor_spl::token::{self, TokenAccount, Token, Transfer};

use crate::errors::PinnedError;
use crate::events::{AmendmentAnnounced, BondToppedUp, Exited};
use crate::price::{exit_payment, load_market, pool_price};
use crate::rules::{amend, check_reason, clauses_hash};
use crate::state::*;

#[derive(Accounts)]
#[instruction(clause_index: u8, text: String, reason: String)]
pub struct AnnounceAmendment<'info> {
    #[account(mut)]
    pub creator: Signer<'info>,
    #[account(
        mut,
        has_one = creator @ PinnedError::NotCreator,
        has_one = pm_market @ PinnedError::WrongAccount,
    )]
    pub pinned_market: Box<Account<'info, PinnedMarket>>,
    #[account(
        seeds = [RULES_SEED, pinned_market.key().as_ref(), &pinned_market.current_version.to_le_bytes()],
        bump = prev_rules.bump,
    )]
    pub prev_rules: Box<Account<'info, RulesVersion>>,
    #[account(
        init,
        payer = creator,
        space = RulesVersion::space_after(&prev_rules.clauses, clause_index, &text, &reason),
        seeds = [
            RULES_SEED,
            pinned_market.key().as_ref(),
            &(pinned_market.current_version + 1).to_le_bytes(),
        ],
        bump,
    )]
    pub new_rules: Box<Account<'info, RulesVersion>>,
    /// CHECK: owner and discriminator checked when read.
    pub pm_market: UncheckedAccount<'info>,
    /// CHECK: the bond, checked against the authority PDA's associated account.
    pub bond: UncheckedAccount<'info>,
    pub system_program: Program<'info, System>,
}

pub fn announce_amendment_handler(
    ctx: Context<AnnounceAmendment>,
    clause_index: u8,
    text: String,
    reason: String,
) -> Result<()> {
    let now = Clock::get()?.unix_timestamp;
    let pm_key = ctx.accounts.pinned_market.key();
    let pm = &ctx.accounts.pinned_market;
    require!(pm.status == MarketStatus::Open, PinnedError::NotOpen);
    require!(now < pm.end_ts, PinnedError::MarketEnded);
    require!(!pm.window_open(now), PinnedError::WindowOpen);
    check_reason(&reason)?;
    let bond_balance = read_bond(&ctx.accounts.bond, &pm_key, pm, ctx.program_id)?;
    // F4: an amendment opens exits, so the bond must cover every pinned share first.
    require!(pm.covered_by(bond_balance), PinnedError::BondShort);
    let clauses = amend(&ctx.accounts.prev_rules.clauses, clause_index, &text)?;

    let market = load_market(&ctx.accounts.pm_market.to_account_info())?;
    let price = pool_price(&market)?;
    let pm = &mut ctx.accounts.pinned_market;
    pm.observe(now, price);
    // F3: the pin is the time-weighted average before the announcement, so a
    // last-minute trade barely moves it.
    let pin = pm.pin(now);
    let version = pm.current_version + 1;
    let window_end = now + pm.exit_window_secs;
    pm.current_version = version;
    pm.window_version = version;
    pm.window_start = now;
    pm.window_end = window_end;
    pm.pin_yes = pin;

    let hash = clauses_hash(&clauses);
    let rules = &mut ctx.accounts.new_rules;
    rules.pinned_market = pm_key;
    rules.version = version;
    rules.changed_clause = clause_index;
    rules.clauses = clauses;
    rules.reason = reason;
    rules.hash = hash;
    rules.announced_ts = now;
    rules.window_end = window_end;
    rules.pin_yes = pin;
    rules.bump = ctx.bumps.new_rules;

    emit!(AmendmentAnnounced {
        pinned_market: pm_key,
        version,
        changed_clause: clause_index,
        pin_yes: pin,
        market_price: price,
        window_end,
        hash,
        ts: now,
    });
    Ok(())
}

pub fn read_bond(bond: &AccountInfo, pm_key: &Pubkey, pm: &PinnedMarket, program_id: &Pubkey) -> Result<u64> {
    let authority = Pubkey::create_program_address(
        &[AUTHORITY_SEED, pm_key.as_ref(), &[pm.authority_bump]],
        program_id,
    )
    .map_err(|_| error!(PinnedError::WrongAccount))?;
    require_keys_eq!(
        bond.key(),
        get_associated_token_address(&authority, &pm.collateral_mint),
        PinnedError::WrongAccount
    );
    let data = bond.try_borrow_data()?;
    Ok(TokenAccount::try_deserialize(&mut &data[..])?.amount)
}

#[derive(Accounts)]
pub struct Exit<'info> {
    #[account(mut)]
    pub holder: Signer<'info>,
    #[account(mut)]
    pub pinned_market: Box<Account<'info, PinnedMarket>>,
    #[account(
        mut,
        has_one = pinned_market @ PinnedError::WrongAccount,
        constraint = position.owner == holder.key() @ PinnedError::WrongAccount,
    )]
    pub position: Box<Account<'info, Position>>,
    /// CHECK: the authority PDA, which owns the bond and signs its payments.
    #[account(
        seeds = [AUTHORITY_SEED, pinned_market.key().as_ref()],
        bump = pinned_market.authority_bump,
    )]
    pub authority: UncheckedAccount<'info>,
    #[account(
        mut,
        associated_token::mint = pinned_market.collateral_mint,
        associated_token::authority = authority,
    )]
    pub bond: Box<Account<'info, TokenAccount>>,
    #[account(mut, token::mint = pinned_market.collateral_mint)]
    pub holder_collateral: Box<Account<'info, TokenAccount>>,
    pub token_program: Program<'info, Token>,
}

pub fn exit_handler(ctx: Context<Exit>, side: u8, shares: u64) -> Result<()> {
    let now = Clock::get()?.unix_timestamp;
    let yes = match side {
        SIDE_YES => true,
        SIDE_NO => false,
        _ => return err!(PinnedError::InvalidSide),
    };
    let pm = &ctx.accounts.pinned_market;
    require!(pm.status == MarketStatus::Open, PinnedError::NotOpen);
    require!(pm.window_open(now), PinnedError::WindowClosed);
    require!(shares > 0, PinnedError::ZeroAmount);
    let position = &ctx.accounts.position;
    require!(position.version < pm.window_version, PinnedError::NotOlderVersion);
    let held = if yes { position.yes } else { position.no };
    require!(shares <= held, PinnedError::InsufficientShares);

    // F5: YES exits at the pin, NO at 1 − pin, paid from the bond.
    let paid = exit_payment(shares, yes, pm.pin_yes);
    let pm_key = pm.key();
    let seeds: &[&[u8]] = &[AUTHORITY_SEED, pm_key.as_ref(), &[pm.authority_bump]];
    if paid > 0 {
        token::transfer(
            CpiContext::new_with_signer(
                ctx.accounts.token_program.key(),
                Transfer {
                    from: ctx.accounts.bond.to_account_info(),
                    to: ctx.accounts.holder_collateral.to_account_info(),
                    authority: ctx.accounts.authority.to_account_info(),
                },
                &[seeds],
            ),
            paid,
        )?;
    }

    let position = &mut ctx.accounts.position;
    let version = position.version;
    if yes {
        position.yes -= shares;
    } else {
        position.no -= shares;
    }
    position.exit_paid = position.exit_paid.saturating_add(paid);
    let pm = &mut ctx.accounts.pinned_market;
    if yes {
        pm.pinned_yes -= shares;
        pm.bond_held_yes += shares;
    } else {
        pm.pinned_no -= shares;
        pm.bond_held_no += shares;
    }
    pm.exits_paid = pm.exits_paid.saturating_add(paid);

    emit!(Exited {
        pinned_market: pm_key,
        owner: ctx.accounts.holder.key(),
        version,
        window_version: pm.window_version,
        side,
        shares,
        pin_yes: pm.pin_yes,
        paid,
        ts: now,
    });
    Ok(())
}

#[derive(Accounts)]
pub struct TopUpBond<'info> {
    pub creator: Signer<'info>,
    #[account(mut, has_one = creator @ PinnedError::NotCreator)]
    pub pinned_market: Box<Account<'info, PinnedMarket>>,
    /// CHECK: the authority PDA that owns the bond.
    #[account(
        seeds = [AUTHORITY_SEED, pinned_market.key().as_ref()],
        bump = pinned_market.authority_bump,
    )]
    pub authority: UncheckedAccount<'info>,
    #[account(
        mut,
        associated_token::mint = pinned_market.collateral_mint,
        associated_token::authority = authority,
    )]
    pub bond: Box<Account<'info, TokenAccount>>,
    #[account(mut, token::mint = pinned_market.collateral_mint, token::authority = creator)]
    pub creator_collateral: Box<Account<'info, TokenAccount>>,
    pub token_program: Program<'info, Token>,
}

pub fn top_up_bond_handler(ctx: Context<TopUpBond>, amount: u64) -> Result<()> {
    let now = Clock::get()?.unix_timestamp;
    require!(amount > 0, PinnedError::ZeroAmount);
    require!(
        matches!(ctx.accounts.pinned_market.status, MarketStatus::Created | MarketStatus::Open),
        PinnedError::NotOpen
    );
    token::transfer(
        CpiContext::new(
            ctx.accounts.token_program.key(),
            Transfer {
                from: ctx.accounts.creator_collateral.to_account_info(),
                to: ctx.accounts.bond.to_account_info(),
                authority: ctx.accounts.creator.to_account_info(),
            },
        ),
        amount,
    )?;
    let pm = &mut ctx.accounts.pinned_market;
    pm.bond_posted = pm.bond_posted.saturating_add(amount);
    emit!(BondToppedUp {
        pinned_market: pm.key(),
        amount,
        ts: now,
    });
    Ok(())
}
