// POST /api/judge/amend { burner, pinnedMarket }: "Play the creator". The
// team's creator wallet announces the template amendment to clause 1, which
// freezes the pin and opens the exit window; then the team's market-maker
// wallet buys NO on the public pool as the market's reaction.
import type { PublicKey } from "@solana/web3.js";
import {
  announceAmendmentIx,
  directSwapIxs,
  judgeMarketId,
  marketKeys,
  pmAmmContext,
  positionAddress,
  program,
  samplePriceIx,
} from "@/lib/pinned.ts";
import { amountToPushYesTo, fetchPinned, type PositionAccount } from "@/lib/market.ts";
import { sendIxs } from "@/lib/send.ts";
import { JUDGE_AMENDED_CLAUSE, JUDGE_CLAUSE_INDEX, JUDGE_REACTION_TARGET, JUDGE_REASON } from "@/lib/template.ts";
import { balances, fail, logSafe, parseKey, serverConnection, teamKey } from "@/lib/server/team.ts";
import { PmAmmClient } from "@pm-amm/sdk";
import { MUSDC_MINT, PM_AMM_PROGRAM_ID } from "@/lib/pinned.ts";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function POST(req: Request): Promise<Response> {
  let body: { burner?: unknown; pinnedMarket?: unknown };
  try {
    body = await req.json();
  } catch {
    return fail(400, "bad-request", "Send { burner, pinnedMarket } as JSON.");
  }
  const burner = parseKey(body.burner, true);
  const pinned = parseKey(body.pinnedMarket);
  if (!burner || !pinned) return fail(400, "bad-key", "That isn't a Solana public key.");

  let creator, maker, c;
  try {
    creator = teamKey("CREATOR_SECRET_KEY");
    maker = teamKey("MARKET_MAKER_SECRET_KEY");
    c = serverConnection();
  } catch {
    return fail(503, "config", "Judge markets are not configured on this server.");
  }
  const k = marketKeys(await judgeMarketId(burner));
  if (!k.pinned.equals(pinned)) return fail(409, "not-theirs", "This isn't your judge market.");

  const p = program(c);
  let m;
  let position: PositionAccount | null = null;
  try {
    m = await fetchPinned(c, k.pinned);
    const info = await c.getAccountInfo(positionAddress(k.pinned, burner, 1), "confirmed");
    if (info) position = p.coder.accounts.decode("position", info.data) as PositionAccount;
  } catch {
    return fail(502, "rpc", "Can't reach devnet.");
  }
  if (!m || !("open" in m.status)) return fail(409, "not-open", "This market isn't open.");
  if (m.currentVersion > 1) return fail(409, "changed", "The rules already changed.");
  const holds = position && (BigInt(position.yes.toString()) > 0n || BigInt(position.no.toString()) > 0n);
  if (!holds) return fail(409, "buy-first", "Buy first.");

  const steps: { key: string; label: string; signature: string }[] = [];
  try {
    const ix = await announceAmendmentIx(p, creator.publicKey, k, 1, JUDGE_CLAUSE_INDEX, JUDGE_AMENDED_CLAUSE, JUDGE_REASON);
    steps.push({ key: "amend", label: "Rules changed", signature: await sendIxs(c, [ix], [creator]) });
  } catch (e) {
    const again = await fetchPinned(c, k.pinned).catch(() => null);
    if (again && again.currentVersion > 1) return fail(409, "changed", "The rules already changed.");
    console.error("announce failed", logSafe(e));
    return fail(502, "rpc", "Devnet didn't confirm the amendment. Try again.");
  }

  const after = await fetchPinned(c, k.pinned);
  const pinYes = after ? Number(after.pinYes.toString()) : null;

  // The market's reaction: retried once; the banner works either way.
  let reaction: "done" | "failed" | "skipped" = "skipped";
  for (let attempt = 0; attempt < 2 && reaction !== "done"; attempt++) {
    // A second attempt waits two seconds, so it quotes against a newer pool state and clock.
    if (attempt > 0) await new Promise((r) => setTimeout(r, 2000));
    try {
      const client = PmAmmClient.readOnly(c, PM_AMM_PROGRAM_ID, MUSDC_MINT);
      const pool = await client.fetchMarket(k.pmMarket);
      if (!pool) break;
      const slot = await c.getSlot("confirmed");
      const now = (await c.getBlockTime(slot)) ?? Math.floor(Date.now() / 1000);
      const amount = amountToPushYesTo(pool, JUDGE_REACTION_TARGET, now);
      if (amount <= 0) break;
      const funds = await balances(c, maker.publicKey);
      if (funds.usdc < BigInt(amount)) {
        console.error("market maker short of mUSDC for the reaction");
        reaction = "failed";
        break;
      }
      const swap = await directSwapIxs(pmAmmContext(c), maker.publicKey, k, "usdcToNo", BigInt(amount), 0n);
      const sig = await sendIxs(c, [...swap, await samplePriceIx(p, k)], [maker]);
      steps.push({ key: "reaction", label: "Market reaction (team wallet)", signature: sig });
      reaction = "done";
    } catch (e) {
      console.error("reaction failed", logSafe(e));
      reaction = "failed";
    }
  }
  return Response.json({ steps, pinYes, reaction });
}
