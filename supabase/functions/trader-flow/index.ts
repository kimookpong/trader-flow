// Trader Flow's hosted data jobs (Supabase Edge Function).
// The logic lives in server/edge/jobs.ts; `npm run build:api` bundles it into ./jobs.js.
// Called once a minute by pg_cron (see supabase/migrations) with {"job":"tick"}.
// @ts-nocheck: Deno runtime file
import { runJob } from './jobs.js';

const secret = Deno.env.get('TRADER_FLOW_SECRET') ?? '';
const url = Deno.env.get('SUPABASE_URL') ?? '';
const ingestUrl = Deno.env.get('TRADER_FLOW_INGEST_URL') ?? 'https://traderflow.thasala.dev/api/ingest';

function serviceKey(): string {
  const keys = Deno.env.get('SUPABASE_SECRET_KEYS');
  if (keys) {
    try {
      const parsed = JSON.parse(keys);
      const first = parsed.default ?? Object.values(parsed)[0];
      if (first) return String(first);
    } catch { /* fall through */ }
  }
  return Deno.env.get('SUPABASE_SECRET_KEY') ?? Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
}

Deno.serve(async req => {
  if (req.method !== 'POST') return new Response('POST only', { status: 405 });
  if (!secret || req.headers.get('x-trader-flow-secret') !== secret) return new Response('forbidden', { status: 403 });
  let job;
  try {
    job = await req.json();
  } catch {
    return new Response('bad json', { status: 400 });
  }
  const env = { url, key: serviceKey(), secret, ingestUrl, waitUntil: (p: Promise<unknown>) => EdgeRuntime.waitUntil(p), log: console.log };
  const work = runJob(job, env).then(
    r => { console.log(job.job, job.market ?? '', JSON.stringify(r)); return r; },
    e => { console.error(job.job, job.market ?? '', e instanceof Error ? e.stack : e); throw e; },
  );
  if (new URL(req.url).searchParams.has('wait')) {
    try {
      return Response.json(await work);
    } catch (e) {
      return Response.json({ error: String(e) }, { status: 500 });
    }
  }
  EdgeRuntime.waitUntil(work.catch(() => {}));
  return Response.json({ accepted: job.job }, { status: 202 });
});
