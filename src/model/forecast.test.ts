import { describe, expect, it } from 'vitest';
import type { Candle } from '../data/types';
import { barVolatility, forecastOf, horizonOf, normCdf, touchProbability } from './forecast';

const BAR = 300_000;
const T0 = Date.parse('2026-11-09T14:30:00Z');

/** Bars that alternate ±r, so every 5-minute log return is exactly ±r. */
function zigzag(n: number, r: number, start = T0, p0 = 100): Candle[] {
  const out: Candle[] = [];
  let c = p0;
  for (let i = 0; i < n; i++) {
    if (i) c = c * Math.exp(i % 2 ? r : -r);
    out.push({ t: start + i * BAR, o: c, h: c, l: c, c, v: 100 });
  }
  return out;
}

/** Bars that rise r every bar. */
function trend(n: number, r: number, start = T0, p0 = 100): Candle[] {
  return Array.from({ length: n }, (_, i) => {
    const c = p0 * Math.exp(i * r);
    return { t: start + i * BAR, o: c, h: c, l: c, c, v: 100 };
  });
}

describe('forecast', () => {
  it('normal CDF matches known values', () => {
    expect(normCdf(0)).toBeCloseTo(0.5, 6);
    expect(normCdf(1)).toBeCloseTo(0.841345, 5);
    expect(normCdf(-1.96)).toBeCloseTo(0.025, 3);
  });

  it('measures volatility on 30-minute returns and skips gaps across closes', () => {
    const day1 = trend(40, 0.001);
    const day2 = trend(40, 0.001, T0 + 86_400_000, day1[39].c * 1.2); // a 20% overnight gap
    const v = barVolatility([...day1, ...day2])!;
    expect(v.sample).toBe(68); // 34 per session
    expect(v.sigma).toBeCloseTo(0.006 / Math.sqrt(6), 9);
  });

  it('bid-ask bounce does not count as volatility', () => {
    expect(barVolatility(zigzag(100, 0.001))).toBeNull();
  });

  it('a midday break stays inside the session', () => {
    const morning = trend(31, 0.001);
    const afternoon = trend(32, 0.001, T0 + 31 * BAR + 80 * 60_000, morning[30].c);
    expect(barVolatility([...morning, ...afternoon])!.sample).toBe(57);
  });

  it('needs enough bars', () => {
    expect(barVolatility(zigzag(10, 0.001))).toBeNull();
  });

  it('picks the horizon from the market and the clock', () => {
    const session = { open: T0, close: T0 + 78 * BAR };
    expect(horizonOf({ market: 'us', asOf: T0 + 38 * BAR, session, marketOpen: true })).toMatchObject({ horizon: 'close', bars: 40, until: session.close });
    expect(horizonOf({ market: 'us', asOf: session.close + BAR, session, marketOpen: false })).toMatchObject({ horizon: 'session', bars: 78 });
    const th = { open: T0, close: T0 + 78 * BAR }; // 10:00–16:30, break 12:35–13:55
    expect(horizonOf({ market: 'th', asOf: th.close + BAR, session: th, marketOpen: false })).toMatchObject({ bars: 62 });
    expect(horizonOf({ market: 'th', asOf: th.open + 60 * BAR, session: th, marketOpen: true })).toMatchObject({ bars: 18 });
    expect(horizonOf({ market: 'th', asOf: th.open + 6 * BAR, session: th, marketOpen: true })).toMatchObject({ bars: 56 });
    expect(horizonOf({ market: 'crypto', asOf: T0, marketOpen: undefined, session: undefined })).toMatchObject({ horizon: '4h', bars: 48 });
  });

  it('scales the range with the square root of time and prices the level odds', () => {
    const candles = trend(100, 0.001 / Math.sqrt(6));
    const spot = candles.at(-1)!.c;
    const session = { open: T0, close: T0 + 78 * BAR };
    const f = forecastOf(candles, spot, { market: 'us', asOf: session.close + BAR, session, marketOpen: false }, {
      support: { price: spot * 0.99, weight: 1, distancePct: -1, kind: 'volume' },
      resistance: { price: spot * 1.5, weight: 1, distancePct: 50, kind: 'volume' },
    })!;
    const sigmaH = 0.001 * Math.sqrt(78);
    expect(f.movePct).toBeCloseTo((Math.exp(sigmaH) - 1) * 100, 2);
    expect(f.low).toBeLessThan(spot);
    expect(f.high).toBeGreaterThan(spot);
    expect(f.low95).toBeLessThan(f.low);
    // 1% away with σ ≈ 0.88%: likely touched; 50% away: practically never.
    expect(f.touchSupport!).toBeCloseTo(touchProbability(spot, spot * 0.99, sigmaH), 2);
    expect(f.touchSupport!).toBeGreaterThan(0.2);
    expect(f.touchResistance).toBe(0);
  });

  it('a level at the price is certain to be touched', () => {
    expect(touchProbability(100, 100, 0.01)).toBeCloseTo(1, 6);
  });
});
