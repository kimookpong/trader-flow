import { useEffect, useState } from 'react';
import type { MarketId } from '../data/types';
import type { TrackRecord } from '../model/track';

const cache = new Map<string, { at: number; track: TrackRecord | null }>();
const TTL = 30 * 60_000; // it changes once a day, after the close

/** The track record of a stock market from the hosted board; null when there is none (crypto, or run locally). */
export function useTrack(market: MarketId): TrackRecord | null {
  const [track, setTrack] = useState<TrackRecord | null>(() => cache.get(market)?.track ?? null);
  useEffect(() => {
    if (market === 'crypto') { setTrack(null); return; }
    const have = cache.get(market);
    setTrack(have?.track ?? null);
    if (have && Date.now() - have.at < TTL) return;
    let alive = true;
    fetch(`${import.meta.env.BASE_URL}api/track/${market}`)
      .then(r => (r.ok ? r.json() as Promise<TrackRecord> : null))
      .catch(() => null)
      .then(t => {
        const ok = t && typeof t === 'object' && 'forecast' in t ? t : null;
        cache.set(market, { at: Date.now(), track: ok });
        if (alive) setTrack(ok);
      });
    return () => { alive = false; };
  }, [market]);
  return track;
}
