// The judge template fits the program's limits, the blackline marks only the
// changed words, and the client's pin estimate follows the program's rule.
import { test } from "node:test";
import assert from "node:assert/strict";
import BN from "bn.js";
import {
  JUDGE_AMENDED_CLAUSE,
  JUDGE_END_TS,
  JUDGE_REASON,
  judgeTemplate,
} from "../lib/template.ts";
import { wordDiff, hms, sharesFmt, usdcFmt, centsFmt } from "../lib/format.ts";
import { exitPayment, pinEstimate, type PinnedMarketAccount } from "../lib/market.ts";

const bytes = (s: string) => new TextEncoder().encode(s).length;

test("the judge template fits the program's limits (name 64, clause 200, reason 120 bytes)", () => {
  const t = judgeTemplate("sol-above:66");
  assert.equal(t.threshold, 66);
  assert.equal(t.question, "Will SOL trade above $66 on Coinbase before 15 Dec 2026?");
  assert.ok(bytes(t.question) <= 64);
  assert.equal(t.clauses.length, 3);
  for (const c of [...t.clauses, JUDGE_AMENDED_CLAUSE]) assert.ok(bytes(c) >= 1 && bytes(c) <= 200, c);
  assert.ok(bytes(JUDGE_REASON) <= 120);
  assert.equal(new Date(JUDGE_END_TS * 1000).toISOString(), "2026-12-15T00:00:00.000Z");
  assert.throws(() => judgeTemplate(undefined));
  assert.throws(() => judgeTemplate("sol-above:"));
});

test("the blackline marks only the words that changed in clause 1", () => {
  const before = judgeTemplate("sol-above:66").clauses[0];
  const d = wordDiff(before, JUDGE_AMENDED_CLAUSE);
  assert.equal(d.head, "Resolves YES if");
  assert.equal(d.removed, "SOL trades above the threshold on Coinbase SOL-USD at any time");
  assert.equal(d.added, "SOL’s daily close on Coinbase SOL-USD is above the threshold on any day");
  assert.equal(d.tail, "before 00:00 UTC on 15 Dec 2026.");
});

test("figures follow the program's precision, never rounding a payment up", () => {
  assert.equal(sharesFmt(16_098_629), "16.0");
  assert.equal(usdcFmt(9_889_999), "9.88");
  assert.equal(usdcFmt(1_234_560_000), "1,234.56");
  assert.equal(centsFmt(621_781), "62.2");
  assert.equal(hms(85_267), "23:41:07");
});

test("exit payment: YES at the pin, NO at one minus the pin, floored", () => {
  assert.equal(exitPayment(15_898_629n, true, 621_781n), 9_885_465n);
  assert.equal(exitPayment(10_000_000n, false, 621_781n), 3_782_190n);
});

// A market opened at t=0 at 60¢, bought up to 63.3¢ at t=30, estimated at t=90:
// (30 × 600000 + 60 × 633000) / 90 = 622000.
function market(ring: { ts: number; acc: bigint }[], last: { ts: number; price: number; acc: bigint }, twap = 3600): PinnedMarketAccount {
  const slots = Array.from({ length: 32 }, (_, i) => ({
    ts: new BN(ring[i]?.ts ?? 0),
    acc: new BN((ring[i]?.acc ?? 0n).toString()),
  }));
  return {
    ring: slots,
    ringLen: ring.length,
    ringHead: ring.length - 1,
    acc: new BN(last.acc.toString()),
    lastTs: new BN(last.ts),
    lastPrice: new BN(last.price),
    twapWindowSecs: new BN(twap),
  } as unknown as PinnedMarketAccount;
}

test("pin estimate: the time-weighted average since the market opened, when younger than the window", () => {
  const acc30 = 30n * 600_000n;
  const m = market([{ ts: 0, acc: 0n }, { ts: 30, acc: acc30 }], { ts: 30, price: 633_000, acc: acc30 });
  assert.equal(pinEstimate(m, 633_000, 90), 622_000);
});

test("pin estimate: only the last window counts once the market is older than it", () => {
  // 600000 for 2 h, then 400000 for the last 10 minutes; window 1 h.
  const twap = 3600;
  const acc7200 = 7200n * 600_000n;
  const ring = [
    { ts: 0, acc: 0n },
    { ts: 3600, acc: 3600n * 600_000n },
    { ts: 7200, acc: acc7200 },
  ];
  const m = market(ring, { ts: 7200, price: 400_000, acc: acc7200 }, twap);
  // Anchor: the newest entry at least 1 h old is ts 3600, so the average runs 3600 → 7800.
  const expected = Number((acc7200 + 600n * 400_000n - 3600n * 600_000n) / 4200n);
  assert.equal(pinEstimate(m, 400_000, 7800), expected);
});

test("the coverage cap stays within what the bond can cover, even where the quote saturates", async () => {
  const { readFileSync } = await import("node:fs");
  const { Connection, Keypair } = await import("@solana/web3.js");
  const { coverageMax, decodePool, buyQuote } = await import("../lib/market.ts");
  const fx = JSON.parse(readFileSync(new URL("./fixtures/pool-after-exit.json", import.meta.url), "utf8"));
  const pool = decodePool(new Connection("http://127.0.0.1:1"), Buffer.from(fx.data, "base64"));
  for (const [bond, pinned] of [[100_610_000n, 15_800_000n], [91_074_234n, 0n], [20_000_000n, 19_990_000n]]) {
    const view = { pool, bond, m: { pinnedYes: new BN(pinned.toString()), pinnedNo: new BN(0) } } as unknown as Parameters<typeof coverageMax>[0];
    const room = Number(bond - pinned);
    const cap = coverageMax(view, true, fx.now);
    assert.ok(cap <= room / 0.97 + 1, `cap ${cap} for room ${room}`);
    // The cap itself fits; a cent more than the cap plus a margin doesn't.
    if (cap > 0) assert.ok(buyQuote(pool, true, cap, fx.now).shares <= room + cap / 100);
    assert.ok(buyQuote(pool, true, cap + 20_000, fx.now).shares > room + (cap + 20_000) / 100);
  }
});

test("the showcase template fits the program's limits", async () => {
  const { showcaseTemplate, SHOWCASE_REASON } = await import("../lib/template.ts");
  const t = showcaseTemplate(1066, 1_796_587_200); // 6 Dec 2026, 20:00 UTC
  assert.equal(t.question, "Will SOL trade above $1066 on Coinbase before 20:00 UTC, 6 Dec?");
  assert.ok(bytes(t.question) <= 64);
  for (const c of [...t.clauses, t.amendedClause]) assert.ok(bytes(c) <= 200, c);
  assert.ok(bytes(SHOWCASE_REASON) <= 120);
  assert.match(t.amendedClause, /before 20:00 UTC on 6 Dec 2026\.$/);
});
