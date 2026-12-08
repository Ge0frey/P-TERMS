"use client";
// SC3 Exit receipt, read from the exit transaction itself, so a reload or a
// shared link shows the same receipt.
import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { PublicKey } from "@solana/web3.js";
import { useWallet } from "./WalletProvider";
import { Button, Change, ClauseText, Notice, PinScale, Progress, Stamp, TxLink } from "./ui";
import { type MarketView, chainNow, loadMarket, sellQuote } from "@/lib/market.ts";
import { PROGRAM_ID, program } from "@/lib/pinned.ts";
import { EventParser } from "@anchor-lang/core";
import bs58 from "bs58";
import { centsFmt, centsNum, sharesFmt, usdcFmt, utcDateTime, utcTime } from "@/lib/format.ts";
import { big, derive, num } from "./market/derive";

const SHOWCASE = process.env.NEXT_PUBLIC_SHOWCASE_MARKET || "";
// A transaction that hasn't landed after this long has outlived its blockhash
// (about 150 blocks, roughly a minute on devnet) and never will.
const EXPIRES_AFTER_MS = 90_000;

function validSignature(sig: string): boolean {
  try {
    return bs58.decode(sig).length === 64;
  } catch {
    return false;
  }
}

interface ExitRecord {
  version: number;
  windowVersion: number;
  yesShares: bigint;
  noShares: bigint;
  pinYes: number;
  paid: bigint;
  ts: number;
}

type State =
  | { phase: "loading"; since: number }
  | { phase: "failed"; reason: string }
  | { phase: "done"; exit: ExitRecord; view: MarketView | null };

export function Receipt({ address, sig }: { address: string; sig: string }) {
  const w = useWallet();
  const key = useMemo(() => {
    try {
      return new PublicKey(address);
    } catch {
      return null;
    }
  }, [address]);
  const [state, setState] = useState<State>({ phase: "loading", since: Date.now() });
  const [slow, setSlow] = useState(false);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    let stop = false;
    const t = window.setTimeout(() => setSlow(true), 30_000);
    const started = Date.now();
    const poll = async () => {
      if (!validSignature(sig)) {
        setState({ phase: "failed", reason: "This link’s transaction signature isn’t valid, so there is no exit to show." });
        return;
      }
      while (!stop) {
        try {
          const tx = await w.connection.getTransaction(sig, { commitment: "confirmed", maxSupportedTransactionVersion: 0 });
          if (!tx && Date.now() - started > EXPIRES_AFTER_MS) {
            const status = await w.connection.getSignatureStatuses([sig], { searchTransactionHistory: true });
            if (!status.value[0]) {
              if (!stop) setState({ phase: "failed", reason: "The exit never landed on devnet: its transaction expired before it confirmed. Nothing was paid, and your position is as it was." });
              return;
            }
          }
          if (tx) {
            if (tx.meta?.err) {
              setState({ phase: "failed", reason: "The program refused it: these shares may have exited already, or the window closed. Nothing was paid twice." });
              return;
            }
            const parser = new EventParser(PROGRAM_ID, program(w.connection).coder);
            let rec: ExitRecord | null = null;
            for (const e of parser.parseLogs(tx.meta?.logMessages ?? [])) {
              if (e.name !== "exited") continue;
              const d = e.data as Record<string, any>;
              rec ??= { version: num(d.version), windowVersion: num(d.windowVersion), yesShares: 0n, noShares: 0n, pinYes: num(d.pinYes), paid: 0n, ts: num(d.ts) };
              if (num(d.side) === 0) rec.yesShares += big(d.shares);
              else rec.noShares += big(d.shares);
              rec.paid += big(d.paid);
            }
            if (!rec) {
              setState({ phase: "failed", reason: "This transaction isn’t an exit." });
              return;
            }
            const view = key ? await loadMarket(w.connection, key, w.publicKey, rec.windowVersion).catch(() => null) : null;
            if (!stop) setState({ phase: "done", exit: rec, view });
            return;
          }
        } catch {
          /* keep polling */
        }
        await new Promise((r) => setTimeout(r, 2000));
      }
    };
    void poll();
    return () => {
      stop = true;
      window.clearTimeout(t);
    };
  }, [sig, key, w.connection, w.publicKey]);

  const back = (
    <Link className="btn btn--primary" href={`/m/${address}`}>
      Back to the market
    </Link>
  );

  if (state.phase === "loading") {
    return (
      <div className="receipt" aria-busy="true">
        <div className="receipt__head">
          <span className="label">Exit receipt</span>
        </div>
        <Progress>Confirming on devnet…</Progress>
        <span className="sk sk--fig" />
        <span className="sk sk--line" />
        <span className="sk sk--line sk--mid" />
        {slow && (
          <Notice kind="warning" title="Still confirming">
            Devnet is taking longer than usual. The transaction is sent; follow it here: <TxLink sig={sig} what="Exit transaction" />
          </Notice>
        )}
      </div>
    );
  }
  if (state.phase === "failed") {
    return (
      <div className="receipt">
        <div className="receipt__head">
          <span className="label">Exit receipt</span>
        </div>
        <Notice
          kind="error"
          title="The exit failed"
          actions={
            <>
              <Link className="btn btn--primary" href={`/m/${address}`}>
                Try again
              </Link>{" "}
              {validSignature(sig) && <TxLink sig={sig} what="Failed transaction" />}
            </>
          }
        >
          {state.reason}
        </Notice>
      </div>
    );
  }

  const { exit, view } = state;
  const mainYes = exit.yesShares >= exit.noShares;
  const shares = mainYes ? exit.yesShares : exit.noShares;
  const side = mainYes ? "YES" : "NO";
  const pinSide = mainYes ? exit.pinYes : 1_000_000 - exit.pinYes;
  const d = view ? derive(view, w.publicKey) : null;
  const marketSide = d ? (mainYes ? d.price : 1_000_000 - d.price) : null;
  const sale =
    view?.pool && d && !d.ended
      ? (exit.yesShares > 0n ? sellQuote(view.pool, true, Number(exit.yesShares), chainNow(view)).out : 0) +
        (exit.noShares > 0n ? sellQuote(view.pool, false, Number(exit.noShares), chainNow(view)).out : 0)
      : null;
  const kept = sale !== null ? Number(exit.paid) - sale : null;
  const rules = view?.rules;
  const prev = view?.prevRules;
  const ci = rules?.changedClause ?? 0;
  const announced = rules ? num(rules.announcedTs) : null;
  const gap = marketSide !== null ? (centsNum(pinSide) - centsNum(marketSide)).toFixed(1) : null;

  return (
    <article className="receipt" aria-labelledby="receipt-line">
      <div className="receipt__head">
        <span className="label">Exit receipt</span>
        <span className="mono muted">{utcDateTime(exit.ts)}</span>
      </div>
      <h1 className="receipt__line" id="receipt-line" tabIndex={-1}>
        You exited {sharesFmt(shares)}&nbsp;{side} at {centsFmt(pinSide)}¢: {usdcFmt(exit.paid)}&nbsp;mUSDC from the creator’s&nbsp;bond
      </h1>
      <div className="receipt__paid">
        <p className="fig fig--pin">
          {usdcFmt(exit.paid)}
          <span className="fig__unit fig__unit--word">mUSDC</span>
        </p>
        <p className="note">
          Paid from the creator’s&nbsp;bond in one transaction&nbsp;·&nbsp;<TxLink sig={sig} what="Exit transaction" />
        </p>
      </div>
      <dl className="terms terms--total">
        <div>
          <dt>Shares exited</dt>
          <dd>
            {exit.yesShares > 0n && <>{sharesFmt(exit.yesShares)}&nbsp;YES </>}
            {exit.noShares > 0n && <>{sharesFmt(exit.noShares)}&nbsp;NO </>}
            <Stamp v={exit.version} />
          </dd>
        </div>
        <div>
          <dt>Pinned price{announced ? `, frozen at ${utcTime(announced)} UTC` : ""}</dt>
          <dd>
            <span className="hl">{centsFmt(pinSide)}¢</span>
          </dd>
        </div>
        <div>
          <dt>Paid from the bond</dt>
          <dd>{usdcFmt(exit.paid)}&nbsp;mUSDC</dd>
        </div>
        {sale !== null && (
          <div>
            <dt>Selling at market now would pay</dt>
            <dd>about {usdcFmt(sale)}&nbsp;mUSDC</dd>
          </div>
        )}
        {kept !== null && kept > 0 && (
          <div>
            <dt>Kept by the pin</dt>
            <dd>{usdcFmt(kept)}&nbsp;mUSDC</dd>
          </div>
        )}
      </dl>
      {marketSide !== null && (
        <>
          <PinScale
            pin={centsNum(pinSide)}
            market={centsNum(marketSide)}
            label={
              <>
                Pinned {centsFmt(pinSide)}¢ <Stamp v={exit.version} />
              </>
            }
            aria={`Price scale: pinned at ${centsFmt(pinSide)} cents under v${exit.version}, market at ${centsFmt(marketSide)} cents; the bond paid the ${gap}-cent difference on each share.`}
          />
          <p className="scale__caption">
            The hatched span is what the bond paid above the market: {gap}¢ on each of your {sharesFmt(shares)}&nbsp;shares.
          </p>
        </>
      )}
      {rules && prev && (
        <section aria-labelledby="receipt-change">
          <div className="section-head">
            <h2 className="label" id="receipt-change">
              What changed
            </h2>
            <Change from={exit.version} to={exit.windowVersion} />
          </div>
          <ol className="clauses">
            <li className="clause clause--changed">
              <span className="clause__num">{ci + 1}</span>
              <div className="clause__body">
                <p>
                  <ClauseText text={rules.clauses[ci]} before={prev.clauses[ci]} />
                </p>
                <p className="clause__gloss">Reason: {rules.reason}</p>
              </div>
            </li>
          </ol>
        </section>
      )}
      {view && d && (
        <dl className="terms">
          <div>
            <dt>Coverage after the exit</dt>
            <dd>{d.coverage}%</dd>
          </div>
          <div>
            <dt>Bond balance</dt>
            <dd>{usdcFmt(view.bond)}&nbsp;mUSDC</dd>
          </div>
          <div>
            <dt>Pinned {side} still exitable</dt>
            <dd>{sharesFmt(big(mainYes ? view.m.pinnedYes : view.m.pinnedNo))}</dd>
          </div>
        </dl>
      )}
      <p>The bond holds these shares until resolution.</p>
      <div className="actions">
        {back}
        {SHOWCASE && (
          <Link className="btn btn--secondary" href={`/m/${SHOWCASE}`}>
            See a resolved market
          </Link>
        )}
        <Button
          variant="text"
          onClick={() => {
            void navigator.clipboard?.writeText(window.location.href).then(() => setCopied(true));
          }}
        >
          {copied ? "Link copied" : "Copy link"}
        </Button>
      </div>
    </article>
  );
}
