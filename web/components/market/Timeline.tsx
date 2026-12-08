"use client";
// F11: every step of the market in order, each with its devnet transaction.
import type { PublicKey } from "@solana/web3.js";
import { Progress, Stamp, TxLink } from "../ui";
import type { TxRecord } from "@/lib/timeline.ts";
import { centsFmt, duration, sharesFmt, shortKey, usdcFmt, utcDay, utcShort, utcTime } from "@/lib/format.ts";
import { num } from "./derive";

export const TEAM = "Creator: Pinned Terms team (demo)";
const REACTION = "Market reaction (team wallet)";

export interface Entry {
  sig: string;
  ts: number;
  event: string;
  v?: number;
  detail?: string;
  actor: string;
  key: string;
}

const hex = (bytes: number[]) => bytes.map((b) => b.toString(16).padStart(2, "0")).join("");
export const shortHash = (bytes: number[]) => {
  const h = hex(bytes);
  return `sha256:${h.slice(0, 4)}…${h.slice(-4)}`;
};

export function timelineEntries(history: TxRecord[], viewer: PublicKey | null, teamMarket: boolean, exitWindowSecs: number): Entry[] {
  const out: Entry[] = [];
  const me = viewer?.toBase58();
  const creatorLabel = (who: string) => (teamMarket ? TEAM : `Creator · ${shortKey(who)}`);
  const holder = (owner: string) => (owner === me ? `You · ${shortKey(owner)}` : shortKey(owner));
  let last = 0;
  for (const r of history) {
    const add = (e: Omit<Entry, "sig" | "ts" | "key">) =>
      out.push({ ...e, sig: r.signature, ts: r.blockTime, key: `${r.signature}:${out.length}` });
    const names = r.events.map((e) => e.name);
    for (const e of r.events) {
      const d = e.data;
      switch (e.name) {
        case "marketCreated":
          add({
            event: "Market created",
            detail: `pm-AMM market ${shortKey(d.pmMarket.toBase58())}; this market’s program address is its only resolver`,
            actor: creatorLabel(r.feePayer),
          });
          add({ event: "Bond posted", detail: `${usdcFmt(num(d.bond))} mUSDC into the bond account`, actor: creatorLabel(r.feePayer) });
          break;
        case "rulesPublished":
          add({ event: "Rules published", v: num(d.version), detail: shortHash(d.hash), actor: creatorLabel(r.feePayer) });
          break;
        case "marketOpened":
          last = num(d.price);
          add({ event: "Liquidity seeded", detail: `YES opens at ${centsFmt(last)}¢`, actor: creatorLabel(r.feePayer) });
          add({ event: "Market open", detail: "First price record", actor: creatorLabel(r.feePayer) });
          break;
        case "bought": {
          const side = num(d.side) === 0 ? "YES" : "NO";
          const shares = num(d.shares);
          const avg = shares > 0 ? (num(d.usdcIn) / shares) * 1_000_000 : 0;
          last = num(d.priceAfter);
          const owner = d.owner.toBase58();
          add({
            event: `${owner === me ? "You bought" : "Bought"} ${sharesFmt(shares)} ${side}`,
            v: num(d.version),
            detail: `${usdcFmt(num(d.usdcIn))} mUSDC · average cost ${centsFmt(avg)}¢ · YES now ${centsFmt(last)}¢`,
            actor: holder(owner),
          });
          break;
        }
        case "sold": {
          const side = num(d.side) === 0 ? "YES" : "NO";
          last = num(d.priceAfter);
          const owner = d.owner.toBase58();
          add({
            event: `${owner === me ? "You sold" : "Sold"} ${sharesFmt(num(d.shares))} ${side}`,
            v: num(d.version),
            detail: `${usdcFmt(num(d.usdcOut))} mUSDC at market · YES now ${centsFmt(last)}¢`,
            actor: holder(owner),
          });
          break;
        }
        case "amendmentAnnounced":
          last = num(d.marketPrice);
          add({
            event: "Rules changed",
            v: num(d.version),
            detail: `Clause ${num(d.changedClause) + 1} · pin frozen at ${centsFmt(num(d.pinYes))}¢ · exit window open for ${duration(exitWindowSecs)}`,
            actor: creatorLabel(r.feePayer),
          });
          break;
        case "priceSampled": {
          const p = num(d.price);
          if (r.directSwap && !names.includes("bought") && !names.includes("sold")) {
            add({
              event: "Market reaction",
              detail: p < last ? `Bought NO; YES fell to ${centsFmt(p)}¢ · price recorded` : `Bought YES; YES rose to ${centsFmt(p)}¢ · price recorded`,
              actor: REACTION,
            });
          } else {
            add({ event: "Price recorded", detail: `YES at ${centsFmt(p)}¢`, actor: shortKey(r.feePayer) });
          }
          last = p;
          break;
        }
        case "exited": {
          const side = num(d.side) === 0 ? "YES" : "NO";
          const owner = d.owner.toBase58();
          const pin = num(d.pinYes);
          add({
            event: `${owner === me ? "You exited" : "Exited"} ${sharesFmt(num(d.shares))} ${side} at ${centsFmt(side === "YES" ? pin : 1_000_000 - pin)}¢`,
            v: num(d.version),
            detail: `${usdcFmt(num(d.paid))} mUSDC from the creator’s bond`,
            actor: holder(owner),
          });
          break;
        }
        case "resolved":
          add({
            event: `Resolved ${num(d.outcome) === 1 ? "YES" : "NO"}`,
            v: num(d.version),
            detail: `Cites clause ${num(d.clause) + 1} · ${shortHash(d.clauseHash)}`,
            actor: creatorLabel(r.feePayer),
          });
          break;
        case "claimed":
          add({ event: `${d.owner.toBase58() === me ? "You claimed" : "Claimed"} ${usdcFmt(num(d.paid))} mUSDC`, v: num(d.version), detail: "1 mUSDC per winning share", actor: holder(d.owner.toBase58()) });
          break;
        case "bondToppedUp":
          add({ event: "Bond topped up", detail: `${usdcFmt(num(d.amount))} mUSDC`, actor: creatorLabel(r.feePayer) });
          break;
        case "bondWithdrawn":
          {
            // The creator gets what's left in the bond plus the winning shares it bought in exits.
            const left = num(d.bondBalance);
            const shares = num(d.winningShares);
            add({
              event: "Bond withdrawn",
              detail:
                shares > 0
                  ? `${usdcFmt(left + shares)} mUSDC to the creator, with the winning shares it bought in exits`
                  : `${usdcFmt(left)} mUSDC to the creator`,
              actor: creatorLabel(r.feePayer),
            });
          }
          break;
      }
    }
  }
  return out;
}

export function Timeline({ entries, newFrom, loading = false }: { entries: Entry[]; newFrom: number; loading?: boolean }) {
  const days = new Set(entries.map((e) => utcDay(e.ts)));
  const dated = days.size > 1;
  return (
    <section aria-labelledby="tl-title">
      <div className="section-head">
        <h2 className="label" id="tl-title">
          Timeline
        </h2>
        <span className="note">
          {dated || entries.length === 0 ? "UTC" : `${utcDay(entries[0].ts)}, UTC`} · every step with its devnet transaction
        </span>
      </div>
      {loading && entries.length === 0 && <Progress>Reading the market’s transactions from devnet…</Progress>}
      <ol className={`timeline${dated ? " timeline--dated" : ""}`}>
        {entries.map((e, i) => (
          <li key={e.key} className={`timeline__item${i >= newFrom ? " is-new" : ""}`}>
            <span className="timeline__time">{dated ? utcShort(e.ts) : utcTime(e.ts)}</span>
            <div className="timeline__main">
              <p className="timeline__event">
                {e.event}
                {e.v ? (
                  <>
                    {" "}
                    <Stamp v={e.v} />
                  </>
                ) : null}
              </p>
              {e.detail && <p className="timeline__detail">{e.detail}</p>}
              <p className="timeline__meta">
                <span className="timeline__actor">{e.actor}</span>
                <TxLink sig={e.sig} what={`${e.event}: devnet transaction`} />
              </p>
            </div>
          </li>
        ))}
      </ol>
    </section>
  );
}
