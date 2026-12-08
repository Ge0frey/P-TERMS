"use client";
// Small pieces every screen shares, with the prototype's markup and classes.
import { type ReactNode, useEffect, useState } from "react";
import { explorerTx } from "@/lib/config.ts";
import { hms, shortSig, wordDiff } from "@/lib/format.ts";

export function Icon({ name, className }: { name: "out" | "arrow" | "check" | "mark"; className?: string }) {
  return (
    <svg className={`i${className ? ` ${className}` : ""}`} aria-hidden="true" focusable="false">
      <use href={`#i-${name}`} />
    </svg>
  );
}

export const Stamp = ({ v }: { v: number }) => <span className="stamp">v{v}</span>;

export function Change({ from, to }: { from: number; to: number }) {
  return (
    <span className="change">
      <Stamp v={from} />
      <Icon name="arrow" className="i--arrow" />
      <span className="vh"> to </span>
      <Stamp v={to} />
    </span>
  );
}

export function TxLink({ sig, what = "Devnet transaction" }: { sig: string; what?: string }) {
  return (
    <a className="tx mono" href={explorerTx(sig)} target="_blank" rel="noreferrer">
      <span className="vh">{what} </span>
      {shortSig(sig)}
      <Icon name="out" />
    </a>
  );
}

export function Notice({
  kind,
  title,
  children,
  actions,
}: {
  kind: "success" | "error" | "warning";
  title: ReactNode;
  children?: ReactNode;
  actions?: ReactNode;
}) {
  return (
    <div className={`notice notice--${kind}`} role={kind === "error" ? "alert" : "status"}>
      <p className="notice__title">
        {kind === "success" && <Icon name="check" />}
        {title}
      </p>
      {children && <p>{children}</p>}
      {actions && <div className="actions">{actions}</div>}
    </div>
  );
}

export function Progress({ children, inline = false }: { children: ReactNode; inline?: boolean }) {
  const Tag = inline ? "span" : "p";
  return (
    <Tag className="progress">
      <span className="progress__line" aria-hidden="true" />
      {children}
    </Tag>
  );
}

/** A button that shows the busy state (bar, disabled, aria-busy) while `busy`. */
export function Button({
  variant = "primary",
  busy = false,
  className = "",
  ...rest
}: React.ButtonHTMLAttributes<HTMLButtonElement> & { variant?: string; busy?: boolean }) {
  return (
    <button
      type="button"
      className={`btn btn--${variant} ${className}`.trim()}
      aria-busy={busy || undefined}
      {...rest}
      disabled={rest.disabled || busy}
    />
  );
}

const TICKS = Array.from({ length: 21 }, (_, i) => i * 5);

/**
 * The pin scale: 0–100¢, the datum at the pin, the market marker, and the
 * hatched gap the bond pays. Values in cents. `from` animates the marker from
 * there to the market price (only after "Play the creator").
 */
export function PinScale({
  pin,
  market,
  label,
  aria,
  bare = false,
  from,
  samples,
}: {
  pin: number;
  market: number;
  label?: ReactNode;
  aria: string;
  bare?: boolean;
  from?: number;
  /** Price records behind the pin, in cents: one mark each, stacked where equal. */
  samples?: number[];
}) {
  const [shown, setShown] = useState(from ?? market);
  useEffect(() => {
    if (from === undefined) {
      setShown(market);
      return;
    }
    const t = window.setTimeout(() => setShown(market), 30);
    return () => window.clearTimeout(t);
  }, [from, market]);
  const style = {
    "--pin": pin,
    "--market": shown,
    "--lo": Math.min(pin, shown),
    "--span": Math.abs(pin - shown),
  } as React.CSSProperties;
  return (
    <div className={`scale${bare ? " scale--bare" : ""}${pin > 78 ? " scale--flip" : ""}`} style={style} role="img" aria-label={aria}>
      <div className="scale__track">
        <div className="scale__gap" />
        {!bare && (
          <div className="scale__datum">
            <span className="scale__datum-label">{label}</span>
          </div>
        )}
        <div className="scale__marker">
          <span className="scale__marker-label">Market {market.toFixed(1)}¢</span>
        </div>
        <div className="scale__ticks" aria-hidden="true">
          {TICKS.map((ct) => (
            <span key={`t${ct}`} className={`scale__tick${ct % 25 === 0 ? " scale__tick--major" : ""}`} style={{ left: `${ct}%` }} />
          ))}
          {[0, 25, 50, 75, 100].map((ct) => (
            <span
              key={`n${ct}`}
              className={`scale__num${ct === 0 ? " scale__num--start" : ct === 100 ? " scale__num--end" : ""}`}
              style={{ left: `${ct}%` }}
            >
              {ct}¢
            </span>
          ))}
          {stackSamples(samples ?? []).map(({ cents, level }, i) => (
            <span key={`s${i}`} className="scale__sample" style={{ left: `${cents}%`, bottom: `calc(0.875rem + ${level * 9}px)` }} />
          ))}
        </div>
      </div>
    </div>
  );
}

function stackSamples(samples: number[]): { cents: number; level: number }[] {
  const seen = new Map<number, number>();
  return samples.map((cents) => {
    const level = seen.get(cents) ?? 0;
    seen.set(cents, level + 1);
    return { cents, level };
  });
}

/** Ticks each second from a chain-time deadline; `now` gives chain time. */
export function Countdown({ end, now }: { end: number; now: () => number }) {
  const [left, setLeft] = useState(() => end - now());
  useEffect(() => {
    const t = window.setInterval(() => setLeft(end - now()), 1000);
    return () => window.clearInterval(t);
  }, [end, now]);
  return <strong className="num">{hms(left)}</strong>;
}

/** One clause, with the blackline against `before` when it changed. */
export function ClauseText({ text, before, draw = false }: { text: string; before?: string; draw?: boolean }) {
  if (before === undefined || before === text) return <>{text}</>;
  const d = wordDiff(before, text);
  return (
    <>
      {d.head && `${d.head} `}
      {d.removed && (
        <del className={`bl-del${draw ? " is-drawing" : ""}`}>
          <span className="vh">removed: </span>
          {d.removed}
        </del>
      )}{" "}
      {d.added && (
        <ins className="bl-ins">
          <span className="vh">added: </span>
          {d.added}
        </ins>
      )}
      {d.tail && ` ${d.tail}`}
    </>
  );
}
