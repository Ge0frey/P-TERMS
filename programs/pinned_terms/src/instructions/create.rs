use anchor_lang::prelude::*;
use anchor_lang::system_program;
use anchor_spl::associated_token::get_associated_token_address;
use anchor_spl::token::{self, Mint, Token, TokenAccount, Transfer};
use pm_amm::program::PmAmm;

use crate::errors::PinnedError;
use crate::events::{MarketCreated, MarketOpened, RulesPublished};
use crate::price::{load_market, pool_price};
use crate::rules::{check_clauses, clauses_hash};
use crate::state::*;

/// Metaplex Token Metadata's protocol fee for creating a metadata account.
pub const METAPLEX_CREATE_FEE: u64 = 10_000_000;
/// Size of a Metaplex metadata account as the pm-AMM creates it.
pub const METADATA_LEN: usize = 607;

/// Lamports the authority PDA needs to pay, as the pm-AMM market's authority,
/// for the market, its two mints, its vault and two Metaplex metadata
/// accounts, and still stay rent-exempt afterwards. What's left returns to the
/// creator when the bond is withdrawn.
pub fn authority_funding(rent: &Rent) -> u64 {
    rent.minimum_balance(pm_amm::state::Market::LEN)
        + 2 * rent.minimum_balance(82)
        + rent.minimum_balance(165)
        + 2 * (rent.minimum_balance(METADATA_LEN) + METAPLEX_CREATE_FEE)
        + rent.minimum_balance(0)
}

#[derive(AnchorSerialize, AnchorDeserialize, Clone)]
pub struct CreateMarketArgs {
    pub market_id: u64,
    pub end_ts: i64,
    pub name: String,
    pub seed_price_bps: u16,
    pub bond: u64,
    pub exit_window_secs: i64,
    pub twap_window_secs: i64,
    pub kind: u8,
    pub judge: Pubkey,
}

#[derive(Accounts)]
#[instruction(args: CreateMarketArgs)]
pub struct CreateMarket<'info> {
    #[account(mut)]
    pub creator: Signer<'info>,

    #[account(
        init,
        payer = creator,
        space = 8 + PinnedMarket::INIT_SPACE,
        seeds = [PINNED_SEED, &args.market_id.to_le_bytes()],
        bump,
    )]
    pub pinned_market: Box<Account<'info, PinnedMarket>>,

    /// CHECK: system-owned PDA of this program; it becomes the pm-AMM market's
    /// authority, so only this program can resolve the market.
    #[account(mut, seeds = [AUTHORITY_SEED, pinned_market.key().as_ref()], bump)]
    pub authority: UncheckedAccount<'info>,

    /// CHECK: created by the pm-AMM, which checks its seeds.
    #[account(mut)]
    pub pm_market: UncheckedAccount<'info>,
    pub collateral_mint: Box<Account<'info, Mint>>,
    /// CHECK: created by the pm-AMM.
    #[account(mut)]
    pub yes_mint: UncheckedAccount<'info>,
    /// CHECK: created by the pm-AMM.
    #[account(mut)]
    pub no_mint: UncheckedAccount<'info>,
    /// CHECK: created by the pm-AMM.
    #[account(mut)]
    pub vault: UncheckedAccount<'info>,
    /// CHECK: created by Metaplex through the pm-AMM.
    #[account(mut)]
    pub yes_metadata: UncheckedAccount<'info>,
    /// CHECK: created by Metaplex through the pm-AMM.
    #[account(mut)]
    pub no_metadata: UncheckedAccount<'info>,
    /// CHECK: checked by the pm-AMM against the Metaplex program ID.
    pub token_metadata_program: UncheckedAccount<'info>,

    /// CHECK: the bond, the authority's associated collateral account,
    /// created idempotently earlier in the same transaction. The pm-AMM pays
    /// the creator's half of every swap fee here, so trading tops it up.
    #[account(
        mut,
        address = get_associated_token_address(&authority.key(), &collateral_mint.key()) @ PinnedError::WrongAccount,
        owner = anchor_spl::token::ID @ PinnedError::WrongAccount,
    )]
    pub bond: UncheckedAccount<'info>,
    #[account(
        mut,
        token::mint = collateral_mint,
        token::authority = creator,
    )]
    pub creator_collateral: Box<Account<'info, TokenAccount>>,

    pub pm_amm_program: Program<'info, PmAmm>,
    pub token_program: Program<'info, Token>,
    pub system_program: Program<'info, System>,
    pub rent: Sysvar<'info, Rent>,
}

pub fn create_market_handler(ctx: Context<CreateMarket>, args: CreateMarketArgs) -> Result<()> {
    let now = Clock::get()?.unix_timestamp;
    require!(
        !args.name.is_empty() && args.name.len() <= MAX_NAME_LEN,
        PinnedError::InvalidName
    );
    require!(
        (MIN_SEED_PRICE_BPS..=MAX_SEED_PRICE_BPS).contains(&args.seed_price_bps),
        PinnedError::SeedPriceOutOfRange
    );
    require!(args.bond > 0, PinnedError::InvalidBond);
    for w in [args.exit_window_secs, args.twap_window_secs] {
        require!(
            (MIN_WINDOW_SECS..=MAX_WINDOW_SECS).contains(&w),
            PinnedError::InvalidWindow
        );
    }
    require!(
        args.kind <= KIND_SHOWCASE,
        PinnedError::InvalidKind
    );

    let pinned_key = ctx.accounts.pinned_market.key();
    let authority_bump = ctx.bumps.authority;

    // Fund the authority PDA, which pays the pm-AMM's account rent as signer.
    let needed = authority_funding(&ctx.accounts.rent)
        .saturating_sub(ctx.accounts.authority.lamports());
    if needed > 0 {
        system_program::transfer(
            CpiContext::new(
                ctx.accounts.system_program.key(),
                system_program::Transfer {
                    from: ctx.accounts.creator.to_account_info(),
                    to: ctx.accounts.authority.to_account_info(),
                },
            ),
            needed,
        )?;
    }

    let authority_seeds: &[&[u8]] = &[AUTHORITY_SEED, pinned_key.as_ref(), &[authority_bump]];
    pm_amm::cpi::initialize_market(
        CpiContext::new_with_signer(
            ctx.accounts.pm_amm_program.key(),
            pm_amm::cpi::accounts::InitializeMarket {
                authority: ctx.accounts.authority.to_account_info(),
                market: ctx.accounts.pm_market.to_account_info(),
                collateral_mint: ctx.accounts.collateral_mint.to_account_info(),
                yes_mint: ctx.accounts.yes_mint.to_account_info(),
                no_mint: ctx.accounts.no_mint.to_account_info(),
                vault: ctx.accounts.vault.to_account_info(),
                yes_metadata: ctx.accounts.yes_metadata.to_account_info(),
                no_metadata: ctx.accounts.no_metadata.to_account_info(),
                token_metadata_program: ctx.accounts.token_metadata_program.to_account_info(),
                system_program: ctx.accounts.system_program.to_account_info(),
                token_program: ctx.accounts.token_program.to_account_info(),
                rent: ctx.accounts.rent.to_account_info(),
            },
            &[authority_seeds],
        ),
        args.market_id,
        args.end_ts,
        args.name.clone(),
        args.seed_price_bps,
    )?;

    token::transfer(
        CpiContext::new(
            ctx.accounts.token_program.key(),
            Transfer {
                from: ctx.accounts.creator_collateral.to_account_info(),
                to: ctx.accounts.bond.to_account_info(),
                authority: ctx.accounts.creator.to_account_info(),
            },
        ),
        args.bond,
    )?;

    let market = load_market(&ctx.accounts.pm_market.to_account_info())?;
    require_keys_eq!(market.authority, ctx.accounts.authority.key(), PinnedError::WrongAccount);

    let pm = &mut ctx.accounts.pinned_market;
    pm.market_id = args.market_id;
    pm.creator = ctx.accounts.creator.key();
    pm.pm_market = ctx.accounts.pm_market.key();
    pm.collateral_mint = ctx.accounts.collateral_mint.key();
    pm.yes_mint = market.yes_mint;
    pm.no_mint = market.no_mint;
    pm.kind = args.kind;
    pm.judge = args.judge;
    pm.status = MarketStatus::Created;
    pm.created_ts = now;
    pm.end_ts = args.end_ts;
    pm.exit_window_secs = args.exit_window_secs;
    pm.twap_window_secs = args.twap_window_secs;
    pm.bond_posted = args.bond;
    pm.current_version = 0;
    pm.bump = ctx.bumps.pinned_market;
    pm.authority_bump = authority_bump;
    pm.book_bump = Pubkey::find_program_address(&[BOOK_SEED, pinned_key.as_ref()], ctx.program_id).1;

    emit!(MarketCreated {
        pinned_market: pinned_key,
        pm_market: pm.pm_market,
        creator: pm.creator,
        kind: pm.kind,
        judge: pm.judge,
        bond: args.bond,
        end_ts: args.end_ts,
        ts: now,
    });
    Ok(())
}

#[derive(Accounts)]
#[instruction(clauses: Vec<String>)]
pub struct PublishRules<'info> {
    #[account(mut)]
    pub creator: Signer<'info>,
    #[account(mut, has_one = creator @ PinnedError::NotCreator)]
    pub pinned_market: Box<Account<'info, PinnedMarket>>,
    #[account(
        init,
        payer = creator,
        space = RulesVersion::space(&clauses, 0),
        seeds = [RULES_SEED, pinned_market.key().as_ref(), &1u16.to_le_bytes()],
        bump,
    )]
    pub rules: Box<Account<'info, RulesVersion>>,
    pub system_program: Program<'info, System>,
}

pub fn publish_rules_handler(ctx: Context<PublishRules>, clauses: Vec<String>) -> Result<()> {
    let now = Clock::get()?.unix_timestamp;
    let pm = &mut ctx.accounts.pinned_market;
    require!(pm.current_version == 0, PinnedError::RulesAlreadyPublished);
    check_clauses(&clauses)?;

    let hash = clauses_hash(&clauses);
    let rules = &mut ctx.accounts.rules;
    rules.pinned_market = pm.key();
    rules.version = 1;
    rules.changed_clause = NO_CLAUSE;
    rules.clauses = clauses;
    rules.reason = String::new();
    rules.hash = hash;
    rules.announced_ts = now;
    rules.window_end = 0;
    rules.pin_yes = 0;
    rules.bump = ctx.bumps.rules;
    pm.current_version = 1;

    emit!(RulesPublished {
        pinned_market: pm.key(),
        version: 1,
        hash,
        ts: now,
    });
    Ok(())
}

#[derive(Accounts)]
pub struct OpenMarket<'info> {
    pub creator: Signer<'info>,
    #[account(
        mut,
        has_one = creator @ PinnedError::NotCreator,
        has_one = pm_market @ PinnedError::WrongAccount,
    )]
    pub pinned_market: Box<Account<'info, PinnedMarket>>,
    /// CHECK: owner and discriminator checked when read.
    pub pm_market: UncheckedAccount<'info>,
    /// CHECK: system-owned PDA that signs every routed swap; never holds data.
    #[account(seeds = [BOOK_SEED, pinned_market.key().as_ref()], bump = pinned_market.book_bump)]
    pub book: UncheckedAccount<'info>,
    /// CHECK: the book's collateral account, created idempotently earlier in
    /// the same transaction.
    #[account(
        address = get_associated_token_address(&book.key(), &pinned_market.collateral_mint) @ PinnedError::WrongAccount,
        owner = anchor_spl::token::ID @ PinnedError::WrongAccount,
    )]
    pub book_collateral: UncheckedAccount<'info>,
    /// CHECK: the book's YES account, as above.
    #[account(
        address = get_associated_token_address(&book.key(), &pinned_market.yes_mint) @ PinnedError::WrongAccount,
        owner = anchor_spl::token::ID @ PinnedError::WrongAccount,
    )]
    pub book_yes: UncheckedAccount<'info>,
    /// CHECK: the book's NO account, as above.
    #[account(
        address = get_associated_token_address(&book.key(), &pinned_market.no_mint) @ PinnedError::WrongAccount,
        owner = anchor_spl::token::ID @ PinnedError::WrongAccount,
    )]
    pub book_no: UncheckedAccount<'info>,
}

pub fn open_market_handler(ctx: Context<OpenMarket>) -> Result<()> {
    let now = Clock::get()?.unix_timestamp;
    let pm = &mut ctx.accounts.pinned_market;
    require!(pm.status == MarketStatus::Created, PinnedError::NotOpen);
    require!(pm.current_version >= 1, PinnedError::RulesNotPublished);
    require!(now < pm.end_ts, PinnedError::MarketEnded);
    let market = load_market(&ctx.accounts.pm_market.to_account_info())?;
    require!(market.l_zero > 0, PinnedError::NoLiquidity);
    let price = pool_price(&market)?;
    pm.observe(now, price);
    pm.status = MarketStatus::Open;
    emit!(MarketOpened {
        pinned_market: pm.key(),
        price,
        ts: now,
    });
    Ok(())
}
