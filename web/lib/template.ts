// The judge market template (F9): a real event that ends after judging, with
// one planned amendment that tightens clause 1. The threshold is set on the day
// so that a seed near 60% is plausible; it comes from JUDGE_TEMPLATE on the server.

/** 15 Dec 2026, 00:00 UTC: after judging closes. */
export const JUDGE_END_TS = 1_797_292_800;
export const JUDGE_DAY = "15 Dec 2026";
export const JUDGE_SEED_PRICE_BPS = 6_000;
/** 100 mUSDC bond and 100 mUSDC of liquidity: a 10 mUSDC buy gets about 16 YES. */
export const JUDGE_BOND = 100_000_000n;
export const JUDGE_LIQUIDITY = 100_000_000n;
export const JUDGE_EXIT_WINDOW_SECS = 24 * 60 * 60;
export const JUDGE_TWAP_WINDOW_SECS = 60 * 60;
/** The market reaction after the amendment trades YES down to about this price. */
export const JUDGE_REACTION_TARGET = 410_000;

/** The clause the judge's amendment changes (index 0 is clause 1). */
export const JUDGE_CLAUSE_INDEX = 0;
export const JUDGE_AMENDED_CLAUSE = `Resolves YES if SOL’s daily close on Coinbase SOL-USD is above the threshold on any day before 00:00 UTC on ${JUDGE_DAY}.`;
export const JUDGE_REASON = "Clarifies what ‘trades above’ means";

export interface JudgeTemplate {
  threshold: number;
  question: string;
  clauses: string[];
}

/** Parses JUDGE_TEMPLATE, e.g. "sol-above:66". */
export function judgeTemplate(spec: string | undefined): JudgeTemplate {
  const m = /^sol-above:(\d{1,6})$/.exec((spec ?? "").trim());
  if (!m) throw new Error("JUDGE_TEMPLATE must look like sol-above:66");
  const threshold = Number(m[1]);
  return {
    threshold,
    question: `Will SOL trade above $${threshold} on Coinbase before ${JUDGE_DAY}?`,
    clauses: [
      `Resolves YES if SOL trades above the threshold on Coinbase SOL-USD at any time before 00:00 UTC on ${JUDGE_DAY}.`,
      `Threshold: $${threshold}, set when the market opens.`,
      "If Coinbase is unavailable, Kraken SOL/USD is used.",
    ],
  };
}

// The showcase market (F13): the same question on a short clock, so its whole
// lifecycle (amendment, exits, resolution, claims) finishes on the day. The
// team runs it with the `create-market`, `amend`, `trade`, `resolve` and
// `withdraw-bond` scripts.
export const SHOWCASE_EXIT_WINDOW_SECS = 30 * 60;
export const SHOWCASE_TWAP_WINDOW_SECS = 10 * 60;
export const SHOWCASE_DURATION_SECS = 40 * 60;
export const SHOWCASE_REASON = JUDGE_REASON;

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const two = (n: number) => String(n).padStart(2, "0");

export interface ShowcaseTemplate extends JudgeTemplate {
  amendedClause: string;
}

export function showcaseTemplate(threshold: number, endTs: number): ShowcaseTemplate {
  const d = new Date(endTs * 1000);
  const hm = `${two(d.getUTCHours())}:${two(d.getUTCMinutes())} UTC`;
  const day = `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]}`;
  const until = `${hm} on ${day} ${d.getUTCFullYear()}`;
  return {
    threshold,
    question: `Will SOL trade above $${threshold} on Coinbase before ${hm}, ${day}?`,
    clauses: [
      `Resolves YES if SOL trades above the threshold on Coinbase SOL-USD at any time before ${until}.`,
      `Threshold: $${threshold}, set when the market opens.`,
      "If Coinbase is unavailable, Kraken SOL/USD is used.",
    ],
    amendedClause: `Resolves YES if a one-minute close of SOL on Coinbase SOL-USD is above the threshold before ${until}.`,
  };
}
