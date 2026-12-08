// GET /api/history/<market>: a Pinned Terms market's successful transactions,
// oldest first, read through the server's RPC and kept in memory (confirmed
// transactions never change). The page decodes the events itself. Only
// accounts the program owns are served, so this is no general RPC proxy.
import { fetchRawHistory } from "@/lib/timeline.ts";
import { PROGRAM_ID } from "@/lib/pinned.ts";
import { fail, logSafe, parseKey, serverConnection } from "@/lib/server/team.ts";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 30;

// Accounts already checked: true when the program owns them.
const owned = new Map<string, boolean>();

export async function GET(_req: Request, ctx: { params: Promise<{ address: string }> }): Promise<Response> {
  const { address } = await ctx.params;
  const key = parseKey(address);
  if (!key) return fail(400, "bad-key", "That isn't a Solana public key.");
  try {
    const c = serverConnection();
    let isMarket = owned.get(address);
    if (isMarket === undefined) {
      const info = await c.getAccountInfo(key, "confirmed");
      isMarket = !!info && info.owner.equals(PROGRAM_ID);
      // Remember markets for good; recheck unknown addresses next time (a market may be new).
      if (isMarket) owned.set(address, true);
    }
    if (!isMarket) return fail(404, "not-a-market", "No Pinned Terms market at this address.");
    const txs = await fetchRawHistory(c, key);
    return Response.json({ txs }, { headers: { "Cache-Control": "no-store" } });
  } catch (e) {
    console.error("history:", logSafe(e));
    return fail(502, "rpc", "Couldn't read the market's transactions from devnet.");
  }
}
