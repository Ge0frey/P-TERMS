// POST /api/fund { burner } (F15): when the pm-AMM faucet can't fund a
// judge's burner, the team's funder wallet sends it devnet SOL and mUSDC.
import { LAMPORTS_PER_SOL, PublicKey, SystemProgram, TransactionInstruction } from "@solana/web3.js";
import {
  createAssociatedTokenAccountIdempotentInstruction,
  createTransferCheckedInstruction,
  getAssociatedTokenAddressSync,
} from "@solana/spl-token";
import { MUSDC_MINT } from "@/lib/pinned.ts";
import { sendIxs } from "@/lib/send.ts";
import { balances, fail, logSafe, parseKey, serverConnection, teamKey } from "@/lib/server/team.ts";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 30;

/**
 * What one fallback grant sends: enough for the golden path several times over
 * (its fees and a position account's rent come to about 0.002 SOL).
 */
const GRANT_USDC = 100_000_000n;
const GRANT_LAMPORTS = 0.01 * LAMPORTS_PER_SOL;
/** A burner at or above both of these doesn't need the fallback. */
const ENOUGH_USDC = 10_000_000n;
const ENOUGH_SOL = 0.003;
/**
 * Every grant carries this memo, so the hourly limit counts grants only, not
 * the funder's other transactions (its own faucet refills, team trades).
 */
const GRANT_MEMO = "pinned-terms grant";
const MEMO_PROGRAM_ID = new PublicKey("MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr");

export async function POST(req: Request): Promise<Response> {
  let body: { burner?: unknown };
  try {
    body = await req.json();
  } catch {
    return fail(400, "bad-request", "Send { burner } as JSON.");
  }
  const burner = parseKey(body.burner, true);
  if (!burner) return fail(400, "bad-key", "That isn't a Solana public key.");

  let funder, c;
  try {
    funder = teamKey("FUNDER_SECRET_KEY");
    c = serverConnection();
  } catch {
    return fail(503, "config", "Funding is not configured on this server.");
  }

  try {
    const [mine, theirs, recent] = await Promise.all([
      balances(c, funder.publicKey),
      balances(c, burner),
      c.getSignaturesForAddress(funder.publicKey, { limit: 1000 }, "confirmed"),
    ]);
    if (theirs.usdc >= ENOUGH_USDC && theirs.sol >= ENOUGH_SOL) {
      return fail(429, "funded", "This wallet already has enough to trade.");
    }
    const hourAgo = Math.floor(Date.now() / 1000) - 3600;
    const perHour = Number(process.env.FUND_GRANTS_PER_HOUR ?? "20");
    const lastHour = recent.filter((s) => !s.err && (s.blockTime ?? 0) >= hourAgo && s.memo?.includes(GRANT_MEMO)).length;
    if (mine.usdc < GRANT_USDC || mine.sol < 0.05 || lastHour >= perHour) {
      return fail(503, "capacity", "Pinned Terms can’t fund wallets right now.");
    }
    const ata = getAssociatedTokenAddressSync(MUSDC_MINT, burner);
    const ixs = [
      new TransactionInstruction({ programId: MEMO_PROGRAM_ID, keys: [], data: Buffer.from(GRANT_MEMO) }),
      createAssociatedTokenAccountIdempotentInstruction(funder.publicKey, ata, burner, MUSDC_MINT),
    ];
    if (theirs.usdc < ENOUGH_USDC) {
      const from = getAssociatedTokenAddressSync(MUSDC_MINT, funder.publicKey);
      ixs.push(createTransferCheckedInstruction(from, MUSDC_MINT, ata, funder.publicKey, GRANT_USDC, 6));
    }
    if (theirs.sol < ENOUGH_SOL) {
      ixs.push(SystemProgram.transfer({ fromPubkey: funder.publicKey, toPubkey: burner, lamports: GRANT_LAMPORTS }));
    }
    const signature = await sendIxs(c, ixs, [funder]);
    return Response.json({ signature });
  } catch (e) {
    console.error("fund failed", logSafe(e));
    return fail(502, "rpc", "Devnet didn’t confirm the transfer. Try again.");
  }
}
