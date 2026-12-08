// A market's history, read from its transactions: every program event with
// the transaction that emitted it, so each step on screen links to devnet.
import { EventParser } from "@anchor-lang/core";
import type { Connection, PublicKey, VersionedTransactionResponse } from "@solana/web3.js";
import { PM_AMM_PROGRAM_ID, PROGRAM_ID, program } from "./pinned.ts";

export interface ChainEvent {
  name: string;
  // Anchor's decoded event fields (BN, PublicKey, number arrays).
  data: Record<string, any>;
}

export interface TxRecord {
  signature: string;
  blockTime: number;
  slot: number;
  feePayer: string;
  events: ChainEvent[];
  /** A pm-AMM swap sent directly, not routed through the book: the market reaction. */
  directSwap: boolean;
}

/** A transaction as JSON: what a record needs, before its events are decoded. */
export interface RawTx {
  signature: string;
  blockTime: number;
  slot: number;
  feePayer: string;
  logs: string[];
  directSwap: boolean;
}

export function rawFromTx(signature: string, tx: VersionedTransactionResponse): RawTx {
  const msg = tx.transaction.message;
  const keys = msg.staticAccountKeys;
  return {
    signature,
    blockTime: tx.blockTime ?? 0,
    slot: tx.slot,
    feePayer: keys[0].toBase58(),
    logs: tx.meta?.logMessages ?? [],
    directSwap: msg.compiledInstructions.some((ix) => keys[ix.programIdIndex]?.equals(PM_AMM_PROGRAM_ID)),
  };
}

export function recordFromRaw(connection: Connection, raw: RawTx): TxRecord {
  const parser = new EventParser(PROGRAM_ID, program(connection).coder);
  const events: ChainEvent[] = [];
  for (const e of parser.parseLogs(raw.logs)) events.push({ name: e.name, data: e.data as Record<string, any> });
  const { logs: _logs, ...rest } = raw;
  return { ...rest, events };
}

// Transactions read so far, by signature: a confirmed transaction never changes.
const rawCache = new Map<string, RawTx>();

const bySlot = (a: { slot: number; blockTime: number }, b: { slot: number; blockTime: number }) =>
  a.slot - b.slot || a.blockTime - b.blockTime;

/**
 * The market's successful transactions, oldest first, as JSON. `cache` keeps
 * transactions already read (a confirmed transaction never changes), so a
 * refresh only fetches new ones.
 */
export async function fetchRawHistory(
  connection: Connection,
  address: PublicKey,
  cache: Map<string, RawTx> = rawCache,
): Promise<RawTx[]> {
  if (cache.size > 20_000) cache.clear();
  const sigs = await connection.getSignaturesForAddress(address, { limit: 200 }, "confirmed");
  const wanted = sigs.filter((s) => !s.err).map((s) => s.signature);
  const missing = wanted.filter((s) => !cache.has(s));
  // Four at a time: the public devnet RPC answers bursts with 429s.
  for (let i = 0; i < missing.length; i += 4) {
    const batch = missing.slice(i, i + 4);
    const txs = await Promise.all(
      batch.map((s) => connection.getTransaction(s, { commitment: "confirmed", maxSupportedTransactionVersion: 0 })),
    );
    txs.forEach((tx, j) => {
      if (tx) cache.set(batch[j], rawFromTx(batch[j], tx));
    });
  }
  return wanted
    .map((s) => cache.get(s))
    .filter((r): r is RawTx => !!r)
    .sort(bySlot);
}

function toRecords(connection: Connection, raws: RawTx[], cache: Map<string, TxRecord>): TxRecord[] {
  return raws
    .map((raw) => {
      let r = cache.get(raw.signature);
      if (!r) {
        r = recordFromRaw(connection, raw);
        cache.set(raw.signature, r);
      }
      return r;
    })
    .sort(bySlot);
}

/** The market's successful transactions, oldest first, read straight from `connection`. */
export async function fetchHistory(
  connection: Connection,
  address: PublicKey,
  cache: Map<string, TxRecord> = new Map(),
): Promise<TxRecord[]> {
  const raws = await fetchRawHistory(connection, address);
  return toRecords(connection, raws, cache);
}

/**
 * In the browser: the market's history from the app's server, which reads it
 * once through its own RPC and keeps it, so a page doesn't send dozens of
 * reads to the public devnet RPC. Falls back to reading devnet directly.
 */
export async function fetchHistoryForPage(
  connection: Connection,
  address: PublicKey,
  cache: Map<string, TxRecord> = new Map(),
): Promise<TxRecord[]> {
  try {
    const res = await fetch(`/api/history/${address.toBase58()}`, { cache: "no-store" });
    if (res.ok) {
      const body = (await res.json()) as { txs?: RawTx[] };
      if (Array.isArray(body.txs)) return toRecords(connection, body.txs, cache);
    }
  } catch {
    /* read devnet directly below */
  }
  const raws = await fetchRawHistory(connection, address);
  return toRecords(connection, raws, cache);
}

export interface Step {
  key: "created" | "bond" | "rules" | "liquidity" | "open";
  label: string;
  signature: string;
}

const short = (n: number) => (n / 1_000_000).toFixed(2);

/** The five opening steps of a market, each with the transaction that did it. */
export function openingSteps(history: TxRecord[]): Step[] {
  const steps: Step[] = [];
  for (const r of history) {
    for (const e of r.events) {
      if (e.name === "marketCreated") {
        steps.push({ key: "created", label: "Market created", signature: r.signature });
        steps.push({ key: "bond", label: `Bond posted: ${short(Number(e.data.bond))} mUSDC`, signature: r.signature });
      } else if (e.name === "rulesPublished" && Number(e.data.version) === 1) {
        steps.push({ key: "rules", label: "Rules v1 published", signature: r.signature });
      } else if (e.name === "marketOpened") {
        const price = (Number(e.data.price) / 10_000).toFixed(1);
        steps.push({ key: "liquidity", label: `Liquidity seeded: YES opens at ${price}¢`, signature: r.signature });
        steps.push({ key: "open", label: "Market open", signature: r.signature });
      }
    }
  }
  return steps;
}
