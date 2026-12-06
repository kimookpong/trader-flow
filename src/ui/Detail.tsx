import { useEffect, useRef } from 'react';
import type { Flow, FlowAsset } from '../model/flow';
import { Candles } from './Candles';
import { compact, compactUsd, price, signedPct, signedPrice } from './format';
import { HALAL_CAVEAT } from '../data/halal';
import { HalalBadge } from './HalalBadge';
import { ForecastBox } from './ForecastBox';
import type { TrackRecord } from '../model/track';

interface Props {
  flow: Flow;
  asset: FlowAsset;
  onClose: () => void;
  timeZone?: string;
  track?: TrackRecord | null;
}

export function Detail({ flow, asset: a, onClose, timeZone, track }: Props) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const key = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', key);
    ref.current?.focus();
    return () => window.removeEventListener('keydown', key);
  }, [onClose]);

  const sc = a.side === 'bullish' ? 'bull' : a.side === 'bearish' ? 'bear' : 'flat';
  const isCrypto = flow.market === 'crypto';
  const sideWord = a.side === 'bullish' ? 'ขาขึ้น' : a.side === 'bearish' ? 'ขาลง' : 'ราคานิ่ง';
  const levelKind = a.support?.kind ?? a.resistance?.kind;

  return (
    <div className="overlay" onClick={onClose}>
      <div className={`detail side-${sc}`} role="dialog" aria-label={`รายละเอียด ${a.symbol}`} tabIndex={-1} ref={ref} onClick={e => e.stopPropagation()}>
        <header>
          <div className="id">
            <h2>{a.symbol}</h2>
            <span className="nm">{a.name} · {a.sectorLabel}</span>
          </div>
          <div className="quote">
            <span className="pct">{signedPct(a.changePct)}</span>
            <span className="px">{price(a.price)} <em>{signedPrice(a.price - a.base)}</em></span>
          </div>
          <span className={`badge ${sc}`}>{sideWord}</span>
          <button className="close" onClick={onClose} aria-label="ปิด">×</button>
        </header>

        <p className="lede">
          {a.side === 'rangebound'
            ? <>เคลื่อนไหวไม่ถึง ±{flow.window.floor}% {flow.window.scope} จึงอยู่ที่แถบศูนย์</>
            : <>{a.buildUp.label} {flow.window.scope} · อันดับ <b>#{a.rank}</b> จาก {a.side === 'bullish' ? flow.bullish.length : flow.bearish.length} ตัวฝั่ง{a.side === 'bullish' ? 'ขาขึ้น' : 'ขาลง'} · ผ่านเกณฑ์ยืนยัน <b>{a.checksHeld} จาก {a.checksCounted}</b> ข้อ</>}
        </p>

        <div className="chartbox">
          <Candles candles={a.candles} width={700} height={250} max={96} support={a.support} resistance={a.resistance} zone={a.zone} detailed timeZone={timeZone} />
          <div className="legend">
            <span><i className="sw sup" />แนวรับ {levelKind === 'options' ? '(กำแพง put)' : levelKind === 'volume' ? '(ชั้นวอลุ่ม)' : ''}</span>
            <span><i className="sw res" />แนวต้าน {levelKind === 'options' ? '(กำแพง call)' : levelKind === 'volume' ? '(ชั้นวอลุ่ม)' : ''}</span>
            {a.zone && <span><i className="sw zone" />โซน: จุดที่{isCrypto ? ' Open Interest เพิ่มมากที่สุด' : 'มีวอลุ่มซื้อขายมากที่สุด'}ไปทางเดียวกับราคา</span>}
          </div>
        </div>

        <ForecastBox asset={a} track={track} />

        <div className={`halalbox ${a.halal.status}`}>
          <HalalBadge info={a.halal} />
          <div><span>{a.halal.reason}</span><em>{HALAL_CAVEAT}</em></div>
        </div>

        <div className="cols">
          <section>
            <h3>ทำไมจึงอยู่อันดับนี้</h3>
            <ul className="checks">
              {a.checks.map(c => (
                <li key={c.id} className={c.pass == null ? 'na' : c.pass ? 'ok' : 'no'}>
                  <i>{c.pass == null ? '–' : c.pass ? '✓' : '✕'}</i>
                  <div><b>{c.label}</b><span>{c.note}</span></div>
                </li>
              ))}
            </ul>
          </section>
          <section>
            <h3>ตัวเลขอ่านค่า</h3>
            <dl className="stats">
              <dt>Build-up</dt><dd>{a.buildUp.label}</dd>
              {isCrypto ? <>
                <dt>Open Interest</dt><dd>{compactUsd(a.oiValue)} <em>{signedPct(a.oiChangePct)}</em></dd>
                <dt>Funding rate</dt><dd>{a.funding == null ? '—' : `${(a.funding * 100).toFixed(4)}%`}</dd>
                <dt>Taker ซื้อ</dt><dd>{a.takerBuyShare == null ? '—' : `${(a.takerBuyShare * 100).toFixed(1)}% ของวอลุ่ม`}</dd>
              </> : <>
                <dt>วอลุ่มสัมพัทธ์</dt><dd>{a.rvol == null ? '—' : `${a.rvol.toFixed(2)}×`}</dd>
                <dt>วอลุ่ม Call / Put</dt><dd>{a.callPutRatio == null ? '—' : a.callPutRatio.toFixed(2)}</dd>
                <dt>วอลุ่ม (ช่วงนี้)</dt><dd>{compact(a.candles.reduce((s, c) => s + c.v, 0))}</dd>
              </>}
              <dt>แนวรับ</dt><dd>{a.support ? <>{price(a.support.price)} <em>{signedPct(a.support.distancePct)}</em></> : '—'}</dd>
              <dt>แนวต้าน</dt><dd>{a.resistance ? <>{price(a.resistance.price)} <em>{signedPct(a.resistance.distancePct)}</em></> : '—'}</dd>
              <dt>โซน</dt><dd>{a.zone ? `${price(a.zone.low)} – ${price(a.zone.high)}` : '—'}</dd>
              <dt>กลุ่ม</dt><dd>{a.sectorLabel}</dd>
            </dl>
          </section>
        </div>
        <footer>เป็นเพียงข้อมูลอ่านค่า ไม่ใช่คำแนะนำการลงทุน · {flow.source}{flow.note ? ` · ${flow.note}` : ''}.</footer>
      </div>
    </div>
  );
}
