# Pinned Terms: Bonded Prediction Markets on Solana

A Solana prediction-market venue where, if the creator changes a market's rules after you buy, you can exit at the pre-change price, paid from the creator's bond.

Prediction markets get "clarified" after people have bet, and holders are stuck with the new reading. A Polymarket trader reports losing $500K when a market's rules changed late ([DeFi Rate](https://defirate.com/news/polymarket-trader-loses-500k-loss-after-rules-change-microstrategy-btc-market/)). Kalshi faces a class action over a carve-out ([Decrypt](https://decrypt.co/360293/kalshi-sued-refusing-pay-out-prediction-market-iran-leader-death)). Polymarket's clarifications apply to open positions ([Polymarket](https://help.polymarket.com/en/articles/13364548-how-are-markets-clarified)).

In Pinned Terms the remedy is written in a Solana program before anyone buys. Each position records the rules version it was bought under, and a rule change opens an exit window. During the window, the old version's holders sell to the creator's bond at the pool's average price from before the announcement. It works end to end on devnet, on the pm-AMM.

**Built for** Perps and Prediction Markets (Solana Foundation): main track and the pm-AMM bounty · **Try it:** https://pinned-terms.vercel.app (devnet, play money, no wallet extension) · **Videos:** [product demo](https://youtu.be/N4ua9yCWVYI) · [technical walkthrough](https://youtu.be/2pyr70jtYoQ) · **Run it:** [Setup](#setup)

**Try it in 60 seconds:** open the link and wait for "Ready" → "Open my market" → "Continue to my market" → "Buy YES" → "Play the creator" → "Exit at …" → "See a resolved market".

## What works
All on Solana devnet with play-money mUSDC; the seeded parts are listed under [Demo](#demo).

| Part | Status | Proof |
|---|---|---|
| Bonded markets: each pm-AMM market's authority is the program's PDA, so it resolves only through the program, which holds the bond | Works | `instructions/create.rs`; `f1_1_…`, `f1_2_no_other_key_can_resolve_the_pm_amm_market` |
| Buys: a pm-AMM swap by CPI that stamps the position's rules version; refused if the bond can't cover it | Works | `instructions/trade.rs`; `f2_1_…` to `f2_3_…` |
| The pin: the time-weighted average pool price before the announcement | Works | `state.rs` (`observe`, `pin`); `f3_2_…`, `f3_3_a_late_dump_barely_moves_the_pin` |
| Rule changes: one clause replaced or added, hashed as a new version, with an exit window opened | Works | `instructions/amend.rs`, `rules.rs`; `f4_1_…`, `f4_2_…` |
| Exit at the pin: YES at the pin, NO at one minus it, paid from the bond | Works | `amend.rs` (`exit_handler`); `f5_1_…` to `f5_3_…` (many holders; a property test) |
| Resolution citing a clause of the version in force, with its hash; claims; the bond's return | Works | `instructions/resolve.rs`; `f7_1_…`, `f7_2_…`, `f8_1_…`, `f8_2_…` |
| Sell at market | Works | `trade.rs` (`sell_handler`); `f12_sell_at_market_…` |
| Judge flow: a funded browser wallet, your own market, "Play the creator", the change banner, the exit receipt, the rules history and timeline, each step linked to devnet | Works on the live link | `web/app/api/judge/`, `web/components/` |
| Showcase: one market's full lifecycle | Works | [Showcase market](https://pinned-terms.vercel.app/m/EcvqRPMG5RLQPhxrofNKRYYz9Q16VMK1ahwrzj7cjg4p) |

## Judging criteria
| Criterion | What we built | Where to look |
|---|---|---|
| Could this be a real product that people will actually use? | Holders get a remedy written in code when rules change after they buy; `create_market` takes any creator and bond | The live link; `create.rs` |
| A real user and problem | Traders lose money when markets are clarified after they bet | The sources above |
| A working end-to-end demo; bounty: Product today | The whole lifecycle on devnet, from creation to the bond's return | [docs/devnet-runs.md](docs/devnet-runs.md); `npm run golden-path` |
| A reason it belongs on Solana | A PDA owns each pm-AMM market; one `buy` instruction swaps by CPI, stamps the version, records the price and checks coverage atomically, cheaply enough for every trade | Each market's `authority` on the explorer; `trade.rs` (`buy_handler`) |
| Quality of execution | The money rules are enforced on-chain and tested against the real pm-AMM binary | `tests/litesvm/tests/`, tests named after the rules |
| Bounty: Traction | Devnet only. As of 8 Dec 2026, 18:11 UTC: 21 browser wallets, 21 buys (180.00 mUSDC), 14 exits (138.21 mUSDC paid by bonds), 22 markets. The wallets include the team's own test runs | `npm run stats`; [docs/devnet-runs.md](docs/devnet-runs.md) |
| Bounty: Why the pm-AMM | A pin needs a price at every moment and a market a program can own | [Why the pm-AMM](#why-the-pm-amm) |
| Bounty: Narrative | Late rule changes cost holders money at the largest venues; here they cost the creator who makes them | The cases above |
| Bounty: Depth of integration | The program creates, trades on, resolves and redeems every market through the pm-AMM. The creator fee on routed trades goes to the bond, and prices use the pm-AMM's math | CPI in `create.rs`, `trade.rs`, `resolve.rs`; `price.rs`; [docs/program.md](docs/program.md) |
| Bounty: Standalone potential | A bonded-rules venue any pm-AMM creator could use; no creator console yet | `create.rs`; [Known limitations](#known-limitations) |

## How it works
1. `create_market` creates the pm-AMM market by CPI, with the program's PDA as its authority, and takes the bond. `publish_rules` stores the clauses and their SHA-256 hash as v1.
2. The opening, trades through the program and `sample_price` record the pool price in a ring buffer on the market account.
3. `announce_amendment` replaces or adds a clause as the next version. It stores the pin (the time-weighted average before the announcement) and opens the exit window; resolution waits for the window to close.
4. During the window, `exit` takes any part of an older version's position: YES at the pin, NO at one minus it. The bond pays and keeps the shares.
5. The creator's `resolve` cites an existing clause of the version in force (stored with its hash), resolves the pm-AMM market and redeems the book's winning shares. Holders `claim`; the creator withdraws the rest.

In the showcase, run with team wallets, a holder exited 31.0 YES at a 60.9¢ pin for 18.89 mUSDC after the market fell to 45.3¢.

**Start here:** `programs/pinned_terms/src/lib.rs` → `instructions/trade.rs` → `state.rs` → `instructions/amend.rs` → `instructions/resolve.rs`. For accounts, instructions and enforced rules, see [docs/program.md](docs/program.md).

## Why the pm-AMM
A pin needs a price at every moment and a market a program can own. An order book can be empty, and a parimutuel pot has no price until the end. The pm-AMM always quotes a probability, and its authority model lets the program's PDA be the market's only resolver.

It is also built for outcomes with an end time: liquidity decays toward expiry (L_eff = L0·√(T−t)). The program reads prices with that same math (`price.rs`), and the tests check that its prices equal `pm_math::price_from_reserves` to the millionth. A constant-product pool or an LMSR would also quote a price; the end-time design and the program-ownable authority decided it. Exits are paid from the bond, not traded in the pool.

## Code layout
| Folder | What's in it |
|---|---|
| `programs/pinned_terms/` | The Anchor program |
| `tests/litesvm/` | LiteSVM and proptest program tests against the real pm-AMM binary |
| `web/app/` | Pages and server routes (`api/judge/*`, `api/fund`, `api/history`) |
| `web/components/`, `web/lib/` | Screens; program client, quotes, timeline, templates |
| `web/lib/vendor/pm-amm/` | pm-AMM burner wallet and helpers, unchanged (MIT) |
| `web/scripts/`, `web/tests/` | Team commands; unit tests |

Comments use feature tags: F1 bonded market, F2 buy, F3 pin, F4 amendment, F5 exit, F7 resolution, F8 claims, F9 judge market, F11 timeline, F12 sell, F13 showcase, F15 funding fallback, F19 stats; J1 the judge's path; SC1–SC4 the start, market, receipt and rules screens; SC5 the console (styles only); SC6 team scripts.

## Tech stack
- **Program:** Anchor 1.0.1 (Rust), SBPF v3; the `pm_amm` crate (CPI, git rev d5b407b). Devnet `DEjwdgtfrWfa513Jb7eh3eVEysmTZ5ZgqP5fuudNuSCB`.
- **Market maker:** pm-AMM on devnet (`GV1FMGHRYBjQLaghE5fnGuYCuCcpdt3GD5xEX3TwN16y`), `@pm-amm/sdk` 0.2.0.
- **App:** Next.js 16.5, React 19.3, `@anchor-lang/core` 1.0.3, `@solana/web3.js` 1.98.4; the pm-AMM burner wallet kit.
- **Hosting:** Vercel; the server routes use a keyed devnet RPC (`RPC_URL`) and hold the team wallets' keys.

## Prerequisites
- Node 22.18+ and npm.
- For the program: Rust (the tests pin 1.100.1), Anchor CLI 1.0, Agave 4.x's `cargo-build-sbf` and the Solana CLI.

Tested on Linux.

## Setup
```bash
cp .env.example .env
cd web && npm ci
```

## Environment variables
`.env.example` explains each one.
- **Pages:** need only the `NEXT_PUBLIC_*` values, already filled in for devnet.
- **Opening judge markets:** also needs `CREATOR_SECRET_KEY`, `MARKET_MAKER_SECRET_KEY` and `FUNDER_SECRET_KEY`, and ideally a keyed `RPC_URL`.

## Run
```bash
cd web && npm run dev     # http://localhost:3000
```

## Tests
```bash
cd web && npm test        # 21 unit tests of the app's logic
```
```bash
# from the repository root
./scripts/build-program.sh && ./scripts/fetch-programs.sh
cd tests/litesvm && cargo test   # 24 program tests, one a property test
```
On devnet: `npm run spike` (a full lifecycle), `npm run golden-path` (the judge's path on the live site).

## Demo
**Seeded by the team, and labeled in the app:**
- The creator of judge and showcase markets is a team wallet ("Creator: Pinned Terms team (demo)"). "Play the creator" has it change your clause 1 from "trades above" the threshold to a "daily close" above it.
- The market reaction after a change is a team wallet's trade, scripted to move YES to about 41¢ ("Market reaction (team wallet)").
- The judge market's question is a template ("Demo template"). The landing opening and "How it works" use sample figures ("Demo template · sample").
- Windows are shortened: a 24-hour exit window and a 1-hour pin window on judge markets; 30 and 10 minutes on the showcase.

**Team commands:** `npm run <name>` in `web/`, listed at the top of `web/scripts/team.ts`.

## Credits
- **Open-source components:** the `pm_amm` crate, the pm-AMM SDK, the burner wallet kit and helpers (`web/lib/vendor/pm-amm/`, MIT), and the libraries in `web/package.json` and `Cargo.toml`.
- **Resolution prices:** Coinbase Exchange's public candles.