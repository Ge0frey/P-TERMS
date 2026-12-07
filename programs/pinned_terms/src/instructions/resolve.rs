use anchor_lang::prelude::*;
use anchor_lang::system_program;
use anchor_spl::token::{self, Token, TokenAccount, Transfer};
use pm_amm::program::PmAmm;
use pm_amm::state::Side;

use crate::errors::PinnedError;
use crate::events::{BondWithdrawn, Claimed, Resolved};
use crate::price::token_amount;
use crate::rules::clause_hash;
use crate::state::*;

fn held_amount(info: &AccountInfo) -> Result<u64> {
    if info.data_is_empty() {
        return Ok(0);
    }
    token_amount(info)
}

#[derive(Accounts)]
pub struct Resolve<'info> {
    pub creator: Signer<'info>,
    #[account(
        mut,
        has_one = creator @ PinnedError::NotCreator,
        has_one = pm_market @ PinnedError::WrongAccount,
        has_one = collateral_mint @ PinnedError::WrongAccount,
        has_one = yes_mint @ PinnedError::WrongAccount,
        has_one = no_mint @ PinnedError::WrongAccount,
    )]
    pub pinned_market: Box<Account<'info, PinnedMarket>>,
    /// The rules in force: the resolution must cite one of its clauses.
    #[account(
        seeds = [RULES_SEED, pinned_market.key().as_ref(), &pinned_market.current_version.to_le_bytes()],
        bump = rules.bump,
    )]
    pub rules: Box<Account<'info, RulesVersion>>,
    /// CHECK: the authority PDA, the only key the pm-AMM accepts to resolve.
    #[account(
        seeds = [AUTHORITY_SEED, pinned_market.key().as_ref()],
        bump = pinned_market.authority_bump,
    )]
    pub authority: UncheckedAccount<'info>,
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
    /// CHECK: the book PDA; it redeems all its shares here.
    #[account(
        mut,
        seeds = [BOOK_SEED, pinned_market.key().as_ref()],
        bump = pinned_market.book_bump,
    )]
    pub book: UncheckedAccount<'info>,
    /// CHECK: the book's YES account; the pm-AMM checks mint and owner, and
    /// closes it once empty.
    #[account(mut)]
    pub book_yes: UncheckedAccount<'info>,
    /// CHECK: the book's NO account, as above.
    #[account(mut)]
    pub book_no: UncheckedAccount<'info>,
    #[account(
        mut,
        associated_token::mint = collateral_mint,
        associated_token::authority = book,
    )]
    pub book_collateral: Box<Account<'info, TokenAccount>>,
    pub pm_amm_program: Program<'info, PmAmm>,
    pub token_program: Program<'info, Token>,
}

pub fn resolve_handler(ctx: Context<Resolve>, outcome: u8, clause_index: u8) -> Result<()> {
    let now = Clock::get()?.unix_timestamp;
    let pm = &ctx.accounts.pinned_market;
    require!(pm.status == MarketStatus::Open, PinnedError::NotOpen);
    require!(now >= pm.end_ts, PinnedError::MarketNotEnded);
    // F7: no resolution while holders can still exit under the old reading.
    require!(!pm.window_open(now), PinnedError::WindowOpen);
    let side = match outcome {
        OUTCOME_YES => Side::Yes,
        OUTCOME_NO => Side::No,
        _ => return err!(PinnedError::InvalidOutcome),
    };
    let clause = ctx
        .accounts
        .rules
        .clauses
        .get(clause_index as usize)
        .ok_or(PinnedError::ClauseNotFound)?;
    let cited_hash = clause_hash(clause);
    let pm_key = pm.key();

    let authority_seeds: &[&[u8]] = &[AUTHORITY_SEED, pm_key.as_ref(), &[pm.authority_bump]];
    pm_amm::cpi::resolve_market(
        CpiContext::new_with_signer(
            ctx.accounts.pm_amm_program.key(),
            pm_amm::cpi::accounts::ResolveMarket {
                signer: ctx.accounts.authority.to_account_info(),
                market: ctx.accounts.pm_market.to_account_info(),
            },
            &[authority_seeds],
        ),
        side,
    )?;

    // Redeem every share the book holds (positions' and the bond's) for
    // collateral now, so each claim is a plain transfer from the book.
    let held = held_amount(&ctx.accounts.book_yes)? + held_amount(&ctx.accounts.book_no)?;
    let before = ctx.accounts.book_collateral.amount;
    if held > 0 {
        let book_seeds: &[&[u8]] = &[BOOK_SEED, pm_key.as_ref(), &[pm.book_bump]];
        pm_amm::cpi::claim_winnings(
            CpiContext::new_with_signer(
                ctx.accounts.pm_amm_program.key(),
                pm_amm::cpi::accounts::ClaimWinnings {
                    signer: ctx.accounts.book.to_account_info(),
                    market: ctx.accounts.pm_market.to_account_info(),
                    collateral_mint: ctx.accounts.collateral_mint.to_account_info(),
                    yes_mint: ctx.accounts.yes_mint.to_account_info(),
                    no_mint: ctx.accounts.no_mint.to_account_info(),
                    vault: ctx.accounts.vault.to_account_info(),
                    user_yes: ctx.accounts.book_yes.to_account_info(),
                    user_no: ctx.accounts.book_no.to_account_info(),
                    user_collateral: ctx.accounts.book_collateral.to_account_info(),
                    token_program: ctx.accounts.token_program.to_account_info(),
                },
                &[book_seeds],
            ),
            0,
        )?;
    }
    ctx.accounts.book_collateral.reload()?;
    let redeemed = ctx.accounts.book_collateral.amount - before;

    let version = ctx.accounts.rules.version;
    let pm = &mut ctx.accounts.pinned_market;
    pm.status = MarketStatus::Resolved;
    pm.outcome = outcome;
    pm.resolved_version = version;
    pm.resolved_clause = clause_index;
    pm.resolved_clause_hash = cited_hash;
    pm.resolved_ts = now;
    pm.book_redeemed = redeemed;

    emit!(Resolved {
        pinned_market: pm_key,
        outcome,
        version,
        clause: clause_index,
        clause_hash: cited_hash,
        book_redeemed: redeemed,
        ts: now,
    });
    Ok(())
}

#[derive(Accounts)]
pub struct Claim<'info> {
    #[account(mut)]
    pub holder: Signer<'info>,
    pub pinned_market: Box<Account<'info, PinnedMarket>>,
    #[account(
        mut,
        close = holder,
        has_one = pinned_market @ PinnedError::WrongAccount,
        constraint = position.owner == holder.key() @ PinnedError::WrongAccount,
    )]
    pub position: Box<Account<'info, Position>>,
    /// CHECK: the book PDA, which pays claims from the redeemed collateral.
    #[account(
        seeds = [BOOK_SEED, pinned_market.key().as_ref()],
        bump = pinned_market.book_bump,
    )]
    pub book: UncheckedAccount<'info>,
    #[account(
        mut,
        associated_token::mint = pinned_market.collateral_mint,
        associated_token::authority = book,
    )]
    pub book_collateral: Box<Account<'info, TokenAccount>>,
    #[account(mut, token::mint = pinned_market.collateral_mint)]
    pub holder_collateral: Box<Account<'info, TokenAccount>>,
    pub token_program: Program<'info, Token>,
}

pub fn claim_handler(ctx: Context<Claim>) -> Result<()> {
    let now = Clock::get()?.unix_timestamp;
    let pm = &ctx.accounts.pinned_market;
    require!(
        matches!(pm.status, MarketStatus::Resolved | MarketStatus::Settled),
        PinnedError::NotResolved
    );
    let position = &ctx.accounts.position;
    // F8: 1 mUSDC per winning share; the losing side pays nothing.
    let paid = if pm.outcome == OUTCOME_YES { position.yes } else { position.no };
    let pm_key = pm.key();
    if paid > 0 {
        let seeds: &[&[u8]] = &[BOOK_SEED, pm_key.as_ref(), &[pm.book_bump]];
        token::transfer(
            CpiContext::new_with_signer(
                ctx.accounts.token_program.key(),
                Transfer {
                    from: ctx.accounts.book_collateral.to_account_info(),
                    to: ctx.accounts.holder_collateral.to_account_info(),
                    authority: ctx.accounts.book.to_account_info(),
                },
                &[seeds],
            ),
            paid,
        )?;
    }
    emit!(Claimed {
        pinned_market: pm_key,
        owner: ctx.accounts.holder.key(),
        version: position.version,
        paid,
        ts: now,
    });
    Ok(())
}

#[derive(Accounts)]
pub struct WithdrawBond<'info> {
    #[account(mut)]
    pub creator: Signer<'info>,
    #[account(mut, has_one = creator @ PinnedError::NotCreator)]
    pub pinned_market: Box<Account<'info, PinnedMarket>>,
    /// CHECK: the authority PDA; it owns the bond and its leftover SOL returns
    /// to the creator.
    #[account(
        mut,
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
    /// CHECK: the book PDA, which pays the bond's winning shares.
    #[account(
        seeds = [BOOK_SEED, pinned_market.key().as_ref()],
        bump = pinned_market.book_bump,
    )]
    pub book: UncheckedAccount<'info>,
    #[account(
        mut,
        associated_token::mint = pinned_market.collateral_mint,
        associated_token::authority = book,
    )]
    pub book_collateral: Box<Account<'info, TokenAccount>>,
    #[account(mut, token::mint = pinned_market.collateral_mint, token::authority = creator)]
    pub creator_collateral: Box<Account<'info, TokenAccount>>,
    pub token_program: Program<'info, Token>,
    pub system_program: Program<'info, System>,
}

pub fn withdraw_bond_handler(ctx: Context<WithdrawBond>) -> Result<()> {
    let now = Clock::get()?.unix_timestamp;
    let pm = &ctx.accounts.pinned_market;
    require!(pm.status == MarketStatus::Resolved, PinnedError::NotResolved);
    let pm_key = pm.key();
    let winning = if pm.outcome == OUTCOME_YES { pm.bond_held_yes } else { pm.bond_held_no };
    let bond_balance = ctx.accounts.bond.amount;

    if winning > 0 {
        let book_seeds: &[&[u8]] = &[BOOK_SEED, pm_key.as_ref(), &[pm.book_bump]];
        token::transfer(
            CpiContext::new_with_signer(
                ctx.accounts.token_program.key(),
                Transfer {
                    from: ctx.accounts.book_collateral.to_account_info(),
                    to: ctx.accounts.creator_collateral.to_account_info(),
                    authority: ctx.accounts.book.to_account_info(),
                },
                &[book_seeds],
            ),
            winning,
        )?;
    }
    let authority_seeds: &[&[u8]] = &[AUTHORITY_SEED, pm_key.as_ref(), &[pm.authority_bump]];
    if bond_balance > 0 {
        token::transfer(
            CpiContext::new_with_signer(
                ctx.accounts.token_program.key(),
                Transfer {
                    from: ctx.accounts.bond.to_account_info(),
                    to: ctx.accounts.creator_collateral.to_account_info(),
                    authority: ctx.accounts.authority.to_account_info(),
                },
                &[authority_seeds],
            ),
            bond_balance,
        )?;
    }
    // Return the authority's unspent SOL; the market no longer needs it.
    let lamports = ctx.accounts.authority.lamports();
    if lamports > 0 {
        system_program::transfer(
            CpiContext::new_with_signer(
                ctx.accounts.system_program.key(),
                system_program::Transfer {
                    from: ctx.accounts.authority.to_account_info(),
                    to: ctx.accounts.creator.to_account_info(),
                },
                &[authority_seeds],
            ),
            lamports,
        )?;
    }

    let pm = &mut ctx.accounts.pinned_market;
    pm.status = MarketStatus::Settled;
    emit!(BondWithdrawn {
        pinned_market: pm_key,
        bond_balance,
        winning_shares: winning,
        ts: now,
    });
    Ok(())
}
