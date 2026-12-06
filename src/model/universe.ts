import type { MarketData, MarketId } from '../data/types';
import { SET50_SYMBOLS } from '../data/set50';

/**
 * Which names are on the board. US lists are ranked by today's traded value
 * (price × volume), so "Top 50" is always the 50 busiest stocks of the session.
 * Crypto lists follow the venue's 24h volume ranking.
 */
export type UniverseId = 'top50' | 'top100' | 'sp500' | 'all' | 'top20' | 'top40' | 'top80' | 'set50' | 'set100';

export interface UniverseDef {
  id: UniverseId;
  label: string;
  hint: string;
}

export const UNIVERSES: Record<MarketId, UniverseDef[]> = {
  us: [
    { id: 'top50', label: 'Top 50', hint: '50 ตัวที่ซื้อขายมากที่สุดวันนี้' },
    { id: 'top100', label: 'Top 100', hint: '100 ตัวที่ซื้อขายมากที่สุดวันนี้' },
    { id: 'sp500', label: 'S&P 500', hint: 'หุ้น S&P 500 ทุกตัวพร้อม ETF ดัชนี' },
    { id: 'all', label: 'ทั้งหมด', hint: 'S&P 500 บวกหุ้นยอดนิยมนอกดัชนี' },
  ],
  th: [
    { id: 'set100', label: 'SET100', hint: 'หุ้นในดัชนี SET100 ทั้งหมด' },
    { id: 'set50', label: 'SET50', hint: 'หุ้นในดัชนี SET50 ทั้งหมด' },
    { id: 'top20', label: 'Top 20', hint: '20 ตัวที่ซื้อขายมากที่สุดวันนี้' },
  ],
  crypto: [
    { id: 'top20', label: 'Top 20', hint: 'Perpetual 20 ตัวที่ซื้อขายมากที่สุด' },
    { id: 'top40', label: 'Top 40', hint: 'Perpetual 40 ตัวที่ซื้อขายมากที่สุด' },
    { id: 'top80', label: 'Top 80', hint: 'Perpetual 80 ตัวที่ซื้อขายมากที่สุด' },
  ],
};

export const DEFAULT_UNIVERSE: Record<MarketId, UniverseId> = { us: 'sp500', crypto: 'top40', th: 'set100' };

export const universeDef = (market: MarketId, id: string | null | undefined): UniverseDef =>
  UNIVERSES[market].find(u => u.id === id) ?? UNIVERSES[market].find(u => u.id === DEFAULT_UNIVERSE[market])!;

/** Traded value of the session shown (US) or of the whole series (crypto). */
export function tradedValue(data: MarketData, symbol: string): number {
  const a = data.assets.find(x => x.symbol === symbol);
  if (!a) return 0;
  const from = data.session?.open ?? 0;
  let sum = 0;
  for (const c of a.candles) if (c.t >= from) sum += c.c * c.v;
  return sum;
}

/** The symbols in a universe. The benchmark is always included. */
export function selectUniverse(data: MarketData, id: UniverseId): Set<string> {
  const def = universeDef(data.market, id);
  const top = (n: number) => {
    if (data.market === 'crypto') return data.assets.slice(0, n).map(a => a.symbol); // already in volume order
    const from = data.session?.open ?? 0;
    const value = new Map<string, number>();
    for (const a of data.assets) {
      let sum = 0;
      for (const c of a.candles) if (c.t >= from) sum += c.c * c.v;
      value.set(a.symbol, sum);
    }
    return [...data.assets].sort((x, y) => value.get(y.symbol)! - value.get(x.symbol)!).slice(0, n).map(a => a.symbol);
  };
  let symbols: string[];
  switch (def.id) {
    case 'set50': symbols = data.assets.filter(a => SET50_SYMBOLS.has(a.symbol)).map(a => a.symbol); break;
    case 'top20': symbols = top(20); break;
    case 'top40': symbols = top(40); break;
    case 'top80': symbols = top(80); break;
    case 'top50': symbols = top(50); break;
    case 'top100': symbols = top(100); break;
    case 'sp500': symbols = data.assets.filter(a => a.group !== 'popular').map(a => a.symbol); break;
    default: symbols = data.assets.map(a => a.symbol);
  }
  const set = new Set(symbols);
  set.add(data.benchmark);
  return set;
}
