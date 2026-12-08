// Client for the pinned_terms program: addresses, account reads and
// instruction builders. Shared by the web app, its route handlers and the team
// scripts, so it uses only syntax Node can run directly (no enums).
import { Program, type Provider } from "@anchor-lang/core";
import BN from "bn.js";
import {
  ComputeBudgetProgram,
  Connection,
  PublicKey,
  SystemProgram,
  SYSVAR_RENT_PUBKEY,
  type TransactionInstruction,
} from "@solana/web3.js";
import {
  createAssociatedTokenAccountIdempotentInstruction,
  getAssociatedTokenAddressSync,
  TOKEN_PROGRAM_ID,
} from "@solana/spl-token";
import { buildDepositLiquidity, buildSwap, type IxContext, PmAmmClient, PROTOCOL_DAO } from "@pm-amm/sdk";
import { IDL } from "./idl/idl.ts";
import type { PinnedTerms } from "./idl/pinned_terms.ts";

export const PROGRAM_ID = new PublicKey(process.env.NEXT_PUBLIC_PROGRAM_ID || IDL.address);
export const PM_AMM_PROGRAM_ID = new PublicKey(
  process.env.NEXT_PUBLIC_PM_AMM_PROGRAM_ID || "GV1FMGHRYBjQLaghE5fnGuYCuCcpdt3GD5xEX3TwN16y",
);
export const MUSDC_MINT = new PublicKey(
  process.env.NEXT_PUBLIC_MUSDC_MINT || "3WQ8hCqTNwjrh8WzE2XyoZoUrd1miPcwWfMkmFPUMEWZ",
);
export const METAPLEX_PROGRAM_ID = new PublicKey("metaqbxxUerdq28cj1RbAWkYQm3ybzjb6a8bt518x1s");

/** Prices are stored in millionths of 1 mUSDC per share. */
export const PRICE_SCALE = 1_000_000;
export const SIDE_YES = 0;
export const SIDE_NO = 1;
export const OUTCOME_YES = 1;
export const OUTCOME_NO = 2;
export const KIND_STANDARD = 0;
export const KIND_JUDGE = 1;
export const KIND_SHOWCASE = 2;
/**
 * Compute limit for transactions that call the pm-AMM. Its fixed-point curve
 * math varies with the pool: a routed buy used 322k units on a week-long pool
 * and 660k on a six-minute one, and a first deposit at a 60% seed about 570k.
 * Without a priority fee the limit doesn't change the fee, so ask for the maximum.
 */
export const SWAP_COMPUTE_UNITS = 1_400_000;

const enc = (s: string) => new TextEncoder().encode(s);

function u64le(n: bigint): Uint8Array {
  const b = new Uint8Array(8);
  new DataView(b.buffer).setBigUint64(0, n, true);
  return b;
}

function u16le(n: number): Uint8Array {
  const b = new Uint8Array(2);
  new DataView(b.buffer).setUint16(0, n, true);
  return b;
}

const pda = (seeds: Uint8Array[], program: PublicKey) => PublicKey.findProgramAddressSync(seeds, program)[0];

/** Every address a pinned market uses, derived from its numeric id. */
export interface MarketKeys {
  marketId: bigint;
  pinned: PublicKey;
  authority: PublicKey;
  book: PublicKey;
  pmMarket: PublicKey;
  yesMint: PublicKey;
  noMint: PublicKey;
  vault: PublicKey;
  yesMetadata: PublicKey;
  noMetadata: PublicKey;
  bond: PublicKey;
  bookCollateral: PublicKey;
  bookYes: PublicKey;
  bookNo: PublicKey;
  dao: PublicKey;
}

export function marketKeys(marketId: bigint): MarketKeys {
  const id = u64le(marketId);
  const pinned = pda([enc("pinned"), id], PROGRAM_ID);
  const authority = pda([enc("authority"), pinned.toBytes()], PROGRAM_ID);
  const book = pda([enc("book"), pinned.toBytes()], PROGRAM_ID);
  const pmMarket = pda([enc("market"), id], PM_AMM_PROGRAM_ID);
  const yesMint = pda([enc("yes_mint"), pmMarket.toBytes()], PM_AMM_PROGRAM_ID);
  const noMint = pda([enc("no_mint"), pmMarket.toBytes()], PM_AMM_PROGRAM_ID);
  const vault = pda([enc("vault"), pmMarket.toBytes()], PM_AMM_PROGRAM_ID);
  const metadata = (mint: PublicKey) =>
    pda([enc("metadata"), METAPLEX_PROGRAM_ID.toBytes(), mint.toBytes()], METAPLEX_PROGRAM_ID);
  const ata = (owner: PublicKey, mint: PublicKey) => getAssociatedTokenAddressSync(mint, owner, true);
  return {
    marketId,
    pinned,
    authority,
    book,
    pmMarket,
    yesMint,
    noMint,
    vault,
    yesMetadata: metadata(yesMint),
    noMetadata: metadata(noMint),
    bond: ata(authority, MUSDC_MINT),
    bookCollateral: ata(book, MUSDC_MINT),
    bookYes: ata(book, yesMint),
    bookNo: ata(book, noMint),
    dao: ata(PROTOCOL_DAO, MUSDC_MINT),
  };
}

export function rulesAddress(pinned: PublicKey, version: number): PublicKey {
  return pda([enc("rules"), pinned.toBytes(), u16le(version)], PROGRAM_ID);
}

export function positionAddress(pinned: PublicKey, owner: PublicKey, version: number): PublicKey {
  return pda([enc("position"), pinned.toBytes(), owner.toBytes(), u16le(version)], PROGRAM_ID);
}

/** A judge's market id: the first 8 bytes (little-endian) of SHA-256("judge" ‖ burner key). */
export async function judgeMarketId(burner: PublicKey): Promise<bigint> {
  const data = new Uint8Array([...enc("judge"), ...burner.toBytes()]);
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", data));
  return new DataView(digest.buffer).getBigUint64(0, true);
}

/** SHA-256 over the clause set: each clause as a 4-byte little-endian length, then its UTF-8 bytes. */
export async function clausesHash(clauses: string[]): Promise<Uint8Array> {
  const parts: number[] = [];
  for (const c of clauses) {
    const bytes = enc(c);
    parts.push(...u32le(bytes.length), ...bytes);
  }
  return new Uint8Array(await crypto.subtle.digest("SHA-256", new Uint8Array(parts)));
}

function u32le(n: number): Uint8Array {
  const b = new Uint8Array(4);
  new DataView(b.buffer).setUint32(0, n, true);
  return b;
}

export function program(connection: Connection): Program<PinnedTerms> {
  return new Program<PinnedTerms>({ ...IDL, address: PROGRAM_ID.toBase58() }, { connection } as Provider);
}

export function pmAmmContext(connection: Connection): IxContext {
  return PmAmmClient.readOnly(connection, PM_AMM_PROGRAM_ID, MUSDC_MINT).ctx;
}

const computeLimit = (units = SWAP_COMPUTE_UNITS) => ComputeBudgetProgram.setComputeUnitLimit({ units });
const ataIdempotent = (payer: PublicKey, owner: PublicKey, mint: PublicKey) =>
  createAssociatedTokenAccountIdempotentInstruction(payer, getAssociatedTokenAddressSync(mint, owner, true), owner, mint);

export interface CreateMarketArgs {
  marketId: bigint;
  endTs: number;
  name: string;
  seedPriceBps: number;
  bond: bigint;
  exitWindowSecs: number;
  twapWindowSecs: number;
  kind: number;
  judge: PublicKey;
}

/** Bond account, then the market: the program's PDA creates and owns the pm-AMM market. */
export async function createMarketIxs(p: Program<PinnedTerms>, creator: PublicKey, a: CreateMarketArgs) {
  const k = marketKeys(a.marketId);
  const ix = await p.methods
    .createMarket({
      marketId: new BN(a.marketId.toString()),
      endTs: new BN(a.endTs),
      name: a.name,
      seedPriceBps: a.seedPriceBps,
      bond: new BN(a.bond.toString()),
      exitWindowSecs: new BN(a.exitWindowSecs),
      twapWindowSecs: new BN(a.twapWindowSecs),
      kind: a.kind,
      judge: a.judge,
    })
    .accountsStrict({
      creator,
      pinnedMarket: k.pinned,
      authority: k.authority,
      pmMarket: k.pmMarket,
      collateralMint: MUSDC_MINT,
      yesMint: k.yesMint,
      noMint: k.noMint,
      vault: k.vault,
      yesMetadata: k.yesMetadata,
      noMetadata: k.noMetadata,
      tokenMetadataProgram: METAPLEX_PROGRAM_ID,
      bond: k.bond,
      creatorCollateral: getAssociatedTokenAddressSync(MUSDC_MINT, creator),
      pmAmmProgram: PM_AMM_PROGRAM_ID,
      tokenProgram: TOKEN_PROGRAM_ID,
      systemProgram: SystemProgram.programId,
      rent: SYSVAR_RENT_PUBKEY,
    })
    .instruction();
  return [computeLimit(), ataIdempotent(creator, k.authority, MUSDC_MINT), ix];
}

export async function publishRulesIx(p: Program<PinnedTerms>, creator: PublicKey, k: MarketKeys, clauses: string[]) {
  return p.methods
    .publishRules(clauses)
    .accountsStrict({
      creator,
      pinnedMarket: k.pinned,
      rules: rulesAddress(k.pinned, 1),
      systemProgram: SystemProgram.programId,
    })
    .instruction();
}

/** The creator's liquidity goes straight to the pool (any signer may deposit), then the market opens. */
export async function depositAndOpenIxs(
  p: Program<PinnedTerms>,
  ctx: IxContext,
  creator: PublicKey,
  k: MarketKeys,
  liquidity: bigint,
): Promise<TransactionInstruction[]> {
  const deposit = await buildDepositLiquidity(ctx, { signer: creator, market: k.pmMarket, amount: liquidity });
  const open = await p.methods
    .openMarket()
    .accountsStrict({
      creator,
      pinnedMarket: k.pinned,
      pmMarket: k.pmMarket,
      book: k.book,
      bookCollateral: k.bookCollateral,
      bookYes: k.bookYes,
      bookNo: k.bookNo,
    })
    .instruction();
  return [
    computeLimit(),
    deposit,
    ataIdempotent(creator, k.book, MUSDC_MINT),
    ataIdempotent(creator, k.book, k.yesMint),
    ataIdempotent(creator, k.book, k.noMint),
    open,
  ];
}

function route(k: MarketKeys) {
  return {
    pmMarket: k.pmMarket,
    collateralMint: MUSDC_MINT,
    yesMint: k.yesMint,
    noMint: k.noMint,
    vault: k.vault,
    book: k.book,
    bookCollateral: k.bookCollateral,
    bookYes: k.bookYes,
    bookNo: k.bookNo,
    daoCollateral: k.dao,
    bond: k.bond,
    pmAmmProgram: PM_AMM_PROGRAM_ID,
    tokenProgram: TOKEN_PROGRAM_ID,
  };
}

/** A routed buy: the shares go to the trader's position for the current rules version. */
export async function buyIxs(
  p: Program<PinnedTerms>,
  trader: PublicKey,
  k: MarketKeys,
  currentVersion: number,
  side: number,
  usdcIn: bigint,
  minOut: bigint,
) {
  const ix = await p.methods
    .buy(side, new BN(usdcIn.toString()), new BN(minOut.toString()))
    .accountsStrict({
      trader,
      pinnedMarket: k.pinned,
      position: positionAddress(k.pinned, trader, currentVersion),
      traderCollateral: getAssociatedTokenAddressSync(MUSDC_MINT, trader),
      route: route(k),
      systemProgram: SystemProgram.programId,
    })
    .instruction();
  return [computeLimit(), ix];
}

export async function sellIxs(
  p: Program<PinnedTerms>,
  trader: PublicKey,
  k: MarketKeys,
  version: number,
  side: number,
  shares: bigint,
  minOut: bigint,
) {
  const ix = await p.methods
    .sell(side, new BN(shares.toString()), new BN(minOut.toString()))
    .accountsStrict({
      trader,
      pinnedMarket: k.pinned,
      position: positionAddress(k.pinned, trader, version),
      traderCollateral: getAssociatedTokenAddressSync(MUSDC_MINT, trader),
      route: route(k),
    })
    .instruction();
  return [computeLimit(), ix];
}

export async function samplePriceIx(p: Program<PinnedTerms>, k: MarketKeys) {
  return p.methods.samplePrice().accountsStrict({ pinnedMarket: k.pinned, pmMarket: k.pmMarket }).instruction();
}

export async function announceAmendmentIx(
  p: Program<PinnedTerms>,
  creator: PublicKey,
  k: MarketKeys,
  currentVersion: number,
  clauseIndex: number,
  text: string,
  reason: string,
) {
  return p.methods
    .announceAmendment(clauseIndex, text, reason)
    .accountsStrict({
      creator,
      pinnedMarket: k.pinned,
      prevRules: rulesAddress(k.pinned, currentVersion),
      newRules: rulesAddress(k.pinned, currentVersion + 1),
      pmMarket: k.pmMarket,
      bond: k.bond,
      systemProgram: SystemProgram.programId,
    })
    .instruction();
}

export async function exitIx(
  p: Program<PinnedTerms>,
  holder: PublicKey,
  k: MarketKeys,
  version: number,
  side: number,
  shares: bigint,
) {
  return p.methods
    .exit(side, new BN(shares.toString()))
    .accountsStrict({
      holder,
      pinnedMarket: k.pinned,
      position: positionAddress(k.pinned, holder, version),
      authority: k.authority,
      bond: k.bond,
      holderCollateral: getAssociatedTokenAddressSync(MUSDC_MINT, holder),
      tokenProgram: TOKEN_PROGRAM_ID,
    })
    .instruction();
}

export async function topUpBondIx(p: Program<PinnedTerms>, creator: PublicKey, k: MarketKeys, amount: bigint) {
  return p.methods
    .topUpBond(new BN(amount.toString()))
    .accountsStrict({
      creator,
      pinnedMarket: k.pinned,
      authority: k.authority,
      bond: k.bond,
      creatorCollateral: getAssociatedTokenAddressSync(MUSDC_MINT, creator),
      tokenProgram: TOKEN_PROGRAM_ID,
    })
    .instruction();
}

export async function resolveIxs(
  p: Program<PinnedTerms>,
  creator: PublicKey,
  k: MarketKeys,
  currentVersion: number,
  outcome: number,
  clauseIndex: number,
) {
  const ix = await p.methods
    .resolve(outcome, clauseIndex)
    .accountsStrict({
      creator,
      pinnedMarket: k.pinned,
      rules: rulesAddress(k.pinned, currentVersion),
      authority: k.authority,
      pmMarket: k.pmMarket,
      collateralMint: MUSDC_MINT,
      yesMint: k.yesMint,
      noMint: k.noMint,
      vault: k.vault,
      book: k.book,
      bookYes: k.bookYes,
      bookNo: k.bookNo,
      bookCollateral: k.bookCollateral,
      pmAmmProgram: PM_AMM_PROGRAM_ID,
      tokenProgram: TOKEN_PROGRAM_ID,
    })
    .instruction();
  return [computeLimit(), ix];
}

export async function claimIx(p: Program<PinnedTerms>, holder: PublicKey, k: MarketKeys, version: number) {
  return p.methods
    .claim()
    .accountsStrict({
      holder,
      pinnedMarket: k.pinned,
      position: positionAddress(k.pinned, holder, version),
      book: k.book,
      bookCollateral: k.bookCollateral,
      holderCollateral: getAssociatedTokenAddressSync(MUSDC_MINT, holder),
      tokenProgram: TOKEN_PROGRAM_ID,
    })
    .instruction();
}

export async function withdrawBondIx(p: Program<PinnedTerms>, creator: PublicKey, k: MarketKeys) {
  return p.methods
    .withdrawBond()
    .accountsStrict({
      creator,
      pinnedMarket: k.pinned,
      authority: k.authority,
      bond: k.bond,
      book: k.book,
      bookCollateral: k.bookCollateral,
      creatorCollateral: getAssociatedTokenAddressSync(MUSDC_MINT, creator),
      tokenProgram: TOKEN_PROGRAM_ID,
      systemProgram: SystemProgram.programId,
    })
    .instruction();
}

/**
 * A direct pm-AMM swap (not routed through the book), as the team's market
 * maker trades after an amendment. The creator's fee share still lands in the
 * bond, since the pm-AMM pays it to the market authority's mUSDC account.
 */
export async function directSwapIxs(
  ctx: IxContext,
  trader: PublicKey,
  k: MarketKeys,
  direction: "usdcToYes" | "usdcToNo",
  amountIn: bigint,
  minOut: bigint,
) {
  const swap = await buildSwap(ctx, {
    signer: trader,
    market: k.pmMarket,
    direction,
    amountIn,
    minOutput: minOut,
    creatorAuthority: k.authority,
  });
  return [
    computeLimit(),
    ataIdempotent(trader, trader, k.yesMint),
    ataIdempotent(trader, trader, k.noMint),
    swap,
  ];
}

/** Formats a price in millionths as cents with one decimal, e.g. 617000 → "61.7". */
export function cents(priceMillionths: number): string {
  return (priceMillionths / 10_000).toFixed(1);
}

/** Formats a 6-decimal amount with two decimals, e.g. 9_930_000n → "9.93". */
export function musdc(raw: bigint | number): string {
  return (Number(raw) / 1_000_000).toFixed(2);
}
