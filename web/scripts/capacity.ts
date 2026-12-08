// Prints the team wallets' devnet SOL and mUSDC balances.
// Usage: npm run capacity (reads RPC_URL and the team keys from the product root .env).
import { Connection, Keypair, LAMPORTS_PER_SOL, PublicKey } from "@solana/web3.js";
import { getAssociatedTokenAddressSync } from "@solana/spl-token";
import bs58 from "bs58";

const MUSDC_MINT = new PublicKey(process.env.NEXT_PUBLIC_MUSDC_MINT || "3WQ8hCqTNwjrh8WzE2XyoZoUrd1miPcwWfMkmFPUMEWZ");
const rpc = process.env.RPC_URL || process.env.NEXT_PUBLIC_RPC_URL || "https://api.devnet.solana.com";

function publicKeyFromSecret(name: string): PublicKey | null {
  const secret = process.env[name];
  if (!secret) return null;
  return Keypair.fromSecretKey(bs58.decode(secret)).publicKey;
}

const wallets: [string, PublicKey | null][] = [
  ["creator", publicKeyFromSecret("CREATOR_SECRET_KEY")],
  ["market maker", publicKeyFromSecret("MARKET_MAKER_SECRET_KEY")],
  ["funder", publicKeyFromSecret("FUNDER_SECRET_KEY")],
  ["deployer", process.env.DEPLOYER_PUBKEY ? new PublicKey(process.env.DEPLOYER_PUBKEY) : null],
];

const connection = new Connection(rpc, "confirmed");
const rows: string[][] = [["wallet", "address", "SOL", "mUSDC"]];
for (const [label, key] of wallets) {
  if (!key) {
    rows.push([label, "(not configured)", "", ""]);
    continue;
  }
  const lamports = await connection.getBalance(key);
  const ata = getAssociatedTokenAddressSync(MUSDC_MINT, key, true);
  const token = await connection.getTokenAccountBalance(ata).catch(() => null);
  rows.push([
    label,
    key.toBase58(),
    (lamports / LAMPORTS_PER_SOL).toFixed(4),
    token ? Number(token.value.uiAmountString).toFixed(2) : "0.00",
  ]);
}
const widths = rows[0].map((_, i) => Math.max(...rows.map((r) => r[i].length)));
for (const r of rows) console.log(r.map((c, i) => c.padEnd(widths[i])).join("  "));

// How many more judges the team wallets can serve. Each judge market costs
// the creator a 100 mUSDC bond, 100 mUSDC of liquidity and about 0.0367 SOL
// (measured on devnet over five markets); the funder sends each judge 0.01
// SOL, since the pm-AMM faucet sends none, and 100 mUSDC only if the faucet
// fails. Both keep a floor of SOL for their own fees.
const CREATOR_SOL_PER_MARKET = 0.0367;
const CREATOR_USDC_PER_MARKET = 200;
const GRANT_SOL = 0.01;
const FUNDER_SOL_FLOOR = 0.05;
const creatorFloor = Number(process.env.CREATOR_SOL_FLOOR ?? "0.15");
const row = (label: string) => rows.find((r) => r[0] === label);
const creator = row("creator");
const funder = row("funder");
if (creator?.[2] && funder?.[2]) {
  const limits: [string, number][] = [
    ["creator SOL", Math.floor((Number(creator[2]) - creatorFloor) / CREATOR_SOL_PER_MARKET)],
    ["creator mUSDC", Math.floor(Number(creator[3]) / CREATOR_USDC_PER_MARKET)],
    ["funder SOL", Math.floor((Number(funder[2]) - FUNDER_SOL_FLOOR) / GRANT_SOL)],
  ].map(([k, n]) => [k as string, Math.max(0, n as number)]);
  const [by, n] = limits.reduce((a, b) => (b[1] < a[1] ? b : a));
  console.log(`\njudge markets now: ${n} (limited by ${by}; ${limits.map(([k, v]) => `${k} ${v}`).join(", ")})`);
}
