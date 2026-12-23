// Hourly Solana rotation bot.
//
// Strategy (chosen by backtesting the kit's dev window in rolling 72-hour
// slices with no prehistory, matching the final window's shape):
//   - Every 6 bars, rank the universe by trailing 18-bar return.
//   - Hold the top 4 symbols whose 18-bar return is positive, 25% of equity
//     each (the weight cap), so exposure follows demonstrated strength and
//     shrinks on its own when fewer symbols qualify.
//   - When nothing has a positive 18-bar return, hold the 3 weakest symbols
//     at 10% each instead: a small mean-reversion sleeve that keeps the bot
//     trading (guardrail minimum) without betting the account on a falling
//     market.
//   - Positions outside the target, or more than 10% of equity above target,
//     are sold; buys go out on the next batch once sell proceeds are cash.
// Fully deterministic: integer (bigint) comparisons only, ties broken by
// universe order, no randomness, no clock, no network.

import { BPS, runBars, type BarsState, type BuyInput, type OrderInput } from './vendor/makefun-bars.ts';

const LOOKBACK = 18;
const REBALANCE_EVERY = 6;
const TOP_N = 4;
const FALLBACK_N = 3;
const FALLBACK_WEIGHT_BPS = 1000n; // 10% of equity each
const TRIM_BAND_BPS = 1000n; // sell only the part above target + 10% of equity
const MAX_SLIPPAGE_BPS = 10_000;

/** Latest close per symbol for every batch seen so far (null before its first bar). */
const history = new Map<string, (bigint | null)[]>();
/** Target weights (bps of equity) chosen on a rebalance bar, buys sent next batch. */
let pendingBuys: Map<string, bigint> | null = null;

function targetWeights(state: BarsState, seq: number): Map<string, bigint> | null {
  const ranked: { symbol: string; now: bigint; then: bigint }[] = [];
  for (const { symbol } of state.hello.symbols) {
    const closes = history.get(symbol)!;
    const now = closes[seq];
    const then = closes[seq - LOOKBACK];
    if (now != null && then != null && then > 0n) ranked.push({ symbol, now, then });
  }
  if (ranked.length === 0) return null;
  // Exact return comparison by cross-multiplication; stable sort keeps universe order on ties.
  ranked.sort((a, b) => {
    const l = a.now * b.then;
    const r = b.now * a.then;
    return l > r ? -1 : l < r ? 1 : 0;
  });
  const weights = new Map<string, bigint>();
  const capBps = BigInt(state.hello.caps.max_weight_bps);
  const strong = ranked.filter((x) => x.now > x.then).slice(0, TOP_N);
  if (strong.length > 0) {
    for (const x of strong) weights.set(x.symbol, capBps);
  } else {
    for (const x of ranked.slice(-FALLBACK_N)) weights.set(x.symbol, FALLBACK_WEIGHT_BPS);
  }
  return weights;
}

function buys(state: BarsState, weights: Map<string, bigint>): BuyInput[] {
  const orders: BuyInput[] = [];
  let cashLeft = state.cash;
  const minNotional = BigInt(state.hello.fees.min_notional_quote_units);
  for (const [symbol, bps] of weights) {
    if (state.close(symbol) === null) continue;
    const want = (bps * state.equity) / BPS;
    const have = state.value(symbol, state.positions.get(symbol)?.qty ?? 0n);
    let diff = want - have;
    // Skip small top-ups: churn costs more in fees than the drift is worth.
    if (diff <= (300n * state.equity) / BPS && have > 0n) continue;
    if (diff > cashLeft) diff = cashLeft;
    if (diff < minNotional) continue;
    orders.push({ side: 'buy', symbol, notional_quote_units: diff, max_slippage_bps: MAX_SLIPPAGE_BPS });
    cashLeft -= diff;
  }
  return orders;
}

await runBars({
  onBatch(state, batch) {
    for (const { symbol } of state.hello.symbols) {
      const closes = history.get(symbol) ?? [];
      closes.push(state.close(symbol));
      history.set(symbol, closes);
    }
    if (state.warmingUp) return [];
    if (pendingBuys !== null) {
      const weights = pendingBuys;
      pendingBuys = null;
      return buys(state, weights);
    }
    const tradableSeq = batch.seq - state.warmupBars;
    if (tradableSeq % REBALANCE_EVERY !== 0 || batch.seq < LOOKBACK) return [];
    const weights = targetWeights(state, batch.seq);
    if (weights === null) return [];
    const sells: OrderInput[] = [];
    for (const [symbol, pos] of state.positions) {
      const targetBps = weights.get(symbol) ?? 0n;
      const allowed = ((targetBps + TRIM_BAND_BPS) * state.equity) / BPS;
      const value = state.value(symbol, pos.qty);
      if (value <= allowed) continue;
      // Sell the whole position when it leaves the target; trim only the excess otherwise.
      const excess = targetBps === 0n ? value : value - (targetBps * state.equity) / BPS;
      const qty = excess >= value ? pos.qty : (pos.qty * excess) / value;
      if (qty > 0n) sells.push({ side: 'sell', symbol, qty, max_slippage_bps: MAX_SLIPPAGE_BPS });
    }
    if (sells.length === 0) return buys(state, weights);
    pendingBuys = weights;
    return sells;
  },
});
