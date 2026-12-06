import type { AssetSeries, MarketId } from './types';
import overrides from './halalOverrides.json';

/**
 * HALAL tag: a first screen of each name against the usual Shariah business
 * rules (the approach used by S&P Shariah, Dow Jones Islamic and AAOIFI):
 *
 *   1. Business activity. Companies whose main business is interest-based
 *      finance, conventional insurance, alcohol, tobacco, gambling, pork or
 *      adult entertainment do not pass. Weapons, media, hotels and similar
 *      mixed businesses are flagged "doubtful".
 *   2. Financial ratios (debt, cash and interest income against market value).
 *      NOT checked here: the free data sources do not carry balance sheets.
 *
 * So "halal" below means "passes the business screen", not "certified". It is
 * not a fatwa. Check any name you plan to hold against a certified list
 * (for example Musaffa, Zoya, S&P Shariah or Dow Jones Islamic) and with a
 * scholar you trust.
 *
 * Edit src/data/halalOverrides.json to correct or add names.
 */
export type HalalStatus = 'halal' | 'doubtful' | 'haram';

export interface HalalInfo {
  status: HalalStatus;
  reason: string;
  /** Where the answer came from. */
  basis: 'override' | 'industry' | 'sector' | 'group' | 'crypto';
}

export const HALAL_LABEL: Record<HalalStatus, string> = {
  halal: 'HALAL',
  doubtful: 'น่าสงสัย',
  haram: 'ไม่ผ่าน',
};

export const HALAL_CAVEAT =
  'HALAL ในที่นี้หมายถึง "ผ่านการคัดกรองธุรกิจเบื้องต้น" เท่านั้น ยังไม่ได้ตรวจอัตราส่วนหนี้สิน เงินสด และรายได้ดอกเบี้ย และไม่ใช่คำวินิจฉัยทางศาสนา ควรตรวจกับรายชื่อที่ได้รับรอง (เช่น Musaffa, Zoya, S&P Shariah) และผู้รู้ที่คุณเชื่อถือก่อนตัดสินใจ';

const PASS = 'ผ่านการคัดกรองธุรกิจเบื้องต้น: ธุรกิจหลักไม่อยู่ในกลุ่มต้องห้าม (ยังไม่ได้ตรวจอัตราส่วนหนี้และรายได้ดอกเบี้ย)';

/** Sub-industry (GICS) rules, first match wins. Text is matched in lower case. */
const INDUSTRY: Array<[match: string, status: Exclude<HalalStatus, 'halal'>, reason: string]> = [
  ['distillers', 'haram', 'ผลิต/จำหน่ายเครื่องดื่มแอลกอฮอล์'],
  ['brewers', 'haram', 'ผลิต/จำหน่ายเครื่องดื่มแอลกอฮอล์'],
  ['tobacco', 'haram', 'ผลิต/จำหน่ายผลิตภัณฑ์ยาสูบ'],
  ['casinos', 'haram', 'ธุรกิจคาสิโนและการพนัน'],
  ['insurance brokers', 'doubtful', 'นายหน้าประกัน: รายได้มาจากค่าธรรมเนียมของประกันแบบดั้งเดิม ควรตรวจเพิ่ม'],
  ['insurance', 'haram', 'ประกันแบบดั้งเดิม (มีองค์ประกอบดอกเบี้ย/ความไม่แน่นอน)'],
  ['banks', 'haram', 'ธนาคารแบบดั้งเดิม: รายได้หลักมาจากดอกเบี้ย'],
  ['investment banking', 'haram', 'วาณิชธนกิจ/นายหน้า: รายได้เกี่ยวกับดอกเบี้ยและมาร์จิ้น'],
  ['consumer finance', 'haram', 'สินเชื่อผู้บริโภค: รายได้หลักมาจากดอกเบี้ย'],
  ['mortgage', 'haram', 'สินเชื่อจำนอง: รายได้หลักมาจากดอกเบี้ย'],
  ['thrifts', 'haram', 'ธนาคารออมทรัพย์: รายได้หลักมาจากดอกเบี้ย'],
  ['asset management', 'doubtful', 'บริหารสินทรัพย์/ธนาคารผู้รับฝาก: รายได้ปนกับธุรกิจดอกเบี้ย ควรตรวจเพิ่ม'],
  ['multi-sector holdings', 'doubtful', 'บริษัทโฮลดิ้งที่มีธุรกิจการเงินและประกันเป็นส่วนใหญ่'],
  ['financial exchanges', 'doubtful', 'ตลาด/ข้อมูลการเงิน: รายได้บางส่วนเกี่ยวกับดอกเบี้ยและอนุพันธ์'],
  ['transaction & payment', 'doubtful', 'ระบบชำระเงิน: มีรายได้จากสินเชื่อ/ดอกเบี้ยบางส่วน ควรตรวจเพิ่ม'],
  ['managed health care', 'doubtful', 'ประกันสุขภาพ: เป็นรูปแบบประกันแบบดั้งเดิม'],
  ['aerospace & defense', 'doubtful', 'อาจมีรายได้จากอาวุธ/การป้องกันประเทศ ควรตรวจสัดส่วน'],
  ['movies & entertainment', 'doubtful', 'สื่อบันเทิง: เนื้อหาบางส่วนอาจไม่เหมาะสม ควรตรวจสัดส่วน'],
  ['broadcasting', 'doubtful', 'สื่อกระจายเสียง: เนื้อหาบางส่วนอาจไม่เหมาะสม ควรตรวจสัดส่วน'],
  ['cable & satellite', 'doubtful', 'สื่อ/เคเบิล: เนื้อหาบางส่วนอาจไม่เหมาะสม ควรตรวจสัดส่วน'],
  ['hotels', 'doubtful', 'โรงแรม/ท่องเที่ยว: อาจมีรายได้จากแอลกอฮอล์หรือคาสิโน ควรตรวจสัดส่วน'],
  ['hotel & resort reits', 'doubtful', 'REIT โรงแรม: ผู้เช่าอาจเกี่ยวกับแอลกอฮอล์/คาสิโน'],
  ['packaged foods', 'doubtful', 'อาหารแปรรูป: บางบริษัทมีเนื้อหมูหรือผลิตภัณฑ์ไม่ฮาลาล'],
];

/** Used only when a name has no sub-industry (for example the demo market). */
const SECTOR: Record<string, [Exclude<HalalStatus, 'halal'>, string] | null> = {
  financials: ['haram', 'กลุ่มการเงิน: รายได้ส่วนใหญ่เกี่ยวกับดอกเบี้ยหรือประกันแบบดั้งเดิม'],
  popular: ['doubtful', 'ยังไม่มีข้อมูลธุรกิจของหุ้นตัวนี้ ควรตรวจเพิ่ม'],
};

const CRYPTO_NOTE = 'ซื้อขายผ่านฟิวเจอร์ส Perpetual ซึ่งมี leverage และ funding rate (มีลักษณะคล้ายดอกเบี้ย) นักวิชาการส่วนใหญ่ไม่อนุญาต ส่วนตัวเหรียญเองมีความเห็นต่างกัน';

type Override = [HalalStatus] | [HalalStatus, string];
const OVERRIDES = overrides as unknown as Record<string, Override | string>;

export type HalalInput = Pick<AssetSeries, 'symbol' | 'sector' | 'sub' | 'group'>;

export function halalOf(a: HalalInput, market: MarketId): HalalInfo {
  const key = market === 'crypto' ? `crypto:${a.symbol}` : market === 'th' ? `th:${a.symbol}` : a.symbol;
  const o = OVERRIDES[key];
  if (Array.isArray(o)) return { status: o[0], reason: o[1] ?? PASS, basis: 'override' };

  if (market === 'crypto') return { status: 'haram', reason: CRYPTO_NOTE, basis: 'crypto' };

  if (a.group === 'etf') return { status: 'doubtful', reason: 'กองทุนดัชนี: ถือบริษัททั้งที่ผ่านและไม่ผ่าน (เช่น ธนาคาร ประกัน)', basis: 'group' };

  const sub = a.sub?.toLowerCase();
  if (sub) {
    const hit = INDUSTRY.find(([m]) => sub.includes(m));
    if (hit) return { status: hit[1], reason: hit[2], basis: 'industry' };
    return { status: 'halal', reason: PASS, basis: 'industry' };
  }
  const bySector = SECTOR[a.sector];
  if (bySector) return { status: bySector[0], reason: bySector[1], basis: 'sector' };
  return { status: 'halal', reason: PASS, basis: 'sector' };
}
