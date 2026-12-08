// Asks the pm-AMM devnet faucet for mUSDC (and a little SOL) for the team's
// creator, market-maker and funder wallets. The faucet allows one request per
// wallet per hour and has a daily cap across all its users.
// Usage: npm run fund-wallets [-- creator maker funder]
import { Keypair } from "@solana/web3.js";
import bs58 from "bs58";

const FAUCET = "https://pm-amm-devnet.vercel.app/api/faucet";
const NAMES: Record<string, string> = {
  creator: "CREATOR_SECRET_KEY",
  maker: "MARKET_MAKER_SECRET_KEY",
  funder: "FUNDER_SECRET_KEY",
};

const wanted = process.argv.slice(2).length ? process.argv.slice(2) : Object.keys(NAMES);
let failures = 0;
for (const name of wanted) {
  const env = NAMES[name];
  const secret = env ? process.env[env] : undefined;
  if (!secret) {
    console.log(`${name}: not configured`);
    failures++;
    continue;
  }
  const wallet = Keypair.fromSecretKey(bs58.decode(secret)).publicKey.toBase58();
  const res = await fetch(FAUCET, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ wallet, role: "player" }),
  });
  const body = (await res.json().catch(() => ({}))) as { signature?: string; amount?: number; sol?: number; error?: string };
  if (res.ok) {
    console.log(`${name} ${wallet}: +${body.amount} mUSDC, +${body.sol ?? 0} SOL, ${body.signature}`);
  } else {
    const retry = res.headers.get("retry-after");
    console.log(`${name} ${wallet}: ${res.status} ${body.error ?? ""}${retry ? ` (retry after ${retry} s)` : ""}`);
    failures++;
  }
}
console.log(new Date().toISOString());
process.exit(failures ? 1 : 0);
