-- Every name's reading and forecast range at each session's close, recorded once a day by the jobs.
-- Phase 2 measures how the signals did by comparing each row with the next session's close.
alter table public.tf_market add column if not exists logged text;

create table if not exists public.tf_signals (
  market            text not null,
  session_date      date not null,
  symbol            text not null,
  side              text not null,
  change_pct        double precision,
  close             double precision,
  build_up          text,
  fresh             boolean,
  checks_held       smallint,
  checks_counted    smallint,
  strength          double precision,
  rvol              double precision,
  support           double precision,
  resistance        double precision,
  forecast_move_pct double precision,
  forecast_low      double precision,
  forecast_high     double precision,
  touch_support     double precision,
  touch_resistance  double precision,
  recorded_at       timestamptz not null default now(),
  primary key (market, session_date, symbol)
);

alter table public.tf_signals enable row level security;
revoke all on public.tf_signals from anon, authenticated;
grant select, insert, update, delete on public.tf_signals to service_role;
