// Trader Flow's hosted API and MCP endpoint (Supabase Edge Function).
// The logic lives in server/edge/api.ts; `npm run build:api` bundles it into ./api.js.
// Public and read-only; the site forwards /api/flow/… and /mcp here.
// @ts-nocheck: Deno runtime file
import { handle } from './api.js';

const boardUrl = (Deno.env.get('TRADER_FLOW_BOARD_URL') ?? 'https://traderflow.thasala.dev').replace(/\/$/, '');

Deno.serve(req => {
  // Supabase serves this function at /trader-flow-api/…; the rest is the route.
  const path = new URL(req.url).pathname.replace(/^\/(functions\/v1\/)?trader-flow-api/, '') || '/';
  return handle(req, path, { boardUrl }).catch(e => {
    console.error(e instanceof Error ? e.stack : e);
    return Response.json({ error: 'something went wrong' }, { status: 500, headers: { 'access-control-allow-origin': '*' } });
  });
});
