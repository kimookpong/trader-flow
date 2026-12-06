import type { BuildUpCode, Flow, FlowAsset, Side } from './flow';

/**
 * The board as data: a compact JSON shape for bots and the API, and a plain
 * text brief for pasting into an AI chat (or handing to an AI agent).
 */

export interface Filters {
  side?: Side;
  minChecks?: number;
  buildUp?: BuildUpCode[];
  sector?: string;
  limit?: number;
  /** Only names whose build-up has fresh participation behind it. */
  fresh?: boolean;
  /** Only names that pass the HALAL business screen. */
  halal?: boolean;
}

const round = (v: number | null | undefined, d = 2) => (v == null || !Number.isFinite(v) ? null : Math.round(v * 10 ** d) / 10 ** d);
const roundPrice = (v: number | null | undefined) => (v == null || !Number.isFinite(v) ? null : +v.toPrecision(6));

export function assetJson(a: FlowAsset, withCandles = false) {
  return {
    symbol: a.symbol,
    name: a.name,
    sector: a.sectorLabel,
    side: a.side,
    rank: a.rank,
    changePct: round(a.changePct),
    price: roundPrice(a.price),
    from: roundPrice(a.base),
    buildUp: { code: a.buildUp.code, label: a.buildUp.label, fresh: a.buildUp.fresh },
    conviction: { held: a.checksHeld, counted: a.checksCounted, checks: a.checks.map(c => ({ id: c.id, label: c.label, pass: c.pass, note: c.note })) },
    strength: round(a.strength, 3),
    support: a.support ? { price: roundPrice(a.support.price), distancePct: round(a.support.distancePct), kind: a.support.kind } : null,
    resistance: a.resistance ? { price: roundPrice(a.resistance.price), distancePct: round(a.resistance.distancePct), kind: a.resistance.kind } : null,
    zone: a.zone ? { low: roundPrice(a.zone.low), high: roundPrice(a.zone.high), from: new Date(a.zone.from).toISOString(), to: new Date(a.zone.to).toISOString() } : null,
    forecast: a.forecast ? {
      horizon: a.forecast.horizon,
      until: a.forecast.until ? new Date(a.forecast.until).toISOString() : null,
      movePct: a.forecast.movePct,
      range68: [a.forecast.low, a.forecast.high],
      range95: [a.forecast.low95, a.forecast.high95],
      touchSupport: a.forecast.touchSupport,
      touchResistance: a.forecast.touchResistance,
      note: 'volatility range, not a direction call',
    } : null,
    openInterestChangePct: round(a.oiChangePct),
    openInterestUsd: round(a.oiValue, 0),
    fundingRatePct: a.funding == null ? null : round(a.funding * 100, 4),
    takerBuyPct: a.takerBuyShare == null ? null : round(a.takerBuyShare * 100, 1),
    relativeVolume: round(a.rvol),
    callPutVolumeRatio: round(a.callPutRatio),
    halal: { status: a.halal.status, reason: a.halal.reason },
    isBenchmark: a.isBenchmark,
    ...(withCandles ? { candles: a.candles.map(c => [c.t, roundPrice(c.o), roundPrice(c.h), roundPrice(c.l), roundPrice(c.c), Math.round(c.v)]) } : {}),
  };
}

export function applyFilters(list: FlowAsset[], f: Filters): FlowAsset[] {
  let out = list;
  if (f.side) out = out.filter(a => a.side === f.side);
  if (f.minChecks != null) out = out.filter(a => a.checksHeld >= f.minChecks!);
  if (f.buildUp?.length) out = out.filter(a => f.buildUp!.includes(a.buildUp.code));
  if (f.fresh) out = out.filter(a => a.buildUp.fresh);
  if (f.halal) out = out.filter(a => a.halal.status === 'halal');
  if (f.sector) {
    const s = f.sector.toLowerCase();
    out = out.filter(a => a.sectorLabel.toLowerCase().includes(s) || a.sector.toLowerCase() === s);
  }
  return f.limit != null ? out.slice(0, f.limit) : out;
}

export interface BoardMeta {
  universe: string;
  marketOpen?: boolean;
  sessionDate?: string;
}

export function boardJson(flow: Flow, meta: BoardMeta, filters: Filters = {}) {
  const hasFilters = Object.values(filters).some(v => v != null && !(Array.isArray(v) && !v.length));
  const strongest = (list: FlowAsset[]) => [...list].sort((a, b) => b.strength - a.strength);
  return {
    market: flow.market,
    window: flow.window.id,
    windowMeaning: flow.window.scope,
    universe: meta.universe,
    asOf: new Date(flow.asOf).toISOString(),
    marketOpen: meta.marketOpen ?? null,
    sessionDate: meta.sessionDate ?? null,
    source: flow.source,
    live: flow.live,
    benchmark: flow.benchmark ? { symbol: flow.benchmark.symbol, changePct: round(flow.benchmark.changePct) } : null,
    counts: { bullish: flow.bullish.length, bearish: flow.bearish.length, rangebound: flow.rangebound.length, total: flow.assets.length },
    sectors: flow.sectors.map(s => ({ name: s.label, changePct: round(s.changePct), lean: s.lean, up: s.bullish, flat: s.rangebound, down: s.bearish })),
    ...(hasFilters
      ? { results: applyFilters(strongest(flow.assets.filter(a => !a.isBenchmark)), filters).map(a => assetJson(a)) }
      : {
          strongest: { bullish: flow.featured.bullish.map(a => assetJson(a)), bearish: flow.featured.bearish.map(a => assetJson(a)) },
          bullish: flow.bullish.map(a => assetJson(a)),
          bearish: flow.bearish.map(a => assetJson(a)),
          rangebound: flow.rangebound.map(a => ({ symbol: a.symbol, changePct: round(a.changePct) })),
        }),
    disclaimer: 'ข้อมูลอ่านค่าตลาดเพื่อให้ข้อมูลเท่านั้น ไม่ใช่คำแนะนำการลงทุน',
  };
}

const pct = (v: number | null | undefined, d = 2) => (v == null || !Number.isFinite(v) ? 'n/a' : `${v > 0 ? '+' : ''}${v.toFixed(d)}%`);
const px = (v: number | null | undefined) => (v == null || !Number.isFinite(v) ? 'n/a' : `${+v.toPrecision(6)}`);

function line(a: FlowAsset): string {
  const lv = `S ${a.support ? px(a.support.price) : 'n/a'} / R ${a.resistance ? px(a.resistance.price) : 'n/a'}`;
  const extra = a.oiChangePct != null ? `OI ${pct(a.oiChangePct)}` : a.rvol != null ? `RVOL ${a.rvol.toFixed(2)}x` : '';
  const tag = a.halal.status === 'halal' ? ' [HALAL]' : a.halal.status === 'doubtful' ? ' [HALAL?]' : '';
  return `${a.symbol.padEnd(6)} ${pct(a.changePct).padStart(8)}  ${a.buildUp.label}; ผ่าน ${a.checksHeld}/${a.checksCounted} เกณฑ์; ${extra}; ${lv} (${a.sectorLabel})${tag}`;
}

/** A plain-text brief of the board, for pasting into an AI chat. */
export function boardText(flow: Flow, meta: BoardMeta, top = 10): string {
  const out: string[] = [];
  const when = new Date(flow.asOf).toISOString().replace('T', ' ').slice(0, 16) + ' UTC';
  out.push(`GLOBAL ORDER FLOW: ${flow.market === 'us' ? 'หุ้นสหรัฐฯ' : flow.market === 'th' ? 'หุ้นไทย' : 'คริปโต PERPETUAL'} (${meta.universe}, ช่วง ${flow.window.label}, ${flow.window.scope})`);
  out.push(`ข้อมูล ณ ${when}${meta.marketOpen === false ? ' (ตลาดปิด: เซสชันล่าสุด)' : ''} แหล่งข้อมูล: ${flow.source}`);
  out.push(`ภาพรวม: ขาขึ้น ${flow.bullish.length}, ทรงตัว ${flow.rangebound.length}, ขาลง ${flow.bearish.length} จาก ${flow.assets.length} ตัว ตัวเปรียบเทียบ ${flow.benchmark?.symbol ?? 'n/a'} ${pct(flow.benchmark?.changePct)}`);
  out.push('');
  out.push('กลุ่มอุตสาหกรรม (ค่ากลางการเคลื่อนไหว):');
  for (const s of flow.sectors) out.push(`  ${s.label.padEnd(20)} ${pct(s.changePct).padStart(8)}  ขึ้น ${s.bullish} / ทรงตัว ${s.rangebound} / ลง ${s.bearish}`);
  const strongest = (list: FlowAsset[]) => [...list].filter(a => !a.isBenchmark).sort((a, b) => b.strength - a.strength).slice(0, top);
  out.push('');
  out.push(`ขาขึ้นแข็งแกร่งที่สุด (การเคลื่อนไหว + ผู้เล่น + เกณฑ์ยืนยัน):`);
  for (const a of strongest(flow.bullish)) out.push('  ' + line(a));
  out.push('');
  out.push(`ขาลงแรงที่สุด:`);
  for (const a of strongest(flow.bearish)) out.push('  ' + line(a));
  out.push('');
  out.push(flow.market === 'crypto'
    ? 'คำอธิบาย: build-up อ่านราคาเทียบกับ Open Interest (Long สะสม = ราคาขึ้น + OI ขึ้น; Short ซื้อคืน = ราคาขึ้น + OI ลง; Short สะสม = ราคาลง + OI ขึ้น; Long ทยอยปิด = ราคาลง + OI ลง) S/R = แนวรับ/แนวต้านจากกำแพงออปชัน (BTC, ETH) หรือชั้นวอลุ่ม'
    : 'คำอธิบาย: build-up อ่านราคาเทียบกับวอลุ่มสัมพัทธ์ (RVOL = วอลุ่มเทียบกับระดับปกติของช่วงเวลานั้น) S/R = กำแพง put / call จาก Open Interest ของออปชัน หรือชั้นวอลุ่ม เกณฑ์ยืนยัน: ผู้เล่น, ช่วงสั้นกว่าเห็นด้วย, ฟลาวออปชัน/ผู้รุก, ตัวเปรียบเทียบเห็นด้วย, กลุ่มอุตสาหกรรมเห็นด้วย');
  if (flow.market !== 'crypto') out.push('[HALAL] = ผ่านการคัดกรองธุรกิจเบื้องต้น (ยังไม่ตรวจอัตราส่วนหนี้/รายได้ดอกเบี้ย), [HALAL?] = น่าสงสัย ควรตรวจเพิ่ม ไม่ใช่คำวินิจฉัยทางศาสนา');
  out.push('ข้อมูลอ่านค่าเพื่อให้ข้อมูลเท่านั้น ไม่ใช่คำแนะนำการลงทุน');
  return out.join('\n');
}

export function assetText(a: FlowAsset, flow: Flow): string {
  const out: string[] = [];
  out.push(`${a.symbol} (${a.name}, ${a.sectorLabel}): ${pct(a.changePct)} ${flow.window.scope} ราคา ${px(a.price)}`);
  out.push(`ฝั่ง: ${a.side}${a.rank ? `, อันดับ #${a.rank}` : ''} Build-up: ${a.buildUp.label} ผ่านเกณฑ์ยืนยัน ${a.checksHeld} จาก ${a.checksCounted} ข้อ`);
  for (const c of a.checks) out.push(`  [${c.pass == null ? '-' : c.pass ? 'x' : ' '}] ${c.label}: ${c.note}`);
  out.push(`แนวรับ: ${a.support ? `${px(a.support.price)} (${pct(a.support.distancePct)}, ${a.support.kind === 'options' ? 'กำแพง put' : 'ชั้นวอลุ่ม'})` : 'n/a'} แนวต้าน: ${a.resistance ? `${px(a.resistance.price)} (${pct(a.resistance.distancePct)}, ${a.resistance.kind === 'options' ? 'กำแพง call' : 'ชั้นวอลุ่ม'})` : 'n/a'}`);
  if (a.zone) out.push(`โซนที่มีผู้เล่นเข้ามาเพิ่ม: ${px(a.zone.low)} ถึง ${px(a.zone.high)}`);
  if (a.forecast) out.push(forecastText(a));
  if (a.oiChangePct != null) out.push(`Open Interest ${pct(a.oiChangePct)}${a.funding != null ? `, funding ${(a.funding * 100).toFixed(4)}%` : ''}${a.takerBuyShare != null ? `, taker ซื้อ ${(a.takerBuyShare * 100).toFixed(1)}%` : ''}.`);
  out.push(`HALAL: ${a.halal.status === 'halal' ? '' : a.halal.status === 'doubtful' ? 'น่าสงสัย: ' : 'ไม่ผ่าน: '}${a.halal.reason}`);
  if (a.rvol != null) out.push(`วอลุ่มสัมพัทธ์ ${a.rvol.toFixed(2)}x${a.callPutRatio != null ? `, วอลุ่ม call/put ${a.callPutRatio.toFixed(2)}` : ''}.`);
  return out.join('\n');
}

/** One line: the forecast range and the odds of touching the levels (not a direction call). */
export function forecastText(a: FlowAsset): string {
  const f = a.forecast;
  if (!f) return '';
  const odds = (p: number | null) => (p == null ? 'n/a' : `${Math.round(p * 100)}%`);
  return `กรอบคาดการณ์ (${f.label}, จากความผันผวน ไม่ใช่การทายทิศทาง): ±${f.movePct}% → ${px(f.low)} ถึง ${px(f.high)} (~68%), ${px(f.low95)} ถึง ${px(f.high95)} (~95%) · โอกาสแตะแนวรับ ${odds(f.touchSupport)} แนวต้าน ${odds(f.touchResistance)}`;
}
