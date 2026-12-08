"use client";
// SC2 Market: one market read from devnet every 15 s while visible. The
// banner, positions, trade panel, bond, rules, judge block and timeline.
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { type Connection, PublicKey, type TokenBalance } from "@solana/web3.js";
import { useWallet } from "../WalletProvider";
import { Button, ClauseText, Countdown, Notice, PinScale, Progress, Stamp, TxLink, Change } from "../ui";
import { Timeline, timelineEntries, shortHash, TEAM } from "./Timeline";
import { avgCost, big, derive, num, type Derived } from "./derive";
import { type MarketView, buyQuote, chainNow, coverageMax, exitPayment, loadMarket, pinEstimate, poolPrice, sellQuote } from "@/lib/market.ts";
import { type TxRecord, fetchHistoryForPage } from "@/lib/timeline.ts";
import { MUSDC_MINT, OUTCOME_YES, PM_AMM_PROGRAM_ID, SIDE_NO, SIDE_YES, buyIxs, exitIx, positionAddress, program, sellIxs } from "@/lib/pinned.ts";
import { TxError, sendIxs } from "@/lib/send.ts";
import { centsFmt, centsNum, duration, sharesFmt, shortKey, usdcFmt, utcDateMinute, utcDateTime } from "@/lib/format.ts";
import { JUDGE_AMENDED_CLAUSE, JUDGE_CLAUSE_INDEX, JUDGE_REASON } from "@/lib/template.ts";
import { Resolution, eventsNamed, viewerClaims } from "./Resolution";

const POLL_MS = 15_000;
const SLOW_MS = 10_000;

type TopNotice = { kind: "success" | "error" | "warning"; title: string; body?: React.ReactNode; actions?: React.ReactNode } | null;

function programError(e: unknown): { code: number | null; pmAmm: boolean; sig: string | null; message: string } {
  if (e instanceof TxError) {
    const pmAmm = e.logs.some((l) => l.startsWith(`Program ${PM_AMM_PROGRAM_ID.toBase58()} failed`));
    return { code: e.code, pmAmm, sig: e.signature, message: e.message };
  }
  return { code: null, pmAmm: false, sig: null, message: e instanceof Error ? e.message : String(e) };
}

function useMarket(address: PublicKey | null) {
  const w = useWallet();
  const [view, setView] = useState<MarketView | null | undefined>(undefined);
  const [failed, setFailed] = useState(false);
  const [history, setHistory] = useState<TxRecord[]>([]);
  const [historyLoaded, setHistoryLoaded] = useState(false);
  const historyLoadedRef = useRef(false);
  const cache = useRef(new Map<string, TxRecord>());
  const viewRef = useRef<MarketView | null>(null);
  const viewer = w.publicKey;
  const failedRef = useRef(false);
  failedRef.current = failed;

  const load = useCallback(async () => {
    if (!address) return;
    try {
      const prev = viewRef.current;
      const v = await loadMarket(w.connection, address, viewer, prev?.m.currentVersion ?? 1, prev?.keys);
      viewRef.current = v;
      setView(v);
      setFailed(false);
    } catch {
      setFailed(true);
    }
  }, [address, viewer, w.connection]);

  const loadHistory = useCallback(async () => {
    if (!address) return;
    try {
      setHistory(await fetchHistoryForPage(w.connection, address, cache.current));
      historyLoadedRef.current = true;
      setHistoryLoaded(true);
    } catch {
      /* the timeline keeps what it had; the next poll retries until it loads */
    }
  }, [address, w.connection]);

  // Poll every 15 s while the tab is visible; back off to 30 s after a failure.
  useEffect(() => {
    let timer: number | undefined;
    let stopped = false;
    const tick = async () => {
      if (!document.hidden) {
        await load();
        if (!historyLoadedRef.current) void loadHistory();
      }
      if (!stopped) timer = window.setTimeout(tick, failedRef.current ? POLL_MS * 2 : POLL_MS);
    };
    void tick();
    const onVisible = () => {
      if (!document.hidden) void load();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      stopped = true;
      window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [load, loadHistory]);

  return { view, failed, history, historyLoaded, load, loadHistory };
}

export function MarketScreen({ address }: { address: string }) {
  const key = useMemo(() => {
    try {
      return new PublicKey(address);
    } catch {
      return null;
    }
  }, [address]);
  const w = useWallet();
  const { view, failed, history, historyLoaded, load, loadHistory } = useMarket(key);
  const [top, setTop] = useState<TopNotice>(null);
  // A notice belongs to the market state it reported: a new version or status replaces it.
  const stage = view ? `${view.status}:${view.m.currentVersion}` : "";
  useEffect(() => setTop(null), [stage]);
  const [animateFrom, setAnimateFrom] = useState<number | undefined>(undefined);
  const [historyBase, setHistoryBase] = useState<number | null>(null);
  const [slow, setSlow] = useState(false);

  useEffect(() => {
    if (view !== undefined) return;
    const t = window.setTimeout(() => setSlow(true), SLOW_MS);
    return () => window.clearTimeout(t);
  }, [view]);

  const refreshAll = useCallback(async () => {
    await Promise.all([load(), loadHistory(), w.refresh()]);
  }, [load, loadHistory, w]);

  if (!key || view === null) {
    return (
      <div className="market">
        <Notice kind="error" title="No market at this address" actions={<Link className="btn btn--secondary" href="/">Back to the start</Link>}>
          Nothing on devnet matches <span className="mono">{address}</span>.
        </Notice>
      </div>
    );
  }
  if (view === undefined) {
    return (
      <div className="market" aria-busy="true">
        <Progress>Reading the market from devnet…</Progress>
        {(slow || failed) && (
          <Notice kind="warning" title="Devnet is slow" actions={<Button variant="secondary" onClick={() => void load()}>Retry</Button>}>
            The market hasn’t loaded yet. Try again, or wait: it keeps trying.
          </Notice>
        )}
        <div className="market__head">
          <span className="sk sk--line sk--short" />
          <span className="sk sk--title" />
          <span className="sk sk--line sk--mid" />
        </div>
        <div className="market__cols">
          <div className="market__money">
            <span className="sk sk--fig" />
            <span className="sk sk--block" />
            <span className="sk sk--block" />
          </div>
          <div className="market__doc">
            <span className="sk sk--line" />
            <span className="sk sk--line" />
            <span className="sk sk--line sk--mid" />
            <span className="sk sk--block" />
          </div>
        </div>
      </div>
    );
  }

  const d = derive(view, w.publicKey);
  const resolved = view.status === "Resolved" || view.status === "Settled";
  const claimed = viewerClaims(history, w.publicKey?.toBase58()).paid;
  const entries = timelineEntries(history, w.publicKey, d.isTeamMarket, num(view.m.exitWindowSecs));
  return (
    <div className="market">
      {d.exitable.length > 0 && (
        <Banner view={view} d={d} animateFrom={animateFrom} onExited={refreshAll} setTop={setTop} />
      )}
      {top && (
        <Notice kind={top.kind} title={top.title} actions={top.actions}>
          {top.body}
        </Notice>
      )}
      <Head view={view} d={d} />
      <div className="market__cols">
        <div className="market__money">
          {failed && <StaleNotice readAt={view.readAt} retry={() => void load()} />}
          {resolved && <Resolution view={view} d={d} history={history} after={refreshAll} />}
          {!resolved && <Prices d={d} readAt={view.readAt} />}
          <Positions view={view} d={d} claimed={claimed} />
          {view.status === "Open" && !d.ended && (d.isShowcase || (d.isJudge && !d.viewerIsJudge) ? (
            <ReadOnlyNote showcase={d.isShowcase} />
          ) : (
            <TradePanel view={view} d={d} setTop={setTop} after={refreshAll} />
          ))}
          <Bond view={view} d={d} history={history} />
        </div>
        <div className="market__doc">
          <Rules view={view} />
          {/* After the end time no change can be announced, so only a done change still shows. */}
          {d.viewerIsJudge && (view.m.currentVersion > 1 || (view.status === "Open" && !d.ended)) && (
            <JudgeBlock
              view={view}
              d={d}
              history={history}
              onAmended={async (pinCents) => {
                // The buy notice's "next step" hint is done now; the banner takes over.
                setTop(null);
                setHistoryBase(entries.length);
                setAnimateFrom(pinCents);
                await refreshAll();
              }}
            />
          )}
          <Timeline entries={entries} newFrom={historyBase ?? entries.length} loading={!historyLoaded} />
        </div>
      </div>
    </div>
  );
}

/** Trading is off in the app on the team's showcase and on another judge's market. */
function ReadOnlyNote({ showcase }: { showcase: boolean }) {
  return (
    <section className="panel panel--sheet trade" aria-labelledby="trade-title">
      <div className="panel__head">
        <h2 className="label" id="trade-title">
          Trade
        </h2>
      </div>
      <p className="note">
        {showcase
          ? "The team’s wallets trade the showcase market, so its record stays one clean lifecycle. Open your own market to trade."
          : "This market belongs to another judge, so the app doesn’t trade in it. Open your own market to trade."}
      </p>
      <div className="actions">
        <Link className="btn btn--secondary" href="/">
          Open my market
        </Link>
      </div>
    </section>
  );
}

function StaleNotice({ readAt, retry }: { readAt: number; retry: () => void }) {
  return (
    <Notice kind="warning" title="Devnet is slow" actions={<Button variant="secondary" onClick={retry}>Retry</Button>}>
      The last good read is {Math.round((Date.now() - readAt) / 1000)} s old, so prices and positions may be out of date.
    </Notice>
  );
}

function Head({ view, d }: { view: MarketView; d: Derived }) {
  return (
    <header className="market__head">
      <p className="market__meta">
        {d.isJudge && <span className="tag">Demo template</span>}
        {d.isShowcase && <span className="tag">Showcase market</span>}
        <span>{d.isTeamMarket ? TEAM : `Creator · ${shortKey(view.m.creator.toBase58())}`}</span>
        <span className="mono">Market {shortKey(view.address.toBase58())}</span>
      </p>
      <h1 className="market__question">{d.question}</h1>
      <dl className="facts">
        <div>
          <dt>Status</dt>
          <dd>{d.statusLabel}</dd>
        </div>
        <div>
          <dt>Ends</dt>
          <dd>{utcDateMinute(num(view.m.endTs))}</dd>
        </div>
        <div>
          <dt>Rules</dt>
          <dd>
            <Stamp v={view.m.currentVersion} />
          </dd>
        </div>
        {d.windowOpen && (
          <div>
            <dt>Exit window closes</dt>
            <dd>{utcDateMinute(d.windowEnd)}</dd>
          </div>
        )}
      </dl>
    </header>
  );
}

function Age({ readAt }: { readAt: number }) {
  const [, setTick] = useState(0);
  useEffect(() => {
    const t = window.setInterval(() => setTick((x) => x + 1), 1000);
    return () => window.clearInterval(t);
  }, []);
  return <p className="age">Updated {Math.max(0, Math.round((Date.now() - readAt) / 1000))} s ago</p>;
}

function Prices({ d, readAt }: { d: Derived; readAt: number }) {
  return (
    <section className="prices" aria-labelledby="prices-title">
      <div className="section-head">
        <h2 className="label" id="prices-title">
          Prices
        </h2>
        <Age readAt={readAt} />
      </div>
      <div className="prices__row">
        <div className="price">
          <span className="price__side">YES</span>
          <span className="fig fig--price">
            {centsFmt(d.price)}
            <span className="fig__unit">¢</span>
          </span>
        </div>
        <div className="price">
          <span className="price__side">NO</span>
          <span className="fig fig--price">
            {centsFmt(1_000_000 - d.price)}
            <span className="fig__unit">¢</span>
          </span>
        </div>
      </div>
    </section>
  );
}

/**
 * The pin estimate, recomputed each second from chain time while the market is
 * open and no window is: the average keeps moving between reads, and the figure
 * shown just before an announcement should match the pin it stores.
 */
function useLiveEstimate(view: MarketView, d: Derived): number {
  const ticking = !d.windowOpen && !d.ended && view.status === "Open";
  const [, setTick] = useState(0);
  useEffect(() => {
    if (!ticking) return;
    const t = window.setInterval(() => setTick((x) => x + 1), 1000);
    return () => window.clearInterval(t);
  }, [ticking]);
  if (!ticking || !view.pool || view.m.ringLen === 0) return d.estimate;
  const now = chainNow(view);
  return pinEstimate(view.m, poolPrice(view.pool, now), now);
}

function Positions({ view, d, claimed }: { view: MarketView; d: Derived; claimed: bigint }) {
  const estimate = useLiveEstimate(view, d);
  const rows: React.ReactNode[] = [];
  const resolved = view.status === "Resolved" || view.status === "Settled";
  let exitedNote: string | null = null;
  view.positions.forEach((p, i) => {
    if (!p) return;
    const version = i + 1;
    const inWindow = d.windowOpen && version < view.m.windowVersion;
    const follows = !d.windowOpen && version < view.m.currentVersion;
    for (const yes of [true, false]) {
      const shares = big(yes ? p.yes : p.no);
      if (shares === 0n) continue;
      const side = yes ? "YES" : "NO";
      const pinned = yes ? d.pinYes : 1_000_000 - d.pinYes;
      const est = yes ? estimate : 1_000_000 - estimate;
      const sidePrice = yes ? d.price : 1_000_000 - d.price;
      const won = resolved && yes === (view.m.outcome === OUTCOME_YES);
      const value = resolved ? (won ? shares : 0n) : (shares * BigInt(sidePrice)) / 1_000_000n;
      const label = inWindow ? "Pinned" : "Pin";
      rows.push(
        <tr key={`${version}${side}`}>
          <td data-label="Rules">
            <Stamp v={version} />
            {follows && <span className="muted"> follows v{view.m.currentVersion}</span>}
          </td>
          <td data-label="Side">{side}</td>
          <td className="r" data-label="Shares">
            {sharesFmt(shares)}
          </td>
          <td className="r" data-label="Avg cost">
            {centsFmt(avgCost(big(yes ? p.costYes : p.costNo), shares))}¢
          </td>
          <td className="r" data-label="Value">
            {usdcFmt(value)}
          </td>
          <td className="r" data-label={label}>
            {resolved ? (
              won ? "Won" : "Lost"
            ) : inWindow ? (
              <span className="hl">{centsFmt(pinned)}¢</span>
            ) : follows || version < view.m.currentVersion ? (
              "Closed"
            ) : (
              `est. ${centsFmt(est)}¢`
            )}
          </td>
        </tr>,
      );
    }
    if (big(p.yes) === 0n && big(p.no) === 0n && big(p.exitPaid) > 0n) {
      exitedNote = `No shares left under v${version}. You exited them for ${usdcFmt(big(p.exitPaid))} mUSDC from the bond, which holds them until resolution.`;
    }
  });
  const holdsCurrent = view.positions[view.m.currentVersion - 1];
  const showEstimate = rows.length > 0 && !d.windowOpen && holdsCurrent && (big(holdsCurrent.yes) > 0n || big(holdsCurrent.no) > 0n);
  return (
    <section className="positions" aria-labelledby="pos-title">
      <div className="section-head">
        <h2 className="label" id="pos-title">
          Your positions
        </h2>
        {rows.length > 0 && <span className="note">{resolved ? "Value at resolution" : "Value at market"}, in mUSDC</span>}
      </div>
      <table className="table table--stack">
        <thead>
          <tr>
            <th scope="col">Rules</th>
            <th scope="col">Side</th>
            <th scope="col" className="r">
              Shares
            </th>
            <th scope="col" className="r">
              Avg cost
            </th>
            <th scope="col" className="r">
              Value
            </th>
            <th scope="col" className="r">
              {d.windowOpen ? "Pinned" : "Pin"}
            </th>
          </tr>
        </thead>
        <tbody>
          {rows.length > 0 ? (
            rows
          ) : (
            <tr className="table__empty">
              <td colSpan={6}>
                {exitedNote ??
                  (claimed > 0n ? (
                    `No open position. You claimed ${usdcFmt(claimed)} mUSDC.`
                  ) : resolved || d.ended || d.isShowcase || (d.isJudge && !d.viewerIsJudge) ? (
                    "You have no position in this market."
                  ) : (
                    <>
                      No position yet. Whatever you buy now is stamped <Stamp v={view.m.currentVersion} />.
                    </>
                  ))}
              </td>
            </tr>
          )}
        </tbody>
      </table>
      {rows.length > 0 && exitedNote && <p className="note">{exitedNote}</p>}
      {showEstimate && (
        <p className="note">
          Pin estimate: the time-weighted price over the last {duration(num(view.m.twapWindowSecs))}. If the creator changes a
          clause now, this is about what you could exit at.
        </p>
      )}
      {d.exitable.length > 0 && (
        <p className="note">
          Clause {(view.rules?.changedClause ?? 0) + 1} changed after you bought. Your <Stamp v={d.exitable[0].version} /> shares
          can exit at the pinned price until {utcDateTime(d.windowEnd)}.
        </p>
      )}
    </section>
  );
}

function parseAmount(s: string): number | null {
  const t = s.replace(/,/g, "").trim();
  if (!/^\d*(\.\d{0,6})?$/.test(t) || t === "" || t === ".") return null;
  return Math.round(Number(t) * 1_000_000);
}

function TradePanel({
  view,
  d,
  setTop,
  after,
}: {
  view: MarketView;
  d: Derived;
  setTop: (n: TopNotice) => void;
  after: () => Promise<void>;
}) {
  const w = useWallet();
  const [yes, setYes] = useState(true);
  const [text, setText] = useState("10.00");
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<TopNotice>(null);
  const amount = parseAmount(text);
  const now = d.now;
  const balance = Math.round((w.usdc ?? 0) * 1_000_000);
  const cap = coverageMax(view, yes, now);
  const quote = view.pool && amount && amount > 0 ? buyQuote(view.pool, yes, amount, now) : null;
  const side = yes ? "YES" : "NO";
  // A position account stays after an exit, so its presence means this wallet already traded.
  const tradedBefore = view.positions.some((p) => p !== null);
  const leads = !tradedBefore && d.viewerIsJudge;
  const roomShares = Number(view.bond) - num(yes ? view.m.pinnedYes : view.m.pinnedNo);

  let error: string | null = null;
  let useCap = false;
  if (amount === null) error = "Enter an amount in mUSDC, like 10.00.";
  else if (amount <= 0) error = null;
  else if (amount > balance) error = `Your balance is ${usdcFmt(balance)} mUSDC.`;
  else if (amount > cap) {
    error = `The bond covers ${sharesFmt(Math.max(roomShares, 0))} more ${side} shares: buy up to ${usdcFmt(cap)} mUSDC.`;
    useCap = cap > 0;
  }
  // A wallet opened on this page first has nothing yet: the start page funds
  // automatically, other pages on request.
  const unfunded = w.usdc !== null && w.usdc < 10;
  const lowSol = !unfunded && w.sol !== null && w.sol < 0.003;
  const [toppingUp, setToppingUp] = useState(false);
  const [topUpFailed, setTopUpFailed] = useState(false);
  const topUp = async () => {
    setToppingUp(true);
    const ok = await w.topUp();
    setTopUpFailed(!ok);
    setToppingUp(false);
    if (ok) w.announce("Pinned Terms topped up this wallet.");
  };
  const canBuy = !!quote && amount !== null && amount > 0 && !error && !busy && !!w.keypair && !lowSol;

  // F12: what this wallet holds on the chosen side, per rules version.
  const holdings = view.positions.flatMap((p) => {
    const shares = p ? big(yes ? p.yes : p.no) : 0n;
    return p && shares > 0n ? [{ version: p.version, shares }] : [];
  });
  const [sellOpen, setSellOpen] = useState(false);
  const [selling, setSelling] = useState<number | null>(null);

  const sell = async (version: number, requoted = false) => {
    if (!w.keypair || !view.pool) return;
    setSelling(version);
    setResult(null);
    try {
      const fresh = await loadMarket(w.connection, view.address, w.publicKey, view.m.currentVersion, view.keys);
      const v = fresh ?? view;
      const held = v.positions[version - 1];
      const shares = held ? big(yes ? held.yes : held.no) : 0n;
      if (shares <= 0n) {
        setResult({ kind: "error", title: "Nothing to sell", body: `This wallet holds no ${side} under v${version} any more.` });
        return;
      }
      const q = sellQuote(v.pool!, yes, Number(shares), chainNow(v));
      const ixs = await sellIxs(program(w.connection), w.keypair.publicKey, v.keys, version, yes ? SIDE_YES : SIDE_NO, shares, BigInt(q.minOut));
      const sig = await sendIxs(w.connection, ixs, [w.keypair]);
      // Report what the transaction paid, not the quote made before it.
      const got = await usdcReceived(w.connection, sig, w.keypair.publicKey).catch(() => null);
      await after();
      setSellOpen(false);
      setResult({
        kind: "success",
        title: `Sold ${sharesFmt(shares)}\u00a0${side} v${version} at market`,
        body: (
          <>
            Received {usdcFmt(got ?? q.out)}&nbsp;mUSDC from the pool · <TxLink sig={sig} what="Sale transaction" />
          </>
        ),
      });
      w.announce(`Sold ${sharesFmt(shares)} ${side} at market.`);
    } catch (e) {
      const pe = programError(e);
      if (pe.pmAmm && pe.code === 6007 && !requoted) {
        setSelling(null);
        return sell(version, true);
      }
      const link = pe.sig ? <TxLink sig={pe.sig} what="Failed transaction" /> : null;
      setResult(
        pe.pmAmm && pe.code === 6007
          ? {
              kind: "error",
              title: "Price moved",
              body: "We re-quoted once, and the price moved past your 1% limit again. Nothing was sold.",
              actions: <Button variant="secondary" onClick={() => void sell(version)}>Retry with a new quote</Button>,
            }
          : {
              kind: "error",
              title: "The sale didn’t land",
              body: <>Nothing was sold. {pe.code !== null ? `The program refused it (error ${pe.code}).` : "Devnet didn’t confirm it."} {link}</>,
              actions: <Button variant="secondary" onClick={() => void sell(version)}>Retry</Button>,
            },
      );
    } finally {
      setSelling(null);
    }
  };

  const buy = async (requoted = false) => {
    if (!w.keypair || !view.pool || !amount) return;
    setBusy(true);
    setResult(null);
    try {
      const fresh = await loadMarket(w.connection, view.address, w.publicKey, view.m.currentVersion, view.keys);
      const v = fresh ?? view;
      const q = buyQuote(v.pool!, yes, amount, chainNow(v));
      const ixs = await buyIxs(program(w.connection), w.keypair.publicKey, v.keys, v.m.currentVersion, yes ? SIDE_YES : SIDE_NO, BigInt(amount), BigInt(q.minOut));
      const version = v.m.currentVersion;
      const held = v.positions[version - 1];
      const before = held ? big(yes ? held.yes : held.no) : 0n;
      const sig = await sendIxs(w.connection, ixs, [w.keypair]);
      // Report what the transaction minted, not the quote made before it.
      const pos = await program(w.connection)
        .account.position.fetchNullable(positionAddress(v.address, w.keypair.publicKey, version), "confirmed")
        .catch(() => null);
      const delta = pos ? big(yes ? pos.yes : pos.no) - before : 0n;
      const minted = delta > 0n ? delta : BigInt(q.shares);
      const avg = minted > 0n ? Number((BigInt(amount) * 1_000_000n) / minted) : q.avgPrice;
      await after();
      setTop({
        kind: "success",
        title: `Bought ${sharesFmt(minted)} ${side} under v${version}`,
        body: (
          <>
            {usdcFmt(amount)}&nbsp;mUSDC at an average cost of {centsFmt(avg)}¢ · <TxLink sig={sig} what="Buy transaction" />
            {d.viewerIsJudge && version === 1 && (
              <>
                <br />
                Next, step 2 of 3: Play the creator, below the rules.
              </>
            )}
          </>
        ),
      });
      w.announce(`Bought ${sharesFmt(minted)} ${side} under v${version}.`);
    } catch (e) {
      const pe = programError(e);
      // Re-quote once when the price moved past the limit (pm-AMM SlippageExceeded),
      // or when a pool just seeded refused the swap (InsufficientVault, seen in the
      // same second as its first deposit): wait for the clock to move, then retry.
      if (pe.pmAmm && (pe.code === 6007 || pe.code === 6015) && !requoted) {
        setBusy(false);
        if (pe.code === 6015) await new Promise((r) => setTimeout(r, 2000));
        return buy(true);
      }
      const link = pe.sig ? <TxLink sig={pe.sig} what="Failed transaction" /> : null;
      if (!pe.pmAmm && pe.code === 6020) {
        setResult({ kind: "error", title: "The bond can’t cover this buy", body: <>Nothing was bought. Lower the amount to the maximum shown. {link}</> });
      } else if (pe.pmAmm && pe.code === 6007) {
        setResult({
          kind: "error",
          title: "Price moved",
          body: "We re-quoted once, and the price moved past your 1% limit again. Nothing was bought.",
          actions: <Button variant="secondary" onClick={() => void buy()}>Retry with a new quote</Button>,
        });
      } else {
        setResult({
          kind: "error",
          title: "The buy didn’t land",
          body: <>Nothing was bought. {pe.code !== null ? `The program refused it (error ${pe.code}).` : "Devnet didn’t confirm it."} {link}</>,
          actions: <Button variant="secondary" onClick={() => void buy()}>Retry</Button>,
        });
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="panel panel--sheet trade" aria-labelledby="trade-title">
      <div className="panel__head">
        <h2 className="label" id="trade-title">
          Trade
        </h2>
        {leads && <span className="step">Step 1 of 3</span>}
      </div>
      {!tradedBefore && (
        <p className="lead">
          Buy YES or NO; your position is pinned to <Stamp v={view.m.currentVersion} />.
        </p>
      )}
      <fieldset className="segmented">
        <legend className="field__label">Side</legend>
        <label className="segmented__opt">
          <input type="radio" name="side" value="yes" checked={yes} onChange={() => setYes(true)} />
          <span>
            YES <span>{centsFmt(d.price)}¢</span>
          </span>
        </label>
        <label className="segmented__opt">
          <input type="radio" name="side" value="no" checked={!yes} onChange={() => setYes(false)} />
          <span>
            NO <span>{centsFmt(1_000_000 - d.price)}¢</span>
          </span>
        </label>
      </fieldset>
      <div className="field">
        <label className="field__label" htmlFor="amount">
          Amount
        </label>
        <div className="field__control">
          <input
            className="input input--amount"
            id="amount"
            inputMode="decimal"
            autoComplete="off"
            value={text}
            onChange={(e) => setText(e.target.value)}
            aria-invalid={!!error || undefined}
            aria-describedby="amount-hint amount-error"
          />
          <span className="field__unit">mUSDC</span>
        </div>
        <p className="field__hint" id="amount-hint">
          Balance {w.usdc === null ? "…" : `${usdcFmt(balance)} mUSDC`}
        </p>
        <p className="field__error" id="amount-error" hidden={!error}>
          {error}
        </p>
        {useCap && (
          <div className="actions">
            <Button variant="secondary" onClick={() => setText((cap / 1_000_000).toFixed(2))}>
              Buy {usdcFmt(cap)} mUSDC instead
            </Button>
          </div>
        )}
      </div>
      {quote && (
        <dl className="quote">
          <div>
            <dt>You get</dt>
            <dd>
              {sharesFmt(quote.shares)}&nbsp;{side} <Stamp v={view.m.currentVersion} />
            </dd>
          </div>
          <div>
            <dt>Average price</dt>
            <dd>{centsFmt(quote.avgPrice)}¢</dd>
          </div>
          <div>
            <dt>Fee, half to the bond</dt>
            <dd>{usdcFmt(quote.fee)}&nbsp;mUSDC</dd>
          </div>
          <div>
            <dt>Slippage limit</dt>
            <dd>1%</dd>
          </div>
        </dl>
      )}
      {!useCap && (
        <p className="cap">
          The bond covers {sharesFmt(Math.max(roomShares, 0))} more {side} shares: buy up to {usdcFmt(cap)}&nbsp;mUSDC.
        </p>
      )}
      {unfunded && (
        <Notice
          kind="warning"
          title="Fund this wallet to trade"
          actions={
            <Button variant="secondary" busy={w.status === "funding"} onClick={() => void w.fund()}>
              Fund my wallet
            </Button>
          }
        >
          This browser wallet has no mUSDC yet. Pinned Terms asks the pm-AMM faucet for 1,000 play mUSDC and covers the devnet SOL for fees.
          {w.status === "error" && w.error ? ` ${w.error.message}` : ""}
        </Notice>
      )}
      {lowSol && (
        <Notice
          kind="warning"
          title="Top up"
          actions={
            <Button variant="secondary" busy={toppingUp} onClick={() => void topUp()}>
              Fund from Pinned Terms
            </Button>
          }
        >
          This wallet has {w.sol?.toFixed(4)}&nbsp;SOL, not enough for the network fee.
          {topUpFailed && " Pinned Terms couldn’t send SOL just now. Try again in a minute."}
        </Notice>
      )}
      {result && (
        <Notice kind={result.kind} title={result.title} actions={result.actions}>
          {result.body}
        </Notice>
      )}
      <div className="actions">
        <Button onClick={() => void buy()} disabled={!canBuy} busy={busy}>
          Buy {side}
        </Button>
        <Button
          variant="text"
          aria-expanded={sellOpen && holdings.length > 0}
          aria-controls="sell-quote"
          disabled={holdings.length === 0}
          onClick={() => setSellOpen((o) => !o)}
        >
          Sell at market
        </Button>
      </div>
      {sellOpen && holdings.length > 0 && view.pool && (
        <div className="panel" id="sell-quote">
          {holdings.map((h) => {
            const q = sellQuote(view.pool!, yes, Number(h.shares), now);
            const exit = d.exitable.some((p) => p.version === h.version)
              ? exitPayment(h.shares, yes, BigInt(Math.round(d.pinYes)))
              : null;
            return (
              <div key={h.version}>
                <p className="cap">
                  Sell {sharesFmt(h.shares)}&nbsp;{side} <Stamp v={h.version} /> at market: about {usdcFmt(q.out)}&nbsp;mUSDC,
                  within a 1% slippage limit.
                  {exit !== null && <> Exit pays {usdcFmt(exit)}&nbsp;mUSDC from the bond.</>}
                </p>
                <div className="actions">
                  <Button
                    variant="secondary"
                    busy={selling === h.version}
                    disabled={(selling !== null && selling !== h.version) || lowSol || !w.keypair}
                    onClick={() => void sell(h.version)}
                  >
                    Sell {sharesFmt(h.shares)}&nbsp;{side}
                  </Button>
                </div>
              </div>
            );
          })}
        </div>
      )}
      {d.windowOpen && (
        <p className="note">
          Buying now opens a <Stamp v={view.m.currentVersion} /> position. It follows v{view.m.currentVersion} and can’t exit in this window.
        </p>
      )}
    </section>
  );
}

function Bond({ view, d, history }: { view: MarketView; d: Derived; history: TxRecord[] | null }) {
  const m = view.m;
  const withdrawn = view.status === "Settled" ? eventsNamed(history, "bondWithdrawn").at(-1) : undefined;
  if (view.status === "Settled") {
    return (
      <section className="bond" aria-labelledby="bond-title">
        <div className="section-head">
          <h2 className="label" id="bond-title">
            Creator’s bond
          </h2>
        </div>
        <dl className="terms">
          <div>
            <dt>Balance</dt>
            <dd>{usdcFmt(view.bond)}&nbsp;mUSDC</dd>
          </div>
          {withdrawn && (
            <div>
              <dt>Returned to the creator</dt>
              <dd>{usdcFmt(big(withdrawn.data.bondBalance) + big(withdrawn.data.winningShares))}&nbsp;mUSDC</dd>
            </div>
          )}
          <div>
            <dt>Paid in exits</dt>
            <dd>{usdcFmt(big(m.exitsPaid))}&nbsp;mUSDC</dd>
          </div>
        </dl>
        <p className="note">The creator withdrew the bond and the winning shares it bought in exits.</p>
      </section>
    );
  }
  const committed = d.windowOpen ? exitPayment(big(m.pinnedYes), true, big(m.pinYes)) + exitPayment(big(m.pinnedNo), false, big(m.pinYes)) : 0n;
  const heldYes = big(m.bondHeldYes);
  const heldNo = big(m.bondHeldNo);
  return (
    <section className="bond" aria-labelledby="bond-title">
      <div className="section-head">
        <h2 className="label" id="bond-title">
          Creator’s bond
        </h2>
      </div>
      <dl className="terms">
        <div>
          <dt>Balance</dt>
          <dd>{usdcFmt(view.bond)}&nbsp;mUSDC</dd>
        </div>
        <div>
          <dt>Pinned YES</dt>
          <dd>{sharesFmt(big(m.pinnedYes))}</dd>
        </div>
        <div>
          <dt>Pinned NO</dt>
          <dd>{sharesFmt(big(m.pinnedNo))}</dd>
        </div>
        {(heldYes > 0n || heldNo > 0n) && (
          <div>
            <dt>Held until resolution</dt>
            <dd>
              {heldYes > 0n && `${sharesFmt(heldYes)} YES`}
              {heldYes > 0n && heldNo > 0n && ", "}
              {heldNo > 0n && `${sharesFmt(heldNo)} NO`}
            </dd>
          </div>
        )}
        <div>
          <dt>Coverage</dt>
          <dd>{d.coverage}%</dd>
        </div>
      </dl>
      {committed > 0n && (
        <div className="commit" role="img" aria-label={`Committed to exits now: up to ${usdcFmt(committed)} of ${usdcFmt(view.bond)} mUSDC`}>
          <div className="commit__bar">
            <span className="commit__fill" style={{ width: `${Math.min(100, (Number(committed) / Math.max(Number(view.bond), 1)) * 100).toFixed(1)}%` }} />
          </div>
          <p className="note">
            Committed to exits now: up to <b className="num">{usdcFmt(committed)}&nbsp;mUSDC</b>
          </p>
        </div>
      )}
      <p className="note">
        {view.status === "Resolved"
          ? "After resolution, the creator withdraws what is left, with the winning shares the bond bought in exits."
          : "Each pinned share pays at most 1\u00a0mUSDC, so the bond covers every pinned share. Trading fees flow into the bond."}
      </p>
    </section>
  );
}

function Rules({ view }: { view: MarketView }) {
  const r = view.rules;
  if (!r) return null;
  const changed = r.version > 1 ? r.changedClause : -1;
  return (
    <section className="rules" aria-labelledby="rules-title">
      <div className="section-head">
        <h2 className="label" id="rules-title">
          Rules <Stamp v={r.version} />
        </h2>
        <Link href={`/m/${view.address.toBase58()}/rules`}>
          Rules history: {r.version} {r.version > 1 ? "versions" : "version"}
        </Link>
      </div>
      <ol className="clauses">
        {r.clauses.map((c, i) => (
          <li key={i} className={`clause${i === changed ? " clause--changed" : ""}`}>
            <span className="clause__num">{i + 1}</span>
            <div className="clause__body">
              <p>{c}</p>
              {i === changed && (
                <p className="clause__gloss">
                  <Change from={r.version - 1} to={r.version} />
                  <span>Reason: {r.reason}</span>
                </p>
              )}
            </div>
          </li>
        ))}
      </ol>
      <p className="hash">{shortHash(r.hash)}</p>
    </section>
  );
}

function JudgeBlock({
  view,
  d,
  history,
  onAmended,
}: {
  view: MarketView;
  d: Derived;
  history: TxRecord[];
  onAmended: (pinCents: number) => Promise<void>;
}) {
  const w = useWallet();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<{ title: string; body: string } | null>(null);
  const changed = view.m.currentVersion > 1;
  const holds = view.positions[0] && (big(view.positions[0].yes) > 0n || big(view.positions[0].no) > 0n);
  const amendTx = history.find((r) => r.events.some((e) => e.name === "amendmentAnnounced"));
  const reactionTx = amendTx ? history.find((r) => r.slot >= amendTx.slot && r.directSwap && r.events.some((e) => e.name === "priceSampled")) : undefined;

  const play = async () => {
    if (!w.publicKey) return;
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/judge/amend", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ burner: w.publicKey.toBase58(), pinnedMarket: view.address.toBase58() }),
      });
      const body = await res.json().catch(() => null);
      if (!res.ok) {
        const code = body?.error?.code;
        if (code === "buy-first") setError({ title: "Buy first", body: "Play the creator works once you hold a position in this market." });
        else if (code === "changed") setError({ title: "The rules already changed", body: "This market has had its one amendment." });
        else setError({ title: "The amendment didn’t land", body: body?.error?.message ?? `The server answered ${res.status}. Try again.` });
        return;
      }
      w.announce("The creator changed clause 1. Your price is pinned; the exit window is open.");
      await onAmended(body.pinYes ? centsNum(body.pinYes) : centsNum(d.price));
    } catch {
      setError({ title: "Can’t reach the server", body: "Nothing was sent. Check your connection, then try again." });
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="panel judge" aria-labelledby="judge-title">
      <div className="panel__head">
        <h2 className="label" id="judge-title">
          Judge market
        </h2>
        {holds && !changed && <span className="step">Step 2 of 3</span>}
      </div>
      <p className="panel__title">Play the creator: change clause {JUDGE_CLAUSE_INDEX + 1}</p>
      {changed ? (
        <Notice kind="success" title={<>Done: <Stamp v={view.m.currentVersion} /> announced</>}>
          {amendTx && (
            <>
              Announcement <TxLink sig={amendTx.signature} what="Announcement" />
            </>
          )}
          {reactionTx && (
            <>
              {" "}
              · Market reaction (team wallet) <TxLink sig={reactionTx.signature} what="Market reaction" />
            </>
          )}
        </Notice>
      ) : (
        <>
          <p className="note">The team’s creator wallet posts this amendment to your market. Then a team wallet trades as the market’s reaction.</p>
          <div className="judge__planned">
            <p className="label">Planned text for clause {JUDGE_CLAUSE_INDEX + 1}</p>
            <p>{JUDGE_AMENDED_CLAUSE}</p>
            <p className="note">Reason: {JUDGE_REASON}</p>
          </div>
          <div className="actions">
            <Button onClick={() => void play()} disabled={!holds} busy={busy}>
              Play the creator
            </Button>
            {!holds && <span className="note">Available once you hold a position.</span>}
          </div>
          {busy && <Progress>Announcing the change, then the market’s reaction…</Progress>}
          {error && <Notice kind="error" title={error.title}>{error.body}</Notice>}
        </>
      )}
    </section>
  );
}

function Banner({
  view,
  d,
  animateFrom,
  onExited,
  setTop,
}: {
  view: MarketView;
  d: Derived;
  animateFrom?: number;
  onExited: () => Promise<void>;
  setTop: (n: TopNotice) => void;
}) {
  const w = useWallet();
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const pos = d.exitable[0];
  const yesShares = big(pos.yes);
  const noShares = big(pos.no);
  const pin = big(view.m.pinYes);
  const paid = exitPayment(yesShares, true, pin) + exitPayment(noShares, false, pin);
  const mainYes = yesShares >= noShares;
  const mainShares = mainYes ? yesShares : noShares;
  const side = mainYes ? "YES" : "NO";
  const pinSide = mainYes ? d.pinYes : 1_000_000 - d.pinYes;
  const marketSide = mainYes ? d.price : 1_000_000 - d.price;
  const paidAvg = avgCost(big(mainYes ? pos.costYes : pos.costNo), mainShares);
  const sale =
    view.pool && !d.ended
      ? (yesShares > 0n ? sellQuote(view.pool, true, Number(yesShares), d.now).out : 0) +
        (noShares > 0n ? sellQuote(view.pool, false, Number(noShares), d.now).out : 0)
      : 0;
  const prev = view.prevRules;
  const r = view.rules!;
  const ci = r.changedClause;
  const gapCents = (centsNum(pinSide) - centsNum(marketSide)).toFixed(1);
  const nowFn = useCallback(() => chainNow(view), [view]);

  const exit = async () => {
    if (!w.keypair) return;
    setBusy(true);
    try {
      const p = program(w.connection);
      const ixs = [];
      if (yesShares > 0n) ixs.push(await exitIx(p, w.keypair.publicKey, view.keys, pos.version, SIDE_YES, yesShares));
      if (noShares > 0n) ixs.push(await exitIx(p, w.keypair.publicKey, view.keys, pos.version, SIDE_NO, noShares));
      const sig = await sendIxs(w.connection, ixs, [w.keypair]);
      w.announce(`You exited ${sharesFmt(mainShares)} ${side} at ${centsFmt(pinSide)} cents: ${usdcFmt(paid)} mUSDC from the creator’s bond.`);
      router.push(`/m/${view.address.toBase58()}/receipt?sig=${sig}`);
      void onExited();
    } catch (e) {
      const pe = programError(e);
      const link = pe.sig ? <TxLink sig={pe.sig} what="Failed transaction" /> : null;
      if (pe.code === 6016) {
        setTop({ kind: "error", title: `The exit window closed; your position follows v${view.m.currentVersion}`, body: <>Nothing was paid. {link}</> });
      } else if (pe.code === 6018) {
        setTop({ kind: "error", title: "These shares already exited", body: <>Nothing was paid twice. {link}</> });
      } else {
        setTop({ kind: "error", title: "The exit didn’t land", body: <>Nothing was paid. Try again. {link}</> });
      }
      await onExited();
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="banner" aria-labelledby="banner-title">
      <div className="banner__head">
        <div className="banner__notice">
          <h2 id="banner-title">Notice of change</h2>
          <span className="label">Clause {ci + 1}</span>
          <Change from={pos.version} to={view.m.windowVersion} />
          <span className="mono muted">Announced {utcDateTime(num(r.announcedTs))}</span>
        </div>
        <p className="countdown">
          <span className="muted">Exit window closes in</span>
          <Countdown end={d.windowEnd} now={nowFn} />
          <span className="muted">chain time</span>
        </p>
      </div>
      <div className="banner__pin">
        <p className="label">
          Your {sharesFmt(mainShares)}&nbsp;{side} <Stamp v={pos.version} /> can exit at the pinned price
        </p>
        <p className="fig fig--pin">
          <span className="swatch">
            {centsFmt(pinSide)}
            <span className="fig__unit">¢</span>
          </span>
        </p>
        <p className="banner__vs">
          <span>
            Market <b>{centsFmt(marketSide)}¢</b>
          </span>
          <span>
            Coverage <b>{d.coverage}%</b>
          </span>
          <span>
            You paid <b>{centsFmt(paidAvg)}¢</b>
          </span>
        </p>
        <Button variant="exit" className="btn--lg" onClick={() => void exit()} busy={busy}>
          <span>Exit at {centsFmt(pinSide)}¢</span>
          <span className="btn__sub">{usdcFmt(paid)}&nbsp;mUSDC from the creator’s&nbsp;bond</span>
        </Button>
        {sale > 0 && <p className="note">Selling at market now pays about {usdcFmt(sale)}&nbsp;mUSDC.</p>}
      </div>
      <div className="banner__change">
        <ol className="clauses">
          <li className="clause clause--changed">
            <span className="clause__num">{ci + 1}</span>
            <div className="clause__body">
              <p>
                <ClauseText text={r.clauses[ci]} before={prev?.clauses[ci]} draw={animateFrom !== undefined} />
              </p>
              <p className="clause__gloss">
                <span>Reason: {r.reason}</span>
              </p>
            </div>
          </li>
        </ol>
      </div>
      <div className="banner__scale">
        <PinScale
          pin={centsNum(pinSide)}
          market={centsNum(marketSide)}
          from={animateFrom !== undefined ? centsNum(pinSide) : undefined}
          label={
            <>
              Pinned {centsFmt(pinSide)}¢ <Stamp v={pos.version} />
            </>
          }
          aria={`Price scale from 0 to 100 cents: your v${pos.version} price is pinned at ${centsFmt(pinSide)} cents; the market is at ${centsFmt(marketSide)} cents; the bond pays the ${gapCents}-cent difference on each of your ${sharesFmt(mainShares)} shares.`}
        />
        <p className="scale__caption">
          The hatched span is what the bond pays above the market: {gapCents}¢ on each of your {sharesFmt(mainShares)}&nbsp;shares.
        </p>
      </div>
    </section>
  );
}

/** The change in `owner`'s mUSDC balance made by a confirmed transaction. */
async function usdcReceived(c: Connection, sig: string, owner: PublicKey): Promise<bigint | null> {
  const tx = await c.getTransaction(sig, { commitment: "confirmed", maxSupportedTransactionVersion: 0 });
  if (!tx?.meta) return null;
  const pick = (list?: TokenBalance[] | null) =>
    BigInt(list?.find((b) => b.owner === owner.toBase58() && b.mint === MUSDC_MINT.toBase58())?.uiTokenAmount.amount ?? "0");
  return pick(tx.meta.postTokenBalances) - pick(tx.meta.preTokenBalances);
}
