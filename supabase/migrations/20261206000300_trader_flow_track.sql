-- Forecast phase 2: the track record. Each logged session is scored against the
-- next logged session of the same market: did the close land inside the forecast
-- range, did price touch the levels as often as the odds said, and did the
-- board's bullish / bearish readings carry on the next day.

-- The session's own open / high / low (the close is already there): what the
-- next session is scored with. `source` tells live logs from rows rebuilt later
-- out of older bars ('backtest': forecast only, no readings).
alter table public.tf_signals
  add column if not exists session_open double precision,
  add column if not exists session_high double precision,
  add column if not exists session_low  double precision,
  add column if not exists source text not null default 'live',
  alter column side drop not null;

create index if not exists tf_signals_market_symbol on public.tf_signals (market, symbol, session_date);

-- round() for double precision (Postgres only rounds numeric to a number of places).
create or replace function public.tf_round(v double precision, places int)
returns numeric language sql immutable as $$ select round(v::numeric, places) $$;

create or replace function public.tf_track(p_market text, p_benchmark text, p_sessions int default 60)
returns jsonb
language sql
stable
set search_path = public
as $$
with days as (
  select session_date, lead(session_date) over (order by session_date) as next_date
  from (select distinct session_date from tf_signals where market = p_market) d
),
recent as (
  select * from days where next_date is not null order by session_date desc limit p_sessions
),
pairs as (
  select r.symbol, r.session_date, x.next_date, r.side, r.build_up, r.checks_held,
         r.close as c0, n.close as c1, n.session_open as o1, n.session_high as h1, n.session_low as l1,
         case when r.forecast_move_pct > 0 then ln(1 + r.forecast_move_pct / 100) end as sigma,
         r.support, r.resistance, r.touch_support, r.touch_resistance
  from tf_signals r
  join recent x on x.session_date = r.session_date
  join tf_signals n on n.market = r.market and n.symbol = r.symbol and n.session_date = x.next_date
  where r.market = p_market and r.close > 0 and n.close > 0
),
bench as (
  select session_date, ln(c1 / c0) as b from pairs where symbol = p_benchmark
),
scored as (
  select p.*,
         ln(p.c1 / p.c0) as ret,
         ln(p.c1 / p.c0) - coalesce(b.b, 0) as excess,
         abs(ln(p.c1 / p.c0)) / p.sigma as z,
         case when p.o1 > 0 then abs(ln(p.c1 / p.o1)) / p.sigma end as zi,
         case p.side when 'bullish' then 1 when 'bearish' then -1 end as dir
  from pairs p left join bench b using (session_date)
),
fc as (select * from scored where sigma is not null),
sig as (select * from scored where dir is not null and symbol <> p_benchmark),
sup as (
  select touch_support as p, (l1 <= support)::int as hit from scored
  where support is not null and touch_support is not null and l1 is not null
),
res as (
  select touch_resistance as p, (h1 >= resistance)::int as hit from scored
  where resistance is not null and touch_resistance is not null and h1 is not null
)
select jsonb_build_object(
  'market', p_market,
  'benchmark', p_benchmark,
  'updatedAt', now(),
  'sessions', (select count(*) from recent),
  'from', (select min(session_date) from recent),
  'to', (select max(next_date) from recent),
  'forecast', (
    select jsonb_build_object(
      'n', count(*),
      'in68', tf_round(avg((z <= 1)::int), 3),
      'in95', tf_round(avg((z <= 2)::int), 3),
      'nIntraday', count(zi),
      'in68Intraday', tf_round(avg((zi <= 1)::int), 3),
      'in95Intraday', tf_round(avg((zi <= 2)::int), 3),
      'bySession', coalesce((
        select jsonb_agg(s order by s->>'date') from (
          select jsonb_build_object('date', session_date, 'next', next_date, 'n', count(*),
                                    'in68', tf_round(avg((z <= 1)::int), 3), 'in95', tf_round(avg((z <= 2)::int), 3),
                                    'in68Intraday', tf_round(avg((zi <= 1)::int), 3)) as s
          from fc group by session_date, next_date
        ) t
      ), '[]'::jsonb)
    ) from fc
  ),
  'touch', jsonb_build_object(
    'support', (select jsonb_build_object(
      'n', count(*), 'predicted', tf_round(avg(p), 3), 'actual', tf_round(avg(hit), 3), 'brier', tf_round(avg((p - hit) ^ 2), 4),
      'buckets', coalesce((select jsonb_agg(b order by b->>'from') from (
        select jsonb_build_object('from', k / 5.0, 'to', (k + 1) / 5.0, 'n', count(*), 'predicted', tf_round(avg(p), 3), 'actual', tf_round(avg(hit), 3)) as b
        from (select least(floor(p * 5)::int, 4) as k, p, hit from sup) q group by k) t), '[]'::jsonb)
    ) from sup),
    'resistance', (select jsonb_build_object(
      'n', count(*), 'predicted', tf_round(avg(p), 3), 'actual', tf_round(avg(hit), 3), 'brier', tf_round(avg((p - hit) ^ 2), 4),
      'buckets', coalesce((select jsonb_agg(b order by b->>'from') from (
        select jsonb_build_object('from', k / 5.0, 'to', (k + 1) / 5.0, 'n', count(*), 'predicted', tf_round(avg(p), 3), 'actual', tf_round(avg(hit), 3)) as b
        from (select least(floor(p * 5)::int, 4) as k, p, hit from res) q group by k) t), '[]'::jsonb)
    ) from res)
  ),
  'signals', jsonb_build_object(
    'bySide', coalesce((select jsonb_agg(g order by g->>'key') from (
      select jsonb_build_object('key', side, 'n', count(*), 'follow', tf_round(avg((dir * ret > 0)::int), 3),
                                'avgMovePct', tf_round(avg(dir * (exp(ret) - 1) * 100), 3), 'avgExcessPct', tf_round(avg(dir * excess * 100), 3)) as g
      from sig group by side) t), '[]'::jsonb),
    'byBuildUp', coalesce((select jsonb_agg(g order by g->>'key') from (
      select jsonb_build_object('key', build_up, 'n', count(*), 'follow', tf_round(avg((dir * ret > 0)::int), 3),
                                'avgMovePct', tf_round(avg(dir * (exp(ret) - 1) * 100), 3), 'avgExcessPct', tf_round(avg(dir * excess * 100), 3)) as g
      from sig where build_up is not null group by build_up) t), '[]'::jsonb),
    'byChecks', coalesce((select jsonb_agg(g order by (g->>'key')::int) from (
      select jsonb_build_object('key', checks_held, 'n', count(*), 'follow', tf_round(avg((dir * ret > 0)::int), 3),
                                'avgMovePct', tf_round(avg(dir * (exp(ret) - 1) * 100), 3), 'avgExcessPct', tf_round(avg(dir * excess * 100), 3)) as g
      from sig where checks_held is not null group by checks_held) t), '[]'::jsonb)
  ),
  'symbols', coalesce((
    select jsonb_object_agg(symbol, jsonb_build_array(n, in68, in95)) from (
      select symbol, count(*) as n, sum((z <= 1)::int) as in68, sum((z <= 2)::int) as in95 from fc group by symbol
    ) t
  ), '{}'::jsonb)
);
$$;

revoke all on function public.tf_round(double precision, int) from public, anon, authenticated;
grant execute on function public.tf_round(double precision, int) to service_role;
revoke all on function public.tf_track(text, text, int) from public, anon, authenticated;
grant execute on function public.tf_track(text, text, int) to service_role;
