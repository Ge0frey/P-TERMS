// The market history as the server sends it (tests/fixtures/showcase-history.json
// is the showcase market's 13 devnet transactions, as JSON): the page decodes
// each one's program events from its logs and finds the opening steps.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { Connection } from "@solana/web3.js";
import { openingSteps, recordFromRaw, type RawTx } from "../lib/timeline.ts";

const raws = (JSON.parse(readFileSync(new URL("./fixtures/showcase-history.json", import.meta.url), "utf8")) as { txs: RawTx[] }).txs;
// Decoding needs no network; the connection only supplies the coder.
const c = new Connection("http://127.0.0.1:1");
const records = raws.map((r) => recordFromRaw(c, r));

test("records decode the program's events from the transactions' logs", () => {
  const names = records.flatMap((r) => r.events.map((e) => e.name));
  for (const n of ["marketCreated", "rulesPublished", "marketOpened", "bought", "amendmentAnnounced", "exited", "resolved", "claimed", "bondWithdrawn"]) {
    assert.ok(names.includes(n), `${n} decoded`);
  }
});

test("the opening steps come out in order, each with its transaction", () => {
  const steps = openingSteps(records);
  assert.deepEqual(
    steps.map((s) => s.key),
    ["created", "bond", "rules", "liquidity", "open"],
  );
  assert.ok(steps.every((s) => s.signature.length > 80));
});

test("the market reaction is the one direct pm-AMM call besides the opening; routed buys are not", () => {
  const direct = records.filter((r) => r.directSwap && !r.events.some((e) => e.name === "marketOpened"));
  assert.equal(direct.length, 1);
  assert.equal(direct[0].feePayer, "4p8RnG9PjgGVrmTYDPyJgQ7PMV6FKMYNwoqggotdAzPU"); // the team's market-maker wallet
  const buys = records.filter((r) => r.events.some((e) => e.name === "bought"));
  assert.ok(buys.length >= 2 && buys.every((r) => !r.directSwap));
});
