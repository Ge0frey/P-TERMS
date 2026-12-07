use anchor_lang::prelude::*;
use fixed::types::I80F48;
use pm_amm::pm_math;
use pm_amm::state::Market;

use crate::errors::PinnedError;
use crate::state::PRICE_SCALE;

// The pm-AMM's normal CDF, Φ(z) = ½(1 + erf(z/√2)) with Abramowitz & Stegun
// 7.1.26 for erf, restated here with its coefficients as compile-time
// constants. The crate's `erf_fixed` parses them from strings on every call,
// which links the whole decimal parser into the program. The arithmetic is
// the same operation for operation; the tests check that recorded prices
// equal `pm_math::price_from_reserves` to the millionth.
const ZERO: I80F48 = I80F48::ZERO;
const ONE: I80F48 = I80F48::ONE;
const HALF: I80F48 = I80F48::lit("0.5");
const SQRT_2: I80F48 = I80F48::lit("1.414213562373095048");
const TAIL_CUTOFF: I80F48 = I80F48::lit("8");
const ERF_P: I80F48 = I80F48::lit("0.3275911");
const ERF_A1: I80F48 = I80F48::lit("0.254829592");
const ERF_A2: I80F48 = I80F48::lit("-0.284496736");
const ERF_A3: I80F48 = I80F48::lit("1.421413741");
const ERF_A4: I80F48 = I80F48::lit("-1.453152027");
const ERF_A5: I80F48 = I80F48::lit("1.061405429");

fn erf(x: I80F48) -> Result<I80F48> {
    let neg = x < ZERO;
    let ax = if neg { ZERO - x } else { x };
    let t = ONE / (ONE + ERF_P * ax);
    let t2 = t * t;
    let t3 = t2 * t;
    let t4 = t3 * t;
    let t5 = t4 * t;
    let poly = ERF_A1 * t + ERF_A2 * t2 + ERF_A3 * t3 + ERF_A4 * t4 + ERF_A5 * t5;
    let exp_neg = pm_math::exp_fixed(ZERO - ax * ax)?;
    let result = ONE - poly * exp_neg;
    Ok(if neg { ZERO - result } else { result })
}

fn capital_phi(z: I80F48) -> Result<I80F48> {
    if z < ZERO - TAIL_CUTOFF {
        return Ok(ZERO);
    }
    if z > TAIL_CUTOFF {
        return Ok(ONE);
    }
    Ok(HALF * (ONE + erf(z / SQRT_2)?))
}

/// P = Φ((y − x) / L_eff), the pm-AMM's price identity.
pub fn price_from_reserves(x: I80F48, y: I80F48, l_eff: I80F48) -> Result<I80F48> {
    capital_phi((y - x) / l_eff)
}

/// Reads a pm-AMM market account.
pub fn load_market(info: &AccountInfo) -> Result<Market> {
    require_keys_eq!(*info.owner, pm_amm::ID, PinnedError::WrongAccount);
    let data = info.try_borrow_data()?;
    Market::try_deserialize(&mut &data[..])
}

/// The pool's YES price in millionths, read with the pm-AMM's own math and
/// without changing the market. Accrual keeps the price constant, so the
/// stored reserves with L_eff at the last accrual give the live price.
pub fn pool_price(market: &Market) -> Result<u64> {
    if market.resolved {
        return Ok(if market.winning_side == 1 { PRICE_SCALE } else { 0 });
    }
    require!(market.l_zero > 0, PinnedError::NoLiquidity);
    let remaining = market.end_ts - market.last_accrual_ts;
    require!(remaining > 0, PinnedError::PriceUnavailable);
    let l_eff = pm_math::l_effective(market.l_zero_fixed(), remaining)?;
    let p = price_from_reserves(market.reserve_yes_fixed(), market.reserve_no_fixed(), l_eff)?;
    let micro = (p * I80F48::from_num(PRICE_SCALE))
        .max(I80F48::ZERO)
        .to_num::<u64>();
    Ok(micro.min(PRICE_SCALE))
}

/// What an exiting holder receives for `shares` on `side` at YES pin `pin_yes`:
/// floor(shares × pin) for YES, floor(shares × (1 − pin)) for NO.
pub fn exit_payment(shares: u64, side_is_yes: bool, pin_yes: u64) -> u64 {
    let p = if side_is_yes {
        pin_yes.min(PRICE_SCALE)
    } else {
        PRICE_SCALE - pin_yes.min(PRICE_SCALE)
    };
    ((shares as u128 * p as u128) / PRICE_SCALE as u128) as u64
}

/// Reads the amount of an SPL token account after checking its owner.
pub fn token_amount(info: &AccountInfo) -> Result<u64> {
    require_keys_eq!(*info.owner, anchor_spl::token::ID, PinnedError::WrongAccount);
    let data = info.try_borrow_data()?;
    require!(data.len() >= 72, PinnedError::WrongAccount);
    let mut amount = [0u8; 8];
    amount.copy_from_slice(&data[64..72]);
    Ok(u64::from_le_bytes(amount))
}
