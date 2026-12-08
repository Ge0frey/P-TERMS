// Unit tests for the shared client (node --test). The clause-hash vector is
// also asserted against the program's stored hash in the LiteSVM tests.
import { test } from "node:test";
import assert from "node:assert/strict";
import { PublicKey } from "@solana/web3.js";
import { cents, clausesHash, judgeMarketId, marketKeys, musdc, positionAddress, rulesAddress } from "../lib/pinned.ts";

const hex = (b: Uint8Array) => Buffer.from(b).toString("hex");

test("clausesHash matches an independent SHA-256 of length-prefixed clauses", async () => {
  const clauses = [
    "Resolves YES if SOL trades above the threshold on Coinbase SOL-USD at any time before 00:00 UTC on 15 Dec 2026.",
    "Threshold: $90, set when the market opens.",
    "If Coinbase is unavailable, Kraken SOL/USD is used.",
  ];
  assert.equal(hex(await clausesHash(clauses)), "50d91cc5383ac60f61ddc13b9d79ca8b687a7f1677397d8accaf65187e74cc76");
});

test("clausesHash counts UTF-8 bytes, not characters", async () => {
  assert.equal(hex(await clausesHash(["Prix : 5 €"])), "f859141a693a3e9d8d19cd9ea75215a4b202f0c1eb5f9d89194671fa894c80fb");
});

test("a judge's market id is stable per burner and differs between burners", async () => {
  const a = new PublicKey("AzLimrCG6QdEDMU4yJso8qEZWmwJC9oN72zYA5ut11qn");
  const b = new PublicKey("4p8RnG9PjgGVrmTYDPyJgQ7PMV6FKMYNwoqggotdAzPU");
  assert.equal(await judgeMarketId(a), await judgeMarketId(a));
  assert.notEqual(await judgeMarketId(a), await judgeMarketId(b));
  assert.equal(await judgeMarketId(a), 8172766421856042152n);
});

test("positions and rules versions get distinct addresses per version", () => {
  const k = marketKeys(7n);
  const owner = new PublicKey("AzLimrCG6QdEDMU4yJso8qEZWmwJC9oN72zYA5ut11qn");
  assert.notEqual(positionAddress(k.pinned, owner, 1).toBase58(), positionAddress(k.pinned, owner, 2).toBase58());
  assert.notEqual(rulesAddress(k.pinned, 1).toBase58(), rulesAddress(k.pinned, 2).toBase58());
  assert.notEqual(marketKeys(7n).pinned.toBase58(), marketKeys(8n).pinned.toBase58());
});

test("figures format as the design system specifies", () => {
  assert.equal(cents(617_000), "61.7");
  assert.equal(cents(599_999), "60.0");
  assert.equal(musdc(9_930_000n), "9.93");
});
