"use client";
// SC4 Rules history: every version newest first, with its reason, the changed
// clause as a blackline, the full clause set, its hash, the pin and window it
// opened, the exits it paid, and its transactions.
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { PublicKey } from "@solana/web3.js";
import { useWallet } from "../WalletProvider";
import { Button, ClauseText, Notice, PinScale, Progress, Stamp, TxLink, Change, Icon } from "../ui";
import { shortHash } from "./Timeline";
import { eventsNamed } from "./Resolution";
import { big, derive, num } from "./derive";
import { type MarketView, type RulesAccount, loadMarket } from "@/lib/market.ts";
import { type TxRecord, fetchHistoryForPage } from "@/lib/timeline.ts";
import { program, rulesAddress } from "@/lib/pinned.ts";
import { explorerAddress } from "@/lib/config.ts";
import { centsFmt, centsNum, duration, sharesFmt, shortKey, usdcFmt, utcDay, utcTime } from "@/lib/format.ts";

interface Loaded {
  view: MarketView;
  versions: RulesAccount[];
  history: TxRecord[];
  /** The transactions couldn't be read: versions show without links, exits or records. */
  partial: boolean;
}

/** Every price the program recorded, from its events: what the pin averages. */
function priceRecords(history: TxRecord[]): { ts: number; price: number }[] {
  const out: { ts: number; price: number }[] = [];
  for (const r of history) {
    for (const e of r.events) {
      const d = e.data;
      const price =
        e.name === "marketOpened" || e.name === "priceSampled"
          ? d.price
          : e.name === "bought" || e.name === "sold"
            ? d.priceAfter
            : e.name === "amendmentAnnounced"
              ? d.marketPrice
              : null;
      if (price != null) out.push({ ts: num(d.ts), price: num(price) });
    }
  }
  return out.sort((a, b) => a.ts - b.ts);
}

export function RulesHistory({ address }: { address: string }) {
  const w = useWallet();
  const [data, setData] = useState<Loaded | null>(null);
  const [error, setError] = useState(false);
  let key: PublicKey | null = null;
  try {
    key = new PublicKey(address);
  } catch {
    key = null;
  }

  const load = useCallback(async () => {
    if (!key) return;
    setError(false);
    try {
      const view = await loadMarket(w.connection, key, null);
      if (!view) {
        setError(true);
        return;
      }
      const count = Math.max(view.m.currentVersion, 1);
      const infos = await w.connection.getMultipleAccountsInfo(
        Array.from({ length: count }, (_, i) => rulesAddress(key!, i + 1)),
        "confirmed",
      );
      const coder = program(w.connection).coder;
      const versions = infos.flatMap((info) => (info ? [coder.accounts.decode("rulesVersion", info.data) as RulesAccount] : []));
      const history = await fetchHistoryForPage(w.connection, key).catch(() => null);
      setData({ view, versions, history: history ?? [], partial: history === null });
    } catch {
      setError(true);
    }
  }, [address, w.connection]);

  useEffect(() => {
    void load();
  }, [load]);

  const back = (
    <Link className="btn btn--text" href={`/m/${address}`}>
      Back to the market
    </Link>
  );

  if (error || !key) {
    return (
      <div className="history">
        <Notice kind="error" title="Couldn’t read the rules" actions={<Button variant="secondary" onClick={() => void load()}>Retry</Button>}>
          Devnet didn’t answer. Your position and the market are unchanged.
        </Notice>
        <p>{back}</p>
      </div>
    );
  }

  if (!data) {
    return (
      <div className="history" aria-busy="true">
        <Progress>Reading the rules from devnet…</Progress>
        {[0, 1].map((i) => (
          <div className="version" key={i}>
            <div className="version__rev">
              <span className="sk sk--fig" />
            </div>
            <div className="version__body">
              <span className="sk sk--line sk--mid" />
              <span className="sk sk--line" />
              <span className="sk sk--line sk--short" />
            </div>
          </div>
        ))}
      </div>
    );
  }

  const { view, versions, history, partial } = data;
  const d = derive(view, null);
  const records = priceRecords(history);
  const current = view.m.currentVersion;
  const newestFirst = [...versions].sort((a, b) => b.version - a.version);

  return (
    <>
      <div className="market__head">
        <p className="market__meta">
          <span className="tag">Rules history</span>
          <span className="mono">Market {shortKey(address)}</span>
          {back}
        </p>
        <h1 className="market__question">{d.question}</h1>
      </div>
      {partial && (
        <Notice kind="warning" title="Transactions didn’t load" actions={<Button variant="secondary" onClick={() => void load()}>Retry</Button>}>
          The rules below are read from devnet, but their transaction links, exits and price records are missing.
        </Notice>
      )}
      {versions.length === 1 && (
        <Notice kind="success" title="No changes since the market opened">
          These are the opening rules. If the creator changes a clause, the change appears here with its reason, its pin and its exit window.
        </Notice>
      )}
      <ol className="history" aria-label="Versions, newest first">
        {newestFirst.map((r) => {
          const v = r.version;
          const prev = versions.find((x) => x.version === v - 1);
          const ci = r.changedClause;
          const announced = num(r.announcedTs);
          const published = eventsNamed(history, "rulesPublished").find((e) => e.data.version === 1);
          const announcement = eventsNamed(history, "amendmentAnnounced").find((e) => e.data.version === v);
          const sig = v === 1 ? published?.sig : announcement?.sig;
          const when = v === 1 && published ? (history.find((h) => h.signature === published.sig)?.blockTime ?? announced) : announced;
          const exits = eventsNamed(history, "exited").filter((e) => e.data.windowVersion === v);
          const exitYes = exits.filter((e) => e.data.side === 0).reduce((s, e) => s + big(e.data.shares), 0n);
          const exitNo = exits.filter((e) => e.data.side === 1).reduce((s, e) => s + big(e.data.shares), 0n);
          const exitPaid = exits.reduce((s, e) => s + big(e.data.paid), 0n);
          const status = v === current ? "In force" : v === 1 ? "Opening rules" : `Replaced by v${v + 1}`;

          // The pin averages the records over the window before the announcement
          // (or since the opening, if shorter); the record before it held at its start.
          const twap = num(view.m.twapWindowSecs);
          const from = announced - twap;
          const inRange = records.filter((x) => x.ts >= from && x.ts < announced);
          const before = records.filter((x) => x.ts < from).at(-1);
          const marks = before ? [before, ...inRange] : inRange;
          const pinCents = centsNum(num(r.pinYes));
          const marketCents = centsNum(d.price);
          const windowEnd = num(r.windowEnd);

          return (
            <li className="version" key={v}>
              <div className="version__rev">
                <span className="stamp stamp--lg">v{v}</span>
                <span className="mono muted">
                  {utcDay(when)}
                  <br />
                  {utcTime(when)} UTC
                </span>
                <span className="label">{status}</span>
              </div>
              <div className="version__body">
                {v > 1 && (
                  <div className="panel">
                    <p className="label">Reason</p>
                    <p className="lead">{r.reason}</p>
                  </div>
                )}
                <div>
                  {v > 1 && (
                    <div className="section-head">
                      <h2 className="label">Changed: clause {ci + 1}</h2>
                      <Change from={v - 1} to={v} />
                    </div>
                  )}
                  <ol className="clauses">
                    {r.clauses.map((c, i) => (
                      <li key={i} className={`clause${v > 1 && i === ci ? " clause--changed" : ""}`}>
                        <span className="clause__num">{i + 1}</span>
                        <div className="clause__body">
                          <p>{v > 1 && i === ci ? <ClauseText text={c} before={prev?.clauses[i] ?? ""} /> : c}</p>
                        </div>
                      </li>
                    ))}
                  </ol>
                </div>
                {v > 1 && (
                  <div>
                    <div className="section-head">
                      <h2 className="label">Pin and window</h2>
                      <span className="note">
                        Exit window {d.now < windowEnd ? "open until" : "closed at"} {utcDay(windowEnd)}, {utcTime(windowEnd)} UTC
                      </span>
                    </div>
                    <PinScale
                      pin={pinCents}
                      market={marketCents}
                      samples={marks.map((x) => centsNum(x.price))}
                      label={
                        <>
                          Pin {centsFmt(num(r.pinYes))}¢ <Stamp v={v - 1} />
                        </>
                      }
                      aria={`Pin of ${centsFmt(num(r.pinYes))} cents for v${v - 1} holders${marks.length ? `: the time-weighted average of ${marks.length} price ${marks.length === 1 ? "record" : "records"}, at ${marks.map((x) => centsFmt(x.price)).join(", ")} cents` : ""}. Market now at ${marketCents.toFixed(1)} cents.`}
                    />
                    <p className="scale__caption">
                      Time-weighted average of {marks.length > 0 ? `the ${marks.length} price ${marks.length === 1 ? "record" : "records"}` : "the price records"} from{" "}
                      {before ? utcTime(from) : `the market’s opening at ${utcTime(marks[0]?.ts ?? from)}`} to the announcement at {utcTime(announced)} UTC (the
                      window is {duration(twap)}, or since the opening if shorter).{marks.length > 0 && " Each mark is a record."}
                    </p>
                  </div>
                )}
                <dl className="terms">
                  <div>
                    <dt>Hash</dt>
                    <dd className="mono">{shortHash(r.hash)}</dd>
                  </div>
                  {v === 1 ? (
                    <div>
                      <dt>Pin and window</dt>
                      <dd>None: these are the opening rules</dd>
                    </div>
                  ) : (
                    <div>
                      <dt>Exits so far</dt>
                      <dd>
                        {exits.length === 0
                          ? "None"
                          : `${[exitYes > 0n ? `${sharesFmt(exitYes)} YES` : "", exitNo > 0n ? `${sharesFmt(exitNo)} NO` : ""].filter(Boolean).join(" and ")}, ${usdcFmt(exitPaid)} mUSDC from the bond`}
                      </dd>
                    </div>
                  )}
                </dl>
                <p className="version__links">
                  {sig && <TxLink sig={sig} what={v === 1 ? "Publication transaction" : "Announcement transaction"} />}
                  <a className="tx" href={explorerAddress(rulesAddress(view.address, v).toBase58())} target="_blank" rel="noreferrer">
                    Rules account <span className="mono">{shortKey(rulesAddress(view.address, v).toBase58())}</span>
                    <Icon name="out" />
                  </a>
                </p>
              </div>
            </li>
          );
        })}
      </ol>
    </>
  );
}
