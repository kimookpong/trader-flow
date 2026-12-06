import type { FlowAsset } from '../model/flow';
import { price } from './format';

/** The forecast range as a bar: 95% band, 68% band, the price now, and the levels that fall inside. */
export function ForecastBox({ asset: a }: { asset: FlowAsset }) {
  const f = a.forecast;
  if (!f) return null;
  const lo = f.low95;
  const hi = f.high95;
  const at = (v: number) => `${Math.min(100, Math.max(0, ((v - lo) / (hi - lo)) * 100))}%`;
  const inside = (v: number | undefined) => v != null && v > lo && v < hi;
  const odds = (p: number | null) => (p == null ? '—' : `${Math.round(p * 100)}%`);
  return (
    <section className="forecast">
      <h3>กรอบคาดการณ์ <span>{f.label}</span></h3>
      <div className="fbar" aria-hidden="true">
        <i className="b95" />
        <i className="b68" style={{ left: at(f.low), width: `calc(${at(f.high)} - ${at(f.low)})` }} />
        {inside(a.support?.price) && <i className="lvl sup" style={{ left: at(a.support!.price) }} />}
        {inside(a.resistance?.price) && <i className="lvl res" style={{ left: at(a.resistance!.price) }} />}
        <i className="now" style={{ left: at(a.price) }} />
      </div>
      <div className="fscale"><span>{price(f.low95)}</span><span>{price(f.low)}</span><b>{price(a.price)}</b><span>{price(f.high)}</span><span>{price(f.high95)}</span></div>
      <dl className="stats">
        <dt>เคลื่อนไหวปกติ (1σ)</dt><dd>±{f.movePct.toFixed(2)}%</dd>
        <dt>กรอบ ~68%</dt><dd>{price(f.low)} – {price(f.high)}</dd>
        <dt>กรอบ ~95%</dt><dd>{price(f.low95)} – {price(f.high95)}</dd>
        <dt>โอกาสแตะแนวรับ</dt><dd>{odds(f.touchSupport)}</dd>
        <dt>โอกาสแตะแนวต้าน</dt><dd>{odds(f.touchResistance)}</dd>
      </dl>
      <p className="fnote">คำนวณจากความผันผวนของแท่ง 5 นาทีล่าสุด {f.sample} แท่ง บอกว่าราคาน่าจะแกว่งได้ไกลแค่ไหน ไม่ได้ทายว่าจะขึ้นหรือลง{a.forecast!.horizon !== '4h' ? ' และไม่รวม gap ข้ามคืน' : ''}</p>
    </section>
  );
}
