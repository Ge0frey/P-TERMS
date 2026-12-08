// How the team reads a judge market's clause 1 against Coinbase SOL-USD
// candles. The clause in force decides the test:
//   v1 "SOL trades above the threshold … at any time before 00:00 UTC on 15 Dec":
//      YES if any trade, i.e. a candle's high, is above the threshold while the market is open;
//   v2 "SOL's daily close … is above the threshold on any day before 00:00 UTC on 15 Dec":
//      YES if a daily close after the opening, at or before the end, is above it.

/** One Coinbase candle: its start, its length and the prices the clauses use. */
export interface Bar {
  t: number;
  secs: number;
  high: number;
  close: number;
}

/** Coinbase's candle rows are [time, low, high, open, close, volume]. */
export function barsFromCoinbase(rows: number[][], secs: number): Bar[] {
  return rows.map((r) => ({ t: r[0], secs, high: r[2], close: r[4] })).sort((a, b) => a.t - b.t);
}

export interface Outcome {
  yes: boolean;
  /** The candle that decided YES, or the highest one considered for NO. */
  evidence: Bar | null;
  test: "trade above" | "daily close above";
}

export function judgeOutcome(version: number, bars: Bar[], threshold: number, openTs: number, endTs: number): Outcome {
  if (version <= 1) {
    // Only candles wholly inside the market's life: callers pass minute candles
    // for the partial hour after the opening.
    const inside = bars.filter((b) => b.t >= openTs && b.t + b.secs <= endTs);
    const hit = inside.find((b) => b.high > threshold) ?? null;
    const top = inside.reduce<Bar | null>((a, b) => (!a || b.high > a.high ? b : a), null);
    return { yes: hit !== null, evidence: hit ?? top, test: "trade above" };
  }
  const days = bars.filter((b) => b.secs === 86_400 && b.t + b.secs > openTs && b.t + b.secs <= endTs);
  const hit = days.find((b) => b.close > threshold) ?? null;
  const top = days.reduce<Bar | null>((a, b) => (!a || b.close > a.close ? b : a), null);
  return { yes: hit !== null, evidence: hit ?? top, test: "daily close above" };
}
