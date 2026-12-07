use anchor_lang::prelude::*;

#[error_code]
pub enum PinnedError {
    #[msg("Market name must be 1 to 64 bytes")]
    InvalidName,
    #[msg("Seed price must be between 20% and 80%")]
    SeedPriceOutOfRange,
    #[msg("Window lengths must be between 60 seconds and 30 days")]
    InvalidWindow,
    #[msg("The bond must be above zero")]
    InvalidBond,
    #[msg("Only the market's creator can do this")]
    NotCreator,
    #[msg("Rules v1 are already published")]
    RulesAlreadyPublished,
    #[msg("A rules version holds 1 to 6 clauses")]
    InvalidClauseCount,
    #[msg("A clause holds 1 to 200 bytes")]
    InvalidClauseLength,
    #[msg("A reason holds 1 to 120 bytes")]
    InvalidReasonLength,
    #[msg("Clause index out of range")]
    InvalidClauseIndex,
    #[msg("Rules v1 must be published first")]
    RulesNotPublished,
    #[msg("The pool has no liquidity yet")]
    NoLiquidity,
    #[msg("The market is not open")]
    NotOpen,
    #[msg("The market has ended")]
    MarketEnded,
    #[msg("The market has not ended yet")]
    MarketNotEnded,
    #[msg("A change window is open")]
    WindowOpen,
    #[msg("No change window is open")]
    WindowClosed,
    #[msg("Only positions bought under an older rules version can exit in this window")]
    NotOlderVersion,
    #[msg("Not enough shares in this position")]
    InsufficientShares,
    #[msg("Amount must be above zero")]
    ZeroAmount,
    #[msg("The bond can't cover this buy")]
    CoverageExceeded,
    #[msg("The bond doesn't cover the pinned shares; top it up first")]
    BondShort,
    #[msg("The cited clause doesn't exist in the rules in force")]
    ClauseNotFound,
    #[msg("The market is not resolved")]
    NotResolved,
    #[msg("Outcome must be YES (1) or NO (2)")]
    InvalidOutcome,
    #[msg("Side must be YES (0) or NO (1)")]
    InvalidSide,
    #[msg("Unknown market kind")]
    InvalidKind,
    #[msg("Account does not belong to this market")]
    WrongAccount,
    #[msg("The pool's price can't be read")]
    PriceUnavailable,
    #[msg("Arithmetic overflow")]
    MathOverflow,
}
