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
 * No direction is predicted: the model has no drift. Stocks: overnight gaps
 * are left out of both the volatility and the range (a session forecast is
 * for the hours the market trades).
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
const MIN_SAMPLE = 24; // two hours of bars
const MAX_SAMPLE = 288; // a day of crypto, about four US sessions
const CRYPTO_BARS = 48; // 4 hours

/** Standard deviation of 5-minute log returns, from consecutive bars only (no gaps across closes). */
export function barVolatility(candles: Candle[]): { sigma: number; sample: number } | null {
  const returns: number[] = [];
  for (let i = candles.length - 1; i > 0 && returns.length < MAX_SAMPLE; i--) {
    const a = candles[i - 1];
    const b = candles[i];
    if (b.t - a.t !== BAR || !(a.c > 0) || !(b.c > 0)) continue;
    returns.push(Math.log(b.c / a.c));
  }
  if (returns.length < MIN_SAMPLE) return null;
  // Root mean square around zero: no drift, and robust to the short samples here.
  const sigma = Math.sqrt(returns.reduce((s, r) => s + r * r, 0) / returns.length);
  return sigma > 0 ? { sigma, sample: returns.length } : null;
}

/** The horizon for a market file at its asOf time. */
export function horizonOf(data: Pick<MarketData, 'market' | 'asOf' | 'session' | 'marketOpen'>): Pick<Forecast, 'horizon' | 'label' | 'until' | 'bars'> | null {
  if (data.market === 'crypto') return { horizon: '4h', label: '4 ชั่วโมงข้างหน้า', until: data.asOf + CRYPTO_BARS * BAR, bars: CRYPTO_BARS };
  const s = data.session;
  if (!s || !(s.close > s.open)) return null;
  const sessionBars = Math.round((s.close - s.open) / BAR);
  if (data.marketOpen && data.asOf < s.close) {
    const bars = Math.max(1, Math.round((s.close - data.asOf) / BAR));
    return { horizon: 'close', label: 'ถึงปิดตลาดวันนี้', until: s.close, bars };
  }
  return { horizon: 'session', label: 'ทั้งรอบซื้อขายถัดไป', until: null, bars: sessionBars };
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
