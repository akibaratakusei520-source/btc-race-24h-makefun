// Patient Peak II — cbBTC/USDC bar-replay bot for the 24-hour race.
//
// A selective-momentum trend follower, adapted from the earlier
// "Patient Peak" entry for the new 24-hour window. A full-size round trip
// costs about 26 bps in fees, modelled slippage and constant-product
// impact, so it trades rarely and only when the tape has already proven
// it can move:
//
// - Entry: the close is up at least +0.30% over the last 20 bars — real
//   momentum, several times the cost of the round trip. It buys with 90%
//   of cash, in 3 slices. (An offline study of this dev window's bars
//   showed this neighbourhood — lookbacks 20-40, triggers 0.30-0.50%,
//   with a wide trailing stop — profitable on both this window and the
//   neighbouring 4-hour race's window, while faster triggers and
//   dip-buying all paid the toll to whipsaws.)
// - Exit: a trailing stop 3.0% under the highest close since entry, a
//   +4.5% take-profit, or after 450 bars; the wide trail lets the bot
//   ride the trend instead of being shaken out by 1-minute noise. One
//   position at a time, a 15-bar cooldown after each exit, and the whole
//   position leaves in 3 slices.
// - Fallback: if nothing has triggered by bar 1000, one half-size entry
//   on milder momentum (+0.25%) so the bot still takes part; same exits.
//
// Everything is a pure function of the bars seen — no clock, no
// environment, no unseeded randomness — so the two graded executions
// agree byte for byte.

import { runBars, type BarsState, type OrderInput } from './vendor/makefun-bars.ts';

const SYM = 'CBBTC';
const MIN_NOTIONAL = 100_000_000n; // 100 USDC, in micro-USDC
const SLICE_FLOOR = 110_000_000n; // slices are sized at least this much
const SLIP_BPS = 150;

const MOM_LB = 20;
const MOM_MIN = 0.003;
const TRAIL = 0.03;
const TAKE_PROFIT = 0.045;
const MAX_HOLD = 450;
const COOLDOWN = 15;
const LATE_BAR = 1000;
const LATE_MOM = 0.0025;
const LATE_SHARE = 50n; // percent of cash
const SPEND_SHARE = 90n; // percent of cash
const SLICES = 3;

const closes: number[] = []; // latest close per batch, indexed by seq
let entry: number | null = null;
let peak = 0;
let heldBars = 0;
let cool = 0;
let trades = 0;

function positionQty(state: BarsState): bigint {
  return state.positions.get(SYM)?.qty ?? 0n;
}

/** Split a buy of `spend` into slices of at least SLICE_FLOOR, at most n. */
function buySlices(state: BarsState, spend: bigint, n: number, tag: string): OrderInput[] {
  const room = state.weightRoom(SYM);
  if (room < spend) spend = room;
  if (spend < MIN_NOTIONAL) return [];
  let count = Math.min(n, Number(spend / SLICE_FLOOR));
  if (count < 1) count = 1;
  const each = spend / BigInt(count);
  if (each < MIN_NOTIONAL) return [];
  const orders: OrderInput[] = [];
  for (let k = 0; k < count; k++) {
    orders.push({ side: 'buy', symbol: SYM, notional_quote_units: each, max_slippage_bps: SLIP_BPS, client_id: `${tag}-${state.seq}-${k}` });
  }
  return orders;
}

/** Split a sell of the whole position into slices of at least SLICE_FLOOR of value. */
function sellAllSlices(state: BarsState, price: bigint, n: number): OrderInput[] {
  const qty = positionQty(state);
  if (qty <= 0n) return [];
  const value = state.value(SYM, qty, price);
  let count = Math.min(n, Number(value / SLICE_FLOOR));
  if (count < 1) count = 1;
  if (count === 1) return [{ side: 'sell', symbol: SYM, qty, max_slippage_bps: SLIP_BPS, client_id: `sellall-${state.seq}` }];
  const each = qty / BigInt(count);
  const orders: OrderInput[] = [];
  let sent = 0n;
  for (let k = 0; k < count; k++) {
    const q = k === count - 1 ? qty - sent : each;
    if (q <= 0n) continue;
    sent += q;
    orders.push({ side: 'sell', symbol: SYM, qty: q, max_slippage_bps: SLIP_BPS, client_id: `sellall-${state.seq}-${k}` });
  }
  return orders;
}

await runBars({
  onBatch(state, batch) {
    // A filled buy opens the position at the fill price.
    for (const fill of batch.fills) {
      if (fill.status !== 'filled' || fill.symbol !== SYM || fill.side !== 'buy') continue;
      if (fill.client_id.startsWith('core-') && entry === null) {
        entry = Number(fill.price);
        peak = entry;
        heldBars = 0;
      }
    }

    const price = state.close(SYM);
    if (price === null) return [];
    // A minute the recorder missed has no CBBTC bar: do not record the
    // stale close as if it were this bar's, and do not trade on it.
    if (!batch.bars.some((b) => b.symbol === SYM)) return [];
    closes[state.seq] = Number(price);
    if (state.warmingUp) return [];

    const heldQty = positionQty(state);
    const holding = heldQty > 0n;
    if (!holding) {
      entry = null;
      peak = 0;
      heldBars = 0;
    }
    if (cool > 0) cool -= 1;

    if (holding) {
      if (entry === null) {
        entry = Number(price);
        peak = entry;
        heldBars = 0;
      }
      peak = Math.max(peak, Number(price));
      heldBars += 1;
      if (
        Number(price) / peak - 1 <= -TRAIL ||
        Number(price) / entry - 1 >= TAKE_PROFIT ||
        heldBars >= MAX_HOLD
      ) {
        entry = null;
        peak = 0;
        heldBars = 0;
        cool = COOLDOWN;
        trades += 1;
        return sellAllSlices(state, price, SLICES);
      }
      return [];
    }

    if (cool > 0 || closes.length <= MOM_LB || closes[state.seq - MOM_LB] === undefined) return [];
    const now = closes[state.seq]!;
    const then = closes[state.seq - MOM_LB]!;
    const momentum = now / then - 1;
    if (momentum >= MOM_MIN) {
      const spend = (state.cash * SPEND_SHARE) / 100n;
      return buySlices(state, spend, SLICES, 'core');
    }
    if (trades === 0 && state.seq >= LATE_BAR && momentum >= LATE_MOM) {
      const spend = (state.cash * LATE_SHARE) / 100n;
      return buySlices(state, spend, SLICES, 'core');
    }
    return [];
  },
});
