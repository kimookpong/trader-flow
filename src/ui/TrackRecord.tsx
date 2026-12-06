import { useEffect, useRef, useState } from 'react';
import { buildUpLabel, FEW, pct, sideLabel, trackText, type TouchScore, type TrackGroup, type TrackRecord as Track } from '../model/track';

const signed = (v: number | null) => (v == null ? '—' : `${v > 0 ? '+' : ''}${v.toFixed(2)}%`);
const thaiDate = (d: string | null) => (d ? new Date(`${d}T12:00:00Z`).toLocaleDateString('th-TH', { day: 'numeric', month: 'short', timeZone: 'UTC' }) : '—');

/** A share against the share it should be, as a bar with a target mark. */
function Meter({ label, value, target, n }: { label: string; value: number | null; target: number; n: number }) {
  const off = value == null ? null : value - target;
  const tone = off == null || n < FEW ? 'muted' : Math.abs(off) <= 0.05 ? 'good' : Math.abs(off) <= 0.12 ? 'fair' : 'poor';
  return (
    <div className={`meter ${tone}`}>
      <div className="mhead"><span>{label}</span><b>{pct(value)}</b><em>เป้า {pct(target)} · {n.toLocaleString()} ครั้ง{n < FEW ? ' · ตัวอย่างน้อย' : ''}</em></div>
      <div className="mbar" aria-hidden="true">
        <i className="fill" style={{ width: pct(value ?? 0, 1) }} />
        <i className="target" style={{ left: pct(target, 1) }} />
      </div>
    </div>
  );
}

function Touch({ title, s }: { title: string; s: TouchScore | null }) {
  if (!s?.n) return <div><h4>{title}</h4><p className="hint">ยังไม่มีข้อมูล จะเริ่มมีหลังรอบซื้อขายถัดไปปิดตลาด</p></div>;
  return (
    <div>
      <h4>{title} <em>{s.n.toLocaleString()} ครั้ง{s.n < FEW ? ' · ตัวอย่างน้อย' : ''}</em></h4>
      <table className="ttable">
        <thead><tr><th>โอกาสที่บอก</th><th>จำนวน</th><th>เฉลี่ยที่บอก</th><th>แตะจริง</th></tr></thead>
        <tbody>
          {s.buckets.map(b => (
            <tr key={b.from}><td>{pct(b.from)}–{pct(b.to)}</td><td>{b.n}</td><td>{pct(b.predicted)}</td><td><b>{pct(b.actual)}</b></td></tr>
          ))}
          <tr className="sum"><td>รวม</td><td>{s.n}</td><td>{pct(s.predicted)}</td><td><b>{pct(s.actual)}</b></td></tr>
        </tbody>
      </table>
    </div>
  );
}

function Groups({ title, rows, label, bench }: { title: string; rows: TrackGroup[]; label: (k: string) => string; bench: string }) {
  if (!rows.length) return null;
  return (
    <div>
      <h4>{title}</h4>
      <table className="ttable">
        <thead><tr><th></th><th>จำนวน</th><th>ไปต่อ</th><th>เฉลี่ย</th><th>เทียบ {bench}</th></tr></thead>
        <tbody>
          {rows.map(g => (
            <tr key={g.key} className={g.n < FEW ? 'few' : ''}>
              <td>{label(g.key)}</td><td>{g.n}</td><td><b>{pct(g.follow)}</b></td><td>{signed(g.avgMovePct)}</td><td>{signed(g.avgExcessPct)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** How the forecasts and readings of a stock market did, session after session. */
export function TrackRecord({ track, marketLabel, onClose }: { track: Track | null; marketLabel: string; onClose: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    const key = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', key);
    ref.current?.focus();
    return () => window.removeEventListener('keydown', key);
  }, [onClose]);

  const copy = async () => {
    if (!track) return;
    try { await navigator.clipboard.writeText(trackText(track)); setCopied(true); setTimeout(() => setCopied(false), 1800); } catch { /* ignore */ }
  };
  const f = track?.forecast;
  const s = track?.signals;

  return (
    <div className="overlay" onClick={onClose}>
      <div className="detail connect track" role="dialog" aria-label="ผลย้อนหลัง" tabIndex={-1} ref={ref} onClick={e => e.stopPropagation()}>
        <header>
          <div className="id">
            <h2>ผลย้อนหลัง</h2>
            <span className="nm">{marketLabel} · {track?.sessions ? `ให้คะแนน ${track.sessions} รอบ (${thaiDate(track.from)} → ${thaiDate(track.to)})` : 'ยังไม่มีรอบที่ให้คะแนน'}</span>
          </div>
          {track && <button className="btn" onClick={copy}>{copied ? 'คัดลอกแล้ว' : 'คัดลอกให้ AI'}</button>}
          <button className="close" onClick={onClose} aria-label="ปิด">×</button>
        </header>

        <p className="lede">หลังปิดตลาดทุกวัน ระบบบันทึกกรอบคาดการณ์และค่าที่อ่านได้ของทุกตัว แล้วเทียบกับสิ่งที่เกิดขึ้นจริงในรอบซื้อขายถัดไป</p>

        {!track || !f?.n ? (
          <p className="empty">ยังไม่มีผลให้ดู ระบบจะเริ่มให้คะแนนเมื่อรอบซื้อขายถัดไปปิดตลาด</p>
        ) : <>
          <section>
            <h3>กรอบคาดการณ์แม่นแค่ไหน</h3>
            <p className="hint">ถ้ากรอบถูกต้อง ราคาควรจบในกรอบ ~68% ประมาณ 68% ของครั้ง และในกรอบ ~95% ประมาณ 95% กรอบไม่รวม gap ข้ามคืน จึงวัดทั้งแบบในรอบเดียว (เปิด→ปิด) และแบบรวม gap</p>
            <div className="meters">
              <Meter label="ในรอบถัดไป (เปิด→ปิด) อยู่ในกรอบ ~68%" value={f.in68Intraday} target={0.68} n={f.nIntraday} />
              <Meter label="ในรอบถัดไป (เปิด→ปิด) อยู่ในกรอบ ~95%" value={f.in95Intraday} target={0.95} n={f.nIntraday} />
              <Meter label="รวม gap (ปิด→ปิด) อยู่ในกรอบ ~68%" value={f.in68} target={0.68} n={f.n} />
              <Meter label="รวม gap (ปิด→ปิด) อยู่ในกรอบ ~95%" value={f.in95} target={0.95} n={f.n} />
            </div>
            {f.bySession.length > 1 && (
              <table className="ttable">
                <thead><tr><th>รอบ</th><th>จำนวน</th><th>~68% (เปิด→ปิด)</th><th>~68% (รวม gap)</th><th>~95% (รวม gap)</th></tr></thead>
                <tbody>{f.bySession.slice(-10).reverse().map(r => (
                  <tr key={r.date}><td>{thaiDate(r.date)} → {thaiDate(r.next)}</td><td>{r.n}</td><td>{pct(r.in68Intraday)}</td><td>{pct(r.in68)}</td><td>{pct(r.in95)}</td></tr>
                ))}</tbody>
              </table>
            )}
          </section>

          <section>
            <h3>โอกาสแตะแนวรับ / แนวต้าน</h3>
            <p className="hint">ถ้าตัวเลขโอกาสถูกต้อง คอลัมน์ "แตะจริง" ควรใกล้กับ "เฉลี่ยที่บอก" ในทุกแถว</p>
            <div className="cols">
              <Touch title="แนวรับ" s={track.touch.support} />
              <Touch title="แนวต้าน" s={track.touch.resistance} />
            </div>
          </section>

          <section>
            <h3>สัญญาณไปต่อในรอบถัดไปไหม</h3>
            {s && s.bySide.length ? <>
              <p className="hint">"ไปต่อ" คือสัดส่วนที่รอบถัดไป (ปิด→ปิด) ไปทางเดียวกับสัญญาณ "เฉลี่ย" คือการเคลื่อนไหวเฉลี่ยในทิศของสัญญาณ (บวก = ไปต่อ) ไม่ได้ทดสอบเรื่องต้นทุนหรือจังหวะเข้าออก</p>
              <div className="cols">
                <Groups title="ตามฝั่ง" rows={s.bySide} label={sideLabel} bench={track.benchmark} />
                <Groups title="ตามเกณฑ์ยืนยันที่ผ่าน" rows={s.byChecks} label={k => `${k} ข้อ`} bench={track.benchmark} />
              </div>
              <Groups title="ตาม build-up" rows={s.byBuildUp} label={buildUpLabel} bench={track.benchmark} />
            </> : <p className="empty">ยังไม่มีสัญญาณที่ให้คะแนนได้ จะเริ่มมีหลังรอบซื้อขายถัดไปปิดตลาด</p>}
          </section>
        </>}

        <footer>ผลในอดีตไม่ได้รับประกันผลในอนาคต · เป็นเพียงข้อมูลอ่านค่า ไม่ใช่คำแนะนำการลงทุน{track ? ` · อัปเดต ${new Date(track.updatedAt).toLocaleString('th-TH', { dateStyle: 'medium', timeStyle: 'short' })}` : ''}</footer>
      </div>
    </div>
  );
}
