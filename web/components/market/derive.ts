// Figures SC2 and SC3 derive from one market read. Amounts stay raw (6
// decimals) until they are formatted.
import { decodeName } from "@pm-amm/sdk";
import type { PublicKey } from "@solana/web3.js";
import { KIND_JUDGE, KIND_SHOWCASE, PRICE_SCALE } from "@/lib/pinned.ts";
import { type MarketView, type PositionAccount, chainNow, pinEstimate, poolPrice } from "@/lib/market.ts";

export const big = (b: { toString(): string }) => BigInt(b.toString());
export const num = (b: { toString(): string }) => Number(b.toString());

export interface Derived {
  now: number;
  price: number;
  windowOpen: boolean;
  windowEnd: number;
  ended: boolean;
  statusLabel: string;
  question: string;
  isTeamMarket: boolean;
  isJudge: boolean;
  isShowcase: boolean;
  viewerIsJudge: boolean;
  /** The viewer's positions that can exit in the open window, with their shares. */
  exitable: PositionAccount[];
  pinYes: number;
  estimate: number;
  coverage: number;
}

export function derive(v: MarketView, viewer: PublicKey | null): Derived {
  const now = chainNow(v);
  const m = v.m;
  const price = v.pool && !v.pool.resolved && now < num(v.pool.endTs) ? poolPrice(v.pool, now) : num(m.lastPrice);
  const windowEnd = num(m.windowEnd);
  const windowOpen = m.windowVersion > 0 && now < windowEnd;
  const ended = now >= num(m.endTs);
  const statusLabel =
    v.status === "Created"
      ? "Opening"
      : v.status === "Resolved" || v.status === "Settled"
        ? "Resolved"
        : windowOpen
          ? "Change window open"
          : ended
            ? "Ended"
            : "Open";
  const exitable = windowOpen
    ? v.positions.filter((p): p is PositionAccount => !!p && p.version < m.windowVersion && (big(p.yes) > 0n || big(p.no) > 0n))
    : [];
  const pinned = Math.max(num(m.pinnedYes), num(m.pinnedNo));
  return {
    now,
    price,
    windowOpen,
    windowEnd,
    ended,
    statusLabel,
    question: v.pool ? decodeName(v.pool.name) : "",
    isTeamMarket: m.kind === KIND_JUDGE || m.kind === KIND_SHOWCASE,
    isJudge: m.kind === KIND_JUDGE,
    isShowcase: m.kind === KIND_SHOWCASE,
    viewerIsJudge: !!viewer && m.kind === KIND_JUDGE && m.judge.equals(viewer),
    exitable,
    pinYes: num(m.pinYes),
    estimate: m.ringLen > 0 ? pinEstimate(m, price, now) : price,
    coverage: pinned === 0 ? 100 : Math.min(100, Math.floor((Number(v.bond) / pinned) * 100)),
  };
}

/** Average cost in millionths per share. */
export const avgCost = (cost: bigint, shares: bigint) => (shares > 0n ? Number((cost * BigInt(PRICE_SCALE)) / shares) : 0);
