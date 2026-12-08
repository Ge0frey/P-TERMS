"use client";
// SC1's live column: the burner wallet's set-up, "Open my market" with its
// steps landing one by one as their transactions confirm, and the errors.
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import type { PublicKey } from "@solana/web3.js";
import { useWallet } from "./WalletProvider";
import { Button, Icon, Notice, Progress, TxLink } from "./ui";
import { judgeMarketId, marketKeys } from "@/lib/pinned.ts";
import { fetchPinned } from "@/lib/market.ts";
import { shortKey, usdcFmt } from "@/lib/format.ts";
import { JUDGE_BOND, JUDGE_SEED_PRICE_BPS } from "@/lib/template.ts";

const SHOWCASE = process.env.NEXT_PUBLIC_SHOWCASE_MARKET || "";

type StepKey = "created" | "bond" | "rules" | "liquidity" | "open";
const PLANNED: { key: StepKey; label: string }[] = [
  { key: "created", label: "Market created" },
  { key: "bond", label: `Bond posted: ${usdcFmt(JUDGE_BOND)} mUSDC` },
  { key: "rules", label: "Rules v1 published" },
  { key: "liquidity", label: `Liquidity seeded: YES opens at ${(JUDGE_SEED_PRICE_BPS / 100).toFixed(1)}¢` },
  { key: "open", label: "Market open" },
];

type Opening =
  | { phase: "idle" }
  | { phase: "running" | "done"; sigs: Partial<Record<StepKey, string>>; labels: Partial<Record<StepKey, string>> }
  | { phase: "error"; code: "capacity" | "network" | "other"; message: string };

function useJudgeMarket(publicKey: PublicKey | null) {
  const w = useWallet();
  const [state, setState] = useState<{ address: string; status: string } | null | undefined>(undefined);
  const check = useCallback(async () => {
    if (!publicKey) return;
    const k = marketKeys(await judgeMarketId(publicKey));
    const m = await fetchPinned(w.connection, k.pinned).catch(() => undefined);
    if (m === undefined) return;
    setState(m ? { address: k.pinned.toBase58(), status: Object.keys(m.status)[0] } : null);
  }, [publicKey, w.connection]);
  useEffect(() => {
    setState(undefined);
    void check();
  }, [check]);
  return { market: state, recheck: check };
}

export function StartPanel() {
  const w = useWallet();
  const router = useRouter();
  const { market, recheck } = useJudgeMarket(w.publicKey);
  const [opening, setOpening] = useState<Opening>({ phase: "idle" });
  const [slow, setSlow] = useState(false);
  const [confirmReset, setConfirmReset] = useState(false);
  const [waitLeft, setWaitLeft] = useState(0);

  // "The faucet is slow" after 20 s of set-up.
  useEffect(() => {
    setSlow(false);
    if (!w.fundingSince) return;
    const t = window.setTimeout(() => setSlow(true), 20_000);
    return () => window.clearTimeout(t);
  }, [w.fundingSince]);

  // The faucet's wait, counted down; it retries by itself at zero.
  useEffect(() => {
    if (w.error?.kind !== "wait") return;
    const retryAt = w.error.retryAt;
    const tick = () => {
      const left = Math.ceil((retryAt - Date.now()) / 1000);
      setWaitLeft(Math.max(left, 0));
      if (left <= 0) void w.fund();
    };
    tick();
    const t = window.setInterval(tick, 1000);
    return () => window.clearInterval(t);
  }, [w.error, w.fund]);

  const [fallback, setFallback] = useState<{ busy: boolean; error: string | null; sig: string | null }>({ busy: false, error: null, sig: null });
  const fundFromTeam = useCallback(async () => {
    if (!w.publicKey) return;
    setFallback({ busy: true, error: null, sig: null });
    try {
      const res = await fetch("/api/fund", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ burner: w.publicKey.toBase58() }),
      });
      const body = await res.json().catch(() => null);
      if (!res.ok) {
        setFallback({ busy: false, error: body?.error?.message ?? `The server answered ${res.status}.`, sig: null });
        if (res.status === 429) void w.fund();
        return;
      }
      setFallback({ busy: false, error: null, sig: body.signature });
      w.announce("Pinned Terms funded this wallet.");
      void w.fund();
    } catch {
      setFallback({ busy: false, error: "Can’t reach the server. Check your connection, then try again.", sig: null });
    }
  }, [w]);
  const fundButton = (
    <Button variant="secondary" onClick={() => void fundFromTeam()} busy={fallback.busy}>
      Fund from Pinned Terms
    </Button>
  );

  const ready = w.status === "ready";
  const open = market && market.status !== "created" ? market : null;
  const address = w.publicKey?.toBase58() ?? "";

  const openMarket = useCallback(async () => {
    if (!w.publicKey) return;
    setOpening({ phase: "running", sigs: {}, labels: {} });
    try {
      const res = await fetch("/api/judge/market", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ burner: w.publicKey.toBase58() }),
      });
      if (!res.ok || !res.body) {
        const body = await res.json().catch(() => null);
        const code = res.status === 503 && body?.error?.code === "capacity" ? "capacity" : res.status === 502 ? "network" : "other";
        setOpening({ phase: "error", code, message: body?.error?.message ?? `The server answered ${res.status}.` });
        return;
      }
      const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
      let buf = "";
      const sigs: Partial<Record<StepKey, string>> = {};
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        buf += value;
        let nl;
        while ((nl = buf.indexOf("\n")) >= 0) {
          const line = JSON.parse(buf.slice(0, nl));
          buf = buf.slice(nl + 1);
          if (line.type === "step") {
            sigs[line.key as StepKey] = line.signature;
            setOpening({ phase: "running", sigs: { ...sigs }, labels: {} });
          } else if (line.type === "done") {
            const labels: Partial<Record<StepKey, string>> = {};
            for (const s of line.steps as { key: StepKey; label: string; signature: string }[]) {
              sigs[s.key] = s.signature;
              labels[s.key] = s.label;
            }
            setOpening({ phase: "done", sigs: { ...sigs }, labels });
            w.announce("Your market is open.");
            void recheck();
            void w.refresh();
          } else if (line.type === "error") {
            setOpening({ phase: "error", code: "network", message: line.message });
          }
        }
      }
    } catch {
      setOpening({ phase: "error", code: "network", message: "Nothing was sent. Check your connection, then try again." });
    }
  }, [w, recheck]);

  const steps = opening.phase === "running" || opening.phase === "done" ? opening : null;
  const marketHref = market ? `/m/${market.address}` : "";

  return (
    <div className="opening__aside">
      <p className="oneliner">
        A Solana prediction-market venue where, if the creator changes a market’s rules after you buy, you can exit at the
        pre-change price, paid from the creator’s&nbsp;bond.
      </p>
      <section className="wallet wallet--line" aria-labelledby="wallet-title" aria-busy={!ready && w.status !== "error"}>
        <div className="wallet__head">
          <h2 className="label" id="wallet-title">
            Your devnet wallet
          </h2>
          <p className="wallet__status" aria-live="polite">
            {ready ? (
              <>
                <Icon name="check" />
                Ready
              </>
            ) : w.status === "error" ? (
              "Not funded yet"
            ) : (
              <Progress inline>Setting up…</Progress>
            )}
          </p>
        </div>
        <p className="wallet__line">
          <span className="mono">{address ? shortKey(address) : "…"}</span>
          <span>
            <span className="num">{w.usdc === null ? "…" : w.usdc.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</span> mUSDC
          </span>
          <span>
            <span className="num">{w.sol === null ? "…" : w.sol.toFixed(3)}</span> SOL
          </span>
        </p>
        {open && (
          <p className="note">
            Your market: <span className="mono">{shortKey(open.address)}</span>
          </p>
        )}
      </section>

      {slow && w.status === "funding" && (
        <Notice
          kind="warning"
          title="The faucet is slow"
          actions={
            <>
              <Button variant="secondary" onClick={() => void w.fund()}>
                Retry
              </Button>
              {fundButton}
            </>
          }
        >
          It usually answers within 20 seconds. Try again, or have Pinned Terms fund this wallet instead.
        </Notice>
      )}
      {w.status === "error" && w.error?.kind === "wait" && (
        <Notice kind="error" title="The faucet asked us to wait" actions={fundButton}>
          It said: “{w.error.message}” We’ll try again in{" "}
          <span className="num">
            {waitLeft >= 3600 ? `${Math.floor(waitLeft / 3600)}:${String(Math.floor((waitLeft % 3600) / 60)).padStart(2, "0")}:` : `${Math.floor(waitLeft / 60)}:`}
            {String(waitLeft % 60).padStart(2, "0")}
          </span>
          , or Pinned Terms can fund this wallet now.
        </Notice>
      )}
      {w.status === "error" && w.error?.kind === "sol" && (
        <Notice
          kind="error"
          title="No SOL for network fees yet"
          actions={
            <Button variant="secondary" onClick={() => void w.fund()}>
              Retry
            </Button>
          }
        >
          The wallet has its mUSDC, but the faucet sent no devnet SOL, and Pinned Terms couldn’t send it either. Try
          again in a few minutes.
        </Notice>
      )}
      {w.status === "error" && w.error?.kind !== "wait" && w.error?.kind !== "sol" && (
        <Notice
          kind="error"
          title={w.error?.kind === "network" ? "Can’t reach devnet" : "The faucet didn’t fund this wallet"}
          actions={
            <>
              <Button variant="secondary" onClick={() => void w.fund()}>
                Retry
              </Button>
              {w.error?.kind !== "network" && fundButton}
            </>
          }
        >
          {w.error?.kind === "network"
            ? "Nothing was sent. Check your connection, then try again."
            : /unreachable/.test(w.error?.message ?? "")
              ? "The pm-AMM faucet didn’t answer. Try again, or have Pinned Terms fund this wallet."
              : `It said: ${w.error?.message}.`}
        </Notice>
      )}

      {fallback.sig && (
        <Notice kind="success" title="Pinned Terms funded this wallet">
          100.00&nbsp;mUSDC and devnet SOL from the team’s funder wallet · <TxLink sig={fallback.sig} what="Funding transaction" />
        </Notice>
      )}
      {fallback.error && <Notice kind="error" title="Pinned Terms couldn’t fund this wallet">{fallback.error}</Notice>}

      {steps && (
        <section aria-labelledby="steps-title">
          <div className="wallet__head">
            <h2 className="label" id="steps-title">
              Opening your market
            </h2>
            {steps.phase === "running" && <Progress>Confirming on devnet…</Progress>}
          </div>
          <ol className="steps">
            {PLANNED.map((s) => {
              const sig = steps.sigs[s.key];
              return (
                <li key={s.key} data-done={sig ? "true" : "false"} className={sig ? "is-entering" : undefined}>
                  <span className="steps__mark">
                    <Icon name="check" />
                  </span>
                  <span>{steps.labels[s.key] ?? s.label}</span>
                  {sig ? <TxLink sig={sig} what={`${s.label}: devnet transaction`} /> : <span />}
                </li>
              );
            })}
          </ol>
          <p className="note">
            Creator: Pinned Terms team (demo). The market is yours alone; nobody else trades on it except the team’s
            market-reaction wallet.
          </p>
        </section>
      )}

      {opening.phase === "error" && opening.code === "capacity" && (
        <Notice
          kind="error"
          title="Demo capacity reached for now"
          actions={
            SHOWCASE ? (
              <Link className="btn btn--secondary" href={`/m/${SHOWCASE}`}>
                See a resolved market
              </Link>
            ) : undefined
          }
        >
          {opening.message} Try again later{SHOWCASE ? ", or see the showcase market’s full lifecycle" : ""}.
        </Notice>
      )}
      {opening.phase === "error" && opening.code !== "capacity" && (
        <Notice
          kind="error"
          title="Your market didn’t finish opening"
          actions={
            <Button variant="secondary" onClick={() => void openMarket()}>
              Try again
            </Button>
          }
        >
          {opening.message} Trying again continues from the last step that landed.
        </Notice>
      )}

      <div className="wallet__actions">
        {open || opening.phase === "done" ? (
          <Button onClick={() => router.push(marketHref)} disabled={!marketHref}>
            Continue to my market <Icon name="arrow" className="i--arrow" />
          </Button>
        ) : (
          <Button
            onClick={() => void openMarket()}
            disabled={!ready || market === undefined}
            busy={opening.phase === "running"}
          >
            Open my market <Icon name="arrow" className="i--arrow" />
          </Button>
        )}
        {SHOWCASE && (
          <Link className="btn btn--text" href={`/m/${SHOWCASE}`}>
            See a resolved market
          </Link>
        )}
      </div>
      {!open && opening.phase === "idle" && ready && (
        <p className="note">
          Opening a market takes about 20 seconds: the Pinned Terms team’s creator wallet sets it up for you, with a devnet
          link for every step.
        </p>
      )}
      <p className="note">This browser holds the wallet’s key; a private window keeps it for the session.</p>
      <div className="actions">
        <Button variant="text" aria-expanded={confirmReset} aria-controls="reset-confirm" onClick={() => setConfirmReset(!confirmReset)}>
          Reset wallet
        </Button>
      </div>
      {confirmReset && (
        <div className="confirm" id="reset-confirm" role="group" aria-labelledby="reset-q">
          <p id="reset-q">
            <strong>Reset wallet?</strong> This browser gets a new devnet wallet. Your market stays on devnet under the old key.
          </p>
          <div className="actions">
            <Button
              variant="danger"
              onClick={() => {
                setConfirmReset(false);
                setOpening({ phase: "idle" });
                w.reset();
              }}
            >
              Reset wallet
            </Button>
            <Button variant="text" onClick={() => setConfirmReset(false)}>
              Cancel
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
