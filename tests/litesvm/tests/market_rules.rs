//! F1, F2, F4, F5 and F12 acceptance tests against the real pm-AMM binary.
mod common;
use common::*;
use solana_signer::Signer;

const YES: u8 = 0;
const NO: u8 = 1;

fn v1_clauses() -> Vec<&'static str> {
    CLAUSES.to_vec()
}

#[test]
fn f1_1_market_is_owned_by_the_program_and_bonded() {
    let mut env = Env::new();
    let creator = env.user(1_000 * USDC);
    let k = env.open_market(&creator, 1, MarketOpts::default());
    assert_eq!(env.pm(&k).authority, k.authority, "pm-AMM authority is the program PDA");
    assert_eq!(env.token_balance(&k.bond), 100 * USDC, "bond account holds the bond");
    let v1: RulesVersion = env.account(&env.rules_key(&k, 1));
    assert_eq!(v1.version, 1);
    assert_eq!(v1.clauses, CLAUSES.iter().map(|c| c.to_string()).collect::<Vec<_>>());
    assert_eq!(v1.hash, independent_hash(&v1_clauses()), "v1 hash matches its clauses");
    // The same vector the web app's clausesHash test checks (computed with Python's hashlib).
    let hex: String = v1.hash.iter().map(|b| format!("{b:02x}")).collect();
    assert_eq!(hex, "50d91cc5383ac60f61ddc13b9d79ca8b687a7f1677397d8accaf65187e74cc76");
    let pinned = env.pinned(&k);
    assert_eq!(pinned.current_version, 1);
    assert_eq!(pinned.last_price, env.pool_price(&k), "first price record uses the pool's math");
    assert!(pinned.last_price.abs_diff(600_000) <= 1, "at the 60% seed, to the millionth");
}

#[test]
fn f1_2_no_other_key_can_resolve_the_pm_amm_market() {
    let mut env = Env::new();
    let creator = env.user(1_000 * USDC);
    let k = env.open_market(&creator, 2, MarketOpts { duration_secs: 600, ..Default::default() });
    env.warp(601);
    for signer in [creator.insecure_clone(), env.user(0)] {
        let ix = env.ix_pm_resolve(&signer.pubkey(), &k);
        let err = env.send(&[ix], &signer, &[]).expect_err("only the PDA may resolve");
        let unauthorized = anchor_lang::error::ERROR_CODE_OFFSET + pm_amm::errors::PmAmmError::Unauthorized as u32;
        assert_eq!(custom_error(&err), Some(unauthorized));
    }
}

#[test]
fn f1_create_checks_its_inputs() {
    let mut env = Env::new();
    let creator = env.user(1_000 * USDC);
    let now = env.now();
    let base = pinned_terms::CreateMarketArgs {
        market_id: 3,
        end_ts: now + 3600,
        name: "Q".into(),
        seed_price_bps: 6_000,
        bond: 10 * USDC,
        exit_window_secs: 600,
        twap_window_secs: 600,
        kind: 0,
        judge: Default::default(),
    };
    let k = env.keys(3);
    for (args, code) in [
        (pinned_terms::CreateMarketArgs { seed_price_bps: 1_999, ..base.clone() }, PinnedError::SeedPriceOutOfRange),
        (pinned_terms::CreateMarketArgs { seed_price_bps: 8_001, ..base.clone() }, PinnedError::SeedPriceOutOfRange),
        (pinned_terms::CreateMarketArgs { name: "x".repeat(65), ..base.clone() }, PinnedError::InvalidName),
        (pinned_terms::CreateMarketArgs { bond: 0, ..base.clone() }, PinnedError::InvalidBond),
        (pinned_terms::CreateMarketArgs { exit_window_secs: 59, ..base.clone() }, PinnedError::InvalidWindow),
    ] {
        let ixs = env.ix_create(&creator.pubkey(), &k, args);
        env.expect_err(&ixs, &creator, code);
    }
    let too_many: Vec<String> = (0..7).map(|i| format!("Clause {i}")).collect();
    let ixs = env.ix_create(&creator.pubkey(), &k, base);
    env.send(&ixs, &creator, &[]).unwrap();
    let ix = env.ix_publish(&creator.pubkey(), &k, too_many);
    env.expect_err(&[ix], &creator, PinnedError::InvalidClauseCount);
    let ix = env.ix_publish(&creator.pubkey(), &k, vec!["x".repeat(201)]);
    env.expect_err(&[ix], &creator, PinnedError::InvalidClauseLength);
}

#[test]
fn f2_1_position_gets_exactly_the_minted_shares_and_bond_the_fee() {
    let mut env = Env::new();
    let creator = env.user(1_000 * USDC);
    let trader = env.user(1_000 * USDC);
    let k = env.open_market(&creator, 4, MarketOpts::default());
    let book_before = env.token_balance(&k.book_yes);
    let bond_before = env.token_balance(&k.bond);
    let ix = env.ix_buy(&trader.pubkey(), &k, YES, 10 * USDC, 0);
    env.send(&[ix], &trader, &[]).unwrap();
    let minted = env.token_balance(&k.book_yes) - book_before;
    let pos: Position = env.account(&env.position_key(&k, &trader.pubkey(), 1));
    assert_eq!(pos.yes, minted);
    assert_eq!(pos.version, 1);
    assert_eq!(pos.cost_yes, 10 * USDC);
    assert_eq!(env.token_balance(&k.bond) - bond_before, 100_000, "1% creator fee");
    assert_eq!(env.pinned(&k).pinned_yes, minted);
    assert_eq!(env.token_balance(&k.book_collateral), 0, "nothing left in the book");
}

#[test]
fn f2_2_a_buy_the_bond_cant_cover_is_refused_and_changes_nothing() {
    let mut env = Env::new();
    let creator = env.user(1_000 * USDC);
    let trader = env.user(1_000 * USDC);
    let k = env.open_market(&creator, 5, MarketOpts { bond: 20 * USDC, ..Default::default() });
    let ix = env.ix_buy(&trader.pubkey(), &k, YES, 10 * USDC, 0);
    env.send(&[ix], &trader, &[]).unwrap();
    let before = (env.pinned(&k), env.usdc_of(&trader.pubkey()), env.token_balance(&k.book_yes), env.token_balance(&k.bond));
    let ix = env.ix_buy(&trader.pubkey(), &k, YES, 10 * USDC, 0);
    env.expect_err(&[ix], &trader, PinnedError::CoverageExceeded);
    let after = (env.pinned(&k), env.usdc_of(&trader.pubkey()), env.token_balance(&k.book_yes), env.token_balance(&k.bond));
    assert_eq!(before.0.pinned_yes, after.0.pinned_yes);
    assert_eq!(before.0.last_ts, after.0.last_ts);
    assert_eq!((before.1, before.2, before.3), (after.1, after.2, after.3));
}

#[test]
fn f2_3_buys_during_a_window_open_new_version_positions_that_cannot_exit_it() {
    let mut env = Env::new();
    let creator = env.user(1_000 * USDC);
    let early = env.user(1_000 * USDC);
    let late = env.user(1_000 * USDC);
    let k = env.open_market(&creator, 6, MarketOpts::default());
    let ix = env.ix_buy(&early.pubkey(), &k, YES, 10 * USDC, 0);
    env.send(&[ix], &early, &[]).unwrap();
    env.warp(60);
    let ix = env.ix_announce(&creator.pubkey(), &k, 0, CLAUSE_1_V2, "Clarifies what 'trades above' means");
    env.send(&[ix], &creator, &[]).unwrap();
    let ix = env.ix_buy(&late.pubkey(), &k, YES, 5 * USDC, 0);
    env.send(&[ix], &late, &[]).unwrap();
    let pos: Position = env.account(&env.position_key(&k, &late.pubkey(), 2));
    assert_eq!(pos.version, 2);
    assert!(pos.yes > 0);
    let ix = env.ix_exit(&late.pubkey(), &k, 2, YES, pos.yes);
    env.expect_err(&[ix], &late, PinnedError::NotOlderVersion);
}

#[test]
fn f4_1_amendment_replaces_one_clause_and_blocks_resolution_until_the_window_ends() {
    let mut env = Env::new();
    let creator = env.user(1_000 * USDC);
    let k = env.open_market(&creator, 7, MarketOpts { duration_secs: 1800, exit_window_secs: 1200, ..Default::default() });
    env.warp(900);
    let ix = env.ix_announce(&creator.pubkey(), &k, 0, CLAUSE_1_V2, "Clarifies what 'trades above' means");
    env.send(&[ix], &creator, &[]).unwrap();
    let v2: RulesVersion = env.account(&env.rules_key(&k, 2));
    let expected = [CLAUSE_1_V2, CLAUSES[1], CLAUSES[2]];
    assert_eq!(v2.clauses, expected.iter().map(|c| c.to_string()).collect::<Vec<_>>());
    assert_eq!(v2.hash, independent_hash(&expected));
    assert_eq!(v2.changed_clause, 0);
    assert_eq!(v2.reason, "Clarifies what 'trades above' means");
    let pinned = env.pinned(&k);
    assert_eq!(pinned.current_version, 2);
    assert_eq!(pinned.window_end, env.now() + 1200);
    // The market ends inside the window: resolution waits for the window.
    env.warp(901);
    let ix = env.ix_resolve(&creator.pubkey(), &k, 1, 0);
    env.expect_err(&[ix], &creator, PinnedError::WindowOpen);
    env.warp(300);
    let ix = env.ix_resolve(&creator.pubkey(), &k, 1, 0);
    env.send(&[ix], &creator, &[]).expect("resolves once the window closed");
}

#[test]
fn f4_appending_a_clause_adds_it_at_the_end() {
    let mut env = Env::new();
    let creator = env.user(1_000 * USDC);
    let k = env.open_market(&creator, 8, MarketOpts::default());
    let ix = env.ix_announce(&creator.pubkey(), &k, 3, "A fourth clause.", "Adds a rule");
    env.send(&[ix], &creator, &[]).unwrap();
    let v2: RulesVersion = env.account(&env.rules_key(&k, 2));
    assert_eq!(v2.clauses.len(), 4);
    assert_eq!(v2.clauses[3], "A fourth clause.");
}

#[test]
fn f4_2_announcing_during_a_window_by_another_key_or_with_the_bond_short_fails() {
    let mut env = Env::new();
    let creator = env.user(1_000 * USDC);
    let stranger = env.user(1_000 * USDC);
    let yes_holder = env.user(1_000 * USDC);
    let no_holder = env.user(1_000 * USDC);
    let k = env.open_market(&creator, 9, MarketOpts { bond: 40 * USDC, exit_window_secs: 600, ..Default::default() });

    let ix = env.ix_announce(&stranger.pubkey(), &k, 0, CLAUSE_1_V2, "Not mine to change");
    env.expect_err(&[ix], &stranger, PinnedError::NotCreator);

    // Both sides hold pinned shares; then NO holders exit at 1 − pin.
    let ix = env.ix_buy(&yes_holder.pubkey(), &k, YES, 15 * USDC, 0);
    env.send(&[ix], &yes_holder, &[]).unwrap();
    let ix = env.ix_buy(&no_holder.pubkey(), &k, NO, 15 * USDC, 0);
    env.send(&[ix], &no_holder, &[]).unwrap();
    env.warp(30);
    let ix = env.ix_announce(&creator.pubkey(), &k, 0, CLAUSE_1_V2, "First change");
    env.send(&[ix], &creator, &[]).unwrap();
    let ix = env.ix_announce(&creator.pubkey(), &k, 1, "Threshold: $95.", "Second change inside the window");
    env.expect_err(&[ix], &creator, PinnedError::WindowOpen);

    let no_pos: Position = env.account(&env.position_key(&k, &no_holder.pubkey(), 1));
    let ix = env.ix_exit(&no_holder.pubkey(), &k, 1, NO, no_pos.no);
    env.send(&[ix], &no_holder, &[]).unwrap();
    env.warp(601);
    let pinned = env.pinned(&k);
    let bond = env.token_balance(&k.bond);
    assert!(bond < pinned.pinned_yes.max(pinned.pinned_no), "exits left the bond short of the YES side");
    let ix = env.ix_announce(&creator.pubkey(), &k, 1, "Threshold: $95.", "Second change");
    env.expect_err(&[ix], &creator, PinnedError::BondShort);
    let ix = env.ix_top_up(&creator.pubkey(), &k, 50 * USDC);
    env.send(&[ix], &creator, &[]).unwrap();
    let ix = env.ix_announce(&creator.pubkey(), &k, 1, "Threshold: $95.", "Second change");
    env.send(&[ix], &creator, &[]).expect("covered again after the top-up");
}

/// Opens a market, has `holder` buy YES for 10 mUSDC under v1, and announces v2.
fn amended_market(env: &mut Env, id: u64, holder: &solana_keypair::Keypair, creator: &solana_keypair::Keypair) -> MarketKeys {
    let k = env.open_market(creator, id, MarketOpts::default());
    let ix = env.ix_buy(&holder.pubkey(), &k, YES, 10 * USDC, 0);
    env.send(&[ix], holder, &[]).unwrap();
    env.warp(45);
    let ix = env.ix_announce(&creator.pubkey(), &k, 0, CLAUSE_1_V2, "Clarifies what 'trades above' means");
    env.send(&[ix], creator, &[]).unwrap();
    k
}

#[test]
fn f5_1_exit_pays_exactly_floor_q_times_pin_from_the_bond() {
    let mut env = Env::new();
    let creator = env.user(1_000 * USDC);
    let holder = env.user(1_000 * USDC);
    let k = amended_market(&mut env, 10, &holder, &creator);
    let pinned = env.pinned(&k);
    let q = env.account::<Position>(&env.position_key(&k, &holder.pubkey(), 1)).yes;
    let p = pinned.pin_yes;
    assert!(p > 0 && p < PRICE_SCALE);
    let expected = ((q as u128 * p as u128) / PRICE_SCALE as u128) as u64;
    let (holder_before, bond_before) = (env.usdc_of(&holder.pubkey()), env.token_balance(&k.bond));
    let ix = env.ix_exit(&holder.pubkey(), &k, 1, YES, q);
    env.send(&[ix], &holder, &[]).unwrap();
    assert_eq!(env.usdc_of(&holder.pubkey()) - holder_before, expected, "holder receives floor(q × p)");
    assert_eq!(bond_before - env.token_balance(&k.bond), expected, "paid from the bond");
    let after = env.pinned(&k);
    assert_eq!(after.bond_held_yes, q, "bond's YES tally rises by q");
    assert_eq!(after.pinned_yes, pinned.pinned_yes - q);
    assert_eq!(env.account::<Position>(&env.position_key(&k, &holder.pubkey(), 1)).yes, 0);
    println!("exit: q={q} pin={p} paid={expected}");
}

#[test]
fn f5_1_no_exits_at_one_minus_the_pin() {
    let mut env = Env::new();
    let creator = env.user(1_000 * USDC);
    let holder = env.user(1_000 * USDC);
    let k = env.open_market(&creator, 11, MarketOpts::default());
    let ix = env.ix_buy(&holder.pubkey(), &k, NO, 10 * USDC, 0);
    env.send(&[ix], &holder, &[]).unwrap();
    env.warp(45);
    let ix = env.ix_announce(&creator.pubkey(), &k, 0, CLAUSE_1_V2, "Clarifies");
    env.send(&[ix], &creator, &[]).unwrap();
    let q = env.account::<Position>(&env.position_key(&k, &holder.pubkey(), 1)).no;
    let p = env.pinned(&k).pin_yes;
    let expected = ((q as u128 * (PRICE_SCALE - p) as u128) / PRICE_SCALE as u128) as u64;
    let before = env.usdc_of(&holder.pubkey());
    let ix = env.ix_exit(&holder.pubkey(), &k, 1, NO, q);
    env.send(&[ix], &holder, &[]).unwrap();
    assert_eq!(env.usdc_of(&holder.pubkey()) - before, expected);
    assert_eq!(env.pinned(&k).bond_held_no, q);
}

#[test]
fn f5_2_exits_after_the_window_above_the_position_or_repeated_fail() {
    let mut env = Env::new();
    let creator = env.user(1_000 * USDC);
    let holder = env.user(1_000 * USDC);
    let k = amended_market(&mut env, 12, &holder, &creator);
    let q = env.account::<Position>(&env.position_key(&k, &holder.pubkey(), 1)).yes;
    let ix = env.ix_exit(&holder.pubkey(), &k, 1, YES, q + 1);
    env.expect_err(&[ix], &holder, PinnedError::InsufficientShares);
    let ix = env.ix_exit(&holder.pubkey(), &k, 1, YES, q / 2);
    env.send(&[ix], &holder, &[]).unwrap();
    let ix = env.ix_exit(&holder.pubkey(), &k, 1, YES, q - q / 2);
    env.send(&[ix], &holder, &[]).unwrap();
    let ix = env.ix_exit(&holder.pubkey(), &k, 1, YES, 1);
    env.expect_err(&[ix], &holder, PinnedError::InsufficientShares);

    let late = env.user(1_000 * USDC);
    let k2 = amended_market(&mut env, 13, &late, &creator);
    env.warp(24 * 3600);
    let q = env.account::<Position>(&env.position_key(&k2, &late.pubkey(), 1)).yes;
    let ix = env.ix_exit(&late.pubkey(), &k2, 1, YES, q);
    env.expect_err(&[ix], &late, PinnedError::WindowClosed);
}

#[test]
fn f5_3_many_holders_exiting_both_sides_never_overdraw_the_bond() {
    let mut env = Env::new();
    let creator = env.user(5_000 * USDC);
    let k = env.open_market(&creator, 14, MarketOpts { bond: 60 * USDC, liquidity: 200 * USDC, ..Default::default() });
    let mut holders = vec![];
    for i in 0..6 {
        let h = env.user(1_000 * USDC);
        let side = if i % 2 == 0 { YES } else { NO };
        let ix = env.ix_buy(&h.pubkey(), &k, side, (4 + i as u64) * USDC, 0);
        env.send(&[ix], &h, &[]).unwrap();
        holders.push((h, side));
    }
    env.warp(120);
    let ix = env.ix_announce(&creator.pubkey(), &k, 0, CLAUSE_1_V2, "Clarifies");
    env.send(&[ix], &creator, &[]).unwrap();
    let mut paid = 0;
    let bond_start = env.token_balance(&k.bond);
    for (h, side) in &holders {
        let pos: Position = env.account(&env.position_key(&k, &h.pubkey(), 1));
        let q = if *side == YES { pos.yes } else { pos.no };
        let before = env.usdc_of(&h.pubkey());
        let ix = env.ix_exit(&h.pubkey(), &k, 1, *side, q);
        env.send(&[ix], h, &[]).unwrap();
        paid += env.usdc_of(&h.pubkey()) - before;
    }
    assert_eq!(bond_start - env.token_balance(&k.bond), paid);
    let pinned = env.pinned(&k);
    assert_eq!((pinned.pinned_yes, pinned.pinned_no), (0, 0));
}

#[test]
fn f12_sell_at_market_pays_the_holder_and_releases_coverage() {
    let mut env = Env::new();
    let creator = env.user(1_000 * USDC);
    let trader = env.user(1_000 * USDC);
    let k = env.open_market(&creator, 15, MarketOpts::default());
    let ix = env.ix_buy(&trader.pubkey(), &k, YES, 10 * USDC, 0);
    env.send(&[ix], &trader, &[]).unwrap();
    let q = env.account::<Position>(&env.position_key(&k, &trader.pubkey(), 1)).yes;
    let before = env.usdc_of(&trader.pubkey());
    let ix = env.ix_sell(&trader.pubkey(), &k, 1, YES, q, 1);
    env.send(&[ix], &trader, &[]).unwrap();
    let got = env.usdc_of(&trader.pubkey()) - before;
    assert!(got > 9 * USDC && got < 10 * USDC, "sells back near cost minus fees: {got}");
    assert_eq!(env.pinned(&k).pinned_yes, 0);
    assert_eq!(env.token_balance(&k.book_collateral), 0);
    let ix = env.ix_sell(&trader.pubkey(), &k, 1, YES, 1, 0);
    env.expect_err(&[ix], &trader, PinnedError::InsufficientShares);
}

/// A transaction carries at most 1,232 bytes, so a first rules version fits
/// about 880 bytes of clause text; more clauses can be appended by amendment.
#[test]
fn f1_publishing_four_full_length_clauses_fits_one_transaction() {
    let mut env = Env::new();
    let creator = env.user(1_000 * USDC);
    let now = env.now();
    let k = env.keys(16);
    let args = pinned_terms::CreateMarketArgs {
        market_id: 16,
        end_ts: now + 3600,
        name: "x".repeat(64),
        seed_price_bps: 5_000,
        bond: 10 * USDC,
        exit_window_secs: 600,
        twap_window_secs: 600,
        kind: 0,
        judge: Default::default(),
    };
    let ixs = env.ix_create(&creator.pubkey(), &k, args);
    env.send(&ixs, &creator, &[]).unwrap();
    let clauses: Vec<String> = (0..4).map(|i| format!("{i}").repeat(200)).collect();
    let ix = env.ix_publish(&creator.pubkey(), &k, clauses);
    env.send(&[ix], &creator, &[]).unwrap();
    println!("largest transaction: {} bytes", env.max_tx_size);
    let v1: RulesVersion = env.account(&env.rules_key(&k, 1));
    assert_eq!(v1.clauses.len(), 4);
}
