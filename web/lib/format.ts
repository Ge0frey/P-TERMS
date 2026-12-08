// Display formats, as the program counts: prices in cents to 1 decimal,
// shares to 1 decimal, mUSDC to 2 decimals.

const group = (n: number, d: number) =>
  n.toLocaleString("en-US", { minimumFractionDigits: d, maximumFractionDigits: d });

/** Raw 6-decimal shares → "16.1". */
export const sharesFmt = (raw: bigint | number) => group(Math.floor(Number(raw) / 100_000) / 10, 1);
/** Raw 6-decimal mUSDC → "9.93" (floored to the cent: never more than is paid). */
export const usdcFmt = (raw: bigint | number) => group(Math.floor(Number(raw) / 10_000) / 100, 2);
/** Millionths → "61.7" (cents). */
export const centsFmt = (millionths: number) => (Math.round(millionths / 1_000) / 10).toFixed(1);
/** Millionths → 61.7 as a number of cents, for the scale. */
export const centsNum = (millionths: number) => Math.round(millionths / 1_000) / 10;

export const shortKey = (k: string) => `${k.slice(0, 4)}…${k.slice(-3)}`;
export const shortSig = (s: string) => `${s.slice(0, 4)}…${s.slice(-4)}`;

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const pad = (n: number) => String(n).padStart(2, "0");

/** "14:02:40" in UTC. */
export function utcTime(ts: number): string {
  const d = new Date(ts * 1000);
  return `${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}:${pad(d.getUTCSeconds())}`;
}
/** "6 Dec 2026" in UTC. */
export function utcDay(ts: number): string {
  const d = new Date(ts * 1000);
  return `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}`;
}
/** "6 Dec 2026, 14:02:40 UTC". */
export const utcDateTime = (ts: number) => `${utcDay(ts)}, ${utcTime(ts)} UTC`;
/** "6 Dec 2026, 14:02 UTC". */
export const utcDateMinute = (ts: number) => `${utcDay(ts)}, ${utcTime(ts).slice(0, 5)} UTC`;
/** "7 Dec 14:02" for timeline rows that cross days. */
export function utcShort(ts: number): string {
  const d = new Date(ts * 1000);
  return `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]} ${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}`;
}

/** Seconds → "23:41:07". */
export function hms(secs: number): string {
  const s = Math.max(0, Math.floor(secs));
  return `${pad(Math.floor(s / 3600))}:${pad(Math.floor((s % 3600) / 60))}:${pad(s % 60)}`;
}

/** Hours or minutes in words, for window lengths: 86400 → "24 hours". */
export function duration(secs: number): string {
  if (secs % 3600 === 0) return `${secs / 3600} hour${secs === 3600 ? "" : "s"}`;
  return `${Math.round(secs / 60)} minutes`;
}

/** Splits two clause texts into common words and the changed middle, for the blackline. */
export function wordDiff(before: string, after: string): { head: string; removed: string; added: string; tail: string } {
  const a = before.split(" ");
  const b = after.split(" ");
  let i = 0;
  while (i < a.length && i < b.length && a[i] === b[i]) i++;
  let j = 0;
  while (j < a.length - i && j < b.length - i && a[a.length - 1 - j] === b[b.length - 1 - j]) j++;
  return {
    head: a.slice(0, i).join(" "),
    removed: a.slice(i, a.length - j).join(" "),
    added: b.slice(i, b.length - j).join(" "),
    tail: a.slice(a.length - j).join(" "),
  };
}
