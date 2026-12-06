/**
 * Trader Flow on Cloudflare: serves the board (static files from dist/) and a
 * read-only slice of the API. The US and Thai boards are built by scheduled
 * jobs on Supabase (supabase/functions/trader-flow), which send each slice
 * of a board here; slices are kept in KV and stitched together on read.
 *
 *   GET /api/market/us | th          the market file the board draws (ETag per round)
 *   GET /api/market/crypto           not hosted: the page loads crypto straight from the exchanges
 *   GET /api/track/us | th           the track record: past forecasts and readings, scored
 *   GET /api/health                  what is loaded and when
 *   PUT /api/ingest/{market}/{part}  a slice from the Supabase jobs (shared secret)
 *   PUT /api/ingest/{market}/track   the track record, after each close
 *   /api, /api/flow/…, /mcp          forwarded to the Supabase function "trader-flow-api":
 *                                    the full JSON API and the MCP endpoint for AI assistants
 *
 * Slices are streamed through without parsing: a board is megabytes and a
 * Worker's CPU budget is milliseconds.
 */
import type { PartMeta } from '../server/edge/jobs';

interface Env {
  ASSETS: { fetch: (req: Request) => Promise<Response> };
  BOARDS: KVNamespace;
  TRADER_FLOW_SECRET: string;
  /** https://<ref>.supabase.co/functions/v1/trader-flow-api */
  API_FUNCTION_URL: string;
}

const BOARD: Record<string, { source: string; note: string; benchmark: string; loading: string }> = {
  us: { source: 'หุ้นสหรัฐฯ', note: 'Yahoo Finance แท่งเทียน 5 นาที · ออปชัน Cboe', benchmark: 'SPY', loading: 'loading the S&P 500 for the first time' },
  th: { source: 'หุ้นไทย (SET100)', note: 'Yahoo Finance แท่งเทียน 5 นาที', benchmark: 'SET50', loading: 'กำลังโหลดหุ้นไทยรอบแรก' },
};
const EDGE_TTL = 30; // seconds a stitched board is reused in one data centre
const CORS = { 'access-control-allow-origin': '*' };

const json = (body: unknown, status = 200, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-cache', ...CORS, ...headers } });

export default {
  async fetch(req: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    const url = new URL(req.url);
    if (url.pathname === '/mcp' || url.pathname === '/api' || url.pathname === '/api/' || url.pathname.startsWith('/api/flow')) return forward(req, env, ctx, url);
    if (url.pathname !== '/api' && !url.pathname.startsWith('/api/')) return env.ASSETS.fetch(req);
    const parts = url.pathname.replace(/^\/api\/?/, '').split('/').filter(Boolean);
    try {
      if (parts[0] === 'ingest') return await ingest(req, env, parts);
      if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: { ...CORS, 'access-control-allow-methods': 'GET', 'access-control-allow-headers': '*' } });
      if (req.method !== 'GET' && req.method !== 'HEAD') return json({ error: 'only GET' }, 405);
      return await api(req, env, ctx, parts);
    } catch (e) {
      console.error(e);
      return json({ error: 'something went wrong on the hosted board' }, 500);
    }
  },
};

async function ingest(req: Request, env: Env, parts: string[]): Promise<Response> {
  if (req.method !== 'PUT') return json({ error: 'PUT only' }, 405);
  if (!env.TRADER_FLOW_SECRET || req.headers.get('x-trader-flow-secret') !== env.TRADER_FLOW_SECRET) return json({ error: 'forbidden' }, 403);
  const [, market, part] = parts;
  if (BOARD[market] && part === 'track') {
    await env.BOARDS.put(`${market}/track`, req.body!, { metadata: { at: Date.now() } });
    return json({ ok: true });
  }
  if (!BOARD[market] || !/^\d$/.test(part ?? '')) return json({ error: 'bad slice' }, 400);
  const meta = JSON.parse(req.headers.get('x-part-meta') ?? 'null') as PartMeta | null;
  if (!meta || meta.part !== Number(part)) return json({ error: 'bad metadata' }, 400);
  await env.BOARDS.put(`${market}/${part}`, req.body!, { metadata: meta });
  return json({ ok: true });
}

async function api(req: Request, env: Env, ctx: ExecutionContext, parts: string[]): Promise<Response> {
  if (parts[0] === 'market' && parts[1] === 'crypto') {
    // Plain text on purpose: the page then loads crypto directly from the exchanges.
    return new Response('crypto is loaded in the browser, straight from the exchanges', { status: 404, headers: { 'content-type': 'text/plain; charset=utf-8', ...CORS } });
  }
  if (parts[0] === 'market' && BOARD[parts[1]] && parts.length === 2) return market(req, env, ctx, parts[1]);
  if (parts[0] === 'track' && BOARD[parts[1]] && parts.length === 2) return track(req, env, parts[1]);
  if (parts[0] === 'health') {
    const markets: Record<string, unknown> = { crypto: { mode: 'browser', message: 'loaded in the browser from the exchanges' } };
    for (const m of Object.keys(BOARD)) {
      const { metas } = await readParts(env, m, false);
      markets[m] = metas.length ? statusOf(metas) : { phase: 'loading', message: BOARD[m].loading };
    }
    return json({ ok: true, hosted: true, time: new Date().toISOString(), markets });
  }
  return json({ error: 'no such endpoint; see /api for the list' }, 404);
}

/** Sends a request on to the API function; answers to GET are reused for a minute in this data centre. */
async function forward(req: Request, env: Env, ctx: ExecutionContext, url: URL): Promise<Response> {
  const target = `${env.API_FUNCTION_URL}${url.pathname === '/api/' ? '/api' : url.pathname}${url.search}`;
  const cacheable = req.method === 'GET' && url.pathname !== '/mcp';
  const cache = (caches as unknown as { default: Cache }).default;
  const key = new Request(`https://trader-flow.internal/fn${url.pathname}${url.search}`);
  if (cacheable) {
    const hit = await cache.match(key);
    if (hit) return hit;
  }
  const headers = new Headers(req.headers);
  headers.delete('host');
  headers.delete('cookie');
  const res = await fetch(target, { method: req.method, headers, body: req.method === 'GET' || req.method === 'HEAD' ? undefined : req.body, redirect: 'manual' });
  const out = new Response(res.body, res);
  if (cacheable && res.status === 200) {
    out.headers.set('cache-control', 'public, max-age=60');
    ctx.waitUntil(cache.put(key, out.clone()));
  }
  return out;
}

async function market(req: Request, env: Env, ctx: ExecutionContext, id: string): Promise<Response> {
  const cache = (caches as unknown as { default: Cache }).default;
  const key = new Request(`https://trader-flow.internal/board/${id}`);
  let res = await cache.match(key);
  if (!res) {
    const { metas, bodies } = await readParts(env, id, true);
    if (!metas.length) return json({ status: { mode: 'live', phase: 'loading', message: BOARD[id].loading }, data: null }, 503);
    const etag = `"${id}-${metas.map(m => m.round).join('-')}"`;
    const base = metas[0];
    const header = {
      market: id, source: BOARD[id].source, note: BOARD[id].note, benchmark: BOARD[id].benchmark,
      live: base.live, marketOpen: base.marketOpen, session: base.session ?? undefined, sessionDate: base.sessionDate ?? undefined,
      asOf: Math.max(...metas.map(m => m.asOf)),
    };
    const head = `{"status":${JSON.stringify(statusOf(metas))},"data":${JSON.stringify(header).slice(0, -1)},"assets":[`;
    const pieces: Array<string | ReadableStream> = [head];
    let first = true;
    metas.forEach((m, i) => {
      if (!m.n) { void bodies[i]?.cancel(); return; }
      if (!first) pieces.push(',');
      pieces.push(bodies[i]!);
      first = false;
    });
    pieces.push(']}}');
    res = new Response(concat(pieces), {
      headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': `public, max-age=${EDGE_TTL}`, etag },
    });
    const [a, b] = res.body!.tee();
    ctx.waitUntil(cache.put(key, new Response(a, res)));
    res = new Response(b, res);
  }
  const etag = res.headers.get('etag') ?? '';
  const headers = { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-cache', etag, ...CORS };
  if (req.headers.get('if-none-match') === etag) {
    await res.body?.cancel();
    return new Response(null, { status: 304, headers });
  }
  return new Response(res.body, { status: 200, headers });
}

/** The track record as the jobs last sent it (it changes once a day). */
async function track(req: Request, env: Env, id: string): Promise<Response> {
  const { value, metadata } = await env.BOARDS.getWithMetadata<{ at: number }>(`${id}/track`, 'stream');
  if (!value) return json({ error: 'no track record yet: each session is scored once the next one closes' }, 404);
  const etag = `"track-${id}-${metadata?.at ?? 0}"`;
  const headers = { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'public, max-age=300', etag, ...CORS };
  if (req.headers.get('if-none-match') === etag) {
    await value.cancel();
    return new Response(null, { status: 304, headers });
  }
  return new Response(value, { headers });
}

/** Every slice of a board, in order. Slices missing from the latest split are skipped. */
async function readParts(env: Env, id: string, withBody: boolean) {
  const first = await env.BOARDS.getWithMetadata<PartMeta>(`${id}/0`, 'stream');
  const of = first.metadata?.of ?? 1;
  const rest = await Promise.all(Array.from({ length: of - 1 }, (_, i) => env.BOARDS.getWithMetadata<PartMeta>(`${id}/${i + 1}`, 'stream')));
  const metas: PartMeta[] = [];
  const bodies: Array<ReadableStream | null> = [];
  for (const r of [first, ...rest]) {
    if (!r.metadata || !r.value) { await r.value?.cancel(); continue; }
    metas.push(r.metadata);
    if (withBody) bodies.push(r.value);
    else await r.value.cancel();
  }
  return { metas, bodies };
}

function statusOf(metas: PartMeta[]) {
  const sum = (k: 'loaded' | 'total' | 'optionsLoaded') => metas.reduce((s, m) => s + m[k], 0);
  return {
    mode: 'live', phase: 'ready', message: null,
    loaded: sum('loaded'), total: sum('total'), optionsLoaded: sum('optionsLoaded'),
    marketOpen: metas[0].marketOpen, sessionDate: metas[0].sessionDate, source: null,
    lastRefresh: Math.min(...metas.map(m => m.round)), nextRefresh: null,
  };
}

/** One stream from strings and streams, in order. */
function concat(pieces: Array<string | ReadableStream>): ReadableStream {
  const enc = new TextEncoder();
  let i = 0;
  let reader: ReadableStreamDefaultReader | null = null;
  return new ReadableStream({
    async pull(ctrl) {
      for (;;) {
        if (reader) {
          const { done, value } = await reader.read();
          if (!done) { ctrl.enqueue(value); return; }
          reader = null;
          continue;
        }
        if (i >= pieces.length) { ctrl.close(); return; }
        const p = pieces[i++];
        if (typeof p === 'string') { ctrl.enqueue(enc.encode(p)); return; }
        reader = p.getReader();
      }
    },
    cancel() {
      void reader?.cancel();
      for (const p of pieces.slice(i)) if (typeof p !== 'string') void p.cancel();
    },
  });
}
