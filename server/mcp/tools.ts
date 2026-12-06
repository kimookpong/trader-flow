import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { trackText, type TrackRecord } from '../../src/model/track';

/**
 * Trader Flow's MCP tools, shared by the local server (server/mcp.mjs, over
 * stdio, reading the board on your computer) and the hosted one
 * (traderflow.thasala.dev/mcp, over HTTP). Each reads the JSON API through
 * `call`, so both behave the same.
 */
export type Call = (path: string, format?: 'json' | 'text') => Promise<{ body: any; error?: undefined } | { error: string; body?: undefined }>;

const text = (t: string) => ({ content: [{ type: 'text' as const, text: t }] });
const fail = (t: string) => ({ content: [{ type: 'text' as const, text: t }], isError: true });

const query = (params: Record<string, unknown>) => {
  const q = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) if (v != null && v !== '' && !(Array.isArray(v) && !v.length)) q.set(k, Array.isArray(v) ? v.join(',') : String(v));
  const s = q.toString();
  return s ? `?${s}` : '';
};

const DISCLAIMER = 'Readings for information only, not investment advice.';

const market = z.enum(['us', 'th', 'crypto']).describe('"us" for US stocks (S&P 500), "th" for Thai stocks (SET100), "crypto" for crypto perpetual futures');
const windowArg = z.enum(['day', '1h', '15m', '24h', '4h']).optional()
  .describe('Time window. Stocks: day (since the previous close), 1h, 15m. Crypto: 24h, 4h, 1h, 15m. Default: day for stocks, 24h for crypto.');
const universe = z.enum(['top50', 'top100', 'sp500', 'all', 'top20', 'top40', 'top80', 'set50', 'set100']).optional()
  .describe('Which names. US: top50, top100 (most traded today), sp500, all (adds popular non-S&P names). Thai: set50, set100. Crypto: top20, top40, top80.');

interface ForecastJson {
  horizon: string; until: string | null; movePct: number; range68: [number, number]; range95: [number, number];
  touchSupport: number | null; touchResistance: number | null;
}
const odds = (p: number | null | undefined) => (p == null ? 'n/a' : `${Math.round(p * 100)}%`);
const horizonWord = (h: string) => (h === 'close' ? 'to today\'s close' : h === 'session' ? 'over the next full session' : 'over the next 4 hours');

export function registerTools(server: McpServer, call: Call) {
  server.registerTool('get_market_board', {
    title: 'Read the order-flow board',
    description: 'A plain-text brief of the live board: how many names are up, flat and down, every sector\'s median move, and the strongest bullish and bearish readings with their build-up, conviction checks, support and resistance. Start here for "what is the market doing?".',
    inputSchema: { market, window: windowArg, universe, top: z.number().int().min(3).max(40).optional().describe('How many names to list on each side (default 10).') },
    annotations: { readOnlyHint: true, openWorldHint: true },
  }, async ({ market: m, window: w, universe: u, top }) => {
    const r = await call(`/api/flow/${m}${query({ window: w, universe: u, limit: top, format: 'text' })}`, 'text');
    return r.error ? fail(r.error) : text(r.body);
  });

  server.registerTool('find_setups', {
    title: 'Find setups on the board',
    description: 'Filter the board, strongest first. Example: bullish US stocks with fresh buying and at least 4 of 5 conviction checks. Build-up codes: crypto LONG_BUILD, SHORT_COVER, SHORT_BUILD, LONG_UNWIND; stocks ACCUMULATION (bought on heavy volume), DRIFT_UP, DISTRIBUTION (sold on heavy volume), DRIFT_DOWN.',
    inputSchema: {
      market,
      window: windowArg,
      universe,
      side: z.enum(['bullish', 'bearish', 'rangebound']).optional(),
      min_checks: z.number().int().min(0).max(5).optional().describe('Minimum conviction checks that hold (0–5).'),
      build_up: z.array(z.enum(['LONG_BUILD', 'SHORT_COVER', 'SHORT_BUILD', 'LONG_UNWIND', 'ACCUMULATION', 'DRIFT_UP', 'DISTRIBUTION', 'DRIFT_DOWN', 'NEUTRAL'])).optional(),
      fresh_only: z.boolean().optional().describe('Only names with new positions or heavy volume behind the move.'),
      sector: z.string().optional().describe('Sector name, e.g. Technology, Energy, Layer 1, Memes.'),
      halal_only: z.boolean().optional().describe('Only names that pass the HALAL business screen (stocks). This is a first screen, not a fatwa; debt and interest-income ratios are not checked.'),
      limit: z.number().int().min(1).max(100).optional().describe('Default 15.'),
    },
    annotations: { readOnlyHint: true, openWorldHint: true },
  }, async ({ market: m, window: w, universe: u, side, min_checks, build_up, fresh_only, sector, halal_only, limit }) => {
    const r = await call(`/api/flow/${m}${query({ window: w, universe: u, side, minChecks: min_checks, buildUp: build_up, fresh: fresh_only ? 'true' : undefined, halal: halal_only ? 'true' : undefined, sector, limit: limit ?? 15 })}`);
    if (r.error) return fail(r.error);
    const b = r.body;
    const rows = (b.results ?? []).map((a: any) => {
      const lv = `support ${a.support?.price ?? 'n/a'}, resistance ${a.resistance?.price ?? 'n/a'}`;
      const extra = a.openInterestChangePct != null ? `OI ${a.openInterestChangePct}%` : a.relativeVolume != null ? `RVOL ${a.relativeVolume}x` : '';
      const range = a.forecast ? ` · range ±${a.forecast.movePct}%` : '';
      return `${a.symbol} (${a.sector}) ${a.changePct > 0 ? '+' : ''}${a.changePct}% · ${a.buildUp.label} · ${a.conviction.held}/${a.conviction.counted} checks · ${extra} · ${lv}${range}${a.halal?.status === 'halal' ? ' · HALAL' : a.halal?.status === 'doubtful' ? ' · HALAL?' : ''}`;
    });
    return text(`${rows.length} match${rows.length === 1 ? '' : 'es'} on the ${m === 'us' ? 'US' : m === 'th' ? 'Thai' : 'crypto'} board (${b.window} window, as of ${b.asOf}${b.marketOpen === false ? ', market closed' : ''}):\n${rows.join('\n') || 'none'}\n\n${DISCLAIMER}`);
  });

  server.registerTool('get_symbol', {
    title: 'Read one name in full',
    description: 'Everything the board knows about one stock or coin: its move, side and rank, build-up, each conviction check with the reason, support and resistance (option walls or volume shelves), the zone where positions were added, open interest, funding or relative volume, and the forecast range.',
    inputSchema: { market, symbol: z.string().describe('Ticker, e.g. NVDA, SPY, BRK.B, PTT, BTC, SOL.'), window: windowArg },
    annotations: { readOnlyHint: true, openWorldHint: true },
  }, async ({ market: m, symbol, window: w }) => {
    const r = await call(`/api/flow/${m}/${encodeURIComponent(symbol.toUpperCase())}${query({ window: w, format: 'text' })}`, 'text');
    return r.error ? fail(r.error) : text(r.body);
  });

  server.registerTool('get_forecast', {
    title: 'Forecast range for one name',
    description: 'How far a name is likely to travel by the horizon (to today\'s close while a stock market is open, the next full session while it is closed, the next 4 hours for crypto): the ~68% and ~95% price ranges and the odds of touching the board\'s support and resistance. Built from recent 5-minute volatility. It does NOT predict direction.',
    inputSchema: { market, symbol: z.string().describe('Ticker, e.g. NVDA, PTT, BTC.') },
    annotations: { readOnlyHint: true, openWorldHint: true },
  }, async ({ market: m, symbol }) => {
    const r = await call(`/api/flow/${m}/${encodeURIComponent(symbol.toUpperCase())}`);
    if (r.error) return fail(r.error);
    const a = r.body;
    const f = a.forecast as ForecastJson | null;
    if (!f) return fail(`Not enough recent 5-minute bars to measure ${a.symbol}'s volatility yet.`);
    return text([
      `${a.symbol} at ${a.price}, ${horizonWord(f.horizon)}${f.until ? ` (until ${f.until})` : ''}:`,
      `  typical move (1σ): ±${f.movePct}%`,
      `  ~68% range: ${f.range68[0]} to ${f.range68[1]}`,
      `  ~95% range: ${f.range95[0]} to ${f.range95[1]}`,
      `  odds of touching support ${a.support?.price ?? 'n/a'}: ${odds(f.touchSupport)}; resistance ${a.resistance?.price ?? 'n/a'}: ${odds(f.touchResistance)}`,
      'This is a volatility range from recent 5-minute bars, not a call on direction. Stocks: overnight gaps are not included.',
      DISCLAIMER,
    ].join('\n'));
  });

  server.registerTool('compare_symbols', {
    title: 'Compare several names',
    description: 'One line per name, side by side: move, side, build-up, conviction checks, support / resistance and forecast range. Up to 10 names from the same market.',
    inputSchema: { market, symbols: z.array(z.string()).min(2).max(10).describe('Tickers, e.g. ["NVDA","AMD","AVGO"].'), window: windowArg },
    annotations: { readOnlyHint: true, openWorldHint: true },
  }, async ({ market: m, symbols, window: w }) => {
    const rows = await Promise.all(symbols.map(async s => {
      const r = await call(`/api/flow/${m}/${encodeURIComponent(s.toUpperCase())}${query({ window: w })}`);
      if (r.error) return `${s.toUpperCase()}: ${r.error}`;
      const a = r.body;
      return `${a.symbol}: ${a.changePct > 0 ? '+' : ''}${a.changePct}% · ${a.side} · ${a.buildUp.label} · ${a.conviction.held}/${a.conviction.counted} checks · S ${a.support?.price ?? 'n/a'} / R ${a.resistance?.price ?? 'n/a'}${a.forecast ? ` · range ±${a.forecast.movePct}% (${a.forecast.range68[0]}–${a.forecast.range68[1]})` : ''}`;
    }));
    return text(`${rows.join('\n')}\n\n${DISCLAIMER}`);
  });

  server.registerTool('get_track_record', {
    title: 'How have the forecasts and readings done?',
    description: 'The track record of the hosted board, scored after every close: how often the next session landed inside the ~68% / ~95% forecast range (should be about 68% and 95%), whether the support / resistance touch odds matched what happened, and how often bullish and bearish readings (by build-up and by conviction checks) kept going the next session, alone and against the benchmark. Stocks only (US, Thai). Use it to say how much weight a reading or range deserves.',
    inputSchema: { market: z.enum(['us', 'th']).describe('"us" for US stocks, "th" for Thai stocks') },
    annotations: { readOnlyHint: true, openWorldHint: true },
  }, async ({ market: m }) => {
    const r = await call(`/api/track/${m}`);
    return r.error ? fail(r.error) : text(trackText(r.body as TrackRecord));
  });

  server.registerTool('get_status', {
    title: 'Is the board running?',
    description: 'Which markets are loaded, if each market is open, and when data last refreshed.',
    inputSchema: {},
    annotations: { readOnlyHint: true },
  }, async () => {
    const r = await call('/api/health');
    return r.error ? fail(r.error) : text(JSON.stringify(r.body, null, 2));
  });
}
