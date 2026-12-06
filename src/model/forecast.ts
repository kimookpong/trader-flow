import type { Candle, MarketData } from '../data/types';
import type { Level } from './flow';

/**
 * A forecast of how far a name is likely to travel, not which way.
 *
 * It measures the recent volatility of 5-minute bars and scales it to a
 * horizon: the rest of today's session (stocks, while open), the next full
 * session (stocks, while closed), or the next 4 hours (crypto). Then:
 *
 *  - the price range that holds about 68% and 95% of outcomes (±1σ, ±2σ),
 *  - the odds that price touches the board's support and resistance before
 *    the horizon ends (a driftless random walk: P = 2·(1 − Φ(distance / σ))).
 *
 * Volatility is measured on overlapping 30-minute returns (6 bars), not on
 * single bars: 5-minute closes bounce between bid and ask (on the SET, most
 * names move a tick at a time and over half of the bars don't move at all),
 * and that noise cancels out over 30 minutes but inflates the 5-minute
 * figure, about threefold on the SET and by a fifth in the US.
 *
 * No direction is predicted: the model has no drift. Stocks: overnight gaps
 * are left out of both the volatility and the range (a session forecast is
 * for the hours the market trades), and so is the SET's midday break.
 */
export interface Forecast {
  horizon: 'close' | 'session' | '4h';
  /** "ถึงปิดตลาดวันนี้", "ทั้งรอบถัดไป", "4 ชั่วโมงข้างหน้า" */
  label: string;
  /** When the horizon ends (epoch ms); for the next session, its close. */
  until: number | null;
  /** 5-minute bars in the horizon. */
  bars: number;
  /** One standard deviation over the horizon, % of price. */
  movePct: number;
  /** About 68% of outcomes. */
  low: number;
  high: number;
  /** About 95% of outcomes. */
  low95: number;
  high95: number;
  /** Chance of touching the support / resistance level before the horizon ends, 0–1. */
  touchSupport: number | null;
  touchResistance: number | null;
  /** Returns the volatility was measured from. */
  sample: number;
}

const BAR = 5 * 60_000;
const SPAN = 6; // bars per return: 30 minutes
const BREAK = 2 * 3_600_000; // a longer gap between bars ends a session
const MIN_SAMPLE = 24;
const MAX_SAMPLE = 288; // a day of crypto, about two US sessions
const CRYPTO_BARS = 48; // 4 hours
/** The SET's midday break, from the session open: no trading between the 12:30 and 13:55 bars. */
const TH_BREAK = { from: 155 * 60_000, to: 235 * 60_000 };

/**
 * Volatility per 5-minute bar, from overlapping 30-minute log returns inside a
 * session (none across closes): RMS of the returns over √6.
 */
export function barVolatility(candles: Candle[]): { sigma: number; sample: number } | null {
  // Where each bar's session starts.
  const start: number[] = [];
  for (let i = 0; i < candles.length; i++) start.push(i && candles[i].t - candles[i - 1].t <= BREAK ? start[i - 1] : i);
  const returns: number[] = [];
  for (let i = candles.length - 1; i >= SPAN && returns.length < MAX_SAMPLE; i--) {
    const a = candles[i - SPAN];
    const b = candles[i];
    if (i - SPAN < start[i] || !(a.c > 0) || !(b.c > 0)) continue;
    returns.push(Math.log(b.c / a.c));
  }
  if (returns.length < MIN_SAMPLE) return null;
  // Root mean square around zero: no drift, and robust to the short samples here.
  const sigma = Math.sqrt(returns.reduce((s, r) => s + r * r, 0) / returns.length / SPAN);
  return sigma > 0 ? { sigma, sample: returns.length } : null;
}

/** 5-minute bars of trading between `from` and the close (the SET's midday break left out). */
function tradingBars(market: MarketData['market'], s: { open: number; close: number }, from: number): number {
  let ms = s.close - from;
  if (market === 'th') ms -= Math.max(0, Math.min(s.close, s.open + TH_BREAK.to) - Math.max(from, s.open + TH_BREAK.from));
  return Math.max(1, Math.round(ms / BAR));
}

/** The horizon for a market file at its asOf time. */
export function horizonOf(data: Pick<MarketData, 'market' | 'asOf' | 'session' | 'marketOpen'>): Pick<Forecast, 'horizon' | 'label' | 'until' | 'bars'> | null {
  if (data.market === 'crypto') return { horizon: '4h', label: '4 ชั่วโมงข้างหน้า', until: data.asOf + CRYPTO_BARS * BAR, bars: CRYPTO_BARS };
  const s = data.session;
  if (!s || !(s.close > s.open)) return null;
  if (data.marketOpen && data.asOf < s.close) {
    return { horizon: 'close', label: 'ถึงปิดตลาดวันนี้', until: s.close, bars: tradingBars(data.market, s, Math.max(data.asOf, s.open)) };
  }
  return { horizon: 'session', label: 'ทั้งรอบซื้อขายถัดไป', until: null, bars: tradingBars(data.market, s, s.open) };
}

/** Standard normal CDF (Abramowitz–Stegun 7.1.26, error < 1.5e-7). */
export function normCdf(x: number): number {
  const t = 1 / (1 + 0.3275911 * Math.abs(x) / Math.SQRT2);
  const y = 1 - (((((1.061405429 * t - 1.453152027) * t) + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-(x * x) / 2);
  return x >= 0 ? (1 + y) / 2 : (1 - y) / 2;
}

/** Chance a driftless walk with horizon volatility `sigmaH` (log terms) touches `level` from `spot`. */
export function touchProbability(spot: number, level: number, sigmaH: number): number {
  if (!(spot > 0) || !(level > 0) || !(sigmaH > 0)) return 0;
  const d = Math.abs(Math.log(level / spot));
  return Math.min(1, 2 * (1 - normCdf(d / sigmaH)));
}

export function forecastOf(
  candles: Candle[],
  spot: number,
  data: Pick<MarketData, 'market' | 'asOf' | 'session' | 'marketOpen'>,
  levels: { support: Level | null; resistance: Level | null },
): Forecast | null {
  const vol = barVolatility(candles);
  const h = horizonOf(data);
  if (!vol || !h || !(spot > 0)) return null;
  const sigmaH = vol.sigma * Math.sqrt(h.bars);
  const at = (z: number) => +(spot * Math.exp(z * sigmaH)).toPrecision(6);
  const odds = (l: Level | null) => (l ? Math.round(touchProbability(spot, l.price, sigmaH) * 100) / 100 : null);
  return {
    ...h,
    movePct: Math.round((Math.exp(sigmaH) - 1) * 10_000) / 100,
    low: at(-1),
    high: at(1),
    low95: at(-2),
    high95: at(2),
    touchSupport: odds(levels.support),
    touchResistance: odds(levels.resistance),
    sample: vol.sample,
  };
}
