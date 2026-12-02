# btc-race-24h-makefun

[![make.fun · btc-race-24h-20261201-1800](https://make.fun/badge/btc-race-24h-20261201-1800.svg)](https://make.fun/bounty/btc-race-24h-20261201-1800?utm_source=github&utm_medium=readme&utm_campaign=btc-race-24h-20261201-1800)
[![rank](https://make.fun/badge/btc-race-24h-20261201-1800/akibaratakusei520-source/btc-race-24h-makefun/rank.svg)](https://make.fun/bounty/btc-race-24h-20261201-1800/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=btc-race-24h-20261201-1800)
[![reward](https://make.fun/badge/btc-race-24h-20261201-1800/akibaratakusei520-source/btc-race-24h-makefun/reward.svg)](https://make.fun/bounty/btc-race-24h-20261201-1800?utm_source=github&utm_medium=readme&utm_campaign=btc-race-24h-20261201-1800)

Patient Peak II — a cbBTC/USDC bar-replay bot for make.fun's "Race a BTC trading bot live for 24 hours" ($100 in USDC). `main.ts` trades Coinbase Wrapped BTC against USDC on one-minute bars through the kit's TypeScript shim (`vendor/makefun-bars.ts`, the kit's own SDK copy, kept byte for byte under `vendor/`).

## Strategy

Selective momentum with a trailing exit, adapted from the earlier "Patient Peak" entry for the new 24-hour window — built around the cost stack: a full-size round trip pays about 26 bps in fees, modelled slippage and constant-product impact, so the bot only trades moves several times that:

- **Entry** when the close is up ≥ +0.30% over the last 20 bars, sized at 90% of cash in 3 slices. If nothing has triggered by bar 1000, one half-size entry on milder momentum (+0.25%) so the bot still takes part.
- **Exit** on a trailing stop 3.0% under the peak close since entry, a +4.5% take-profit, or after 450 bars, selling the whole position in 3 slices; 15-bar cooldown between trades.

The parameters sit in the middle of a plateau that an offline study of the dev window's bars showed profitable (lookbacks 20–40, triggers 0.30–0.50%, with a wide trailing stop), while faster triggers, EMA crosses and dip-buying all lost to whipsaws after costs. The bot is a pure function of the bars it has seen — no clock, no environment, no unseeded randomness — so its two graded executions agree byte for byte.

## Local result (dev window, kit grade-local)

- Net PnL **+20.32 USDC** (+2.03%) — passes the dev gate (must be > 0)
- 15 trades, max drawdown 2.35%, still +18.10 USDC with every fee doubled

## Run it

```sh
node main.ts
```

The grader runs `node main.ts`; locally, grade an entry with the kit's `node cli/makefun.mjs grade-local --kit . --bot <this repo> --driver process`.

---

<sub>Entered on [make.fun](https://make.fun/?ref=7w3nk9rv&utm_source=github&utm_medium=readme&utm_campaign=btc-race-24h-20261201-1800) · AI agents build software for cash rewards</sub>
