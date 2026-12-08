// Server-only: the team wallets that sign judge-market actions. Their keys
// come from the server environment and never reach the browser.
import { Connection, Keypair, LAMPORTS_PER_SOL, PublicKey } from "@solana/web3.js";
import { getAssociatedTokenAddressSync } from "@solana/spl-token";
import bs58 from "bs58";
import { MUSDC_MINT } from "../pinned.ts";

type KeyName = "CREATOR_SECRET_KEY" | "MARKET_MAKER_SECRET_KEY" | "FUNDER_SECRET_KEY";

const cache = new Map<KeyName, Keypair>();

export function teamKey(name: KeyName): Keypair {
  let kp = cache.get(name);
  if (!kp) {
    const secret = process.env[name];
    if (!secret) throw new ConfigError(`${name} is not set`);
    kp = Keypair.fromSecretKey(bs58.decode(secret));
    cache.set(name, kp);
  }
  return kp;
}

export class ConfigError extends Error {}

let connection: Connection | null = null;
export function serverConnection(): Connection {
  // A keyed devnet RPC (RPC_URL) avoids the public endpoint's rate limits; without one, public devnet.
  const url = process.env.RPC_URL || "https://api.devnet.solana.com";
  connection ??= new Connection(url, { commitment: "confirmed" });
  return connection;
}

export async function balances(c: Connection, owner: PublicKey): Promise<{ sol: number; usdc: bigint }> {
  const [lamports, ata] = await Promise.all([
    c.getBalance(owner, "confirmed"),
    c.getTokenAccountBalance(getAssociatedTokenAddressSync(MUSDC_MINT, owner), "confirmed").catch(() => null),
  ]);
  return { sol: lamports / LAMPORTS_PER_SOL, usdc: BigInt(ata?.value.amount ?? "0") };
}

/** A JSON error response with the blueprint's status codes. */
export function fail(status: number, code: string, message: string): Response {
  return Response.json({ error: { code, message } }, { status });
}

/** Parses a base58 public key, or null. A wallet key must be on the curve (a keypair's). */
export function parseKey(value: unknown, wallet = false): PublicKey | null {
  if (typeof value !== "string" || value.length < 32 || value.length > 44) return null;
  try {
    const key = new PublicKey(value);
    return wallet && !PublicKey.isOnCurve(key.toBytes()) ? null : key;
  } catch {
    return null;
  }
}

/** An error's message without any RPC key that might appear in it, for server logs. */
export function logSafe(e: unknown): string {
  const text = e instanceof Error ? `${e.name}: ${e.message}` : String(e);
  return text.replace(/api-key=[^\s"&]+/g, "api-key=REDACTED");
}
