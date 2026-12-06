import { useEffect, useRef, useState } from 'react';
import { MCP_URL, SKILL_MD_URL, SKILL_ZIP_URL } from '../config';

/** How to connect an AI assistant to the board over MCP: the connector URL and the steps per app. */
export function ConnectAi({ onClose }: { onClose: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const [copied, setCopied] = useState<string | null>(null);
  useEffect(() => {
    const key = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', key);
    ref.current?.focus();
    return () => window.removeEventListener('keydown', key);
  }, [onClose]);

  const copy = async (what: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(what);
      setTimeout(() => setCopied(c => (c === what ? null : c)), 1800);
    } catch { /* the text is selectable anyway */ }
  };
  const desktopJson = JSON.stringify({ mcpServers: { 'trader-flow': { command: 'npx', args: ['-y', 'mcp-remote', MCP_URL] } } }, null, 2);
  const claudeCode = `claude mcp add --transport http trader-flow ${MCP_URL}`;
  const skillInstall = `mkdir -p ~/.claude/skills && curl -sL ${SKILL_ZIP_URL} -o /tmp/trader-flow-skill.zip && unzip -o /tmp/trader-flow-skill.zip -d ~/.claude/skills`;

  return (
    <div className="overlay" onClick={onClose}>
      <div className="detail connect" role="dialog" aria-label="เชื่อมต่อกับ AI" tabIndex={-1} ref={ref} onClick={e => e.stopPropagation()}>
        <header>
          <div className="id">
            <h2>เชื่อมต่อกับ AI</h2>
            <span className="nm">ให้ Claude, Cursor หรือแอป AI ที่รองรับ MCP อ่านบอร์ดนี้ได้โดยตรง</span>
          </div>
          <button className="close" onClick={onClose} aria-label="ปิด">×</button>
        </header>

        <p className="lede">เพิ่ม URL นี้เป็น connector (MCP server แบบ remote) ไม่ต้องติดตั้งอะไร ไม่ต้องมี API key</p>
        <div className="copyrow">
          <code>{MCP_URL}</code>
          <button className="btn" onClick={() => copy('url', MCP_URL)}>{copied === 'url' ? 'คัดลอกแล้ว' : 'คัดลอก'}</button>
        </div>

        <div className="cols">
          <section>
            <h3>Claude (เว็บ / แอป)</h3>
            <ol className="steps">
              <li>Settings → Connectors → Add custom connector</li>
              <li>ตั้งชื่อ Trader Flow แล้ววาง URL ด้านบน</li>
              <li>ในแชตเปิด connector นี้ แล้วถามได้เลย</li>
            </ol>
            <h3>Claude Code</h3>
            <div className="copyrow small">
              <code>{claudeCode}</code>
              <button className="btn" onClick={() => copy('cc', claudeCode)}>{copied === 'cc' ? '✓' : 'คัดลอก'}</button>
            </div>
            <h3>Cursor และแอปที่ใช้ไฟล์ตั้งค่า</h3>
            <div className="copyrow small">
              <pre>{desktopJson}</pre>
              <button className="btn" onClick={() => copy('json', desktopJson)}>{copied === 'json' ? '✓' : 'คัดลอก'}</button>
            </div>
          </section>
          <section>
            <h3>สิ่งที่ AI ทำได้</h3>
            <ul className="tools">
              <li><b>get_market_board</b> สรุปภาพรวมตลาดและกลุ่มอุตสาหกรรม</li>
              <li><b>find_setups</b> คัดหุ้นหรือเหรียญตามฝั่ง build-up และเกณฑ์ยืนยัน</li>
              <li><b>get_symbol</b> อ่านรายละเอียดของตัวเดียวแบบครบ</li>
              <li><b>get_forecast</b> กรอบราคาคาดการณ์และโอกาสแตะแนวรับหรือแนวต้าน</li>
              <li><b>compare_symbols</b> เทียบหลายตัวพร้อมกัน</li>
              <li><b>get_track_record</b> ผลย้อนหลังของกรอบคาดการณ์และสัญญาณ</li>
              <li><b>get_status</b> ข้อมูลอัปเดตล่าสุดเมื่อไร</li>
            </ul>
            <h3>ลองถาม</h3>
            <ul className="tools">
              <li>"ตลาดหุ้นไทยวันนี้เงินไหลเข้ากลุ่มไหน"</li>
              <li>"หาหุ้น US ขาขึ้นที่ผ่านเกณฑ์ 4 ข้อขึ้นไปและเป็น HALAL"</li>
              <li>"กรอบราคาของ NVDA รอบถัดไปเป็นเท่าไร"</li>
            </ul>
          </section>
        </div>
        <section className="skillbox">
          <h3>Agent Skill</h3>
          <p>คู่มือให้ AI รู้ว่าจะอ่านบอร์ดอย่างไร: build-up, เกณฑ์ยืนยัน 5 ข้อ, แนวรับ/แนวต้าน, กรอบคาดการณ์ และขั้นตอนตอบคำถามที่พบบ่อย ใช้คู่กับ MCP ด้านบนแล้ว AI จะตอบได้แม่นและสม่ำเสมอขึ้น หรือใช้ลำพังก็ได้ (AI จะเรียก API สาธารณะแทน)</p>
          <div className="skillactions">
            <a className="btn" href={SKILL_ZIP_URL} download>ดาวน์โหลด trader-flow.zip</a>
            <a className="btn" href={SKILL_MD_URL} target="_blank" rel="noreferrer">ดู SKILL.md</a>
          </div>
          <div className="cols">
            <section>
              <h3>Claude (เว็บ / แอป)</h3>
              <ol className="steps">
                <li>ดาวน์โหลด trader-flow.zip</li>
                <li>Settings → Capabilities → Skills → Upload skill</li>
                <li>เปิดใช้ skill แล้วถามเรื่องตลาดได้เลย</li>
              </ol>
            </section>
            <section>
              <h3>Claude Code</h3>
              <div className="copyrow small">
                <code>{skillInstall}</code>
                <button className="btn" onClick={() => copy('skill', skillInstall)}>{copied === 'skill' ? '✓' : 'คัดลอก'}</button>
              </div>
            </section>
          </div>
        </section>

        <footer>เป็นเพียงข้อมูลอ่านค่า ไม่ใช่คำแนะนำการลงทุน · ข้อมูลหุ้นอัปเดตทุกชั่วโมงระหว่างเวลาซื้อขาย จันทร์–ศุกร์</footer>
      </div>
    </div>
  );
}
