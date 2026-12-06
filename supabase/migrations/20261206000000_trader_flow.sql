-- Trader Flow: the schedule behind the hosted board (refreshed hourly on weekdays).
-- The board itself is sent to the site (Cloudflare) by the jobs; the database only keeps:
--   tf_market   one row per board (us, th): the current round and the board's state (open? last refresh?)
--   tf_symbols  each name's traded value in the latest session (to pick the option walls to fetch)
--   tf_options  option walls per name (Cboe), refreshed a few at a time
create table if not exists public.tf_market (
  market     text primary key,
  round      bigint,
  board      jsonb,
  updated_at timestamptz not null default now()
);

create table if not exists public.tf_symbols (
  market text not null,
  symbol text not null,
  value  bigint not null default 0,
  primary key (market, symbol)
);

create table if not exists public.tf_options (
  symbol     text primary key,
  data       jsonb not null,
  fetched_at timestamptz not null
);

-- Only the jobs (secret key) touch these tables.
alter table public.tf_market enable row level security;
alter table public.tf_symbols enable row level security;
alter table public.tf_options enable row level security;
revoke all on public.tf_market, public.tf_symbols, public.tf_options from anon, authenticated;

-- A tick every hour at :25, Monday to Friday (UTC). That covers both sessions: Bangkok 03:00–09:30 UTC,
-- New York 13:30/14:30–20:00/21:00 UTC; the :25 tick after each close takes the final prices. The project URL and the shared secret come from Vault:
--   select vault.create_secret('https://<ref>.supabase.co', 'trader_flow_url');
--   select vault.create_secret('<same value as the TRADER_FLOW_SECRET function secret>', 'trader_flow_secret');
create extension if not exists pg_cron;
create extension if not exists pg_net;

select cron.unschedule('trader-flow-tick') where exists (select 1 from cron.job where jobname = 'trader-flow-tick');
select cron.schedule(
  'trader-flow-tick',
  '25 * * * 1-5',
  $$
  select net.http_post(
    url := (select decrypted_secret from vault.decrypted_secrets where name = 'trader_flow_url') || '/functions/v1/trader-flow',
    headers := jsonb_build_object(
      'content-type', 'application/json',
      'x-trader-flow-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'trader_flow_secret')
    ),
    body := '{"job":"tick"}'::jsonb,
    timeout_milliseconds := 10000
  );
  $$
);
