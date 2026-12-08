"use client";
// The judge's devnet wallet: a burner key kept in this browser and funded by
// the pm-AMM faucet (the sponsor's burner kit, vendored in lib/vendor/pm-amm).
// Shared by every screen through context, with a polite announcer for
// completed actions.
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { usePathname } from "next/navigation";
import { Connection, type Keypair, type PublicKey } from "@solana/web3.js";
import { LOW, fundBurner, getBalances, loadOrCreateBurner, resetBurner } from "@/lib/vendor/pm-amm/burner.ts";
import { PUBLIC_RPC_URL } from "@/lib/config.ts";

const STORAGE_KEY = "pinned-terms-burner";

export type FundingError =
  | { kind: "wait"; message: string; retryAt: number }
  | { kind: "network"; message: string }
  | { kind: "faucet"; message: string }
  // The wallet holds mUSDC but no SOL for fees, and the team's funder couldn't send it.
  | { kind: "sol"; message: string };

export interface Wallet {
  connection: Connection;
  keypair: Keypair | null;
  publicKey: PublicKey | null;
  sol: number | null;
  usdc: number | null;
  /** "unfunded": read on a page other than the start page, which funds only on request. */
  status: "loading" | "unfunded" | "funding" | "ready" | "error";
  /** When the current faucet request started (ms), to show "the faucet is slow". */
  fundingSince: number | null;
  error: FundingError | null;
  refresh(): Promise<void>;
  fund(): Promise<void>;
  /** Asks the team's funder for SOL (and mUSDC if short): true when it sent or wasn't needed. */
  topUp(): Promise<boolean>;
  reset(): void;
  announce(text: string): void;
}

const Ctx = createContext<Wallet | null>(null);

/** Seconds to wait, from a faucet message such as "try again in 2 h" or "in 45 min". */
export function waitFromMessage(reason: string): number | null {
  const m = /in (\d+)\s*(h|hours?|min|minutes?|m|s|sec|seconds?)\b/i.exec(reason);
  if (!m) return /cap|limit|wait|too many/i.test(reason) ? 3600 : null;
  const n = Number(m[1]);
  const unit = m[2].toLowerCase();
  return unit.startsWith("h") ? n * 3600 : unit.startsWith("m") ? n * 60 : n;
}

export function useWallet(): Wallet {
  const w = useContext(Ctx);
  if (!w) throw new Error("useWallet outside WalletProvider");
  return w;
}

export function WalletProvider({ children }: { children: ReactNode }) {
  const connection = useMemo(() => new Connection(PUBLIC_RPC_URL, "confirmed"), []);
  const [keypair, setKeypair] = useState<Keypair | null>(null);
  const [sol, setSol] = useState<number | null>(null);
  const [usdc, setUsdc] = useState<number | null>(null);
  const [status, setStatus] = useState<Wallet["status"]>("loading");
  const [fundingSince, setFundingSince] = useState<number | null>(null);
  const [error, setError] = useState<FundingError | null>(null);
  const [message, setMessage] = useState("");
  const funding = useRef(false);

  useEffect(() => setKeypair(loadOrCreateBurner(STORAGE_KEY)), []);

  const read = useCallback(async (kp: Keypair) => {
    const b = await getBalances(connection, kp.publicKey);
    setSol(b.sol);
    setUsdc(b.usdc);
    return b;
  }, [connection]);

  const topUpFor = useCallback(async (owner: PublicKey) => {
    try {
      const res = await fetch("/api/fund", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ burner: owner.toBase58() }),
      });
      // 429 "funded": the wallet already holds enough.
      if (res.ok || res.status === 429) return { ok: true, reason: "" };
      const body = await res.json().catch(() => null);
      return { ok: false, reason: String(body?.error?.message ?? `The funding route answered ${res.status}.`) };
    } catch {
      return { ok: false, reason: "The funding route didn’t answer." };
    }
  }, []);

  const fund = useCallback(async () => {
    if (!keypair || funding.current) return;
    funding.current = true;
    setError(null);
    setStatus("funding");
    setFundingSince(Date.now());
    try {
      let b = await read(keypair).catch(() => null);
      if (!b) {
        setError({ kind: "network", message: "Can’t reach devnet." });
        setStatus("error");
        return;
      }
      if (b.sol >= LOW.sol && b.usdc >= LOW.usdc) {
        setStatus("ready");
        return;
      }
      // The pm-AMM faucet's grant can arrive without SOL (seen on 6 Dec 2026), and
      // a wallet holding mUSDC but no SOL can't pay a network fee: the team's
      // funder covers it.
      const solOnly = b.usdc >= LOW.usdc;
      const res = solOnly ? { funded: true, reason: "", retryAfterSecs: null } : await fundBurner(connection, keypair.publicKey);
      b = (await read(keypair).catch(() => null)) ?? b;
      let topUpReason = "";
      if (res.funded && b.usdc >= LOW.usdc && b.sol < LOW.sol) {
        const t = await topUpFor(keypair.publicKey);
        if (t.ok) b = (await read(keypair).catch(() => null)) ?? b;
        else topUpReason = t.reason;
      }
      if (b.sol >= LOW.sol && b.usdc >= LOW.usdc) {
        setStatus("ready");
      } else if (!res.funded) {
        // Devnet answered the balance read above, so an unreachable faucet is
        // the faucet's problem: offer the fallback, not "check your connection".
        const net = false;
        // The faucet's Retry-After header isn't readable cross-origin; its
        // message says how long ("try again in 2 h", "in 58 s").
        const wait = res.retryAfterSecs ?? waitFromMessage(res.reason);
        setError(
          wait !== null
            ? { kind: "wait", message: res.reason, retryAt: Date.now() + wait * 1000 }
            : net
              ? { kind: "network", message: res.reason }
              : { kind: "faucet", message: res.reason },
        );
        setStatus("error");
      } else {
        setError({ kind: "sol", message: topUpReason });
        setStatus("error");
      }
    } finally {
      funding.current = false;
      setFundingSince(null);
    }
  }, [connection, keypair, read, topUpFor]);

  const topUp = useCallback(async () => {
    if (!keypair) return false;
    const { ok } = await topUpFor(keypair.publicKey);
    await read(keypair).catch(() => undefined);
    return ok;
  }, [keypair, read, topUpFor]);

  // The start page funds a new wallet straight away (the judge's first step).
  // Other pages only read it: a visitor who just looks at a market costs the
  // team's funder nothing, and a market they can trade offers funding there.
  const pathname = usePathname();
  const onStart = pathname === "/";
  useEffect(() => {
    if (!keypair) return;
    if (onStart) {
      void fund();
      return;
    }
    if (funding.current) return;
    let stale = false;
    read(keypair)
      .then((b) => {
        if (!stale && !funding.current) setStatus(b.sol >= LOW.sol && b.usdc >= LOW.usdc ? "ready" : "unfunded");
      })
      .catch(() => undefined);
    return () => {
      stale = true;
    };
  }, [keypair, fund, read, onStart]);

  const refresh = useCallback(async () => {
    if (keypair) await read(keypair).catch(() => undefined);
  }, [keypair, read]);

  const reset = useCallback(() => {
    resetBurner(STORAGE_KEY);
    setSol(null);
    setUsdc(null);
    setStatus("loading");
    setKeypair(loadOrCreateBurner(STORAGE_KEY));
  }, []);

  const announce = useCallback((text: string) => {
    setMessage("");
    window.setTimeout(() => setMessage(text), 50);
  }, []);

  // Keypair.publicKey returns a new object on each access: memoize it.
  const publicKey = useMemo(() => keypair?.publicKey ?? null, [keypair]);

  const value = useMemo<Wallet>(
    () => ({ connection, keypair, publicKey, sol, usdc, status, fundingSince, error, refresh, fund, topUp, reset, announce }),
    [connection, keypair, publicKey, sol, usdc, status, fundingSince, error, refresh, fund, topUp, reset, announce],
  );
  return (
    <Ctx.Provider value={value}>
      {children}
      <p className="vh" aria-live="polite" role="status">
        {message}
      </p>
    </Ctx.Provider>
  );
}
