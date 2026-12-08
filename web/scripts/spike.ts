// Devnet end-to-end check of the program-owned market: create (the program's
// PDA is the pm-AMM market's authority), routed buy, recorded price against
// the SDK's math (within 0.0001), resolve through the PDA, claim, withdraw.
// Uses the team's creator and market-maker wallets; a market lasts 6 minutes.
// Usage: npm run spike
import { Connection, Keypair, PublicKey, Transaction, sendAndConfirmTransaction, type TransactionInstruction } from "@solana/web3.js";
import { getAssociatedTokenAddressSync } from "@solana/spl-token";
import { PmAmmClient } from "@pm-amm/sdk";
import bs58 from "bs58";
import { marketState } from "../lib/vendor/pm-amm/pm-amm-helpers.ts";
import {
  claimIx,
  createMarketIxs,
  depositAndOpenIxs,
  buyIxs,
  KIND_STANDARD,
  marketKeys,
  MUSDC_MINT,
  OUTCOME_YES,
  PM_AMM_PROGRAM_ID,
  pmAmmContext,
  positionAddress,
  PRICE_SCALE,
  program,
  publishRulesIx,
  resolveIxs,
  SIDE_YES,
  withdrawBondIx,
} from "../lib/pinned.ts";

const rpc = process.env.RPC_URL || "https://api.devnet.solana.com";
const secret = (name: string) => {
  const v = process.env[name];
  if (!v) throw new Error(`${name} is not set (see .env.example)`);
  return Keypair.fromSecretKey(bs58.decode(v));
};
const creator = secret("CREATOR_SECRET_KEY");
const trader = secret("MARKET_MAKER_SECRET_KEY");
const connection = new Connection(rpc, "confirmed");
const p = program(connection);
const ctx = pmAmmContext(connection);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const pm = PmAmmClient.readOnly(connection, PM_AMM_PROGRAM_ID, MUSDC_MINT);
const link = (sig: string) => `https://explorer.solana.com/tx/${sig}?cluster=devnet`;

async function send(label: string, ixs: TransactionInstruction[], signer: Keypair): Promise<string> {
  const sig = await sendAndConfirmTransaction(connection, new Transaction().add(...ixs), [signer], {
    commitment: "confirmed",
  });
  console.log(`${label.padEnd(10)} ${link(sig)}`);
  return sig;
}

async function chainTime(): Promise<number> {
  const slot = await connection.getSlot("confirmed");
  return (await connection.getBlockTime(slot)) ?? Math.floor(Date.now() / 1000);
}

const marketId = BigInt(`0x${Buffer.from(crypto.getRandomValues(new Uint8Array(6))).toString("hex")}`);
const k = marketKeys(marketId);
const now = await chainTime();
const endTs = now + 360;
console.log(`market id ${marketId}, pinned ${k.pinned.toBase58()}, pm-AMM ${k.pmMarket.toBase58()}`);

await send(
  "create",
  await createMarketIxs(p, creator.publicKey, {
    marketId,
    endTs,
    name: "Pinned Terms devnet check",
    seedPriceBps: 6_000,
    bond: 20_000_000n,
    exitWindowSecs: 60,
    twapWindowSecs: 60,
    kind: KIND_STANDARD,
    judge: PublicKey.default,
  }),
  creator,
);
await send(
  "rules",
  [await publishRulesIx(p, creator.publicKey, k, ["Resolves YES when this check runs to completion.", "Settled by the team's script."])],
  creator,
);
await send("open", await depositAndOpenIxs(p, ctx, creator.publicKey, k, 20_000_000n), creator);

const market = await pm.fetchMarket(k.pmMarket);
if (!market) throw new Error("pm-AMM market not found");
console.log(`authority  ${market.authority.toBase58()} (program PDA ${k.authority.toBase58()}): ${market.authority.equals(k.authority) ? "match" : "MISMATCH"}`);
if (!market.authority.equals(k.authority)) process.exit(1);

// A pm-AMM pool refuses swaps (InsufficientVault) in the same second as its
// first deposit; a few seconds later they go through. Wait for the clock to move.
const opened = (await connection.getBlockTime(await connection.getSlot("confirmed")))!;
while ((await connection.getBlockTime(await connection.getSlot("confirmed")))! <= opened + 1) await sleep(500);
await send("buy", await buyIxs(p, trader.publicKey, k, 1, SIDE_YES, 5_000_000n, 0n), trader);

const after = await pm.fetchMarket(k.pmMarket);
const pinned = await p.account.pinnedMarket.fetch(k.pinned);
const recorded = pinned.lastPrice.toNumber() / PRICE_SCALE;
const sdk = marketState(after!).price;
const diff = Math.abs(recorded - sdk);
console.log(`price      recorded ${recorded.toFixed(6)}, SDK marketState ${sdk.toFixed(6)}, difference ${diff.toExponential(2)} (limit 1e-4): ${diff <= 1e-4 ? "pass" : "FAIL"}`);
if (diff > 1e-4) process.exit(1);
const bond = await connection.getTokenAccountBalance(k.bond);
console.log(`bond       ${bond.value.uiAmountString} mUSDC (20 posted + the creator's half of the buy's 2% fee)`);

const wait = endTs - (await chainTime()) + 5;
if (wait > 0) {
  console.log(`waiting    ${wait}s for the market's end time`);
  await new Promise((r) => setTimeout(r, wait * 1000));
}
while ((await chainTime()) < endTs) await new Promise((r) => setTimeout(r, 3000));

await send("resolve", await resolveIxs(p, creator.publicKey, k, 1, OUTCOME_YES, 0), creator);
const resolved = await pm.fetchMarket(k.pmMarket);
console.log(`pm-AMM     resolved=${resolved?.resolved} winningSide=${resolved?.winningSide}`);

const position = await p.account.position.fetch(positionAddress(k.pinned, trader.publicKey, 1));
const traderAta = getAssociatedTokenAddressSync(MUSDC_MINT, trader.publicKey);
const claimSig = await send("claim", [await claimIx(p, trader.publicKey, k, 1)], trader);
// Read the change from the claim transaction itself: the same wallet may trade
// elsewhere meanwhile, so its balance before and after can differ for other reasons.
const claimTx = await connection.getTransaction(claimSig, { commitment: "confirmed", maxSupportedTransactionVersion: 0 });
const keys = claimTx!.transaction.message.staticAccountKeys;
const ataIndex = keys.findIndex((key) => key.equals(traderAta));
const amountAt = (list: { accountIndex: number; uiTokenAmount: { amount: string } }[] | null | undefined) => BigInt(list?.find((b) => b.accountIndex === ataIndex)?.uiTokenAmount.amount ?? "0");
const gained = amountAt(claimTx!.meta!.postTokenBalances) - amountAt(claimTx!.meta!.preTokenBalances);
console.log(`claim      paid ${gained} raw units for ${position.yes.toString()} YES shares: ${gained.toString() === position.yes.toString() ? "pass" : "FAIL"}`);

await send("withdraw", [await withdrawBondIx(p, creator.publicKey, k)], creator);
const book = await connection.getTokenAccountBalance(k.bookCollateral);
console.log(`book       ${book.value.amount} raw units left after claims and withdrawal`);
