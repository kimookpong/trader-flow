/**
 * US sectors: the 11 GICS sectors the S&P 500 is split into, plus two groups
 * of our own for the index ETFs and for popular names outside the index.
 */
export interface UsSector {
  id: string;
  label: string;
  gics?: string;
}

export const US_SECTORS: UsSector[] = [
  { id: 'tech', label: 'เทคโนโลยี', gics: 'Information Technology' },
  { id: 'comm', label: 'สื่อสาร', gics: 'Communication Services' },
  { id: 'discretionary', label: 'สินค้าฟุ่มเฟือย', gics: 'Consumer Discretionary' },
  { id: 'staples', label: 'สินค้าจำเป็น', gics: 'Consumer Staples' },
  { id: 'financials', label: 'การเงิน', gics: 'Financials' },
  { id: 'health', label: 'สุขภาพ', gics: 'Health Care' },
  { id: 'industrials', label: 'อุตสาหกรรม', gics: 'Industrials' },
  { id: 'energy', label: 'พลังงาน', gics: 'Energy' },
  { id: 'materials', label: 'วัสดุ', gics: 'Materials' },
  { id: 'utilities', label: 'สาธารณูปโภค', gics: 'Utilities' },
  { id: 'realestate', label: 'อสังหาริมทรัพย์', gics: 'Real Estate' },
  { id: 'etf', label: 'ETF ดัชนี' },
  { id: 'popular', label: 'ยอดนิยม (นอก S&P)' },
];

export const sectorIdFromGics = (gics: string): string | null =>
  US_SECTORS.find(s => s.gics?.toLowerCase() === gics.trim().toLowerCase())?.id ?? null;

/** The index ETFs on the US board. SPY is the benchmark every name is compared with. */
export const US_ETFS: Array<[symbol: string, name: string]> = [
  ['SPY', 'S&P 500 ETF'],
  ['QQQ', 'Nasdaq 100 ETF'],
  ['DIA', 'Dow Jones ETF'],
  ['IWM', 'Russell 2000 ETF'],
];

/**
 * Popular names traders follow that are not in the S&P 500. They sit in their
 * own "Popular" group and appear under the "All" universe. Edit freely, or set
 * your own list in flow.config.json. A name that joins the index moves to its
 * S&P 500 sector automatically.
 */
export const US_POPULAR: Array<[symbol: string, name: string]> = [
  ['MSTR', 'Strategy'],
  ['TSM', 'TSMC'],
  ['ARM', 'Arm Holdings'],
  ['ASML', 'ASML'],
  ['SHOP', 'Shopify'],
  ['SOFI', 'SoFi'],
  ['HIMS', 'Hims & Hers'],
  ['RKLB', 'Rocket Lab'],
  ['IONQ', 'IonQ'],
  ['CRWV', 'CoreWeave'],
  ['IREN', 'IREN'],
  ['MARA', 'MARA Holdings'],
  ['RIOT', 'Riot Platforms'],
  ['IBIT', 'iShares Bitcoin ETF'],
];

/** Thai sectors (the SET groupings, merged a little for the SET50). */
export const TH_SECTORS: UsSector[] = [
  { id: 'energy', label: 'พลังงานและสาธารณูปโภค' },
  { id: 'bank', label: 'ธนาคาร' },
  { id: 'finance', label: 'เงินทุนและหลักทรัพย์' },
  { id: 'insurance', label: 'ประกัน' },
  { id: 'commerce', label: 'พาณิชย์' },
  { id: 'food', label: 'อาหารและเครื่องดื่ม' },
  { id: 'health', label: 'บริการสุขภาพ' },
  { id: 'ict', label: 'สื่อสารและเทคโนโลยี' },
  { id: 'electronics', label: 'ชิ้นส่วนอิเล็กทรอนิกส์' },
  { id: 'property', label: 'อสังหาริมทรัพย์' },
  { id: 'transport', label: 'ขนส่งและโลจิสติกส์' },
  { id: 'materials', label: 'วัสดุและบรรจุภัณฑ์' },
  { id: 'chemicals', label: 'ปิโตรเคมีและเคมีภัณฑ์' },
  { id: 'media', label: 'สื่อและสิ่งพิมพ์' },
  { id: 'tourism', label: 'ท่องเที่ยวและสันทนาการ' },
  { id: 'construction', label: 'บริการก่อสร้าง' },
  { id: 'agri', label: 'ธุรกิจเกษตร' },
  { id: 'professional', label: 'บริการเฉพาะทาง' },
  { id: 'personal', label: 'ผลิตภัณฑ์ส่วนบุคคลและยา' },
  { id: 'fashion', label: 'แฟชั่น' },
  { id: 'etf', label: 'ดัชนี' },
];
