import type { MarketData } from '../../src/data/types';
import { TH_BENCHMARK } from '../../src/data/set50';
import { buildFlow } from '../../src/model/flow';
import { forecastOf } from '../../src/model/forecast';
import type { TrackRecord } from '../../src/model/track';
import { assembleUs, type SymbolState } from '../us/assemble';
import { collectOptions, dollarVolume, fetchShard, isDue, memberList, type BoardState, type OptionsRow, type StockMarketId } from './collect';

/**
 * The scheduled jobs behind the hosted board, written against plain fetch so
 * they run in a Supabase Edge Function (Deno). pg_cron calls `tick` once an
 * hour on weekdays; it decides what is due and fans the work out to separate
 * invocations, because each one only gets a couple of seconds of CPU:
 *
 *   tick                     start a round when a board is due; start option-wall batches
 *   options {symbols}        a few option chains from Cboe → tf_options
 *   log {market, date}       once a session has closed: every name's reading and forecast → tf_signals,
 *                            then the track record (each session scored against the next) → the site
 *   track {market}           just the track record again
 *   backfill {market}        forecast-only rows for the session before the one the board shows,
 *                            rebuilt from its bars (so a track record has something to show at once)
 *   fetch {market, shard}    one slice of the names: bars from Yahoo → that slice of the
 *                            board, sent to the site (Cloudflare), which stitches the slices
 *
 * The board itself (megabytes, every few minutes) never goes through the
 * database, which keeps Supabase egress tiny. The database only holds the
 * schedule (tf_market), each name's traded value (tf_symbols, to pick option
 * walls) and the option walls (tf_options).
 */
export interface JobEnv {
  /** https://<ref>.supabase.co */
  url: string;
  /** A key that bypasses row level security (service role / secret key). */
  key: string;
  /** Shared secret: for calling this function and for posting to the site. */
  secret: string;
  /** Where board slices go: https://<site>/api/ingest */
  ingestUrl: string;
  /** Keeps work running after the response (EdgeRuntime.waitUntil). */
  waitUntil: (p: Promise<unknown>) => void;
  log?: (m: string) => void;
}

export type Job =
  | { job: 'tick' }
  | { job: 'fetch'; market: StockMarketId; shard: number; of: number; round: number }
  | { job: 'options'; symbols: string[] }
  | { job: 'log'; market: StockMarketId; date: string }
  | { job: 'track'; market: StockMarketId }
  | { job: 'backfill'; market: StockMarketId };

/** Metadata stored with each slice (Cloudflare KV metadata: keep it under 1 KB). */
export interface PartMeta {
  round: number;
  part: number;
  of: number;
  /** Assets in this slice. */
  n: number;
  loaded: number;
  total: number;
  asOf: number;
  live: boolean;
  marketOpen: boolean;
  session: MarketData['session'] | null;
  sessionDate: string | null;
  optionsLoaded: number;
}

export const SHARDS: Record<StockMarketId, number> = { us: 3, th: 1 };
export const BENCHMARK: Record<StockMarketId, string> = { us: 'SPY', th: TH_BENCHMARK[0] };
const OPTIONS_TOP = 100;
const OPTIONS_PER_JOB = 3; // a chain can be several MB: keep each invocation's CPU small
const OPTIONS_JOBS_PER_TICK = 8;
const OPTIONS_TTL = 20 * 3_600_000; // open interest is published once a day
const TRACK_SESSIONS = 60; // about three months of sessions in the track record

export async function runJob(job: Job, env: JobEnv): Promise<unknown> {
  const db = rest(env);
  switch (job.job) {
    case 'tick': return tick(env, db);
    case 'fetch': return fetchJob(job, env, db);
    case 'options': return optionsJob(job.symbols, db);
    case 'log': return logJob(job.market, job.date, env, db);
    case 'track': return publishTrack(job.market, env, db);
    case 'backfill': return backfillJob(job.market, env, db);
  }
}

interface MarketRow { market: StockMarketId; round: number | null; board: BoardState | null; logged: string | null }

async function tick(env: JobEnv, db: Rest) {
  const now = Date.now();
  const rows = await db.get<MarketRow[]>('tf_market?select=market,round,board,logged');
  const started: string[] = [];
  for (const market of ['us', 'th'] as const) {
    const row = rows.find(r => r.market === market);
    // The final round after a close has landed: record that session's readings once.
    const b = row?.board;
    if (b?.phase === 'ready' && !b.marketOpen && b.session && b.sessionDate && (b.lastRefresh ?? 0) >= b.session.close + 15 * 60_000 && row!.logged !== b.sessionDate) {
      env.waitUntil(invoke(env, { job: 'log', market, date: b.sessionDate }));
    }
    if (!isDue(market, row?.board ?? null, now)) continue;
    await db.upsert('tf_market', [{ market, round: now }], 'market');
    for (let shard = 0; shard < SHARDS[market]; shard++) {
      env.waitUntil(invoke(env, { job: 'fetch', market, shard, of: SHARDS[market], round: now }));
    }
    started.push(market);
  }
  const options = await optionsTick(env, db);
  return { started, options };
}

/** Starts batches for the busiest names whose option walls are missing or stale. */
async function optionsTick(env: JobEnv, db: Rest) {
  const top = await db.get<Array<{ symbol: string }>>(`tf_symbols?select=symbol&market=eq.us&value=gt.0&order=value.desc&limit=${OPTIONS_TOP}`);
  if (!top.length) return 0;
  const have = await db.get<Array<{ symbol: string; fetched_at: string }>>('tf_options?select=symbol,fetched_at');
  const fresh = new Map(have.map(r => [r.symbol, Date.parse(r.fetched_at)]));
  const due = top.map(t => t.symbol).filter(s => Date.now() - (fresh.get(s) ?? 0) > OPTIONS_TTL).slice(0, OPTIONS_PER_JOB * OPTIONS_JOBS_PER_TICK);
  for (let i = 0; i < due.length; i += OPTIONS_PER_JOB) env.waitUntil(invoke(env, { job: 'options', symbols: due.slice(i, i + OPTIONS_PER_JOB) }));
  return due.length;
}

async function optionsJob(symbols: string[], db: Rest) {
  const books = await collectOptions(symbols.slice(0, OPTIONS_PER_JOB));
  await db.upsert('tf_options', books.map(b => ({ symbol: b.symbol, data: b.data, fetched_at: new Date(b.data.fetchedAt).toISOString() })), 'symbol');
  return books.length;
}

async function fetchJob(job: Extract<Job, { job: 'fetch' }>, env: JobEnv, db: Rest) {
  const { market, shard, of, round } = job;
  const bench = BENCHMARK[market];
  const mine = new Set(memberList(market).filter((_, i) => i % of === shard).map(m => m.symbol));
  // Every slice loads the benchmark: it decides which session is shown.
  const states = await fetchShard(market, shard, of, [bench]);
  if (market === 'us') {
    const symbols = states.filter(s => mine.has(s.symbol)).map(s => s.symbol);
    const books = await db.get<Array<{ symbol: string; data: OptionsRow }>>(`tf_options?select=symbol,data&symbol=in.(${symbols.map(s => `"${s}"`).join(',')})`);
    const bySymbol = new Map(books.map(b => [b.symbol, b.data]));
    for (const s of states) s.options = bySymbol.get(s.symbol) ?? null;
  }
  const now = Date.now();
  const data = assembleUs(states.filter(s => s.bars.length), {
    now,
    benchmark: bench,
    market,
    source: market === 'th' ? 'หุ้นไทย (SET100)' : 'หุ้นสหรัฐฯ',
    note: market === 'th' ? 'Yahoo Finance แท่งเทียน 5 นาที' : 'Yahoo Finance แท่งเทียน 5 นาที · ออปชัน Cboe',
  });
  const assets = (data?.assets ?? []).filter(a => mine.has(a.symbol));
  const loaded = states.filter(s => mine.has(s.symbol) && s.bars.length).length;

  if (data) {
    const meta: PartMeta = {
      round, part: shard, of, n: assets.length, loaded, total: mine.size, asOf: data.asOf, live: data.live, marketOpen: !!data.marketOpen,
      session: data.session ?? null, sessionDate: data.sessionDate ?? null, optionsLoaded: assets.filter(a => a.options?.strikes.length).length,
    };
    const res = await fetch(`${env.ingestUrl}/${market}/${shard}`, {
      method: 'PUT',
      headers: { 'content-type': 'application/json', 'x-trader-flow-secret': env.secret, 'x-part-meta': JSON.stringify(meta) },
      body: JSON.stringify(assets).slice(1, -1),
    });
    if (!res.ok) throw new Error(`ingest ${market}/${shard}: ${res.status} ${(await res.text()).slice(0, 200)}`);
  }

  const values = states.filter(s => mine.has(s.symbol) && s.bars.length).map(s => ({ market, symbol: s.symbol, value: Math.round(dollarVolume(s as SymbolState)) }));
  if (values.length) await db.upsert('tf_symbols', values, 'market,symbol');
  // The first slice holds the board's place in the schedule.
  if (shard === 0) {
    const board: BoardState = data
      ? { phase: 'ready', lastRefresh: round, marketOpen: !!data.marketOpen, session: data.session ?? null, sessionDate: data.sessionDate ?? null }
      : { phase: 'error', lastRefresh: round, marketOpen: false, session: null };
    await db.upsert('tf_market', [{ market, board, updated_at: new Date(now).toISOString() }], 'market');
  }
  return { market, shard, assets: assets.length, loaded, total: mine.size, marketOpen: !!data?.marketOpen };
}

/** The market file the site serves (built from the slices the fetch jobs sent). */
async function siteBoard(market: StockMarketId, env: JobEnv): Promise<MarketData | null> {
  const res = await fetch(`${siteOf(env)}/api/market/${market}`);
  if (!res.ok) throw new Error(`board ${market}: ${res.status}`);
  return (await res.json() as { data: MarketData | null }).data;
}

const siteOf = (env: JobEnv) => env.ingestUrl.replace(/\/api\/ingest$/, '');

/** Open, high and low of a run of bars. */
function ohlOf(candles: Array<{ o: number; h: number; l: number }>) {
  if (!candles.length) return { session_open: null, session_high: null, session_low: null };
  return {
    session_open: candles[0].o,
    session_high: Math.max(...candles.map(c => c.h)),
    session_low: Math.min(...candles.map(c => c.l)),
  };
}

/** Records every name's reading and forecast for a closed session (from the board the site serves). */
async function logJob(market: StockMarketId, date: string, env: JobEnv, db: Rest) {
  const data = await siteBoard(market, env);
  if (!data || data.sessionDate !== date || data.marketOpen) return { market, date, skipped: 'the site does not show that closed session yet' };
  const flow = buildFlow(data, 'day');
  const rows = flow.assets.map(a => ({
    market, session_date: date, symbol: a.symbol, side: a.side,
    change_pct: round(a.changePct, 3), close: a.price, build_up: a.buildUp.code, fresh: a.buildUp.fresh,
    checks_held: a.checksHeld, checks_counted: a.checksCounted, strength: round(a.strength, 4), rvol: a.rvol == null ? null : round(a.rvol, 3),
    support: a.support?.price ?? null, resistance: a.resistance?.price ?? null,
    forecast_move_pct: a.forecast?.movePct ?? null, forecast_low: a.forecast?.low ?? null, forecast_high: a.forecast?.high ?? null,
    touch_support: a.forecast?.touchSupport ?? null, touch_resistance: a.forecast?.touchResistance ?? null,
    ...ohlOf(data.session ? a.candles.filter(c => c.t >= data.session!.open && c.t < data.session!.close) : a.candles),
    source: 'live',
  }));
  for (let i = 0; i < rows.length; i += 250) await db.upsert('tf_signals', rows.slice(i, i + 250), 'market,session_date,symbol');
  await db.upsert('tf_market', [{ market, logged: date }], 'market');
  const track = await publishTrack(market, env, db);
  return { market, date, logged: rows.length, track };
}

/** Scores the logged sessions (SQL function tf_track) and sends the result to the site. */
async function publishTrack(market: StockMarketId, env: JobEnv, db: Rest) {
  const track = await db.rpc<TrackRecord>('tf_track', { p_market: market, p_benchmark: BENCHMARK[market], p_sessions: TRACK_SESSIONS });
  const res = await fetch(`${env.ingestUrl}/${market}/track`, {
    method: 'PUT',
    headers: { 'content-type': 'application/json', 'x-trader-flow-secret': env.secret },
    body: JSON.stringify(track),
  });
  if (!res.ok) throw new Error(`ingest ${market}/track: ${res.status} ${(await res.text()).slice(0, 200)}`);
  return { sessions: track.sessions, scored: track.forecast?.n ?? 0 };
}

/**
 * Rebuilds the forecast of the session before the one the board shows, from
 * that session's own bars (no readings or levels: those need the whole board
 * as it stood then). Rows already logged live are left alone.
 */
async function backfillJob(market: StockMarketId, env: JobEnv, db: Rest) {
  const data = await siteBoard(market, env);
  if (!data?.session) return { market, skipped: 'no board yet' };
  const zone = market === 'us' ? 'America/New_York' : 'Asia/Bangkok';
  const dayOf = (t: number) => new Intl.DateTimeFormat('en-CA', { timeZone: zone }).format(t);
  const rows = [];
  let date: string | null = null;
  for (const s of data.assets) {
    const before = s.candles.filter(c => c.t < data.session!.open);
    if (!before.length) continue;
    const day = dayOf(before[before.length - 1].t);
    const prev = before.filter(c => dayOf(c.t) === day);
    if (prev.length < 2) continue;
    date ??= day;
    if (day !== date) continue;
    const last = prev[prev.length - 1];
    const session = { open: prev[0].t, close: last.t + 5 * 60_000 };
    const f = forecastOf(prev, last.c, { market, asOf: session.close, session, marketOpen: false }, { support: null, resistance: null });
    rows.push({
      market, session_date: day, symbol: s.symbol, side: null, close: last.c,
      forecast_move_pct: f?.movePct ?? null, forecast_low: f?.low ?? null, forecast_high: f?.high ?? null,
      ...ohlOf(prev), source: 'backtest',
    });
  }
  if (!date) return { market, skipped: 'no earlier session in the bars' };
  for (let i = 0; i < rows.length; i += 250) await db.upsert('tf_signals', rows.slice(i, i + 250), 'market,session_date,symbol', true);
  return { market, date, rows: rows.length };
}

const round = (v: number, d: number) => Math.round(v * 10 ** d) / 10 ** d;

/** Starts another invocation of this function (each gets its own CPU budget). */
async function invoke(env: JobEnv, job: Job) {
  try {
    const res = await fetch(`${env.url}/functions/v1/trader-flow`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-trader-flow-secret': env.secret },
      body: JSON.stringify(job),
    });
    await res.body?.cancel();
  } catch (e) {
    env.log?.(`invoke ${job.job}: ${e instanceof Error ? e.message : e}`);
  }
}

/* ---------- a tiny PostgREST client ---------- */

interface Rest {
  get<T>(path: string): Promise<T>;
  /** keepExisting: leave rows that are already there untouched. */
  upsert(table: string, rows: unknown[], onConflict: string, keepExisting?: boolean): Promise<void>;
  rpc<T>(fn: string, args: Record<string, unknown>): Promise<T>;
}

function rest(env: JobEnv): Rest {
  const base = `${env.url}/rest/v1/`;
  const headers = { apikey: env.key, ...(env.key.startsWith('sb_') ? {} : { authorization: `Bearer ${env.key}` }) };
  const check = async (res: Response, what: string) => {
    if (!res.ok) throw new Error(`${what}: ${res.status} ${(await res.text()).slice(0, 300)}`);
  };
  return {
    async get(path) {
      const res = await fetch(base + path, { headers });
      await check(res, `GET ${path.split('?')[0]}`);
      return res.json();
    },
    async upsert(table, rows, onConflict, keepExisting = false) {
      const res = await fetch(`${base}${table}?on_conflict=${onConflict}`, {
        method: 'POST',
        headers: { ...headers, 'content-type': 'application/json', prefer: `resolution=${keepExisting ? 'ignore' : 'merge'}-duplicates,return=minimal` },
        body: JSON.stringify(rows),
      });
      await check(res, `upsert ${table}`);
    },
    async rpc(fn, args) {
      const res = await fetch(`${base}rpc/${fn}`, { method: 'POST', headers: { ...headers, 'content-type': 'application/json' }, body: JSON.stringify(args) });
      await check(res, `rpc ${fn}`);
      return res.json();
    },
  };
}
