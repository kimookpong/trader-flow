import { describe, expect, it } from 'vitest';
import { symbolTrack, trackText, type TrackRecord } from './track';

const base: TrackRecord = {
  market: 'us', benchmark: 'SPY', updatedAt: '2026-12-08T21:30:00Z', sessions: 0, from: null, to: null,
  forecast: { n: 0, in68: null, in95: null, nIntraday: 0, in68Intraday: null, in95Intraday: null, bySession: [] },
  touch: { support: { n: 0, predicted: null, actual: null, brier: null, buckets: [] }, resistance: { n: 0, predicted: null, actual: null, brier: null, buckets: [] } },
  signals: { bySide: [], byBuildUp: [], byChecks: [] },
  symbols: {},
};

describe('track record', () => {
  it('says plainly when nothing is scored yet', () => {
    expect(trackText(base)).toMatch(/no track record yet/);
  });

  it('summarises forecast coverage, touch odds and readings', () => {
    const t: TrackRecord = {
      ...base, sessions: 2, from: '2026-12-03', to: '2026-12-07',
      forecast: { n: 1000, in68: 0.61, in95: 0.9, nIntraday: 1000, in68Intraday: 0.7, in95Intraday: 0.96, bySession: [] },
      touch: { ...base.touch, support: { n: 12, predicted: 0.3, actual: 0.25, brier: 0.18, buckets: [] } },
      signals: {
        bySide: [{ key: 'bullish', n: 250, follow: 0.53, avgMovePct: 0.12, avgExcessPct: 0.05 }],
        byBuildUp: [{ key: 'ACCUMULATION', n: 40, follow: 0.55, avgMovePct: 0.2, avgExcessPct: 0.1 }],
        byChecks: [{ key: '5', n: 20, follow: 0.6, avgMovePct: 0.3, avgExcessPct: 0.2 }],
      },
      symbols: { NVDA: [2, 1, 2] },
    };
    const text = trackText(t);
    expect(text).toMatch(/2 sessions scored, 2026-12-03 to 2026-12-07/);
    expect(text).toMatch(/inside ~68% range 70%, ~95% range 96% of 1000/);
    expect(text).toMatch(/odds said 30% .* happened 25% of 12 \(only 12, too few to judge\)/);
    expect(text).toMatch(/bullish: kept going 53% of 250, average \+0\.12% its way, \+0\.05% against SPY/);
    expect(text).toMatch(/5 checks: kept going 60% of 20 \(only 20/);
    expect(symbolTrack(t, 'NVDA')).toEqual({ n: 2, in68: 1, in95: 2 });
    expect(symbolTrack(t, 'AMD')).toBeNull();
  });
});
