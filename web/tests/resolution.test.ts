// Judge markets resolve by the clause in force: v1 asks for any trade above
// the threshold, v2 for a daily close above it.
import { test } from "node:test";
import assert from "node:assert/strict";
import { type Bar, barsFromCoinbase, judgeOutcome } from "../lib/resolution.ts";

const DAY = 86_400;
const open = 1_796_515_200 + 19 * 3600; // 6 Dec 2026, 19:00 UTC
const end = 1_797_292_800; // 15 Dec 2026, 00:00 UTC
const day = (d: number, high: number, close: number): Bar => ({ t: 1_796_515_200 + d * DAY, secs: DAY, high, close });
const hour = (h: number, high: number, close: number): Bar => ({ t: open + h * 3600, secs: 3600, high, close });

test("v1: a trade above the threshold while the market is open resolves YES", () => {
  const bars = [hour(0, 64, 63), hour(5, 66.4, 65.1), hour(6, 65, 64)];
  const o = judgeOutcome(1, bars, 66, open, end);
  assert.equal(o.yes, true);
  assert.equal(o.evidence?.high, 66.4);
  assert.equal(o.test, "trade above");
});

test("v1: a high before the opening doesn't count", () => {
  const before: Bar = { t: open - 3600, secs: 3600, high: 70, close: 65 };
  const o = judgeOutcome(1, [before, hour(1, 65.9, 65)], 66, open, end);
  assert.equal(o.yes, false);
  assert.equal(o.evidence?.high, 65.9);
});

test("v2: the same wick without a daily close above resolves NO", () => {
  const bars = [day(0, 62, 61.8), day(1, 66.4, 65.1), day(2, 65, 64)];
  const o = judgeOutcome(2, bars, 66, open, end);
  assert.equal(o.yes, false);
  assert.equal(o.evidence?.close, 65.1);
  assert.equal(o.test, "daily close above");
});

test("v2: a daily close above, at or before 15 Dec 00:00 UTC, resolves YES; one after doesn't", () => {
  assert.equal(judgeOutcome(2, [day(8, 67, 66.2)], 66, open, end).yes, true); // 14 Dec, closes at the end
  assert.equal(judgeOutcome(2, [day(9, 67, 66.2)], 66, open, end).yes, false); // 15 Dec
});

test("Coinbase rows map to bars, oldest first", () => {
  const bars = barsFromCoinbase([[200, 1, 3, 2, 2.5, 9], [100, 1, 4, 2, 3.5, 9]], 60);
  assert.deepEqual(bars, [{ t: 100, secs: 60, high: 4, close: 3.5 }, { t: 200, secs: 60, high: 3, close: 2.5 }]);
});
