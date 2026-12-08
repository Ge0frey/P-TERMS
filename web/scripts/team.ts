// Team operations (SC6), signed by the team wallets in the environment:
//   create-market --template showcase|judge [options]
//   amend <market> [--clause N --text "…" --reason "…"]
//   trade <market> yes|no <mUSDC> [--wallet maker|funder|creator] [--direct]
//   resolve <market> yes|no <clause number>
//   withdraw-bond <market>
//   exit <market> [--wallet maker|funder|creator]   (every exitable position, at the pin)
//   claim <market> [--wallet maker|funder|creator]  (every position, after resolution)
//   coinbase <market>   (Coinbase SOL-USD one-minute candles from the opening to the end)
//   golden-path [--base URL]   (J1 through the deployed routes with a new wallet; prints its links)
//   move <mUSDC> --from maker|funder|creator --to maker|funder|creator   (play money between team wallets; --sol moves devnet SOL)
//   stats [--since ISO-date]   (devnet activity from the program's events, the team's wallets counted apart)
//   resolve-judge-markets [--send]   (each ended judge market by its clause 1 in force, from Coinbase candles; a dry run without --send)
// Each step prints its explorer link. A failure prints the program error's
// name and exits with status 1.
import { type ConfirmedSignatureInfo, Keypair, LAMPORTS_PER_SOL, PublicKey, SystemProgram, type TransactionInstruction } from "@solana/web3.js";
import { EventParser } from "@anchor-lang/core";
import { explorerTx } from "../lib/config.ts";
import { createTransferCheckedInstruction, getAssociatedTokenAddressSync } from "@solana/spl-token";
import { sendIxs, TxError } from "../lib/send.ts";
import { balances, serverConnection, teamKey } from "../lib/server/team.ts";
import {
  KIND_JUDGE,
  KIND_SHOWCASE,
  KIND_STANDARD,
  OUTCOME_NO,
  MUSDC_MINT,
  OUTCOME_YES,
  PROGRAM_ID,
  SIDE_NO,
  SIDE_YES,
  announceAmendmentIx,
  buyIxs,
  claimIx,
  createMarketIxs,
  depositAndOpenIxs,
  directSwapIxs,
  exitIx,
  judgeMarketId,
  marketKeys,
  pmAmmContext,
  program,
  publishRulesIx,
  resolveIxs,
  rulesAddress,
  samplePriceIx,
  withdrawBondIx,
} from "../lib/pinned.ts";
import { type MarketView, buyQuote, chainNow, exitPayment, loadMarket, poolPrice } from "../lib/market.ts";
import {
  JUDGE_AMENDED_CLAUSE,
  JUDGE_BOND,
  JUDGE_CLAUSE_INDEX,
  JUDGE_END_TS,
  JUDGE_EXIT_WINDOW_SECS,
  JUDGE_LIQUIDITY,
  JUDGE_REASON,
  JUDGE_SEED_PRICE_BPS,
  JUDGE_TWAP_WINDOW_SECS,
  SHOWCASE_DURATION_SECS,
  SHOWCASE_EXIT_WINDOW_SECS,
  SHOWCASE_REASON,
  SHOWCASE_TWAP_WINDOW_SECS,
  judgeTemplate,
  showcaseTemplate,
} from "../lib/template.ts";
import { centsFmt, sharesFmt, usdcFmt, utcDateTime } from "../lib/format.ts";
import { type Bar, barsFromCoinbase, judgeOutcome } from "../lib/resolution.ts";

const connection = serverConnection();
const p = program(connection);
const [command, ...argv] = process.argv.slice(2);

const flags = new Map<string, string | true>();
const positional: string[] = [];
for (let i = 0; i < argv.length; i++) {
  const a = argv[i];
  if (a.startsWith("--")) {
    const next = argv[i + 1];
    if (next === undefined || next.startsWith("--")) flags.set(a.slice(2), true);
    else flags.set(a.slice(2), argv[++i]);
  } else positional.push(a);
}
const flag = (name: string) => {
  const v = flags.get(name);
  return typeof v === "string" ? v : undefined;
};

class UsageError extends Error {}

function marketArg(): PublicKey {
  const s = positional[0];
  try {
    return new PublicKey(s ?? "");
  } catch {
    throw new UsageError(`${command} needs a market address (the PinnedMarket account), got "${s ?? ""}"`);
  }
}

function amountArg(s: string | undefined, what: string): bigint {
  if (!s || !/^\d+(\.\d{1,6})?$/.test(s)) throw new UsageError(`${what} must be an amount in mUSDC, like 10 or 2.5`);
  const [whole, frac = ""] = s.split(".");
  return BigInt(whole) * 1_000_000n + BigInt(frac.padEnd(6, "0"));
}

function sideArg(s: string | undefined): boolean {
  if (s === "yes") return true;
  if (s === "no") return false;
  throw new UsageError(`the side must be yes or no, got "${s ?? ""}"`);
}

async function step(label: string, ixs: TransactionInstruction[], signers: Keypair[]): Promise<string> {
  process.stdout.write(`${label.padEnd(10)} sending…`);
  const sig = await sendIxs(connection, ixs, signers);
  process.stdout.write(`\r${label.padEnd(10)} ${explorerTx(sig)}\n`);
  return sig;
}

async function market(address: PublicKey, viewer: PublicKey | null = null): Promise<MarketView> {
  const v = await loadMarket(connection, address, viewer);
  if (!v) throw new UsageError(`no Pinned Terms market at ${address.toBase58()}`);
  return v;
}

/** Waits until the chain clock passes `ts`. */
async function waitForChain(ts: number) {
  for (;;) {
    const t = await connection.getBlockTime(await connection.getSlot("confirmed"));
    if (t !== null && t > ts) return;
    await new Promise((r) => setTimeout(r, 1000));
  }
}

async function createMarket() {
  const template = flag("template");
  const creator = teamKey("CREATOR_SECRET_KEY");
  const now = (await connection.getBlockTime(await connection.getSlot("confirmed")))!;
  const threshold = Number(flag("threshold") ?? judgeTemplate(process.env.JUDGE_TEMPLATE).threshold);
  let id: bigint;
  let endTs: number;
  let kind: number;
  let judge = PublicKey.default;
  let question: string;
  let clauses: string[];
  if (template === "judge") {
    const j = flag("judge");
    if (!j) throw new UsageError("--template judge needs --judge <burner public key>");
    judge = new PublicKey(j);
    id = await judgeMarketId(judge);
    endTs = JUDGE_END_TS;
    kind = KIND_JUDGE;
    ({ question, clauses } = judgeTemplate(process.env.JUDGE_TEMPLATE));
  } else if (template === "showcase") {
    id = BigInt(Math.floor(Math.random() * 2 ** 48));
    endTs = now + Number(flag("end-in") ?? SHOWCASE_DURATION_SECS);
    // --kind standard makes a plain market anyone can trade in the app (for tests).
    kind = flag("kind") === "standard" ? KIND_STANDARD : KIND_SHOWCASE;
    ({ question, clauses } = showcaseTemplate(threshold, endTs));
  } else {
    throw new UsageError("--template must be showcase or judge");
  }
  const showcase = template === "showcase";
  const k = marketKeys(id);
  const bond = flag("bond") ? amountArg(flag("bond"), "--bond") : JUDGE_BOND;
  const liquidity = flag("liquidity") ? amountArg(flag("liquidity"), "--liquidity") : JUDGE_LIQUIDITY;
  console.log(`market     ${k.pinned.toBase58()} (pm-AMM ${k.pmMarket.toBase58()})`);
  console.log(`question   ${question}`);
  console.log(`ends       ${utcDateTime(endTs)}`);
  await step(
    "create",
    await createMarketIxs(p, creator.publicKey, {
      marketId: id,
      endTs,
      name: question,
      seedPriceBps: JUDGE_SEED_PRICE_BPS,
      bond,
      exitWindowSecs: Number(flag("window") ?? (showcase ? SHOWCASE_EXIT_WINDOW_SECS : JUDGE_EXIT_WINDOW_SECS)),
      twapWindowSecs: Number(flag("twap") ?? (showcase ? SHOWCASE_TWAP_WINDOW_SECS : JUDGE_TWAP_WINDOW_SECS)),
      kind,
      judge,
    }),
    [creator],
  );
  await step("rules", [await publishRulesIx(p, creator.publicKey, k, clauses)], [creator]);
  await step("open", await depositAndOpenIxs(p, pmAmmContext(connection), creator.publicKey, k, liquidity), [creator]);
  console.log(`app        /m/${k.pinned.toBase58()}`);
}

async function amend() {
  const v = await market(marketArg());
  const creator = teamKey("CREATOR_SECRET_KEY");
  const clause = flag("clause") ? Number(flag("clause")) - 1 : JUDGE_CLAUSE_INDEX;
  let text = flag("text");
  let reason = flag("reason");
  if (!text) {
    if (v.m.kind === KIND_JUDGE) text = JUDGE_AMENDED_CLAUSE;
    else text = showcaseTemplate(0, Number(v.m.endTs.toString())).amendedClause;
  }
  reason ??= v.m.kind === KIND_JUDGE ? JUDGE_REASON : SHOWCASE_REASON;
  const version = v.m.currentVersion;
  console.log(`amend      clause ${clause + 1}, v${version} → v${version + 1}: ${text}`);
  await step("announce", [await announceAmendmentIx(p, creator.publicKey, v.keys, version, clause, text, reason)], [creator]);
  const after = await market(v.address);
  console.log(`pin        ${centsFmt(Number(after.m.pinYes.toString()))}¢ for v${version} holders; window open until ${utcDateTime(Number(after.m.windowEnd.toString()))}`);
}

function walletArg(fallback = "maker", option = "wallet"): { who: string; wallet: Keypair } {
  const who = flag(option) ?? fallback;
  const name = who === "maker" ? "MARKET_MAKER_SECRET_KEY" : who === "funder" ? "FUNDER_SECRET_KEY" : who === "creator" ? "CREATOR_SECRET_KEY" : null;
  if (!name) throw new UsageError("--wallet must be maker, funder or creator");
  return { who, wallet: teamKey(name) };
}

async function trade() {
  const v = await market(marketArg());
  const yes = sideArg(positional[1]);
  const amount = amountArg(positional[2], "the amount");
  const { who, wallet } = walletArg();
  const now = chainNow(v);
  if (flags.has("direct")) {
    // A trade on the public pool, not through the book: no position, no pin.
    const ixs = await directSwapIxs(pmAmmContext(connection), wallet.publicKey, v.keys, yes ? "usdcToYes" : "usdcToNo", amount, 0n);
    ixs.push(await samplePriceIx(p, v.keys));
    await step("swap", ixs, [wallet]);
  } else {
    const q = buyQuote(v.pool!, yes, Number(amount), now);
    const version = v.m.currentVersion;
    const held = async () => {
      const pos = (await market(v.address, wallet.publicKey)).positions[version - 1];
      return pos ? BigInt((yes ? pos.yes : pos.no).toString()) : 0n;
    };
    const before = await held();
    await step("buy", await buyIxs(p, wallet.publicKey, v.keys, version, yes ? SIDE_YES : SIDE_NO, amount, BigInt(q.minOut)), [wallet]);
    const minted = (await held()) - before;
    console.log(`position   +${sharesFmt(minted)} ${yes ? "YES" : "NO"} under v${version} (${who})`);
  }
  const after = await market(v.address);
  console.log(`price      YES ${centsFmt(poolPrice(after.pool!, chainNow(after)))}¢`);
}

async function resolve() {
  const v = await market(marketArg());
  const yes = sideArg(positional[1]);
  const clauseNumber = Number(positional[2]);
  const rules = v.rules;
  if (!rules || !Number.isInteger(clauseNumber) || clauseNumber < 1 || clauseNumber > rules.clauses.length) {
    throw new UsageError(`cite a clause of v${v.m.currentVersion} by number, 1 to ${rules?.clauses.length ?? "?"}`);
  }
  const end = Number(v.m.endTs.toString());
  const windowEnd = Number(v.m.windowEnd.toString());
  const after = Math.max(end, v.m.windowVersion > 0 ? windowEnd : 0);
  if (chainNow(v) <= after) {
    if (!flags.has("wait")) throw new UsageError(`the market can be resolved after ${utcDateTime(after)} (end time and any exit window); add --wait to wait for it`);
    console.log(`waiting    until ${utcDateTime(after)} chain time`);
    await waitForChain(after);
  }
  console.log(`cites      clause ${clauseNumber} of v${rules.version}: ${rules.clauses[clauseNumber - 1]}`);
  const creator = teamKey("CREATOR_SECRET_KEY");
  await step("resolve", await resolveIxs(p, creator.publicKey, v.keys, v.m.currentVersion, yes ? OUTCOME_YES : OUTCOME_NO, clauseNumber - 1), [creator]);
  const r = await market(v.address);
  console.log(`pm-AMM     resolved=${r.pool?.resolved} · winning side ${r.pool?.winningSide} · status ${r.status}`);
  const book = await connection.getTokenAccountBalance(r.keys.bookCollateral, "confirmed");
  console.log(`book       ${usdcFmt(BigInt(book.value.amount))} mUSDC for holders' claims and the bond's winning shares`);
}

async function withdrawBond() {
  const v = await market(marketArg());
  const creator = teamKey("CREATOR_SECRET_KEY");
  const before = await balances(connection, creator.publicKey);
  await step("withdraw", [await withdrawBondIx(p, creator.publicKey, v.keys)], [creator]);
  const afterBal = await balances(connection, creator.publicKey);
  const book = await connection.getTokenAccountBalance(v.keys.bookCollateral, "confirmed");
  console.log(`returned   ${usdcFmt(afterBal.usdc - before.usdc)} mUSDC to the creator (bond plus the bond's winning shares)`);
  console.log(`book       ${usdcFmt(BigInt(book.value.amount))} mUSDC left for holders who haven't claimed`);
}

async function exit() {
  const { who, wallet } = walletArg();
  const v = await market(marketArg(), wallet.publicKey);
  const m = v.m;
  const now = chainNow(v);
  if (!(m.windowVersion > 0 && now < Number(m.windowEnd.toString()))) throw new UsageError("no exit window is open on this market");
  const pinYes = BigInt(m.pinYes.toString());
  const ixs: TransactionInstruction[] = [];
  let paid = 0n;
  for (const pos of v.positions) {
    if (!pos || pos.version >= m.windowVersion) continue;
    for (const [side, shares] of [[SIDE_YES, BigInt(pos.yes.toString())], [SIDE_NO, BigInt(pos.no.toString())]] as const) {
      if (shares === 0n) continue;
      ixs.push(await exitIx(p, wallet.publicKey, v.keys, pos.version, side, shares));
      paid += exitPayment(shares, side === SIDE_YES, pinYes);
      console.log(`exits      ${sharesFmt(shares)} ${side === SIDE_YES ? "YES" : "NO"} v${pos.version} (${who}) at the pin, ${centsFmt(Number(pinYes))}¢ YES`);
    }
  }
  if (ixs.length === 0) throw new UsageError(`the ${who} wallet holds nothing that can exit in this window`);
  await step("exit", ixs, [wallet]);
  console.log(`paid       ${usdcFmt(paid)} mUSDC from the creator's bond`);
}

async function claim() {
  const { who, wallet } = walletArg();
  const v = await market(marketArg(), wallet.publicKey);
  if (v.status !== "Resolved" && v.status !== "Settled") throw new UsageError("the market isn't resolved yet");
  const held = v.positions.filter((pos) => pos !== null);
  if (held.length === 0) throw new UsageError(`the ${who} wallet has no position to claim in this market`);
  const before = await balances(connection, wallet.publicKey);
  await step("claim", await Promise.all(held.map((pos) => claimIx(p, wallet.publicKey, v.keys, pos!.version))), [wallet]);
  const afterBal = await balances(connection, wallet.publicKey);
  console.log(`received   ${usdcFmt(afterBal.usdc - before.usdc)} mUSDC (${who}); positions closed: ${held.map((pos) => `v${pos!.version}`).join(", ")}`);
}

/** Coinbase SOL-USD one-minute candles from the market's opening rules to its end, against the threshold. */
async function coinbase() {
  const v = await market(marketArg());
  const rules = v.rules;
  const threshold = Number(/\$([\d.]+)/.exec(rules?.clauses.join(" ") ?? "")?.[1] ?? NaN);
  if (!Number.isFinite(threshold)) throw new UsageError("no threshold ($N) in this market's clauses");
  const v1 = (await p.account.rulesVersion.fetch(rulesAddress(v.address, 1), "confirmed")) as { announcedTs: { toString(): string } };
  const from = Number(v1.announcedTs.toString());
  const end = Number(v.m.endTs.toString());
  const to = Math.min(end, Math.floor(Date.now() / 1000));
  const url = `https://api.exchange.coinbase.com/products/SOL-USD/candles?granularity=60&start=${new Date(from * 1000).toISOString()}&end=${new Date(to * 1000).toISOString()}`;
  const res = await fetch(url, { headers: { accept: "application/json", "user-agent": "pinned-terms-team-script" } });
  if (!res.ok) throw new Error(`Coinbase answered ${res.status}`);
  // [time, low, high, open, close, volume], newest first; `time` is the minute's start.
  const rows = ((await res.json()) as number[][])
    .filter((c) => c[0] >= Math.floor(from / 60) * 60 && c[0] + 60 <= end)
    .sort((a, b) => a[0] - b[0]);
  if (rows.length === 0) throw new Error("Coinbase returned no candles for this range");
  const hm = (t: number) => new Date(t * 1000).toISOString().slice(11, 16);
  const maxClose = rows.reduce((a, c) => (c[4] > a[4] ? c : a));
  const maxHigh = rows.reduce((a, c) => (c[2] > a[2] ? c : a));
  console.log(`source     ${url}`);
  console.log(`range      ${rows.length} one-minute candles, ${hm(rows[0][0])}–${hm(rows[rows.length - 1][0] + 60)} UTC${to < end ? " (the market hasn't ended)" : ""}`);
  console.log(`threshold  $${threshold}`);
  console.log(`high       $${maxHigh[2]} in the minute from ${hm(maxHigh[0])} UTC: traded above the threshold: ${maxHigh[2] > threshold ? "yes" : "no"}`);
  console.log(`close      $${maxClose[4]} at ${hm(maxClose[0] + 60)} UTC: a one-minute close above the threshold: ${maxClose[4] > threshold ? "yes" : "no"}`);
  console.log(`v${rules!.version} text  ${rules!.clauses[0]}`);
}

async function postJson(url: string, body: unknown) {
  const r = await fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  const text = await r.text();
  let json: any = null;
  try {
    json = JSON.parse(text);
  } catch {
    /* streamed or empty */
  }
  return { ok: r.ok, status: r.status, text, json };
}

/**
 * J1 without a browser: a new wallet, the faucet (and the app's fallback for
 * what it doesn't send), "Open my market", a 10 mUSDC YES buy, "Play the
 * creator" and the exit at the pin, through the deployed routes. Prints each
 * transaction and a table for the README; exits 1 if a step fails or the exit
 * doesn't pay floor(q × pin).
 */
async function goldenPath() {
  const base = (flag("base") ?? "https://pinned-terms.vercel.app").replace(/\/$/, "");
  const burner = Keypair.generate();
  const owner = burner.publicKey.toBase58();
  const links: [string, string][] = [];
  const link = (label: string, sig: string) => {
    // One transaction can carry two steps (created + bond, liquidity + open).
    const same = links.find((l) => l[1] === sig);
    if (same) {
      same[0] += ` + ${label}`;
      return;
    }
    links.push([label, sig]);
    console.log(`${label.padEnd(10)} ${explorerTx(sig)}`);
  };
  console.log(`app        ${base}`);
  console.log(`wallet     ${owner} (new for this run)`);

  // Golden step 1: a funded wallet.
  const faucet = await postJson("https://pm-amm-devnet.vercel.app/api/faucet", { wallet: owner, role: "player" }).catch(() => null);
  if (faucet?.ok && faucet.json?.signature) {
    await connection.confirmTransaction(faucet.json.signature, "confirmed");
    link("faucet", faucet.json.signature);
  } else {
    console.log(`faucet     no grant (${faucet?.json?.error ?? (faucet ? `HTTP ${faucet.status}` : "unreachable")}); the app's fallback funds the wallet`);
  }
  let bal = await balances(connection, burner.publicKey);
  if (bal.sol < 0.003 || bal.usdc < 10_000_000n) {
    const f = await postJson(`${base}/api/fund`, { burner: owner });
    if (!f.ok || !f.json?.signature) throw new Error(`/api/fund answered ${f.status}: ${f.json?.error?.message ?? f.text.slice(0, 120)}`);
    await connection.confirmTransaction(f.json.signature, "confirmed");
    link("fallback", f.json.signature);
    bal = await balances(connection, burner.publicKey);
  }
  console.log(`funded     ${usdcFmt(bal.usdc)} mUSDC, ${bal.sol.toFixed(4)} SOL`);

  // Golden step 2: "Open my market".
  const started = Date.now();
  const opened = await postJson(`${base}/api/judge/market`, { burner: owner });
  if (!opened.ok) throw new Error(`/api/judge/market answered ${opened.status}: ${opened.text.slice(0, 160)}`);
  let pinned: string | null = null;
  for (const line of opened.text.split("\n").filter(Boolean)) {
    const m = JSON.parse(line);
    if (m.type === "step") link(m.key, m.signature);
    else if (m.type === "done") pinned = m.pinnedMarket;
    else if (m.type === "error") throw new Error(`opening failed: ${m.message}`);
  }
  if (!pinned) throw new Error("the route ended without a market");
  const secs = (Date.now() - started) / 1000;
  console.log(`market     ${base}/m/${pinned} (open in ${secs.toFixed(1)} s${secs > 20 ? ", over the 20 s bound" : ""})`);
  const key = new PublicKey(pinned);

  // Golden step 3: buy 10 mUSDC of YES under v1.
  const amount = 10_000_000n;
  const buyOnce = async () => {
    const v = await market(key, burner.publicKey);
    const q = buyQuote(v.pool!, true, Number(amount), chainNow(v));
    return sendIxs(connection, await buyIxs(p, burner.publicKey, v.keys, v.m.currentVersion, SIDE_YES, amount, BigInt(q.minOut)), [burner]);
  };
  let buySig: string;
  try {
    buySig = await buyOnce();
  } catch {
    // A pool seeded in the same second refuses the first swap (InsufficientVault): once more.
    await new Promise((r) => setTimeout(r, 3000));
    buySig = await buyOnce();
  }
  link("buy", buySig);
  let v = await market(key, burner.publicKey);
  const shares = BigInt(v.positions[0]?.yes.toString() ?? "0");
  console.log(`position   ${sharesFmt(shares)} YES under v1`);

  // Golden step 4: "Play the creator".
  const amended = await postJson(`${base}/api/judge/amend`, { burner: owner, pinnedMarket: pinned });
  if (!amended.ok) throw new Error(`/api/judge/amend answered ${amended.status}: ${amended.json?.error?.message ?? amended.text.slice(0, 120)}`);
  for (const st of amended.json.steps as { key: string; signature: string }[]) link(st.key, st.signature);
  v = await market(key, burner.publicKey);
  const pin = BigInt(v.m.pinYes.toString());
  console.log(`pin        ${centsFmt(Number(pin))}¢ for v1; market ${centsFmt(poolPrice(v.pool!, chainNow(v)))}¢; reaction ${amended.json.reaction}`);

  // Golden step 5: exit at the pin, paid from the bond.
  const before = await balances(connection, burner.publicKey);
  const exitSig = await sendIxs(connection, [await exitIx(p, burner.publicKey, v.keys, 1, SIDE_YES, shares)], [burner]);
  link("exit", exitSig);
  const after = await balances(connection, burner.publicKey);
  const paid = after.usdc - before.usdc;
  const expected = exitPayment(shares, true, pin);
  console.log(`paid       ${usdcFmt(paid)} mUSDC; floor(q × pin) = ${usdcFmt(expected)}: ${paid === expected ? "match" : "MISMATCH"}`);
  console.log(`receipt    ${base}/m/${pinned}/receipt?sig=${exitSig}`);

  console.log(`\n| Step | Devnet transaction |\n|---|---|`);
  for (const [label, sig] of links) console.log(`| ${label} | [${sig.slice(0, 8)}…](${explorerTx(sig)}) |`);
  if (paid !== expected) process.exit(1);
}

/** Coinbase SOL-USD candles of `secs` seconds starting in [from, to), oldest first (300 per request). */
async function coinbaseBars(secs: number, from: number, to: number): Promise<Bar[]> {
  const out = new Map<number, Bar>();
  const iso = (t: number) => new Date(t * 1000).toISOString();
  for (let start = from; start < to; start += secs * 300) {
    const stop = Math.min(to, start + secs * 300);
    const url = `https://api.exchange.coinbase.com/products/SOL-USD/candles?granularity=${secs}&start=${iso(start)}&end=${iso(stop)}`;
    const res = await fetch(url, { headers: { accept: "application/json", "user-agent": "pinned-terms-team-script" } });
    if (!res.ok) throw new Error(`Coinbase answered ${res.status} for ${url}`);
    // Only finished candles: the current one's "close" is just the latest price.
    const now = Math.floor(Date.now() / 1000);
    for (const b of barsFromCoinbase((await res.json()) as number[][], secs)) if (b.t >= from && b.t < to && b.t + secs <= now) out.set(b.t, b);
    await new Promise((r) => setTimeout(r, 200));
  }
  return [...out.values()].sort((a, b) => a.t - b.t);
}

/**
 * After 15 Dec: resolves every open judge market whose end time and exit
 * window have passed, citing clause 1 of the version in force, by Coinbase's
 * candles (lib/resolution.ts). Without --send it only prints what it would do,
 * with the evidence; before the end it shows the outcome so far.
 */
async function resolveJudgeMarkets() {
  const creator = teamKey("CREATOR_SECRET_KEY");
  const send = flags.has("send");
  const all = await p.account.pinnedMarket.all();
  const mine = all.filter((a) => a.account.kind === KIND_JUDGE && a.account.creator.equals(creator.publicKey));
  const chainTs = (await connection.getBlockTime(await connection.getSlot("confirmed")))!;
  console.log(`markets    ${mine.length} judge markets by the creator ${creator.publicKey.toBase58()}${send ? "" : " (dry run: add --send to resolve)"}`);
  if (mine.length === 0) return;
  const n = (b: { toString(): string }) => Number(b.toString());
  const firstOpen = Math.min(...mine.map((a) => n(a.account.createdTs)));
  const lastEnd = Math.max(...mine.map((a) => n(a.account.endTs)));
  const upTo = Math.min(lastEnd, Math.floor(Date.now() / 1000));
  const hourStart = (t: number) => Math.ceil(t / 3600) * 3600;
  const hours = await coinbaseBars(3600, hourStart(firstOpen), upTo);
  const days = await coinbaseBars(86_400, Math.floor(firstOpen / 86_400) * 86_400, upTo);
  const when = (b: Bar) => (b.secs === 86_400 ? new Date(b.t * 1000).toISOString().slice(0, 10) : utcDateTime(b.t));
  let resolved = 0;
  let pending = 0;
  for (const { publicKey, account: m } of mine) {
    const v = await market(publicKey);
    const label = `${publicKey.toBase58().slice(0, 4)}…${publicKey.toBase58().slice(-4)} v${m.currentVersion}`;
    if (v.status !== "Open") {
      console.log(`${label.padEnd(14)} ${v.status.toLowerCase()} already`);
      continue;
    }
    const threshold = Number(/\$([\d.]+)/.exec(v.rules?.clauses.join(" ") ?? "")?.[1] ?? NaN);
    const created = n(m.createdTs);
    const end = n(m.endTs);
    const after = Math.max(end, m.windowVersion > 0 ? n(m.windowEnd) : 0);
    // Minute candles for the partial hour after the opening, hourly ones after it.
    const minutes = await coinbaseBars(60, created, Math.min(hourStart(created), upTo));
    const o = judgeOutcome(m.currentVersion, [...minutes, ...hours, ...days], threshold, created, end);
    const ev = o.evidence
      ? o.test === "trade above"
        ? `highest trade $${o.evidence.high} (${when(o.evidence)})`
        : `highest daily close $${o.evidence.close} (${when(o.evidence)})`
      : "no candles yet";
    const verdict = `${o.yes ? "YES: a" : "NO: no"} ${o.test} $${threshold}; ${ev}`;
    if (chainTs <= after) {
      pending++;
      console.log(`${label.padEnd(14)} open until ${utcDateTime(after)}; so far ${verdict}`);
      continue;
    }
    console.log(`${label.padEnd(14)} ${verdict}; cites clause 1 of v${m.currentVersion}`);
    if (send) {
      await step("resolve", await resolveIxs(p, creator.publicKey, v.keys, m.currentVersion, o.yes ? OUTCOME_YES : OUTCOME_NO, 0), [creator]);
      resolved++;
    }
  }
  console.log(`done       ${resolved} resolved, ${pending} not ended yet`);
}

/**
 * F19: devnet activity read from the program's own events (every transaction
 * that touched the program), with the team's wallets counted apart. Prints a
 * dated table for the README. --since keeps only activity from that time.
 */
async function stats() {
  const sinceArg = flag("since");
  const since = sinceArg ? Math.floor(Date.parse(sinceArg) / 1000) : 0;
  if (sinceArg && !Number.isFinite(since)) throw new UsageError("--since takes a date, like 2026-12-08T21:00Z");
  const team = new Set([
    ...[teamKey("CREATOR_SECRET_KEY"), teamKey("MARKET_MAKER_SECRET_KEY"), teamKey("FUNDER_SECRET_KEY")].map((k) => k.publicKey.toBase58()),
    // Any other team addresses (TEAM_WALLETS, comma-separated).
    ...(process.env.TEAM_WALLETS ?? "").split(",").map((w) => w.trim()).filter(Boolean),
  ]);
  const sigs: ConfirmedSignatureInfo[] = [];
  for (let before: string | undefined; ; ) {
    const page = await connection.getSignaturesForAddress(PROGRAM_ID, { before, limit: 1000 }, "confirmed");
    sigs.push(...page);
    if (page.length < 1000) break;
    before = page[page.length - 1].signature;
  }
  const landed = sigs.filter((x) => !x.err && (x.blockTime ?? 0) >= since);
  const parser = new EventParser(PROGRAM_ID, p.coder);
  const kinds = new Map<number, number>();
  const row = () => ({ team: 0, others: 0, teamUsdc: 0n, othersUsdc: 0n });
  const c = { bought: row(), sold: row(), exited: row(), claimed: row() };
  let amendments = 0;
  let resolutions = 0;
  const wallets = new Set<string>();
  for (let i = 0; i < landed.length; i += 25) {
    const batch = landed.slice(i, i + 25).map((x) => x.signature);
    const txs = await connection.getTransactions(batch, { commitment: "confirmed", maxSupportedTransactionVersion: 0 });
    for (const tx of txs) {
      let events;
      try {
        events = [...parser.parseLogs(tx?.meta?.logMessages ?? [])];
      } catch {
        continue; // logs from an earlier build of the program
      }
      for (const e of events) {
        const d = e.data as Record<string, any>;
        if (e.name === "marketCreated") kinds.set(Number(d.kind), (kinds.get(Number(d.kind)) ?? 0) + 1);
        else if (e.name === "amendmentAnnounced") amendments++;
        else if (e.name === "resolved") resolutions++;
        else if (e.name in c) {
          const owner = (d.owner as PublicKey).toBase58();
          const usdc = BigInt((d.usdcIn ?? d.usdcOut ?? d.paid ?? 0).toString());
          const r = c[e.name as keyof typeof c];
          if (team.has(owner)) {
            r.team++;
            r.teamUsdc += usdc;
          } else {
            r.others++;
            r.othersUsdc += usdc;
            wallets.add(owner);
          }
        }
      }
    }
  }
  const asOf = new Date().toISOString().slice(0, 16).replace("T", " ");
  console.log(`Devnet activity of program ${PROGRAM_ID.toBase58()}, as of ${asOf} UTC${sinceArg ? `, since ${sinceArg}` : ", since the program's deployment"}.`);
  console.log(`Read from ${landed.length} landed transactions with \`npm run stats\`. "Team" is the creator, market-maker and funder wallets (and any in TEAM_WALLETS); every other wallet is a browser wallet (judges, testers, and the team's own test runs, which use a new wallet each time).\n`);
  console.log(`| Activity | Other wallets | Team wallets |\n|---|---|---|`);
  console.log(`| Markets created | | ${[...kinds.values()].reduce((a, b) => a + b, 0)} (judge ${kinds.get(KIND_JUDGE) ?? 0}, showcase ${kinds.get(KIND_SHOWCASE) ?? 0}, other ${kinds.get(KIND_STANDARD) ?? 0}) |`);
  const line = (label: string, r: ReturnType<typeof row>, what: string) =>
    console.log(`| ${label} | ${r.others} (${usdcFmt(r.othersUsdc)} mUSDC ${what}) | ${r.team} (${usdcFmt(r.teamUsdc)} mUSDC ${what}) |`);
  line("Buys", c.bought, "in");
  line("Sales at market", c.sold, "out");
  line("Exits at the pin", c.exited, "paid by bonds");
  line("Claims", c.claimed, "paid");
  console.log(`| Rule changes | | ${amendments} |`);
  console.log(`| Resolutions | | ${resolutions} |`);
  console.log(`| Distinct wallets that traded, exited or claimed | ${wallets.size} | |`);
}

/** Moves mUSDC (devnet play money) between two team wallets, e.g. to top up the creator. */
async function move() {
  if (!flag("from") || !flag("to")) throw new UsageError("move needs --from and --to (maker, funder or creator)");
  const from = walletArg("", "from");
  const to = walletArg("", "to");
  if (from.who === to.who) throw new UsageError("--from and --to are the same wallet");
  if (flags.has("sol")) {
    const sol = Number(positional[0]);
    if (!(sol > 0 && sol <= 1)) throw new UsageError("--sol moves between 0 and 1 SOL");
    const lamports = Math.round(sol * LAMPORTS_PER_SOL);
    await step("move", [SystemProgram.transfer({ fromPubkey: from.wallet.publicKey, toPubkey: to.wallet.publicKey, lamports })], [from.wallet]);
    console.log(`moved      ${sol} SOL from the ${from.who} to the ${to.who}`);
    return;
  }
  const amount = amountArg(positional[0], "the amount");
  const ix = createTransferCheckedInstruction(
    getAssociatedTokenAddressSync(MUSDC_MINT, from.wallet.publicKey),
    MUSDC_MINT,
    getAssociatedTokenAddressSync(MUSDC_MINT, to.wallet.publicKey),
    from.wallet.publicKey,
    amount,
    6,
  );
  await step("move", [ix], [from.wallet]);
  console.log(`moved      ${usdcFmt(amount)} mUSDC from the ${from.who} to the ${to.who}`);
}

const commands: Record<string, () => Promise<void>> = {
  "create-market": createMarket,
  amend,
  trade,
  exit,
  resolve,
  claim,
  "withdraw-bond": withdrawBond,
  coinbase,
  "golden-path": goldenPath,
  "resolve-judge-markets": resolveJudgeMarkets,
  stats,
  move,
};

try {
  const run = commands[command ?? ""];
  if (!run) throw new UsageError(`unknown command "${command ?? ""}": use ${Object.keys(commands).join(", ")}`);
  await run();
} catch (e) {
  if (e instanceof UsageError) {
    console.error(`\nerror      ${e.message}`);
  } else if (e instanceof TxError) {
    const named = e.logs.map((l) => /Error Code: (\w+)\. Error Number: (\d+)/.exec(l)).find(Boolean);
    console.error(`\nerror      ${named ? `${named[1]} (${named[2]})` : e.message}`);
    if (e.signature) console.error(`           ${explorerTx(e.signature)}`);
  } else {
    console.error(`\nerror      ${e instanceof Error ? e.message.replace(/api-key=[^\s"&]+/g, "api-key=REDACTED") : String(e)}`);
  }
  process.exit(1);
}
