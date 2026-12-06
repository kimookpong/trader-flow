import { BUILDUPS, type BuildUpCode } from './flow';

/**
 * The track record (forecast phase 2): every session the hosted jobs logged,
 * scored against the next session of the same market. Built by the SQL
 * function tf_track (supabase/migrations/…_trader_flow_track.sql) after each
 * close and served at /api/track/{us|th}.
 *
 *  - forecast: how often the next close landed inside the ~68% / ~95% range.
 *    The range leaves out overnight gaps, so it is also scored on the next
 *    session alone (open → close), which is what it is built for.
 *  - touch: the odds of touching support / resistance against how often the
 *    next session's low / high actually reached them.
 *  - signals: whether a bullish or bearish reading kept going the next session
 *    (close to close), alone and against the benchmark.
 *
 * Shares are 0–1. Moves are % in the reading's direction (positive = it kept going).
 */
export interface TrackGroup {
  key: string;
  n: number;
  /** Share whose next session moved the reading's way. */
  follow: number | null;
  avgMovePct: number | null;
  /** Against the benchmark's next session. */
  avgExcessPct: number | null;
}

export interface TouchBucket { from: number; to: number; n: number; predicted: number; actual: number }

export interface TouchScore {
  n: number;
  predicted: number | null;
  actual: number | null;
  /** Mean squared error of the odds (0 = perfect, 0.25 = a coin flip). */
  brier: number | null;
  buckets: TouchBucket[];
}

export interface TrackSession {
  date: string;
  next: string;
  n: number;
  in68: number | null;
  in95: number | null;
  in68Intraday: number | null;
}

export interface TrackRecord {
  market: 'us' | 'th';
  benchmark: string;
  updatedAt: string;
  /** Sessions scored (each against the one after it). */
  sessions: number;
  from: string | null;
  to: string | null;
  forecast: {
    n: number;
    in68: number | null;
    in95: number | null;
    nIntraday: number;
    in68Intraday: number | null;
    in95Intraday: number | null;
    bySession: TrackSession[];
  };
  touch: { support: TouchScore; resistance: TouchScore };
  signals: { bySide: TrackGroup[]; byBuildUp: TrackGroup[]; byChecks: TrackGroup[] };
  /** Per name: [sessions scored, closes inside the ~68% range, inside the ~95% range]. */
  symbols: Record<string, [number, number, number]>;
}

/** Fewer scores than this and a share says little. */
export const FEW = 30;

export const pct = (v: number | null | undefined, digits = 0) => (v == null ? '—' : `${(v * 100).toFixed(digits)}%`);
const signed = (v: number | null | undefined) => (v == null ? '—' : `${v > 0 ? '+' : ''}${v.toFixed(2)}%`);

export function buildUpLabel(code: string): string {
  return BUILDUPS[code as BuildUpCode]?.label ?? code;
}

export function sideLabel(key: string): string {
  return key === 'bullish' ? 'ขาขึ้น' : key === 'bearish' ? 'ขาลง' : key;
}

/** One name's record, for its detail panel. */
export function symbolTrack(track: TrackRecord | null | undefined, symbol: string) {
  const row = track?.symbols[symbol];
  return row ? { n: row[0], in68: row[1], in95: row[2] } : null;
}

/** A plain-text summary, for AI assistants (MCP) and the copy button. */
export function trackText(t: TrackRecord): string {
  const market = t.market === 'us' ? 'US stocks' : 'Thai stocks';
  if (!t.sessions || !t.forecast.n) {
    return `${market}: no track record yet. Each session is scored once the next one closes; the first scores appear after the next close.`;
  }
  const f = t.forecast;
  const few = (n: number) => (n < FEW ? ` (only ${n}, too few to judge)` : '');
  const lines = [
    `Track record, ${market}: ${t.sessions} session${t.sessions === 1 ? '' : 's'} scored, ${t.from} to ${t.to} (updated ${t.updatedAt}).`,
    '',
    `Forecast range (next full session; should be about 68% and 95%):`,
    `  next session alone, open to close: inside ~68% range ${pct(f.in68Intraday)}, ~95% range ${pct(f.in95Intraday)} of ${f.nIntraday}${few(f.nIntraday)}`,
    `  from the previous close, with the overnight gap: ${pct(f.in68)} and ${pct(f.in95)} of ${f.n}`,
  ];
  for (const [name, s] of [['support', t.touch.support], ['resistance', t.touch.resistance]] as const) {
    if (s?.n) lines.push(`  touch ${name}: odds said ${pct(s.predicted)} on average, it happened ${pct(s.actual)} of ${s.n}${few(s.n)} (Brier ${s.brier ?? '—'})`);
  }
  const groups = (title: string, rows: TrackGroup[], label: (k: string) => string) => {
    if (!rows.length) return;
    lines.push('', title);
    for (const g of rows) lines.push(`  ${label(g.key)}: kept going ${pct(g.follow)} of ${g.n}${few(g.n)}, average ${signed(g.avgMovePct)} its way, ${signed(g.avgExcessPct)} against ${t.benchmark}`);
  };
  groups('Readings, next session (close to close):', t.signals.bySide, k => k);
  groups('By build-up:', t.signals.byBuildUp, k => k);
  groups('By conviction checks held:', t.signals.byChecks, k => `${k} checks`);
  if (!t.signals.bySide.length) lines.push('', 'Readings: none scored yet (the first live log is scored after the next close).');
  lines.push('', 'Past results do not promise future ones. For information only, not investment advice.');
  return lines.join('\n');
}
