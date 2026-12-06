import type { MarketData } from '../../src/data/types';
import { US_ETFS, US_POPULAR } from '../../src/data/sectors';
import { SET100, TH_BENCHMARK, thYahooSymbol } from '../../src/data/set50';
import { nextOpenCheck } from '../../src/data/time';
import bundled from '../../src/data/sp500.json';
import { newStats, pool } from '../http';
import { sessions, type SymbolState } from '../us/assemble';
import { fetchCboe } from '../us/cboe';
import { yahooSymbol } from '../us/sp500';
import { fetchYahoo } from '../us/yahoo';

/**
 * The hosted collector: the same Yahoo / Cboe fetching as the local server,
 * but stateless, so it runs as short scheduled jobs (see jobs.ts) instead of
 * a long-running process. Each round pulls five days of 5-minute bars for
 * every name, a slice at a time.
 */
export type StockMarketId = 'us' | 'th';

/** What the schedule keeps per board in tf_market. */
export interface BoardState {
  phase: 'loading' | 'ready' | 'error';
  lastRefresh: number | null;
  marketOpen: boolean;
  session: MarketData['session'] | null;
  /** The session the board shows (YYYY-MM-DD). */
  sessionDate?: string | null;
}

export type OptionsRow = NonNullable<SymbolState['options']>;

const MIN = 60_000;
const BARS_KEPT = 5 * 80; // five sessions of 5-minute bars is all the board uses

const lists = new Map<StockMarketId, SymbolState[]>();

/** Every name on a board, in board order (index ETFs first). */
export function memberList(market: StockMarketId): SymbolState[] {
  const cached = lists.get(market);
  if (cached) return cached;
  const out: SymbolState[] = [];
  const seen = new Set<string>();
  const add = (symbol: string, name: string, sector: string, group: SymbolState['group'], sub?: string) => {
    if (seen.has(symbol)) return;
    seen.add(symbol);
    out.push({ symbol, name, sector, group, bars: [], ...(sub ? { sub } : {}) });
  };
  if (market === 'th') {
    add(TH_BENCHMARK[0], TH_BENCHMARK[1], 'etf', 'etf');
    for (const [symbol, name, sector, sub] of SET100) add(symbol, name, sector, 'sp500', sub);
  } else {
    for (const [symbol, name] of US_ETFS) add(symbol, name, 'etf', 'etf');
    for (const [symbol, name, sector, sub] of bundled.members as Array<[string, string, string, string?]>) add(symbol, name, sector, 'sp500', sub);
    for (const [symbol, name] of US_POPULAR) add(symbol, name, 'popular', 'popular');
  }
  lists.set(market, out);
  return out;
}

/**
 * Should this (hourly, weekday) tick start a round? While the market is open:
 * every tick. After the close: one last round for the final prices. Then
 * nothing until the next session has opened.
 */
export function isDue(market: StockMarketId, board: BoardState | null, now = Date.now()): boolean {
  const last = board?.lastRefresh ?? 0;
  if (!board || board.phase !== 'ready') return true;
  if (board.marketOpen) return true;
  if (board.session && last < board.session.close + 15 * MIN && now >= board.session.close + 15 * MIN) return true;
  return now >= nextOpenCheck(market, last);
}

/** Five days of bars for one slice of a board's names. Names that fail come back with no bars. */
export async function fetchShard(market: StockMarketId, shard: number, of: number, extra: string[] = []): Promise<SymbolState[]> {
  const toYahoo = market === 'th' ? thYahooSymbol : yahooSymbol;
  const states = memberList(market).filter((m, i) => i % of === shard || extra.includes(m.symbol)).map(s => ({ ...s, bars: [] as SymbolState['bars'] }));
  const stats = newStats();
  await pool(states, 10, async state => {
    try {
      const y = await fetchYahoo(state.symbol, '5d', stats, toYahoo);
      state.bars = y.candles.slice(-BARS_KEPT);
      state.regular = y.regular;
      if (y.marketPrice && y.marketTime) state.lastPrice = { t: y.marketTime, price: y.marketPrice };
    } catch (e) {
      state.error = e instanceof Error ? e.message : String(e);
    }
  });
  return states;
}

/** Option chains for a few names (each can be several MB, so keep batches small). */
export async function collectOptions(symbols: string[]): Promise<Array<{ symbol: string; data: OptionsRow }>> {
  const out: Array<{ symbol: string; data: OptionsRow }> = [];
  await pool(symbols, 2, async symbol => {
    try {
      const book = await fetchCboe(symbol, Date.now());
      out.push({ symbol, data: { callVol: book.callVol, putVol: book.putVol, strikes: book.strikes, fetchedAt: Date.now() } });
    } catch {
      out.push({ symbol, data: { callVol: null, putVol: null, strikes: [], fetchedAt: Date.now() } });
    }
  });
  return out;
}

export function dollarVolume(s: SymbolState): number {
  if (!s.bars?.length) return 0;
  const last = sessions(s.bars).at(-1);
  return last ? last.bars.reduce((sum, c) => sum + c.c * c.v, 0) : 0;
}
