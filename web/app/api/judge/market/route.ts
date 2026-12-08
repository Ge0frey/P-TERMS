// POST /api/judge/market { burner }: creates this burner's judge market with
// the team's creator wallet, or returns it. Calling again resumes from the
// market's status, so a refresh never opens a second market.
//
// The response streams one JSON line per step as its transaction confirms,
// then a final line { type: "done", pinnedMarket, pmMarket, steps }.
import { type Keypair, PublicKey } from "@solana/web3.js";
import {
  KIND_JUDGE,
  type MarketKeys,
  PROGRAM_ID,
  createMarketIxs,
  depositAndOpenIxs,
  judgeMarketId,
  marketKeys,
  pmAmmContext,
  program,
  publishRulesIx,
  rulesAddress,
} from "@/lib/pinned.ts";
import { fetchPinned } from "@/lib/market.ts";
import { sendIxs } from "@/lib/send.ts";
import { fetchHistory, openingSteps } from "@/lib/timeline.ts";
import {
  JUDGE_BOND,
  JUDGE_END_TS,
  JUDGE_EXIT_WINDOW_SECS,
  JUDGE_LIQUIDITY,
  JUDGE_SEED_PRICE_BPS,
  JUDGE_TWAP_WINDOW_SECS,
  judgeTemplate,
} from "@/lib/template.ts";
import { ConfigError, balances, fail, logSafe, parseKey, serverConnection, teamKey } from "@/lib/server/team.ts";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

/** Byte offsets in the PinnedMarket account (after the 8-byte discriminator). */
const CREATOR_OFFSET = 16;
const KIND_OFFSET = 176;
const CREATED_TS_OFFSET = 210;

async function judgeMarketsLastHour(creator: PublicKey, now: number): Promise<number> {
  const c = serverConnection();
  const accounts = await c.getProgramAccounts(PROGRAM_ID, {
    commitment: "confirmed",
    filters: [
      { memcmp: { offset: CREATOR_OFFSET, bytes: creator.toBase58() } },
      { memcmp: { offset: KIND_OFFSET, bytes: "2" /* base58 of byte 1 */ } },
    ],
    dataSlice: { offset: CREATED_TS_OFFSET, length: 8 },
  });
  return accounts.filter((a) => {
    const ts = Number(Buffer.from(a.account.data).readBigInt64LE(0));
    return now - ts < 3600;
  }).length;
}

type Line = Record<string, unknown>;

export async function POST(req: Request): Promise<Response> {
  let body: { burner?: unknown };
  try {
    body = await req.json();
  } catch {
    return fail(400, "bad-request", "Send { burner } as JSON.");
  }
  const burner = parseKey(body.burner, true);
  if (!burner) return fail(400, "bad-key", "That isn't a Solana public key.");

  let creator: Keypair;
  let template: ReturnType<typeof judgeTemplate>;
  try {
    creator = teamKey("CREATOR_SECRET_KEY");
    template = judgeTemplate(process.env.JUDGE_TEMPLATE);
    serverConnection();
  } catch (e) {
    if (e instanceof ConfigError || e instanceof Error) return fail(503, "config", "Judge markets are not configured on this server.");
    throw e;
  }
  const c = serverConnection();
  const k: MarketKeys = marketKeys(await judgeMarketId(burner));

  let existing;
  try {
    existing = await fetchPinned(c, k.pinned);
    if (!existing) {
      const floor = Number(process.env.CREATOR_SOL_FLOOR ?? "0.15");
      const perHour = Number(process.env.JUDGE_MARKETS_PER_HOUR ?? "12");
      const [bal, recent] = await Promise.all([
        balances(c, creator.publicKey),
        judgeMarketsLastHour(creator.publicKey, Math.floor(Date.now() / 1000)),
      ]);
      if (recent >= perHour) {
        return fail(503, "capacity", "Every judge market for this hour is taken.");
      }
      if (bal.sol < floor || bal.usdc < JUDGE_BOND + JUDGE_LIQUIDITY) {
        return fail(503, "capacity", "The team’s creator wallet is waiting for more devnet funds to post another bond.");
      }
    }
  } catch {
    return fail(502, "rpc", "Can't reach devnet.");
  }

  const p = program(c);
  const encoder = new TextEncoder();
  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const send = (line: Line) => controller.enqueue(encoder.encode(JSON.stringify(line) + "\n"));
      try {
        // Each pass reads the market and performs the next step; a step that
        // fails because a parallel call already did it is simply re-read.
        for (let pass = 0; pass < 6; pass++) {
          const m = pass === 0 ? existing : await fetchPinned(c, k.pinned);
          const status = m ? Object.keys(m.status)[0] : "none";
          if (status !== "none" && status !== "created") break;
          try {
            if (!m) {
              const ixs = await createMarketIxs(p, creator.publicKey, {
                marketId: k.marketId,
                endTs: JUDGE_END_TS,
                name: template.question,
                seedPriceBps: JUDGE_SEED_PRICE_BPS,
                bond: JUDGE_BOND,
                exitWindowSecs: JUDGE_EXIT_WINDOW_SECS,
                twapWindowSecs: JUDGE_TWAP_WINDOW_SECS,
                kind: KIND_JUDGE,
                judge: burner,
              });
              const sig = await sendIxs(c, ixs, [creator]);
              send({ type: "step", key: "created", signature: sig });
              send({ type: "step", key: "bond", signature: sig });
            } else if (!(await c.getAccountInfo(rulesAddress(k.pinned, 1), "confirmed"))) {
              const sig = await sendIxs(c, [await publishRulesIx(p, creator.publicKey, k, template.clauses)], [creator]);
              send({ type: "step", key: "rules", signature: sig });
            } else {
              const ixs = await depositAndOpenIxs(p, pmAmmContext(c), creator.publicKey, k, JUDGE_LIQUIDITY);
              const sig = await sendIxs(c, ixs, [creator]);
              send({ type: "step", key: "liquidity", signature: sig });
              send({ type: "step", key: "open", signature: sig });
            }
          } catch (e) {
            if (pass >= 5) throw e;
            console.error("judge market step failed, re-reading", logSafe(e));
          }
        }
        const final = await fetchPinned(c, k.pinned);
        if (!final || "created" in final.status) throw new Error("market not open after every step");
        const history = await fetchHistory(c, k.pinned);
        send({
          type: "done",
          pinnedMarket: k.pinned.toBase58(),
          pmMarket: k.pmMarket.toBase58(),
          steps: openingSteps(history),
        });
      } catch (e) {
        console.error("judge market failed", logSafe(e));
        send({ type: "error", code: "rpc", message: "Devnet didn't confirm a step. Try again: it resumes where it stopped." });
      } finally {
        controller.close();
      }
    },
  });
  return new Response(stream, {
    headers: { "content-type": "application/x-ndjson; charset=utf-8", "cache-control": "no-store" },
  });
}
