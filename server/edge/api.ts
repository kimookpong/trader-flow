import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { WebStandardStreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js';
import type { MarketData, MarketId } from '../../src/data/types';
import { loadCrypto } from '../../src/data/crypto';
import { buildFlow, type Flow, type WindowId } from '../../src/model/flow';
import { selectUniverse, universeDef, type UniverseId } from '../../src/model/universe';
import { handleApi, VERSION, type ApiStore } from '../api';
import type { MarketSnapshot, MarketStatus } from '../store';
import { registerTools, type Call } from '../mcp/tools';

/**
 * The hosted API and MCP endpoint (Supabase Edge Function "trader-flow-api",
 * reached through the site: traderflow.thasala.dev/api/flow/… and /mcp).
 *
 * Stocks come from the site's own market files (/api/market/us|th, built by
 * the hourly jobs); crypto is loaded from the exchanges. The board is
 * computed here with the same code as the local server, so /api/flow and
 * the MCP tools answer exactly as they do with npm start.
 */
export interface ApiEnv {
  /** The site the market files come from: https://traderflow.thasala.dev */
  boardUrl: string;
}

const STOCK_TTL = 60_000;
const CRYPTO_TTL = 60_000;
const CRYPTO_COUNT = 80;

interface Cached { data: MarketData | null; status: MarketStatus; version: string; at: number; etag?: string | null }
const cache = new Map<MarketId, Cached>();
const inflight = new Map<MarketId, Promise<void>>();
const flows = new Map<string, Flow>();

async function load(market: MarketId, env: ApiEnv) {
  const now = Date.now();
  const have = cache.get(market);
  if (have && now - have.at < (market === 'crypto' ? CRYPTO_TTL : STOCK_TTL)) return;
  let p = inflight.get(market);
  if (!p) {
    p = (market === 'crypto' ? loadCryptoSnapshot() : loadStock(market, env, have)).finally(() => inflight.delete(market));
    inflight.set(market, p);
  }
  await p;
}

async function loadStock(market: MarketId, env: ApiEnv, have: Cached | undefined) {
  try {
    const res = await fetch(`${env.boardUrl}/api/market/${market}`, { headers: have?.etag ? { 'if-none-match': have.etag } : {} });
    if (res.status === 304 && have) { have.at = Date.now(); return; }
    const body = await res.json() as { status: MarketStatus; data: MarketData | null };
    const etag = res.headers.get('etag');
    cache.set(market, { data: body.data, status: { ...body.status, mode: 'live' }, version: etag ?? String(Date.now()), at: Date.now(), etag });
  } catch (e) {
    if (have) { have.at = Date.now(); return; }
    cache.set(market, { data: null, status: { mode: 'live', phase: 'error', message: `the hosted board did not answer (${e instanceof Error ? e.message : e})` }, version: 'error', at: Date.now() });
  }
}

async function loadCryptoSnapshot() {
  try {
    const { data } = await loadCrypto(CRYPTO_COUNT);
    cache.set('crypto', { data, status: { mode: 'live', phase: 'ready', message: null, source: data.source, lastRefresh: Date.now() }, version: `crypto-${Date.now()}`, at: Date.now() });
  } catch (e) {
    const have = cache.get('crypto');
    if (have?.data) { have.at = Date.now(); return; }
    cache.set('crypto', { data: null, status: { mode: 'live', phase: 'error', message: `the exchanges did not answer (${e instanceof Error ? e.message : e})` }, version: 'error', at: Date.now() });
  }
}

const store: ApiStore = {
  snapshot(market: MarketId): MarketSnapshot {
    const c = cache.get(market);
    return c ? { data: c.data, version: c.version, status: c.status } : { data: null, version: 'none', status: { mode: 'live', phase: 'loading', message: 'loading' } };
  },
  flow(market: MarketId, windowId: WindowId, universe: UniverseId) {
    const snapshot = store.snapshot(market);
    if (!snapshot.data) return null;
    const key = `${market}|${snapshot.version}|${windowId}|${universe}`;
    let flow = flows.get(key);
    if (!flow) {
      flow = buildFlow(snapshot.data, windowId, { symbols: selectUniverse(snapshot.data, universeDef(market, universe).id) });
      if (flows.size > 40) flows.clear();
      flows.set(key, flow);
    }
    return { flow, snapshot };
  },
};

/** The JSON API, with the market loaded first. */
async function api(path: string, query: URLSearchParams, env: ApiEnv, ifNoneMatch?: string) {
  const market = path.replace(/^\/api\/?/, '').split('/')[1];
  if (market === 'us' || market === 'th' || market === 'crypto') await load(market, env);
  return handleApi(path, query, store, ifNoneMatch);
}

const CORS = {
  'access-control-allow-origin': '*',
  'access-control-allow-methods': 'GET, POST, DELETE, OPTIONS',
  'access-control-allow-headers': 'content-type, accept, authorization, mcp-session-id, mcp-protocol-version, last-event-id',
  'access-control-expose-headers': 'mcp-session-id, mcp-protocol-version',
};

function withCors(res: Response): Response {
  const headers = new Headers(res.headers);
  for (const [k, v] of Object.entries(CORS)) headers.set(k, v);
  return new Response(res.body, { status: res.status, statusText: res.statusText, headers });
}

/** Handles a request whose path has had the function's own prefix removed: /api/…, /mcp. */
export async function handle(req: Request, path: string, env: ApiEnv): Promise<Response> {
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS });

  if (path === '/mcp') return withCors(await mcp(req, env));

  if (path === '/api' || path.startsWith('/api/')) {
    if (req.method !== 'GET' && req.method !== 'HEAD') return withCors(Response.json({ error: 'only GET' }, { status: 405 }));
    const url = new URL(req.url);
    const r = await api(path, url.searchParams, env, req.headers.get('if-none-match') ?? undefined);
    const headers: Record<string, string> = { 'cache-control': 'public, max-age=60', ...(r.etag ? { etag: r.etag } : {}) };
    if (r.status === 304) return withCors(new Response(null, { status: 304, headers }));
    if (r.text) return withCors(new Response(String(r.body), { status: r.status, headers: { ...headers, 'content-type': 'text/plain; charset=utf-8' } }));
    const body = JSON.stringify(r.body, null, url.searchParams.has('pretty') ? 2 : 0);
    return withCors(new Response(body, { status: r.status, headers: { ...headers, 'content-type': 'application/json; charset=utf-8' } }));
  }
  return withCors(Response.json({ error: 'not found' }, { status: 404 }));
}

/** MCP over Streamable HTTP, stateless: a fresh server per request, JSON answers. */
async function mcp(req: Request, env: ApiEnv): Promise<Response> {
  const call: Call = async (path, format = 'json') => {
    const [p, q] = path.split('?');
    // Served by the site itself (Cloudflare), not computed here.
    if (p === '/api/health' || p.startsWith('/api/track/')) {
      try {
        const res = await fetch(`${env.boardUrl}${p}`);
        const body = await res.json() as { error?: string };
        return res.ok ? { body } : { error: body?.error ?? `HTTP ${res.status}` };
      } catch (e) {
        return { error: `the hosted board did not answer (${e instanceof Error ? e.message : e})` };
      }
    }
    const r = await api(p, new URLSearchParams(q ?? ''), env);
    if (r.status >= 400) {
      const b = r.body as { error?: string } | null;
      return { error: r.status === 503 ? `The board is still loading: ${b?.error ?? 'try again in a minute'}.` : b?.error ?? `HTTP ${r.status}` };
    }
    return { body: format === 'text' || r.text ? String(r.body) : r.body };
  };
  const server = new McpServer({ name: 'trader-flow', version: VERSION });
  registerTools(server, call);
  const transport = new WebStandardStreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
  await server.connect(transport);
  return transport.handleRequest(req);
}
