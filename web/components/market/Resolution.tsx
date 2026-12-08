"use client";
// SC2 after resolution (F7, F8): the outcome, the clause it cites with its
// hash, and Claim, which pays 1 mUSDC per winning share and closes the position.
import { useState } from "react";
import type { MarketView } from "@/lib/market.ts";
import type { TxRecord } from "@/lib/timeline.ts";
import { OUTCOME_YES, claimIx, program } from "@/lib/pinned.ts";
import { TxError, sendIxs } from "@/lib/send.ts";
import { sharesFmt, usdcFmt, utcDateMinute } from "@/lib/format.ts";
import { useWallet } from "../WalletProvider";
import { Button, Notice, Stamp, TxLink } from "../ui";
import { shortHash } from "./Timeline";
import { big, num, type Derived } from "./derive";

export interface Found {
  sig: string;
  data: Record<string, any>;
}

/** Every event called `name` in a market's history, oldest first. */
export function eventsNamed(history: TxRecord[] | null, name: string): Found[] {
  const out: Found[] = [];
  for (const r of history ?? []) for (const e of r.events) if (e.name === name) out.push({ sig: r.signature, data: e.data });
  return out;
}

/** What the viewer has claimed in this market, from its history. */
export function viewerClaims(history: TxRecord[] | null, viewer: string | undefined) {
  const mine = eventsNamed(history, "claimed").filter((c) => c.data.owner.toBase58() === viewer);
  return { paid: mine.reduce((s, c) => s + big(c.data.paid), 0n), last: mine.at(-1)?.sig ?? null };
}

export function Resolution({
  view,
  d,
  history,
  after,
}: {
  view: MarketView;
  d: Derived;
  history: TxRecord[] | null;
  after: () => Promise<void>;
}) {
  const w = useWallet();
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{ ok: boolean; paid?: bigint; sig: string | null } | null>(null);
  const m = view.m;
  const yesWon = m.outcome === OUTCOME_YES;
  const side = yesWon ? "YES" : "NO";
  const resolved = eventsNamed(history, "resolved").at(-1);
  const rules = view.rules;
  const clauseNo = m.resolvedClause + 1;
  const me = w.publicKey?.toBase58();
  const held = view.positions.flatMap((p, i) => (p ? [{ version: i + 1, win: big(yesWon ? p.yes : p.no), lose: big(yesWon ? p.no : p.yes) }] : []));
  const toClaim = held.reduce((s, h) => s + h.win, 0n);
  const claimed = viewerClaims(history, me);

  const claims = eventsNamed(history, "claimed");
  const holders = new Set(claims.map((c) => c.data.owner.toBase58()));
  const claimedTotal = claims.reduce((s, c) => s + big(c.data.paid), 0n);
  const withdrawn = eventsNamed(history, "bondWithdrawn").at(-1);

  const claim = async () => {
    if (!w.keypair || held.length === 0) return;
    setBusy(true);
    setResult(null);
    try {
      const p = program(w.connection);
      const ixs = await Promise.all(held.map((h) => claimIx(p, w.keypair!.publicKey, view.keys, h.version)));
      const sig = await sendIxs(w.connection, ixs, [w.keypair]);
      setResult({ ok: true, paid: toClaim, sig });
      w.announce(`Received ${usdcFmt(toClaim)} mUSDC.`);
      await after();
    } catch (e) {
      setResult({ ok: false, sig: e instanceof TxError ? e.signature : null });
      await after();
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="resolution" aria-labelledby="res-title">
      <div className="panel__head">
        <h2 className="label" id="res-title">
          Resolution
        </h2>
        <span className="mono muted">{utcDateMinute(num(m.resolvedTs))}</span>
      </div>
      <p className="outcome">Resolved {side}</p>
      <div className="cited">
        <p className="label">
          Cites clause {clauseNo} of <Stamp v={m.resolvedVersion} />
        </p>
        {rules && rules.version === m.resolvedVersion && <p>{rules.clauses[m.resolvedClause]}</p>}
        <p className="hash">
          {shortHash(m.resolvedClauseHash)}
          {resolved && (
            <>
              {" · "}
              <TxLink sig={resolved.sig} what="Resolution transaction" />
            </>
          )}
        </p>
      </div>
      <dl className="terms">
        <div>
          <dt>Pays</dt>
          <dd>1&nbsp;mUSDC per {side} share</dd>
        </div>
        {held.map((h) => (
          <div key={h.version}>
            <dt>{h.win > 0n ? "Your winning shares" : "Your shares"}</dt>
            <dd>
              {h.win > 0n ? `${sharesFmt(h.win)} ${side}` : `${sharesFmt(h.lose)} ${yesWon ? "NO" : "YES"}, which pay nothing`} <Stamp v={h.version} />
            </dd>
          </div>
        ))}
        {d.isTeamMarket && claims.length > 0 && (
          <div>
            <dt>Claims</dt>
            <dd>
              {usdcFmt(claimedTotal)}&nbsp;mUSDC to {holders.size} {holders.size === 1 ? "holder" : "holders"}
            </dd>
          </div>
        )}
        {withdrawn && (
          <div>
            <dt>Bond returned to the creator</dt>
            <dd>{usdcFmt(big(withdrawn.data.bondBalance) + big(withdrawn.data.winningShares))}&nbsp;mUSDC</dd>
          </div>
        )}
        {withdrawn && (
          <div>
            <dt>Left in the book for claims</dt>
            <dd>{usdcFmt(view.book)}&nbsp;mUSDC</dd>
          </div>
        )}
      </dl>
      {result?.ok ? (
        <Notice kind="success" title={`Received ${usdcFmt(result.paid ?? 0n)} mUSDC`}>
          1&nbsp;mUSDC for each winning share · {result.sig && <TxLink sig={result.sig} what="Claim transaction" />}
        </Notice>
      ) : result ? (
        <Notice kind="error" title="The claim didn’t land" actions={<Button variant="secondary" onClick={() => void claim()}>Try again</Button>}>
          Nothing was paid. {result.sig && <TxLink sig={result.sig} what="Failed transaction" />}
        </Notice>
      ) : held.length > 0 ? (
        <div className="actions">
          <Button variant="primary" busy={busy} onClick={() => void claim()} disabled={!w.keypair}>
            {toClaim > 0n ? <>Claim {usdcFmt(toClaim)}&nbsp;mUSDC</> : "Close my position"}
          </Button>
        </div>
      ) : claimed.paid > 0n ? (
        <p className="note">
          You claimed {usdcFmt(claimed.paid)}&nbsp;mUSDC{claimed.last && <> · <TxLink sig={claimed.last} what="Claim transaction" /></>}
        </p>
      ) : d.isShowcase ? (
        <p className="note">
          The showcase market is read-only: a full lifecycle, run by the Pinned Terms team, with a devnet link for every step.
        </p>
      ) : null}
    </section>
  );
}
