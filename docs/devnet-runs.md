# Devnet runs

Every link below opens a landed transaction on Solana devnet. Program: [`DEjwdgtfrWfa513Jb7eh3eVEysmTZ5ZgqP5fuudNuSCB`](https://explorer.solana.com/address/DEjwdgtfrWfa513Jb7eh3eVEysmTZ5ZgqP5fuudNuSCB?cluster=devnet). The creator, market maker and funder are the team's wallets.

## Showcase market: a full lifecycle
[Open it in the app](https://pinned-terms.vercel.app/m/EcvqRPMG5RLQPhxrofNKRYYz9Q16VMK1ahwrzj7cjg4p) · Market account [`EcvqRPMG…jg4p`](https://explorer.solana.com/address/EcvqRPMG5RLQPhxrofNKRYYz9Q16VMK1ahwrzj7cjg4p?cluster=devnet) · pm-AMM market [`DFp3pfo7…LYTu`](https://explorer.solana.com/address/DFp3pfo7jNFU9WAoPoLPwP9df5BKjcMiykDiBdwaLYTu?cluster=devnet), whose authority is the program's PDA.

"Will SOL trade above $62 on Coinbase before 20:12 UTC, 6 Dec?" Bond 100 mUSDC, 30-minute exit window (shortened for the demo).

| Time (UTC, 6 Dec 2026) | Step | Wallet | Transaction |
|---|---|---|---|
| 19:32:31 | Market created by CPI to the pm-AMM; bond posted | creator | [2Hi4jaKg…](https://explorer.solana.com/tx/2Hi4jaKgdK7m5ZFvEPfkq1N998BeVfoiU9QBrf9PQQyEHYWtG2rDhhXEBhU5BDq6rLypxEtp6Byze2np4k8Lcej4?cluster=devnet) |
| 19:32:35 | Rules v1 published (three clauses, SHA-256 stored) | creator | [522oUuaH…](https://explorer.solana.com/tx/522oUuaHPhqWaQw8ujpis4CqEwqNtugcHvQ6cyddxzw8BNiDx5pr2i5wiaEnY7o1NXDZpTjm7LbZADuJZcn2nLE?cluster=devnet) |
| 19:32:36 | Liquidity seeded, market open at 60.0¢ | creator | [4XpFf6wx…](https://explorer.solana.com/tx/4XpFf6wx1rVt5pyND2vUsDYi2TzU6EfxTzriuZso2LCYiSwZGw8Mbyo9uAv2dDW7iT7VjEkCi1P4kNt52FHBVAWw?cluster=devnet) |
| 19:32:49 | Bought 31.0 YES under v1 for 20.00 mUSDC | funder | [26LYxh5f…](https://explorer.solana.com/tx/26LYxh5fBQ8xbPBk5awb9qSZkRs5ho4dQZzC9cEs73dYkAP65Gah9Cq9bZZH99vLEJpnEMZ9YxBRyuSMRB7DQcoH?cluster=devnet) |
| 19:32:58 | Bought 26.9 NO under v1 for 10.00 mUSDC | market maker | [VhTEzzqE…](https://explorer.solana.com/tx/VhTEzzqEdPXxk8NoxAkWo8PPnCQZxhCeZFCFiJc6ijDS48TsvBTKM4mnDA5WAEqdramUrJEWLMsC6x1HafCHLPj?cluster=devnet) |
| 19:42:45 | Rules changed: clause 1 replaced (v2); pin frozen at 60.9¢; exit window opens | creator | [2nzk3xRA…](https://explorer.solana.com/tx/2nzk3xRAi7jpvS64siAp1CP9dVgEMgWbXxLHZZYt4kqwRuixT7yuqaVu9xrRkBqFGuRpr7cZm4ACeQvagaKdJPTa?cluster=devnet) |
| 19:43:12 | Market reaction: a direct pm-AMM swap buys NO; YES falls to 45.3¢ | market maker | [4SYoLyWh…](https://explorer.solana.com/tx/4SYoLyWhyTb7Ja1XxQ1diANogXaVAKcXVZoUxCqsqAft6VSFRajzDW5x3bGzvPHss8WV4rLUb1P3d9oyCmADhMEi?cluster=devnet) |
| 19:43:51 | Exit: 31.0 v1 YES at the 60.9¢ pin, 18.89 mUSDC from the bond | funder | [3darQPjX…](https://explorer.solana.com/tx/3darQPjXhei7t9mRZ4SWGkmuYHnmZbpkB8AYRkw6tqCfq1JBEf851emy9UzJVtM7C1nmTzy2W6oLR7WqRP5HSZxd?cluster=devnet) |
| 19:44:17 | Bought 10.5 YES under v2 for 5.00 mUSDC | market maker | [4jruFMQd…](https://explorer.solana.com/tx/4jruFMQd1E1SwZh6QwQ876P9zJeA6AnGSxkMUj8XtSGv2qYq6PbirYfgxtQUPE3XbB5n7Vh7P48B2DBKQo7DPtT5?cluster=devnet) |
| 20:13:27 | Resolved YES citing clause 1 of v2 (a one-minute close of $62.13 at 20:09, Coinbase SOL-USD); the book's winning shares redeemed | creator | [mywHS26e…](https://explorer.solana.com/tx/mywHS26eyHUfgUPvR46n6Np8RRMneXbTjg5xwSzkzB9tkdDnEQHJM3Q1AKfDfu9GVb5hKgfB46NnaCDSTe27CZa?cluster=devnet) |
| 20:13:34 | Claimed 10.51 mUSDC (v2 YES); v1 NO closed with nothing | market maker | [3MM3YGNy…](https://explorer.solana.com/tx/3MM3YGNyx2wRYsu68CZCwYATe93fRgwnQtn5sWJcjGG2wptN2XUpDbu514tPTTuRPo8T7XCgdwM7sr3bdSKUifAM?cluster=devnet) |
| 20:13:41 | Closed the exited v1 position (0.00 mUSDC) | funder | [fTDwL3MZ…](https://explorer.solana.com/tx/fTDwL3MZvzWFz6MKohpCWTCThoivEChboq1wWsgV3ztJfJxcoUsXpVnFW2j3iS3GSPdKTcpoJnyT68LVWo3yNYg?cluster=devnet) |
| 20:13:48 | Bond withdrawn: 112.78 mUSDC to the creator (with the winning shares it bought in exits); 0.00 left in the book | creator | [58VJBPTR…](https://explorer.solana.com/tx/58VJBPTR26BTgep7hUgd3ZrDKPJkXfEUHquKzrnCQFL7n4R6Qdpir2i4LRp11RsAoot78FsWWHBffVf5W1tM2F6c?cluster=devnet) |

## The judge's path, run against the live site
`npm run golden-path` on 6 Dec 2026 at 19:5x UTC: a new browser wallet (`5cLhXiUt…cR3E`) through the same routes the app calls. [Market `6ZZmwisp…8cZx`](https://pinned-terms.vercel.app/m/6ZZmwispD3d8erfAcrLXJGVsxDb33qTvx3FAFrGa8cZx), open 4.2 s after the request; 15.8 YES bought under v1; pin 61.1¢, market 41.0¢ after the reaction; exit paid 9.71 mUSDC, equal to floor(shares × pin). [Its receipt](https://pinned-terms.vercel.app/m/6ZZmwispD3d8erfAcrLXJGVsxDb33qTvx3FAFrGa8cZx/receipt?sig=2WLPRkZs275YSpjwFTjGyUQZToqrJuyWifRdtGfUKZ621KBEtk4ZaXR3MYJk33BseBYriF5fqoDnKEEveGp1s5cN).

| Step | Transaction |
|---|---|
| Faucet: 1,000 mUSDC from the pm-AMM faucet | [4WRdZKtF…](https://explorer.solana.com/tx/4WRdZKtFiY9nSZfG4vQoxGWTcxWvcfCtx8fUUiGfJaCE884VVhfSE6jJyaguP31QGpkKv9ZSRxDqq3Hjba6euNFT?cluster=devnet) |
| SOL for fees from the team's funder | [5N9Nyosr…](https://explorer.solana.com/tx/5N9NyosrVpmStoeqpiz33nabqA9n1TYtC1EXqQAgz8DdosGZfbwxQAigpy1csSxUxnSp6NnzBoLzrkYGos4tJygW?cluster=devnet) |
| Market created, bond posted | [5wkWpok5…](https://explorer.solana.com/tx/5wkWpok5a6gy955VENSffN5ujdghhCUuuHF7CFQi1dfSXKiFewjRy8EGoPS3ALynYyM75JLw1iSF8pvo3gmgDvgq?cluster=devnet) |
| Rules v1 published | [36CNDj9b…](https://explorer.solana.com/tx/36CNDj9bwJ5EQFHcai75A75RrkKYFcpqvZWcigCz72h1RkX1SxqkTtZBy6xUxRgu5tnphyBKtLUFRbnrJDrisDDe?cluster=devnet) |
| Liquidity seeded, market open | [3BHqQ94z…](https://explorer.solana.com/tx/3BHqQ94zjaAmY8VdBKWScJDGLnihTrHnUhGF14VJCNKbQ6h2zyNidgX9SG6D7vnSDyG5XGgzu8zdkHgwQsoMPMfs?cluster=devnet) |
| Buy YES under v1 | [453SQCBz…](https://explorer.solana.com/tx/453SQCBzJzVdjQsrv7Dx9rBEVY97JC5UNAmRhp1h32wv9mgiyU1KXB6SiAr85w6Xe2g9AYcvT2NgzVpVLk7JK67R?cluster=devnet) |
| "Play the creator": clause 1 changed | [4Lwz3fH5…](https://explorer.solana.com/tx/4Lwz3fH5mhMw2pdJLTXdXDqaFtNVxXZuv1vKbpXcx61xsohgWG3VtcTHkN3vwpnyhshBD8oy8MKDDttiFEPZZeSb?cluster=devnet) |
| Market reaction (team wallet) | [3qaE23Fg…](https://explorer.solana.com/tx/3qaE23FgLCi4P4cVy5U6rsDY7bgcgzF5kHqGYLghLrrcy9WiB9rBfW5T9gGtGueqi5BqwAmLpqauxJ4xi1BPg9Cu?cluster=devnet) |
| Exit at the pin, paid from the bond | [2WLPRkZs…](https://explorer.solana.com/tx/2WLPRkZs275YSpjwFTjGyUQZToqrJuyWifRdtGfUKZ621KBEtk4ZaXR3MYJk33BseBYriF5fqoDnKEEveGp1s5cN?cluster=devnet) |

## Activity so far
From `npm run stats`, 8 Dec 2026 18:11 UTC, 161 landed transactions. "Team wallets" are the creator, market maker and funder. "Other wallets" are browser wallets: judges, testers and the team's own test runs, each of which uses a new wallet, in a browser or with `golden-path`.

| Activity | Other wallets | Team wallets |
|---|---|---|
| Markets created | | 22 (judge 16, showcase 2, other 4) |
| Buys | 21 (180.00 mUSDC in) | 4 (40.00 mUSDC in) |
| Sales at market | 2 (9.60 mUSDC out) | 0 |
| Exits at the pin | 14 (138.21 mUSDC paid by bonds) | 1 (18.89 mUSDC paid by bonds) |
| Claims | 1 (7.66 mUSDC paid) | 4 (18.18 mUSDC paid) |
| Rule changes | | 20 |
| Resolutions | | 5 |
| Distinct wallets that traded, exited or claimed | 21 | |
