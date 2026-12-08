// Reading a pinned market and everything a screen needs about it in one RPC
// call, plus the client-side figures: pool price, pin estimate, quotes and the
// coverage maximum. The program decides every amount; these only preview them.
import type { IdlAccounts } from "@anchor-lang/core";
import { type Connection, PublicKey, SYSVAR_CLOCK_PUBKEY } from "@solana/web3.js";
import { getAssociatedTokenAddressSync } from "@solana/spl-token";
import { type MarketAccount, PmAmmClient } from "@pm-amm/sdk";
import { capitalPhi } from "@pm-amm/sdk/math";
import { marketState, quoteSwap } from "./vendor/pm-amm/pm-amm-helpers.ts";
import type { PinnedTerms } from "./idl/pinned_terms.ts";
import {
  type MarketKeys,
  MUSDC_MINT,
  PM_AMM_PROGRAM_ID,
  PRICE_SCALE,
  marketKeys,
  positionAddress,
  program,
  rulesAddress,
} from "./pinned.ts";

export type PinnedMarketAccount = IdlAccounts<PinnedTerms>["pinnedMarket"];
export type RulesAccount = IdlAccounts<PinnedTerms>["rulesVersion"];
export type PositionAccount = IdlAccounts<PinnedTerms>["position"];

export type Status = "Created" | "Open" | "Resolved" | "Settled";

export interface MarketView {
  address: PublicKey;
  keys: MarketKeys;
  m: PinnedMarketAccount;
  status: Status;
  pool: MarketAccount | null;
  /** The bond account's mUSDC, raw units. */
  bond: bigint;
  /** The book's mUSDC: winnings waiting for claims after resolution. */
  book: bigint;
  /** Chain time (the Clock sysvar) when the read was made, and the local time then. */
  chainTs: number;
  readAt: number;
  rules: RulesAccount | null;
  prevRules: RulesAccount | null;
  /** The viewer's positions, by version (index 0 is v1); null where none exists. */
  positions: (PositionAccount | null)[];
  viewer: { sol: number; usdc: bigint } | null;
}

const num = (b: { toString(): string }) => Number(b.toString());
const big = (b: { toString(): string }) => BigInt(b.toString());

function statusOf(m: PinnedMarketAccount): Status {
  const s = m.status as Record<string, unknown>;
  if ("open" in s) return "Open";
  if ("resolved" in s) return "Resolved";
  if ("settled" in s) return "Settled";
  return "Created";
}

function tokenAmount(data: Buffer | Uint8Array | undefined): bigint {
  if (!data || data.length < 72) return 0n;
  return new DataView(data.buffer, data.byteOffset + 64, 8).getBigUint64(0, true);
}

function clockTs(data: Buffer | Uint8Array): number {
  return Number(new DataView(data.buffer, data.byteOffset + 32, 8).getBigInt64(0, true));
}

let pmCoder: PmAmmClient["program"]["coder"] | null = null;
export function decodePool(connection: Connection, data: Buffer): MarketAccount {
  pmCoder ??= PmAmmClient.readOnly(connection, PM_AMM_PROGRAM_ID, MUSDC_MINT).program.coder;
  return pmCoder.accounts.decode("market", data) as MarketAccount;
}

export async function fetchPinned(connection: Connection, address: PublicKey): Promise<PinnedMarketAccount | null> {
  const info = await connection.getAccountInfo(address, "confirmed");
  return info ? program(connection).coder.accounts.decode("pinnedMarket", info.data) : null;
}

/**
 * One `getMultipleAccounts` read of the market, its pool, bond, rules, the
 * clock and the viewer's balances and positions. `versionHint` is the rules
 * version expected; if the market has moved past it, a second read follows.
 */
export async function loadMarket(
  connection: Connection,
  address: PublicKey,
  viewer: PublicKey | null,
  versionHint = 1,
  keysHint?: MarketKeys,
): Promise<MarketView | null> {
  const p = program(connection);
  let keys = keysHint;
  if (!keys) {
    const m = await fetchPinned(connection, address);
    if (!m) return null;
    keys = marketKeys(big(m.marketId));
  }
  const read = async (version: number) => {
    const addrs: PublicKey[] = [address, keys.pmMarket, keys.bond, SYSVAR_CLOCK_PUBKEY, keys.bookCollateral];
    addrs.push(rulesAddress(address, Math.max(version, 1)));
    addrs.push(rulesAddress(address, Math.max(version - 1, 1)));
    if (viewer) {
      addrs.push(viewer, getAssociatedTokenAddressSync(MUSDC_MINT, viewer, true));
      for (let v = 1; v <= Math.max(version, 1); v++) addrs.push(positionAddress(address, viewer, v));
    }
    const readAt = Date.now();
    const infos = await connection.getMultipleAccountsInfo(addrs, "confirmed");
    return { infos, readAt };
  };
  let { infos, readAt } = await read(versionHint);
  if (!infos[0]) return null;
  let m = p.coder.accounts.decode("pinnedMarket", infos[0].data) as PinnedMarketAccount;
  if (m.currentVersion !== versionHint) {
    ({ infos, readAt } = await read(m.currentVersion));
    if (!infos[0]) return null;
    m = p.coder.accounts.decode("pinnedMarket", infos[0].data) as PinnedMarketAccount;
  }
  const version = Math.max(m.currentVersion, 1);
  const decodeRules = (i: number) => (infos[i] ? (p.coder.accounts.decode("rulesVersion", infos[i].data) as RulesAccount) : null);
  // Layout: 0 market, 1 pool, 2 bond, 3 clock, 4 book, 5–6 rules, 7–8 viewer, 9… positions.
  const positions: (PositionAccount | null)[] = [];
  let viewerInfo: MarketView["viewer"] = null;
  if (viewer) {
    viewerInfo = { sol: (infos[7]?.lamports ?? 0) / 1e9, usdc: tokenAmount(infos[8]?.data) };
    for (let v = 1; v <= version; v++) {
      const info = infos[8 + v];
      positions.push(info ? (p.coder.accounts.decode("position", info.data) as PositionAccount) : null);
    }
  }
  return {
    address,
    keys,
    m,
    status: statusOf(m),
    pool: infos[1] ? decodePool(connection, infos[1].data) : null,
    bond: tokenAmount(infos[2]?.data),
    book: tokenAmount(infos[4]?.data),
    chainTs: infos[3] ? clockTs(infos[3].data) : Math.floor(readAt / 1000),
    readAt,
    rules: decodeRules(5),
    prevRules: version > 1 ? decodeRules(6) : null,
    positions,
    viewer: viewerInfo,
  };
}

/** Chain time now, from the last read's clock plus the local time elapsed since. */
export function chainNow(v: Pick<MarketView, "chainTs" | "readAt">): number {
  return v.chainTs + Math.floor((Date.now() - v.readAt) / 1000);
}

/** The pool's YES price in millionths at `now`, as the SDK computes it. */
export function poolPrice(pool: MarketAccount, now: number): number {
  return Math.round(marketState(pool, now).price * PRICE_SCALE);
}

/**
 * The pin the program would freeze if the creator announced now: the
 * program's own time-weighted average, extended to `now` at `price`.
 */
export function pinEstimate(m: PinnedMarketAccount, price: number, now: number): number {
  const ring = m.ring.map((e) => ({ ts: num(e.ts), acc: big(e.acc) }));
  let acc = big(m.acc);
  const lastTs = num(m.lastTs);
  const lastPrice = big(m.lastPrice);
  if (m.ringLen === 0) return price;
  if (now > lastTs) acc += lastPrice * BigInt(now - lastTs);
  const twap = num(m.twapWindowSecs);
  const interval = Math.max(Math.floor(twap / 31), 1);
  let head = m.ringHead;
  let len = m.ringLen;
  if (now - ring[head].ts >= interval) {
    head = (head + 1) % ring.length;
    ring[head] = { ts: now, acc };
    len = Math.min(len + 1, ring.length);
  }
  const target = now - twap;
  let chosen = ring[head];
  for (let i = 0; i < len; i++) {
    const e = ring[(head + ring.length - i) % ring.length];
    chosen = e;
    if (e.ts <= target) break;
  }
  if (chosen.ts >= now) return price;
  return Number((acc - chosen.acc) / BigInt(now - chosen.ts));
}

/** What the bond pays for `shares` at the pin: YES at the pin, NO at 1 − pin. */
export function exitPayment(shares: bigint, yes: boolean, pinYes: bigint): bigint {
  const p = yes ? pinYes : BigInt(PRICE_SCALE) - pinYes;
  return (shares * p) / BigInt(PRICE_SCALE);
}

export interface BuyQuote {
  shares: number;
  /** Average price in millionths per share. */
  avgPrice: number;
  /** The 2% pool fee; half goes to the bond. */
  fee: number;
  minOut: number;
}

/** Exact quote for a routed buy of `amount` raw mUSDC, with a 1% slippage floor. */
export function buyQuote(pool: MarketAccount, yes: boolean, amount: number, now: number): BuyQuote {
  const q = quoteSwap(pool, yes ? "usdcToYes" : "usdcToNo", amount, now);
  return {
    shares: q.out,
    avgPrice: q.out > 0 ? Math.round((amount / q.out) * PRICE_SCALE) : 0,
    fee: q.fee,
    minOut: Math.floor((q.out * 9_900) / 10_000),
  };
}

/** Exact quote for selling shares back to the pool, with a 1% slippage floor. */
export function sellQuote(pool: MarketAccount, yes: boolean, shares: number, now: number) {
  const q = quoteSwap(pool, yes ? "yesToUsdc" : "noToUsdc", shares, now);
  return { out: q.out, minOut: Math.floor((q.out * 9_900) / 10_000) };
}

/**
 * The largest buy (raw mUSDC, floored to the cent) the bond still covers:
 * pinned shares on that side plus the buy's shares must stay within the bond,
 * which also gains the buy's 1% creator fee.
 */
export function coverageMax(v: MarketView, yes: boolean, now: number): number {
  if (!v.pool) return 0;
  const pinned = Number(yes ? big(v.m.pinnedYes) : big(v.m.pinnedNo));
  const room = Number(v.bond) - pinned;
  if (room <= 0) return 0;
  const ok = (a: number) => quoteSwap(v.pool!, yes ? "usdcToYes" : "usdcToNo", a, now).out <= room + Math.floor(a / 100);
  // A share costs at most 1 mUSDC, so a buy of `a` yields at least 0.98a shares
  // and adds a/100 to the bond: nothing above room / 0.97 can fit. Searching
  // only below that bound also keeps clear of the quote's float limits, where
  // very large amounts stop returning more shares.
  let lo = 0;
  let hi = Math.ceil(room / 0.97) + 1;
  if (ok(hi)) return Math.floor(hi / 10_000) * 10_000;
  for (let i = 0; i < 60; i++) {
    const mid = Math.floor((lo + hi) / 2);
    if (ok(mid)) lo = mid;
    else hi = mid;
  }
  return Math.floor(lo / 10_000) * 10_000;
}

/** The mUSDC a NO buy needs to bring the pool's YES price down to `target` (millionths). */
export function amountToPushYesTo(pool: MarketAccount, target: number, now: number): number {
  const s = marketState(pool, now);
  const after = (a: number) => {
    const out = quoteSwap(pool, "usdcToNo", a, now).out;
    return capitalPhi((s.y - s.x - out) / s.lEff) * PRICE_SCALE;
  };
  if (after(0) <= target) return 0;
  let lo = 0;
  let hi = 10_000_000_000;
  for (let i = 0; i < 60; i++) {
    const mid = Math.floor((lo + hi) / 2);
    if (after(mid) > target) lo = mid;
    else hi = mid;
  }
  return Math.ceil(hi / 10_000) * 10_000;
}
