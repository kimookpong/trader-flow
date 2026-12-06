import { useEffect, useMemo, useRef, useState } from 'react';
import type { AssetSeries, MarketId } from '../data/types';
import { SEARCH_INDEX, type SearchEntry } from '../data/searchIndex';

const MARKET_TAG: Record<MarketId, string> = { us: 'หุ้นสหรัฐฯ', th: 'หุ้นไทย', crypto: 'คริปโต' };

/** Find any name in any market. Press "/" anywhere to jump here. */
export function Search({ market, assets, onPick, autoFocus }: { market: MarketId; assets: AssetSeries[]; onPick: (symbol: string, market: MarketId) => void; autoFocus?: boolean }) {
  const [q, setQ] = useState('');
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => { if (autoFocus) input.current?.focus(); }, [autoFocus]);

  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (e.key === '/' && target?.tagName !== 'INPUT' && target?.tagName !== 'TEXTAREA') {
        e.preventDefault();
        input.current?.focus();
      }
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, []);

  // The built-in index plus whatever the current board holds (custom names from the config).
  const pool = useMemo<SearchEntry[]>(() => {
    const seen = new Set(SEARCH_INDEX.map(e => `${e.market}:${e.symbol}`));
    const extra = assets.filter(a => !seen.has(`${market}:${a.symbol}`)).map(a => ({ market, symbol: a.symbol, name: a.name }));
    return [...SEARCH_INDEX, ...extra];
  }, [assets, market]);

  const matches = useMemo(() => {
    const s = q.trim().toUpperCase();
    if (!s) return [];
    const scored: Array<[number, SearchEntry]> = [];
    for (const e of pool) {
      const sym = e.symbol.toUpperCase();
      const name = e.name.toUpperCase();
      let rank = -1;
      if (sym === s) rank = 0;
      else if (sym.startsWith(s)) rank = 1;
      else if (name.startsWith(s)) rank = 2;
      else if (name.includes(s)) rank = 3;
      if (rank < 0) continue;
      scored.push([rank * 2 + (e.market === market ? 0 : 1), e]);
    }
    scored.sort((a, b) => a[0] - b[0]);
    return scored.slice(0, 10).map(x => x[1]);
  }, [q, pool, market]);

  const choose = (e: SearchEntry) => {
    onPick(e.symbol, e.market);
    setQ('');
    setOpen(false);
    input.current?.blur();
  };

  return (
    <div className="search">
      <input
        ref={input}
        value={q}
        placeholder="ค้นหาชื่อหุ้น  /"
        aria-label="ค้นหาชื่อย่อหรือบริษัท ทั้งหุ้นสหรัฐฯ หุ้นไทย และคริปโต"
        spellCheck={false}
        onChange={e => { setQ(e.target.value); setOpen(true); setActive(0); }}
        onFocus={() => setOpen(true)}
        onBlur={() => setTimeout(() => setOpen(false), 150)}
        onKeyDown={e => {
          if (e.key === 'ArrowDown') { e.preventDefault(); setActive(i => Math.min(matches.length - 1, i + 1)); }
          else if (e.key === 'ArrowUp') { e.preventDefault(); setActive(i => Math.max(0, i - 1)); }
          else if (e.key === 'Enter' && matches[active]) choose(matches[active]);
          else if (e.key === 'Escape') { setQ(''); input.current?.blur(); }
        }}
      />
      {open && matches.length > 0 && (
        <ul role="listbox">
          {matches.map((a, i) => (
            <li key={`${a.market}:${a.symbol}`} role="option" aria-selected={i === active} className={i === active ? 'on' : ''} onMouseDown={() => choose(a)} onMouseEnter={() => setActive(i)}>
              <b>{a.symbol}</b><span>{a.name}</span><em className={`mk ${a.market}`}>{MARKET_TAG[a.market]}</em>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
