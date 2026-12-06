#!/usr/bin/env node
/**
 * Trader Flow for AI assistants (MCP), over stdio.
 *
 * Lets Claude (Desktop or Code), Cursor, or any app that speaks the Model
 * Context Protocol read the board: the market's breadth and sectors, the
 * strongest setups, any single name in full, and its forecast range.
 *
 * By default it reads the board running on your computer (npm start).
 * To read the hosted board instead: FLOW_URL=https://traderflow.thasala.dev
 * (or add https://traderflow.thasala.dev/mcp as a remote connector, no install).
 *
 *   FLOW_URL   where the board runs (default http://127.0.0.1:5199)
 */
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { register } from 'tsx/esm/api';

register(); // the tools are shared TypeScript (server/mcp/tools.ts)
const { registerTools } = await import('./mcp/tools.ts');

const BASE = (process.env.FLOW_URL ?? 'http://127.0.0.1:5199').replace(/\/$/, '');
const NOT_RUNNING = `The Trader Flow board is not running at ${BASE}. Open a terminal in the project folder and run "npm start", then ask again.`;

async function call(path, format = 'json') {
  let res;
  try {
    res = await fetch(`${BASE}${path}`, { signal: AbortSignal.timeout(20_000) });
  } catch {
    return { error: NOT_RUNNING };
  }
  const raw = await res.text();
  let body = raw;
  if (format !== 'text' || !res.ok) {
    try { body = JSON.parse(raw); } catch { /* plain text */ }
  }
  if (!res.ok) {
    const message = typeof body === 'object' && body?.error ? body.error : typeof body === 'string' ? body : `HTTP ${res.status}`;
    return { error: res.status === 503 ? `The board is still loading: ${message}. Try again in a minute.` : message };
  }
  return { body };
}

const server = new McpServer({ name: 'trader-flow', version: '2.2.1' });
registerTools(server, call);
await server.connect(new StdioServerTransport());
