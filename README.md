# Hourly Solana Rotation

[![make.fun](https://make.fun/badge/u-anhtan7d123-hourly-solana-trading-3554cf3e.svg)](https://make.fun/c/u-anhtan7d123-hourly-solana-trading-3554cf3e)
[![rank](https://make.fun/badge/u-anhtan7d123-hourly-solana-trading-3554cf3e/Var266/makefun-solana-rotation/rank.svg)](https://make.fun/c/u-anhtan7d123-hourly-solana-trading-3554cf3e)
[![reward](https://make.fun/badge/u-anhtan7d123-hourly-solana-trading-3554cf3e/Var266/makefun-solana-rotation/reward.svg)](https://make.fun/c/u-anhtan7d123-hourly-solana-trading-3554cf3e)

Deterministic TypeScript bot for the [Hourly Solana Trading Bot Challenge](https://make.fun/c/u-anhtan7d123-hourly-solana-trading-3554cf3e) on make.fun.

Every 6 hourly bars it ranks the universe by trailing 18-bar return, holds the
top 4 symbols with a positive return at 25% of equity each, and falls back to a
small mean-reversion sleeve (3 weakest symbols at 10% each) when nothing is
trending up. Integer arithmetic only; two runs produce identical action logs.

Entry point: `main.ts` (Node 22+, no dependencies; `vendor/makefun-bars.ts` is
the kit SDK).
