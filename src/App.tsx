import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { toPng } from 'html-to-image';
import { BRAND, SKILL_ZIP_URL } from './config';
import type { MarketId } from './data/types';
import { useMarket, type MarketState } from './hooks/useMarket';
import { useTrack } from './hooks/useTrack';
import { buildFlow, WINDOWS, type Flow, type WindowId } from './model/flow';
import { halalOf, HALAL_CAVEAT } from './data/halal';
import { boardText } from './model/report';
import { selectUniverse, UNIVERSES, universeDef, type UniverseId } from './model/universe';
import { Board } from './ui/Board';
import { Detail } from './ui/Detail';
import { ConnectAi } from './ui/ConnectAi';
import { TrackRecord } from './ui/TrackRecord';
import { MobileBoard } from './ui/MobileBoard';
import { Search } from './ui/Search';
import { Menu } from './ui/Menu';
import { H, W } from './ui/geometry';
import { clock, dayLabel, zoneName } from './ui/format';
import { applyTheme, PALETTES, type Theme } from './ui/palette';
import { PaletteContext } from './ui/usePalette';

const MARKETS: Array<{ id: MarketId; label: string; long: string }> = [
  { id: 'us', label: 'หุ้นสหรัฐฯ', long: 'หุ้นสหรัฐฯ' },
  { id: 'th', label: 'หุ้นไทย', long: 'หุ้นไทย (SET100)' },
  { id: 'crypto', label: 'คริปโต', long: 'ฟิวเจอร์สคริปโต (Perpetual)' },
];

const read = (key: string) => { try { return localStorage.getItem(key); } catch { return null; } };
const write = (key: string, value: string) => { try { localStorage.setItem(key, value); } catch { /* private mode */ } };

function initial() {
  const q = new URLSearchParams(location.search);
  const m = q.get('m') ?? read('gof.market');
  const market: MarketId = m === 'crypto' || m === 'th' ? m : 'us';
  const win = q.get('w') ?? read(`gof.window.${market}`);
  const uni = q.get('u') ?? read(`gof.universe.${market}`);
  const t = q.get('theme') ?? read('gof.theme');
  const theme: Theme = t === 'dark' || t === 'light' ? t : matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  return { market, win, uni, theme };
}

const pickWindow = (m: MarketId, w: string | null): WindowId => (WINDOWS[m].some(x => x.id === w) ? (w as WindowId) : WINDOWS[m][0].id);

function useWide(min = 820) {
  const [wide, setWide] = useState(() => innerWidth >= min);
  useEffect(() => {
    const on = () => setWide(innerWidth >= min);
    addEventListener('resize', on);
    return () => removeEventListener('resize', on);
  }, [min]);
  return wide;
}

/** Re-renders every 30 s, for "updated 2 min ago". */
function useNow(ms = 30_000) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), ms);
    return () => clearInterval(id);
  }, [ms]);
  return now;
}

export function App() {
  const init = useMemo(initial, []);
  const [market, setMarket] = useState<MarketId>(init.market);
  const [windowId, setWindowId] = useState<WindowId>(() => pickWindow(init.market, init.win));
  const [universe, setUniverse] = useState<UniverseId>(() => universeDef(init.market, init.uni).id);
  const [theme, setTheme] = useState<Theme>(init.theme);
  const [halalOnly, setHalalOnly] = useState<boolean>(() => read('gof.halal') === '1');
  const [hover, setHover] = useState<string | null>(null);
  const [hoverSector, setHoverSector] = useState<string | null>(null);
  const [pinned, setPinned] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [connectOpen, setConnectOpen] = useState(false);
  const [trackOpen, setTrackOpen] = useState(false);
  const track = useTrack(market);
  const wide = useWide();
  const now = useNow();
  const state = useMarket(market);

  useLayoutEffect(() => {
    applyTheme(theme);
    write('gof.theme', theme);
  }, [theme]);

  useEffect(() => {
    const q = new URLSearchParams(location.search);
    q.set('m', market);
    q.set('w', windowId);
    q.set('u', universe);
    history.replaceState(null, '', `${location.pathname}?${q.toString()}`);
    write('gof.market', market);
    write(`gof.window.${market}`, windowId);
    write(`gof.universe.${market}`, universe);
  }, [market, windowId, universe]);

  useEffect(() => { write('gof.halal', halalOnly ? '1' : '0'); }, [halalOnly]);

  useEffect(() => {
    if (!toast) return;
    const id = setTimeout(() => setToast(null), 4000);
    return () => clearTimeout(id);
  }, [toast]);

  const switchMarket = (m: MarketId) => {
    if (m === market) return;
    setMarket(m);
    setPinned(null);
    setHover(null);
    setWindowId(pickWindow(m, read(`gof.window.${m}`)));
    setUniverse(universeDef(m, read(`gof.universe.${m}`)).id);
  };

  const flow = useMemo<Flow | null>(() => {
    if (!state.data) return null;
    let symbols = selectUniverse(state.data, universe);
    if (halalOnly && market !== 'crypto') {
      const ok = new Set(state.data.assets.filter(a => halalOf(a, market).status === 'halal').map(a => a.symbol));
      symbols = new Set([...symbols].filter(s => ok.has(s) || s === state.data!.benchmark));
    }
    return buildFlow(state.data, windowId, { symbols });
  }, [state.data, windowId, universe, halalOnly, market]);

  const timeZone = market === 'us' ? 'America/New_York' : market === 'th' ? 'Asia/Bangkok' : undefined;
  const pinnedAsset = flow && pinned ? flow.assets.find(a => a.symbol === pinned) ?? null : null;

  const pick = useCallback((symbol: string, target: MarketId = market) => {
    const all = (m: MarketId) => (m === 'us' ? 'all' : m === 'th' ? 'set100' : 'top80');
    if (target !== market) {
      // A name from another market: go there, show its full list, and drop the HALAL filter so it isn't hidden.
      setMarket(target);
      setHover(null);
      setWindowId(pickWindow(target, read(`gof.window.${target}`)));
      setUniverse(universeDef(target, all(target)).id);
      if (halalOnly) setHalalOnly(false);
    } else if (flow && !flow.assets.some(a => a.symbol === symbol)) {
      setUniverse(all(market));
      const hit = state.data?.assets.find(a => a.symbol === symbol);
      if (halalOnly && hit && halalOf(hit, market).status !== 'halal') setHalalOnly(false);
    }
    setPinned(symbol);
  }, [flow, market, halalOnly, state.data]);

  // Fit the fixed-size board to the screen.
  const stageRef = useRef<HTMLDivElement>(null);
  const frameRef = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(1);
  useLayoutEffect(() => {
    const el = stageRef.current;
    if (!el) return;
    const fit = () => setScale(Math.min(1.6, el.clientWidth / (W + 48)));
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(el);
    return () => ro.disconnect();
  }, [wide, flow != null]);

  const saveImage = useCallback(async () => {
    if (!frameRef.current) return;
    setBusy('image');
    try {
      const url = await toPng(frameRef.current, {
        pixelRatio: 2,
        cacheBust: true,
        backgroundColor: PALETTES[theme].bg,
        filter: node => !(node instanceof HTMLElement && node.classList.contains('hint')),
      });
      const link = document.createElement('a');
      link.download = `trader-flow-${market}-${new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-')}.png`;
      link.href = url;
      link.click();
    } catch (e) {
      console.error(e);
      setToast('สร้างรูปในเบราว์เซอร์นี้ไม่ได้ ลองแคปหน้าจอแทนได้เลย');
    } finally {
      setBusy(null);
    }
  }, [market, theme]);

  const copyForAi = useCallback(async () => {
    if (!flow) return;
    const text = boardText(flow, { universe: universeDef(market, universe).label, marketOpen: state.data?.marketOpen, sessionDate: state.data?.sessionDate });
    try {
      await navigator.clipboard.writeText(text);
      setToast('คัดลอกแล้ว นำไปวางใน ChatGPT, Claude หรือ AI ตัวไหนก็ได้ แล้วถามได้เลย');
    } catch {
      setToast('เบราว์เซอร์บล็อกคลิปบอร์ด ลองเปิด /api/flow/' + market + '?format=text แทน');
    }
  }, [flow, market, universe, state.data]);

  const marketLong = MARKETS.find(m => m.id === market)!.long;
  const sessionLabel = state.data?.sessionDate ? dayLabel(Date.parse(`${state.data.sessionDate}T16:00:00Z`), 'UTC') : flow ? dayLabel(flow.asOf, timeZone) : '';

  return (
    <PaletteContext.Provider value={PALETTES[theme]}>
      <div className="app">
        <header className="topbar">
          <a className="brand" href="/">
            <Logo />
            <span><b>{BRAND.name}</b><em>{BRAND.tagline}</em></span>
          </a>
          <div className="controls">
            <Segmented value={market} options={MARKETS.map(m => ({ value: m.id, label: m.label }))} onChange={switchMarket} strong />
            <Segmented value={windowId} options={WINDOWS[market].map(w => ({ value: w.id, label: w.label, title: w.scope }))} onChange={v => setWindowId(v)} />
            <Segmented value={universe} options={UNIVERSES[market].map(u => ({ value: u.id, label: u.label, title: u.hint }))} onChange={v => setUniverse(v)} />
          </div>
          <div className="actions">
            {market !== 'crypto' && <button className={`btn halalbtn${halalOnly ? ' on' : ''}`} aria-pressed={halalOnly} onClick={() => setHalalOnly(v => !v)} title={`แสดงเฉพาะหุ้นที่ผ่านการคัดกรองธุรกิจแบบ HALAL เบื้องต้น\n${HALAL_CAVEAT}`}>HALAL</button>}
            <Menu
              search={close => <Search market={market} assets={state.data?.assets ?? []} onPick={(symbol, m) => { close(); pick(symbol, m); }} autoFocus />}
              items={[
                ...(wide ? [
                  { label: 'คัดลอกให้ AI', hint: 'สรุปบอร์ดเป็นข้อความ นำไปวางในแชต AI', icon: '⧉', onClick: copyForAi, disabled: !flow },
                ] : []),
                ...(market !== 'crypto' ? [
                  { label: 'ผลย้อนหลัง', hint: 'กรอบคาดการณ์และสัญญาณแม่นแค่ไหน', icon: '◎', onClick: () => setTrackOpen(true) },
                ] : []),
                { label: 'เชื่อมต่อ AI', hint: 'MCP และ Agent Skill สำหรับ Claude, Cursor', icon: '✦', onClick: () => setConnectOpen(true) },
                { label: 'ดาวน์โหลด Agent Skill', hint: 'trader-flow.zip สำหรับ Claude', icon: '⬇', onClick: () => { location.href = SKILL_ZIP_URL; } },
                ...(wide ? [
                  { label: busy === 'image' ? 'กำลังบันทึก…' : 'บันทึกรูป', hint: 'ดาวน์โหลดบอร์ดเป็น PNG', icon: '⤓', onClick: saveImage, disabled: !flow || busy === 'image' },
                ] : []),
                { label: theme === 'light' ? 'ธีมมืด' : 'ธีมสว่าง', hint: 'สลับสีพื้นหลัง', icon: theme === 'light' ? '☾' : '☀', onClick: () => setTheme(theme === 'light' ? 'dark' : 'light') },
              ]}
            />
          </div>
        </header>

        <StatusBar market={market} state={state} now={now} timeZone={timeZone} />

        <main>
          {!flow && <Loading market={market} state={state} />}
          {flow && wide && (
            <div className="stage" ref={stageRef} style={{ height: (H + 92) * scale }}>
              <div className="scaler" style={{ transform: `scale(${scale})`, width: W + 48 }}>
                <div className="frame" ref={frameRef}>
                  <div className="frame-head">
                    <span className="t"><b>{marketLong}</b> · {universeDef(market, universe).label}{halalOnly && market !== 'crypto' ? ' · เฉพาะ HALAL' : ''} · {sessionLabel}{timeZone ? ` · เวลา ${zoneName(timeZone)}` : ''}</span>
                    <span className="hint">วางเมาส์บนเส้น ช่อง หรือกลุ่ม · คลิกเพื่อดูรายละเอียด · กด / เพื่อค้นหา</span>
                  </div>
                  <Board flow={flow} hot={hover ?? pinned} hotSector={hoverSector} onHover={setHover} onHoverSector={setHoverSector} onPick={setPinned} timeZone={timeZone} />
                </div>
              </div>
            </div>
          )}
          {flow && !wide && <MobileBoard flow={flow} onPick={setPinned} timeZone={timeZone} />}
        </main>

        <footer className="foot">
          <p>
            <b>วิธีอ่านบอร์ด</b> ทุกตัวเริ่มที่ 0% ตอนต้นช่วงเวลา ตัวที่ขึ้นจะอยู่เหนือเส้นศูนย์และไหลผ่านอุโมงค์สีเขียว ตัวที่ลงจะอยู่ใต้เส้นและผ่านอุโมงค์สีแดง ส่วนตัวที่แทบไม่ขยับจะไปจบที่แถบกลาง {market === 'crypto'
              ? 'สำหรับคริปโต ป้าย build-up เทียบราคากับ Open Interest (จำนวนสถานะฟิวเจอร์สที่เปิดอยู่): Long สะสม = ราคาขึ้นและมีสถานะใหม่ · Short ซื้อคืน = ราคาขึ้นเพราะ short ปิดสถานะ · Short สะสม = ราคาลงและมีสถานะใหม่ · Long ทยอยปิด = ราคาลงเพราะ long ปิดสถานะ'
              : 'สำหรับหุ้น ป้าย build-up เทียบการเคลื่อนไหวกับวอลุ่มสัมพัทธ์ (วอลุ่มวันนี้เทียบกับที่หุ้นตัวนั้นซื้อขายปกติ ณ เวลานี้) ' + (market === 'th' ? 'แนวรับและแนวต้านคือชั้นวอลุ่มที่มีการซื้อขายหนาแน่นใต้และเหนือราคา (หุ้นไทยไม่มีข้อมูลออปชัน)' : 'แนวรับและแนวต้านคือสไตรก์ที่มี Open Interest ของออปชันมากที่สุด: กำแพง put อยู่ด้านล่าง กำแพง call อยู่ด้านบน')}
          </p>
          {market !== 'crypto' && <p className="muted"><b>ป้าย HALAL.</b> {HALAL_CAVEAT}</p>}
          <p className="muted">
            ข้อมูล: {market === 'crypto' ? 'ข้อมูลตลาดสาธารณะจาก Binance, Bybit หรือ Gate.io และออปชัน BTC/ETH จาก Deribit' : market === 'th' ? 'แท่งเทียน 5 นาทีจาก Yahoo Finance ดึงโดยเซิร์ฟเวอร์ในเครื่องคุณ ราคาอาจช้ากว่าตลาดได้ถึง 15 นาที รายชื่อ SET100 จากไฟล์ทางการของ SET (ม.ค.–มิ.ย. 2026)' : 'แท่งเทียน 5 นาทีจาก Yahoo Finance และออปชันดีเลย์จาก Cboe ดึงโดยเซิร์ฟเวอร์ในเครื่องคุณ ราคาอาจช้ากว่าตลาดไม่กี่นาที'} เพื่อให้ข้อมูลเท่านั้น ไม่ใช่คำแนะนำการลงทุน
          </p>
        </footer>

        {connectOpen && <ConnectAi onClose={() => setConnectOpen(false)} />}
        {trackOpen && market !== 'crypto' && <TrackRecord track={track} marketLabel={marketLong} onClose={() => setTrackOpen(false)} />}
        {flow && pinnedAsset && <Detail flow={flow} asset={pinnedAsset} onClose={() => setPinned(null)} timeZone={timeZone} track={track} />}
        {toast && <div className="toast" role="status">{toast}</div>}
      </div>
    </PaletteContext.Provider>
  );
}

function StatusBar({ market, state, now, timeZone }: { market: MarketId; state: MarketState; now: number; timeZone?: string }) {
  if (state.fallback && market === 'th') return <div className="statusbar demo"><span>โหลดข้อมูลหุ้นไทยไม่ได้: {state.fallback}</span></div>;
  if (state.fallback) {
    const msg = state.via === 'demo' && state.fallback === 'no local server'
      ? <>นี่คือ<b>ตลาดจำลอง (เดโม)</b> หากต้องการข้อมูลสด{market === 'us' ? ' S&P 500' : 'คริปโต'} ให้เริ่มบอร์ดด้วย <code>npm start</code></>
      : state.fallback === 'demo requested'
        ? <>นี่คือ<b>ตลาดจำลอง (เดโม)</b> ราคาเป็นข้อมูลสมมติ เอา <code>?demo</code> ออกจากที่อยู่เพื่อดูข้อมูลสด</>
        : <>นี่คือ<b>ตลาดจำลอง (เดโม)</b> เพราะโหลดข้อมูลสดไม่ได้: {state.fallback.replace(/\.+$/, '')}</>;
    return <div className="statusbar demo"><span>{msg}</span></div>;
  }
  if (!state.data) return null;
  if (state.status?.mode === 'demo') {
    return <div className="statusbar demo"><span>นี่คือ<b>ตลาดจำลอง (เดโม)</b> ราคาเป็นข้อมูลสมมติ หากต้องการข้อมูลสด ให้หยุดแล้วรัน <code>npm start</code></span></div>;
  }
  const d = state.data;
  const ago = state.updatedAt ? Math.max(0, Math.round((now - (state.status?.lastRefresh ?? state.updatedAt)) / 60_000)) : null;
  const updated = ago == null ? '' : ago < 1 ? 'อัปเดตเมื่อสักครู่' : `อัปเดตเมื่อ ${ago} นาทีที่แล้ว`;
  if (market !== 'crypto') {
    const open = d.marketOpen;
    return (
      <div className={`statusbar ${open ? 'open' : 'closed'}`}>
        <span className="dot" />
        {open ? <b>ตลาดเปิด</b> : <b>ตลาดปิด</b>}
        <span>{open ? 'เซสชันสด' : 'แสดงเซสชันล่าสุด'}: {d.sessionDate ? dayLabel(Date.parse(`${d.sessionDate}T16:00:00Z`), 'UTC') : ''}, ข้อมูลถึง {clock(d.asOf, timeZone)} {zoneName(timeZone)}</span>
        <span className="muted">{d.assets.length} ตัว · {updated}{state.status?.optionsLoaded ? ` · กำแพงออปชัน ${state.status.optionsLoaded} ตัว` : ''}</span>
      </div>
    );
  }
  return (
    <div className="statusbar open">
      <span className="dot" />
      <b>สด</b>
      <span>{d.source} · {d.assets.length} perpetual · ซื้อขาย 24/7</span>
      <span className="muted">{updated}</span>
    </div>
  );
}

function Loading({ market, state }: { market: MarketId; state: MarketState }) {
  const s = state.status;
  const share = s?.total ? Math.min(1, (s.loaded ?? 0) / s.total) : 0;
  return (
    <div className="loading">
      {s?.phase === 'loading' && s.total ? (
        <>
          <p className="big">{market === 'th' ? 'กำลังโหลดหุ้นไทย (SET100)' : 'กำลังโหลด S&amp;P 500'}</p>
          <div className="progress"><i style={{ width: `${(share * 100).toFixed(1)}%` }} /></div>
          <p>{s.loaded} จาก {s.total} ตัว เปิดครั้งแรกใช้เวลา 1-2 นาที หลังจากนั้นบอร์ดจะเปิดทันที</p>
        </>
      ) : (
        <>
          <div className="spinner" />
          <p>{market === 'crypto' ? 'กำลังอ่านฟิวเจอร์ส Perpetual ที่ซื้อขายมากที่สุด…' : state.fallback ?? (s?.phase === 'error' || s?.phase === 'off' ? s.message : null) ?? 'กำลังเชื่อมต่อเซิร์ฟเวอร์ในเครื่อง…'}</p>
        </>
      )}
    </div>
  );
}

function Segmented<T extends string>({ value, options, onChange, strong }: { value: T; options: Array<{ value: T; label: string; title?: string }>; onChange: (v: T) => void; strong?: boolean }) {
  return (
    <div className={`seg${strong ? ' strong' : ''}`} role="tablist">
      {options.map(o => (
        <button key={o.value} role="tab" title={o.title} aria-selected={o.value === value} className={o.value === value ? 'on' : ''} onClick={() => onChange(o.value)}>{o.label}</button>
      ))}
    </div>
  );
}

function Logo() {
  return (
    <svg className="logo" width="30" height="30" viewBox="0 0 32 32" aria-hidden="true" dangerouslySetInnerHTML={{ __html: `<rect width="32" height="32" rx="9" fill="#0a1a2f"/><g stroke-linecap="round"><path d="M9 15v9M16 9v13M23 5v12" stroke="#38bdf8" stroke-width="1.6" opacity=".55"/><rect x="6.5" y="17" width="5" height="5" rx="1.2" fill="#fb7185"/><rect x="13.5" y="12" width="5" height="7" rx="1.2" fill="#2dd4bf"/><rect x="20.5" y="7" width="5" height="8" rx="1.2" fill="#2dd4bf"/></g><path d="M4 26 L12 21 L18 23 L28 11" fill="none" stroke="#fbbf24" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/>` }} />
  );
}
