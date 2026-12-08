# Pinned Terms

A Solana prediction-market venue where, if the creator changes a market's rules after you buy, you can exit at the pre-change price, paid from the creator's bond. **Change the rules, pay the exit.**

Prediction markets get "clarified" after people have bet, and holders are stuck with the new reading: a Polymarket trader reports losing $500K when a market's rules changed late ([DeFi Rate](https://defirate.com/news/polymarket-trader-loses-500k-loss-after-rules-change-microstrategy-btc-market/)), Kalshi faces a class action over a carve-out ([Decrypt](https://decrypt.co/360293/kalshi-sued-refusing-pay-out-prediction-market-iran-leader-death)), and Polymarket's clarifications apply to open positions ([Polymarket](https://help.polymarket.com/en/articles/13364548-how-are-markets-clarified)). In Pinned Terms the remedy is written in a Solana program before anyone buys: each position records the rules version it was bought under, a rule change opens an exit window, and the old version's holders sell to the creator's bond at the pool's average price from before the announcement.

**Built for** Perps and Prediction Markets (Solana Foundation): main track and the pm-AMM bounty · **Try it:** https://pinned-terms.vercel.app (devnet, play money, no wallet extension) · **Videos:** [product demo](https://youtu.be/N4ua9yCWVYI) · [technical walkthrough](https://youtu.be/2pyr70jtYoQ)

**Try it in 60 seconds:** open the link, wait for "Ready" → "Open my market" → "Buy YES" → "Play the creator" → "Exit at …" → "See a resolved market".

## What works
Everything runs on Solana devnet with the pm-AMM's play-money mUSDC; the parts the team seeds are listed below.

| Part | Status | Proof |
|---|---|---|
| Bonded markets: the program creates each pm-AMM market with its own PDA as the market's authority, so it resolves only through the program, and holds the creator's bond | Works | `instructions/create.rs`; tests `f1_1_…`, `f1_2_no_other_key_can_resolve_the_pm_amm_market` |
| Buys through Pinned Terms: a pm-AMM swap by CPI, the position stamped with its rules version, refused if the bond can't cover it | Works | `instructions/trade.rs`; tests `f2_1_…` to `f2_3_…` |
| The pin: the time-weighted average pool price before the announcement | Works | `state.rs` (`observe`, `pin`); tests `f3_2_…`, `f3_3_a_late_dump_barely_moves_the_pin` |
| Rule changes: one clause replaced (or one added), hashed as a new version, an exit window opened | Works | `instructions/amend.rs`, `rules.rs`; tests `f4_1_…`, `f4_2_…`, `f4_appending_a_clause_adds_it_at_the_end` |
| Exit at the pin: YES at the pin, NO at one minus it, paid from the bond | Works | `trade.rs` (`exit`); `f5_1_exit_pays_exactly_floor_q_times_pin_from_the_bond`; `f5_3_…` (many holders on both sides; a property test of the payment) |
| Resolution by the creator, citing an existing clause of the version in force (recorded with its hash); claims; the bond's return | Works | `instructions/resolve.rs`; tests `f7_1_…`, `f7_2_…`, `f8_1_…`, `f8_2_…` |
| Sell at market | Works | `trade.rs` (`sell`); `f12_sell_at_market_pays_the_holder_and_releases_coverage` |
| Judge flow: a funded browser wallet, your own market, "Play the creator", the change banner, the exit receipt, every step linked to devnet | Works on the live link | `web/app/api/judge/`, `web/components/` |
| Rules history: every version, the changed words, the pin and its price records | Works | `/m/<market>/rules`; `web/components/market/RulesHistory.tsx` |
| Showcase: one market's full lifecycle, run by the team | Works | [Showcase market](https://pinned-terms.vercel.app/m/EcvqRPMG5RLQPhxrofNKRYYz9Q16VMK1ahwrzj7cjg4p) |

**Seeded by the team, and labeled in the app:**
- The creator of judge and showcase markets is a team wallet ("Creator: Pinned Terms team (demo)"); "Play the creator" has it change clause 1 of your market.
- The market reaction after a change is a team wallet's trade, scripted to move YES to about 41¢ ("Market reaction (team wallet)").
- The judge market's question is a template ("Demo template").
- The landing opening and "How it works" use sample figures ("Demo template · sample").
- Exit windows are shortened for the demo: 24 hours on judge markets, 30 minutes on the showcase.

## Judging criteria
| Criterion | What we built | Where to look |
|---|---|---|
| Could this be a real product that people will actually use? | Holders get a remedy written in code when rules change after they buy; any pm-AMM creator could post a bond this way | The live link; "How it works" |
| A real user and problem | Traders lose money when markets are clarified after they bet | The sources above |
| A working end-to-end demo (and the bounty's "product today") | Creation, buys, a rule change, exits at the pin, resolution citing a clause, claims and the bond's return, on devnet | [docs/devnet-runs.md](docs/devnet-runs.md); `npm run golden-path` repeats the judge's path against the live site |
| A reason it belongs on Solana | A PDA owns each pm-AMM market; one `buy` instruction swaps by CPI, stamps the version, records the price and checks coverage atomically, cheap enough to run on every trade | Each market's `authority` on the explorer; `trade.rs` (`buy_handler`) |
| Quality of execution | The money rules are enforced on-chain and tested | `tests/litesvm/tests/`, tests named after the rules |
| pm-AMM bounty: depth of integration | The program creates and resolves every pm-AMM market; buys, sales and the reaction are pm-AMM swaps; resolution redeems through the pm-AMM; the creator fee on routed trades goes to the bond; prices use the pm-AMM's math | CPI in `create.rs` (`initialize_market`), `trade.rs` (`swap`), `resolve.rs` (`resolve_market`, `claim_winnings`); `price.rs` |
| pm-AMM bounty: traction | Devnet only, so far the team's own test runs; counted from the program's events, team wallets apart | `npm run stats`; [docs/devnet-runs.md](docs/devnet-runs.md) |

**Why the pm-AMM:** a pin needs a price at every moment and a market a program can own. An order book can be empty and a parimutuel pot has no price until the end; the pm-AMM always quotes a probability, and its authority model lets the program's PDA be the market's only resolver. It is built for outcomes with an end time: liquidity decays toward expiry (L_eff = L0·√(T−t)), and the program reads prices with that same math (`price.rs`; tests check its prices equal `pm_math::price_from_reserves` to the millionth). A constant-product pool or an LMSR would also quote a price; the end-time design and the program-ownable authority decided it. Exits are paid from the bond, not traded in the pool.

## How it works
1. `create_market` creates the pm-AMM market by CPI, with the program's PDA as its authority, and takes the bond. `publish_rules` stores the clauses and their SHA-256 hash as version 1.
2. Opening, buys, sales and price samples record the pool price in a ring buffer on the market account.
3. `announce_amendment` replaces one clause or adds one (version 2), stores the pin (the time-weighted average over the window before the announcement, or since the opening if shorter) and opens the exit window. Resolution waits for it to close.
4. During the window, `exit` takes any part of an older version's position: YES at the pin, NO at one minus it, paid from the bond, which keeps the shares.
5. The creator's `resolve` must cite an existing clause of the version in force, recorded with its hash; it resolves the pm-AMM market and redeems the book's winning shares. Holders `claim`; the creator withdraws the rest.

**Start here:** `programs/pinned_terms/src/lib.rs` → `instructions/trade.rs` → `state.rs` → `instructions/amend.rs` → `instructions/resolve.rs`.

## Code layout
| Folder | What's in it |
|---|---|
| `programs/pinned_terms/` | The Anchor program |
| `tests/litesvm/` | Program tests against the real pm-AMM binary |
| `web/app/` | Pages and server routes (`api/judge/*`, `api/fund`, `api/history`) |
| `web/components/`, `web/lib/` | Screens; program client, quotes, timeline, templates |
| `web/lib/vendor/pm-amm/` | pm-AMM burner wallet and helpers, unchanged (MIT) |
| `web/scripts/`, `web/tests/` | Team commands; unit tests |

Comments use feature tags: F1 bonded market, F2 buy, F3 pin, F4 amendment, F5 exit, F7 resolution, F8 claims, F9 judge market, F11 timeline, F12 sell, F13 showcase, F15 funding fallback, F19 stats; SC1–SC4 the start, market, receipt and rules screens; SC5 the console (styles only); SC6 team scripts.

## Tech stack
- **Program:** Anchor 1.0.1 (Rust), SBPF v3; the `pm_amm` crate (`cpi`, git rev d5b407b). Devnet `DEjwdgtfrWfa513Jb7eh3eVEysmTZ5ZgqP5fuudNuSCB`.
- **Market maker:** pm-AMM on devnet (`GV1FMGHRYBjQLaghE5fnGuYCuCcpdt3GD5xEX3TwN16y`), `@pm-amm/sdk` 0.2.0.
- **App:** Next.js 16.5, React 19.3, `@anchor-lang/core` 1.0.3, `@solana/web3.js` 1.98.4; the pm-AMM burner wallet kit.
- **Tests:** LiteSVM and proptest; Node's test runner. **Hosting:** Vercel; the server routes use a keyed devnet RPC (`RPC_URL`).

## Built during the event
Written from 6 December 2026, during the event. Open-source components: the `pm_amm` crate, the pm-AMM SDK, burner wallet kit and helpers (`web/lib/vendor/pm-amm/`, MIT, license included), and the libraries in `web/package.json` and `Cargo.toml`. Fonts: Archivo, Source Serif 4, IBM Plex Mono (SIL OFL), via Google Fonts. Resolution prices: Coinbase Exchange public candles.

## Prerequisites
Node 22+ and npm. For the program: Rust, Anchor CLI 1.0, Agave 4.x's `cargo-build-sbf`, the Solana CLI; tests pin Rust 1.100.1. Tested on Linux.

## Setup
```bash
cp .env.example .env
cd web && npm ci
```

## Environment variables
`.env.example` lists and explains them. The pages need only the `NEXT_PUBLIC_*` values, filled in for devnet. Opening judge markets also needs three team wallets (`CREATOR_SECRET_KEY`, `MARKET_MAKER_SECRET_KEY`, `FUNDER_SECRET_KEY`; `npm run fund-wallets` funds them) and ideally a keyed `RPC_URL`.

## Run
```bash
cd web && npm run dev     # http://localhost:3000
```

## Tests
```bash
cd web && npm test        # 21 unit tests of the app's logic
./scripts/build-program.sh && ./scripts/fetch-programs.sh
cd tests/litesvm && cargo test   # 24 program tests, one a property test
```
On devnet: `npm run spike` (a full lifecycle), `npm run golden-path` (the judge's path on the live site).

## Demo
**Team commands:** `npm run <name>` in `web/`: those listed at the top of `web/scripts/team.ts`, plus `capacity`, `fund-wallets` and `spike`.

**If something fails:** "Reset wallet" starts over with a new wallet and market; the showcase shows the whole lifecycle, and the [product demo](https://youtu.be/N4ua9yCWVYI) records the judge's path. Pages other than the start page fund a wallet only on "Fund my wallet".

## Known limitations
- Devnet and play money only; traction so far is the team's testing.
- The creator still chooses the outcome: the program checks that a resolution cites an existing clause of the final text and records it, not that the outcome is right. The bond keeps the shares holders exit and returns them to the creator, so the resolver can hold a stake. No resolution deadline: if the creator never resolves, positions can't be claimed.
- The pin averages recorded prices (the opening, trades through the program, `sample_price`), each held until the next record. Nothing samples on a schedule yet: in a quiet market, a price recorded during a brief move and reverted by a direct pool swap weighs on the pin until someone samples again. Judge markets change minutes after opening, so their pin averages that span.
- The bond must cover every pinned share on the larger side, so it caps a market's pinned positions. Shares bought directly on the pool aren't pinned.
- No creator console or markets list yet; the team commands create markets.
- Judge markets end on 15 Dec 2026; the team resolves them from Coinbase candles (`npm run resolve-judge-markets`).
- The program doesn't limit who trades a judge or showcase market; the app does.
- The browser polls the public devnet RPC, which rate-limits bursts; the app retries.
