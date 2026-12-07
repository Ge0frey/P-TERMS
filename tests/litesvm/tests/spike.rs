//! Stage 1 spike: a program-owned pm-AMM market, end to end. The program's
//! PDA creates the market (signing and paying rent), the creator seeds
//! liquidity, a buy routes through the book with the bond as the creator's
//! fee account, the recorded price uses the pool's math, and after the end
//! time the program resolves the market and redeems the book's shares.
mod common;
use common::*;
use solana_signer::Signer;

#[test]
fn spike_program_owned_market_lifecycle() {
    let mut env = Env::new();
    let creator = env.user(1_000 * USDC);
    let trader = env.user(1_000 * USDC);

    let sol_before = env.svm.get_balance(&creator.pubkey()).unwrap();
    let k = env.open_market(&creator, 42, MarketOpts { duration_secs: 3600, ..Default::default() });
    let sol_after = env.svm.get_balance(&creator.pubkey()).unwrap();
    let authority_left = env.svm.get_balance(&k.authority).unwrap();
    println!(
        "creator SOL spent on create+rules+liquidity+open: {} lamports; authority PDA keeps {} unspent",
        sol_before - sol_after,
        authority_left
    );
    assert!(authority_left >= env.svm.minimum_balance_for_rent_exemption(0), "authority stays rent-exempt");

    // The pm-AMM market's authority is the program's PDA.
    let pm = env.pm(&k);
    assert_eq!(pm.authority, k.authority);
    assert_eq!(env.token_balance(&k.bond), 100 * USDC);

    // Routed buy: the book swaps, the bond receives the creator's 1% fee.
    let bond_before = env.token_balance(&k.bond);
    let ix = env.ix_buy(&trader.pubkey(), &k, 0, 10 * USDC, 0);
    let res = env.send(&[ix], &trader, &[]).expect("buy");
    println!("buy compute units: {}", res.compute_units_consumed);
    let pos: Position = env.account(&env.position_key(&k, &trader.pubkey(), 1));
    assert_eq!(pos.version, 1);
    assert_eq!(pos.yes, env.token_balance(&k.book_yes));
    assert_eq!(env.token_balance(&k.bond) - bond_before, 100_000, "1% of 10 mUSDC");

    // The recorded price equals the crate's own price_from_reserves.
    let pm = env.pm(&k);
    let l_eff = pm_amm::pm_math::l_effective(pm.l_zero_fixed(), pm.end_ts - pm.last_accrual_ts).unwrap();
    let p = pm_amm::pm_math::price_from_reserves(pm.reserve_yes_fixed(), pm.reserve_no_fixed(), l_eff).unwrap();
    let expected = (p * fixed::types::I80F48::from_num(PRICE_SCALE)).to_num::<u64>();
    let pinned = env.pinned(&k);
    assert_eq!(pinned.last_price, expected);
    println!("price after buy: {} millionths (seed 600000)", pinned.last_price);

    // After the end time the program resolves through its PDA and the book
    // redeems; the holder claims 1 mUSDC per winning share.
    env.warp(3601);
    let ix = env.ix_resolve(&creator.pubkey(), &k, 1, 0);
    let res = env.send(&[ix], &creator, &[]).expect("resolve");
    println!("resolve compute units: {}", res.compute_units_consumed);
    assert!(env.pm(&k).resolved);
    assert_eq!(env.token_balance(&k.book_collateral), pos.yes);
    let before = env.usdc_of(&trader.pubkey());
    let ix = env.ix_claim(&trader.pubkey(), &k, 1);
    env.send(&[ix], &trader, &[]).expect("claim");
    assert_eq!(env.usdc_of(&trader.pubkey()) - before, pos.yes);
    assert_eq!(env.token_balance(&k.book_collateral), 0);
    println!("largest transaction: {} bytes", env.max_tx_size);
}
