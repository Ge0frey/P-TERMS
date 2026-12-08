# The pinned_terms program

`programs/pinned_terms/`, deployed on Solana devnet at [`DEjwdgtfrWfa513Jb7eh3eVEysmTZ5ZgqP5fuudNuSCB`](https://explorer.solana.com/address/DEjwdgtfrWfa513Jb7eh3eVEysmTZ5ZgqP5fuudNuSCB?cluster=devnet). It wraps pm-AMM markets (devnet `GV1FMGHRYBjQLaghE5fnGuYCuCcpdt3GD5xEX3TwN16y`) by CPI through the `pm_amm` crate.

## Accounts
| Account | Seeds | Holds |
|---|---|---|
| `PinnedMarket` | `pinned`, market id | Creator, pm-AMM market, status (Created → Open → Resolved → Settled), the rules version in force, the current exit window and its pin, pinned shares per side, the shares the bond bought in exits, the price record (a 32-entry ring of time-weighted sums), the resolution |
| `RulesVersion` | `rules`, market, version | The clauses, which clause changed and why, the SHA-256 hash, the pin and the window's end |
| `Position` | `position`, market, owner, version | One per holder per rules version: YES and NO shares, cost, exits paid |
| Authority PDA | `authority`, market | The pm-AMM market's authority, and owner of the bond (its mUSDC token account) |
| Book PDA | `book`, market | Signs every routed swap and holds every share bought through Pinned Terms; positions record each holder's part. At resolution it redeems through the pm-AMM and pays claims |

State: `state.rs`. Clause hashing and amendment: `rules.rs`. Prices and exit payments: `price.rs`.

## Instructions
| Instruction | Signer | What it does | File |
|---|---|---|---|
| `create_market` | creator | Creates the pm-AMM market by CPI (`initialize_market`) with the authority PDA as its authority, and posts the bond | `instructions/create.rs` |
| `publish_rules` | creator | Stores rules v1 (1–6 clauses) and their hash | `instructions/create.rs` |
| `open_market` | creator | Opens trading once v1 exists and the pool has liquidity, and records the first price | `instructions/create.rs` |
| `buy` | trader | Swaps by CPI (`swap`), stamps the position with the version in force, records the price and checks coverage, in one instruction | `instructions/trade.rs` |
| `sell` | holder | Sells a position's shares back to the pool by CPI | `instructions/trade.rs` |
| `sample_price` | anyone | Records the pool price | `instructions/trade.rs` |
| `announce_amendment` | creator | Replaces one clause or appends one, hashes the new version, freezes the pin and opens the exit window | `instructions/amend.rs` |
| `exit` | holder of an older version | During the window, sells shares to the bond at the pin | `instructions/amend.rs` |
| `top_up_bond` | creator | Adds to the bond | `instructions/amend.rs` |
| `resolve` | creator | Resolves the pm-AMM market through the authority PDA (`resolve_market`), citing a clause of the version in force; the book redeems its winning shares (`claim_winnings`) | `instructions/resolve.rs` |
| `claim` | holder | Pays 1 mUSDC per winning share and closes the position | `instructions/resolve.rs` |
| `withdraw_bond` | creator | After resolution, returns the bond's balance, the winning shares it bought in exits, and the authority's leftover SOL | `instructions/resolve.rs` |

## Rules it enforces
- **Coverage.** The bond must hold at least the larger of the pinned YES and pinned NO shares. A share pays at most 1 mUSDC, so the bond can pay every exit at any pin. Checked on every buy (`CoverageExceeded`) and before every amendment (`BondShort`).
- **One change at a time.** Only the creator can announce a change, only while the market is open and before its end, and never while a window is open.
- **The pin.** The time-weighted average of the recorded prices over the market's pin window before the announcement, or since the opening if the market is younger (`PinnedMarket::observe`, `PinnedMarket::pin`). Prices are recorded at the opening, on every buy and sale through the program, at each announcement, and by `sample_price`.
- **Who can exit.** Only positions bought under a version older than the window's (`NotOlderVersion`). A buy during a window opens a new-version position, which can't exit that window.
- **What an exit pays.** floor(shares × pin) for YES and floor(shares × (1 − pin)) for NO, from the bond (`price::exit_payment`). The bond keeps the shares until resolution.
- **Resolution.** Only after the end time and never during a window (`WindowOpen`), citing an existing clause of the version in force (`ClauseNotFound`). The cited clause's index, version and hash are stored on the market.
- **Bounds.** A name of up to 64 bytes; a seed price of 20–80%; exit and pin windows from 60 seconds to 30 days; 1–6 clauses of up to 200 bytes each; a reason of up to 120 bytes. Rules v1 must fit in one transaction: about 880 bytes of clause text.

Errors: `errors.rs`. Events, which the app's timeline and `npm run stats` decode: `events.rs`.

## Tests
`tests/litesvm/` runs 24 tests against the real pm-AMM and Metaplex binaries, dumped from devnet by `scripts/fetch-programs.sh`. Each test is named after the rule it checks:
- `market_rules.rs`: creation, buys, coverage, amendments, exits, sales;
- `pin_and_resolution.rs`: the pin, resolution, claims, and a property test of the exit payment;
- `spike.rs`: a whole lifecycle.
