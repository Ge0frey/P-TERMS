//! F3 (price record and pin), F7 (clause-citing resolution) and F8 (claims and
//! bond return) acceptance tests, plus the bond-solvency property test (F5.3).
mod common;
use common::*;
use proptest::prelude::*;
use solana_signer::Signer;

const YES: u8 = 0;
const NO: u8 = 1;

/// Rebuilds the pin from the test's own log of (time, price) observations:
/// which observations entered the ring follows the program's published rule,
/// and the average integrates the step function independently.
fn independent_pin(log: &[(i64, u64)], twap_window: i64, now: i64) -> u64 {
    let interval = (twap_window / 31).max(1);
    let mut ring: Vec<i64> = vec![];
    for (t, _) in log {
        if ring.is_empty() || t - ring.last().unwrap() >= interval {
            ring.push(*t);
        }
    }
    let ring: Vec<i64> = ring.iter().rev().take(32).rev().cloned().collect();
    let anchor = ring.iter().rev().find(|t| **t <= now - twap_window).copied().unwrap_or(ring[0]);
    let mut area: u128 = 0;
    for (i, (t, p)) in log.iter().enumerate() {
        let next = log.get(i + 1).map(|x| x.0).unwrap_or(now);
        let (a, b) = ((*t).max(anchor), next.min(now));
        if b > a {
            area += *p as u128 * (b - a) as u128;
        }
    }
    (area / (now - anchor) as u128) as u64
}

#[test]
fn f3_2_stored_pin_matches_an_independent_time_weighted_average() {
    let mut env = Env::new();
    let creator = env.user(2_000 * USDC);
    let a = env.user(1_000 * USDC);
    let b = env.user(1_000 * USDC);
    let k = env.open_market(&creator, 21, MarketOpts { twap_window_secs: 600, ..Default::default() });
    let mut log = vec![(env.now(), env.pinned(&k).last_price)];
    let steps: [(i64, &solana_keypair::Keypair, u8, u64); 8] = [
        (37, &a, YES, 6), (53, &b, NO, 9), (11, &a, YES, 3), (140, &b, NO, 4),
        (90, &a, YES, 12), (61, &b, NO, 7), (200, &a, YES, 2), (75, &b, NO, 5),
    ];
    for (dt, who, side, usdc) in steps {
        env.warp(dt);
        let ix = env.ix_buy(&who.pubkey(), &k, side, usdc * USDC, 0);
        env.send(&[ix], who, &[]).unwrap();
        log.push((env.now(), env.pool_price(&k)));
        env.warp(17);
        env.send(&[env.ix_sample(&k)], &creator, &[]).unwrap();
        log.push((env.now(), env.pool_price(&k)));
    }
    env.warp(33);
    let ix = env.ix_announce(&creator.pubkey(), &k, 0, CLAUSE_1_V2, "Clarifies");
    env.send(&[ix], &creator, &[]).unwrap();
    let now = env.now();
    let stored = env.pinned(&k).pin_yes;
    let expected = independent_pin(&log, 600, now);
    println!("pin stored {stored}, independent {expected}");
    assert!(stored.abs_diff(expected) <= 1, "within 0.000001: {stored} vs {expected}");
    let v2: RulesVersion = env.account(&env.rules_key(&k, 2));
    assert_eq!(v2.pin_yes, stored);
}

#[test]
fn f3_3_a_late_dump_barely_moves_the_pin() {
    let mut env = Env::new();
    let creator = env.user(2_000 * USDC);
    let whale = env.user(2_000 * USDC);
    let k = env.open_market(&creator, 22, MarketOpts::default());
    // An hour and more of steady price, sampled as the keeper would.
    for _ in 0..34 {
        env.warp(116);
        env.send(&[env.ix_sample(&k)], &creator, &[]).unwrap();
    }
    let before = env.pool_price(&k);
    // Trade YES down by 30 points directly on the pool.
    let mut spent = 0;
    while env.pool_price(&k) > before - 300_000 {
        let ixs = env.ix_direct_swap(&whale.pubkey(), &k, pm_amm::SwapDirection::UsdcToNo, 2 * USDC);
        env.send(&ixs, &whale, &[]).unwrap();
        spent += 2;
    }
    let dumped = env.pool_price(&k);
    env.send(&[env.ix_sample(&k)], &creator, &[]).unwrap();
    env.warp(60);
    let ix = env.ix_announce(&creator.pubkey(), &k, 0, CLAUSE_1_V2, "Clarifies");
    env.send(&[ix], &creator, &[]).unwrap();
    let pin = env.pinned(&k).pin_yes;
    println!("price {before} -> {dumped} after {spent} mUSDC of NO; pin {pin}");
    assert!(before - dumped >= 300_000);
    assert!(before.abs_diff(pin) <= 10_000, "pin moved {} millionths", before.abs_diff(pin));
}

#[test]
fn f3_the_ring_keeps_the_newest_32_entries() {
    let mut env = Env::new();
    let creator = env.user(1_000 * USDC);
    let k = env.open_market(&creator, 23, MarketOpts { twap_window_secs: 310, ..Default::default() });
    for _ in 0..40 {
        env.warp(10);
        env.send(&[env.ix_sample(&k)], &creator, &[]).unwrap();
    }
    let p = env.pinned(&k);
    assert_eq!(p.ring_len, 32);
    let newest = p.ring[p.ring_head as usize].ts;
    assert_eq!(newest, env.now());
}

#[test]
fn f7_1_resolution_cites_a_clause_of_the_version_in_force_and_redeems_the_book() {
    let mut env = Env::new();
    let creator = env.user(1_000 * USDC);
    let holder = env.user(1_000 * USDC);
    let k = env.open_market(&creator, 24, MarketOpts { duration_secs: 3600, exit_window_secs: 600, ..Default::default() });
    let ix = env.ix_buy(&holder.pubkey(), &k, YES, 10 * USDC, 0);
    env.send(&[ix], &holder, &[]).unwrap();
    env.warp(60);
    let ix = env.ix_announce(&creator.pubkey(), &k, 0, CLAUSE_1_V2, "Clarifies");
    env.send(&[ix], &creator, &[]).unwrap();
    env.warp(3600);
    let book_yes = env.token_balance(&k.book_yes);
    let ix = env.ix_resolve(&creator.pubkey(), &k, 1, 0);
    env.send(&[ix], &creator, &[]).unwrap();
    let pm = env.pm(&k);
    assert!(pm.resolved);
    assert_eq!(pm.winning_side, 1);
    let p = env.pinned(&k);
    assert_eq!((p.outcome, p.resolved_version, p.resolved_clause), (1, 2, 0));
    use sha2::{Digest, Sha256};
    let expected: [u8; 32] = Sha256::digest(CLAUSE_1_V2.as_bytes()).into();
    assert_eq!(p.resolved_clause_hash, expected);
    assert_eq!(env.token_balance(&k.book_collateral), book_yes, "the book's winning shares are redeemed");
    assert_eq!(p.book_redeemed, book_yes);
    assert!(!env.exists(&k.book_yes) && !env.exists(&k.book_no), "the book's share accounts are closed");
}

#[test]
fn f7_2_citing_a_missing_clause_resolving_early_or_by_another_key_fails() {
    let mut env = Env::new();
    let creator = env.user(1_000 * USDC);
    let stranger = env.user(10 * USDC);
    let k = env.open_market(&creator, 25, MarketOpts { duration_secs: 600, ..Default::default() });
    let ix = env.ix_resolve(&creator.pubkey(), &k, 1, 0);
    env.expect_err(&[ix], &creator, PinnedError::MarketNotEnded);
    env.warp(601);
    let ix = env.ix_resolve(&creator.pubkey(), &k, 1, 3);
    env.expect_err(&[ix], &creator, PinnedError::ClauseNotFound);
    let ix = env.ix_resolve(&creator.pubkey(), &k, 3, 0);
    env.expect_err(&[ix], &creator, PinnedError::InvalidOutcome);
    let ix = env.ix_resolve(&stranger.pubkey(), &k, 1, 0);
    env.expect_err(&[ix], &stranger, PinnedError::NotCreator);
    let ix = env.ix_resolve(&creator.pubkey(), &k, 2, 2);
    env.send(&[ix], &creator, &[]).expect("NO, citing clause 3");
}

#[test]
fn f8_1_winners_get_one_musdc_per_share_losers_nothing_and_positions_close() {
    let mut env = Env::new();
    let creator = env.user(1_000 * USDC);
    let yes = env.user(1_000 * USDC);
    let no = env.user(1_000 * USDC);
    let k = env.open_market(&creator, 26, MarketOpts { duration_secs: 600, ..Default::default() });
    for (h, side) in [(&yes, YES), (&no, NO)] {
        let ix = env.ix_buy(&h.pubkey(), &k, side, 10 * USDC, 0);
        env.send(&[ix], h, &[]).unwrap();
    }
    env.warp(601);
    let ix = env.ix_resolve(&creator.pubkey(), &k, 1, 0);
    env.send(&[ix], &creator, &[]).unwrap();
    let q = env.account::<Position>(&env.position_key(&k, &yes.pubkey(), 1)).yes;
    let before = env.usdc_of(&yes.pubkey());
    let ix = env.ix_claim(&yes.pubkey(), &k, 1);
    env.send(&[ix], &yes, &[]).unwrap();
    assert_eq!(env.usdc_of(&yes.pubkey()) - before, q);
    assert!(!env.exists(&env.position_key(&k, &yes.pubkey(), 1)));
    let before = env.usdc_of(&no.pubkey());
    let ix = env.ix_claim(&no.pubkey(), &k, 1);
    env.send(&[ix], &no, &[]).unwrap();
    assert_eq!(env.usdc_of(&no.pubkey()), before);
    assert!(!env.exists(&env.position_key(&k, &no.pubkey(), 1)));
    let ix = env.ix_claim(&yes.pubkey(), &k, 1);
    assert!(env.send(&[ix], &yes, &[]).is_err(), "a second claim fails");
}

#[test]
fn f8_2_after_every_claim_and_the_withdrawal_the_book_is_empty() {
    let mut env = Env::new();
    let creator = env.user(2_000 * USDC);
    let k = env.open_market(&creator, 27, MarketOpts { duration_secs: 3600, exit_window_secs: 900, ..Default::default() });
    let mut holders = vec![];
    for i in 0..4 {
        let h = env.user(1_000 * USDC);
        let side = if i % 2 == 0 { YES } else { NO };
        let ix = env.ix_buy(&h.pubkey(), &k, side, (5 + 2 * i as u64) * USDC, 0);
        env.send(&[ix], &h, &[]).unwrap();
        holders.push((h, side));
    }
    env.warp(120);
    let ix = env.ix_announce(&creator.pubkey(), &k, 0, CLAUSE_1_V2, "Clarifies");
    env.send(&[ix], &creator, &[]).unwrap();
    // One YES holder and one NO holder exit to the bond.
    for (h, side) in holders.iter().take(2) {
        let pos: Position = env.account(&env.position_key(&k, &h.pubkey(), 1));
        let q = if *side == YES { pos.yes } else { pos.no };
        let ix = env.ix_exit(&h.pubkey(), &k, 1, *side, q);
        env.send(&[ix], h, &[]).unwrap();
    }
    let late = env.user(1_000 * USDC);
    let ix = env.ix_buy(&late.pubkey(), &k, YES, 3 * USDC, 0);
    env.send(&[ix], &late, &[]).unwrap();
    env.warp(3600);
    let ix = env.ix_resolve(&creator.pubkey(), &k, 1, 0);
    env.send(&[ix], &creator, &[]).unwrap();
    for (h, _) in holders.iter() {
        let ix = env.ix_claim(&h.pubkey(), &k, 1);
        env.send(&[ix], h, &[]).unwrap();
    }
    let ix = env.ix_claim(&late.pubkey(), &k, 2);
    env.send(&[ix], &late, &[]).unwrap();
    let p = env.pinned(&k);
    let bond_balance = env.token_balance(&k.bond);
    let creator_before = env.usdc_of(&creator.pubkey());
    let ix = env.ix_withdraw(&creator.pubkey(), &k);
    env.send(&[ix], &creator, &[]).unwrap();
    assert_eq!(env.usdc_of(&creator.pubkey()) - creator_before, bond_balance + p.bond_held_yes, "bond plus its winning shares");
    assert_eq!(env.token_balance(&k.book_collateral), 0, "the book holds nothing");
    assert_eq!(env.token_balance(&k.bond), 0);
    assert_eq!(env.svm.get_balance(&k.authority).unwrap_or(0), 0, "the authority's SOL went back");
    let ix = env.ix_withdraw(&creator.pubkey(), &k);
    env.expect_err(&[ix], &creator, PinnedError::NotResolved);
}

proptest! {
    /// F5.3: for any pin and pinned totals the bond covers, every holder exiting
    /// in any split never takes more than the bond holds.
    #[test]
    fn f5_3_exits_never_overdraw_a_covering_bond(
        pin in 0u64..=1_000_000,
        yes_parts in proptest::collection::vec(1u64..5_000_000_000, 1..12),
        no_parts in proptest::collection::vec(1u64..5_000_000_000, 1..12),
        slack in 0u64..1_000_000,
    ) {
        let qy: u64 = yes_parts.iter().sum();
        let qn: u64 = no_parts.iter().sum();
        let bond = qy.max(qn) + slack;
        let paid: u64 = yes_parts.iter().map(|q| pinned_terms::price::exit_payment(*q, true, pin)).sum::<u64>()
            + no_parts.iter().map(|q| pinned_terms::price::exit_payment(*q, false, pin)).sum::<u64>();
        prop_assert!(paid <= bond);
    }
}
