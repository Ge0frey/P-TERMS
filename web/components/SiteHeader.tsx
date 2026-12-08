"use client";
import Link from "next/link";
import { useWallet } from "./WalletProvider";
import { shortKey } from "@/lib/format.ts";

/** Every screen carries the devnet disclosure; app screens also show the wallet. */
export function SiteHeader({ chip = true }: { chip?: boolean }) {
  const w = useWallet();
  return (
    <header className="container site-header">
      <Link className="wordmark" href="/">
        <svg className="wordmark__mark" aria-hidden="true" focusable="false">
          <use href="#i-mark" />
        </svg>
        Pinned Terms
      </Link>
      <div className="site-header__end">
        <span className="disclosure">Devnet · play money</span>
        {chip && w.publicKey && (
          <span className="wallet-chip" title={w.publicKey.toBase58()} data-address={w.publicKey.toBase58()}>
            <span className="vh">Your wallet: </span>
            {shortKey(w.publicKey.toBase58())}
            {w.usdc !== null && ` · ${w.usdc.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} mUSDC`}
          </span>
        )}
      </div>
    </header>
  );
}
