import { describe, expect, it } from 'vitest';
import { halalOf } from './halal';

const us = (symbol: string, sector: string, sub?: string, group: 'sp500' | 'etf' | 'popular' = 'sp500') => halalOf({ symbol, sector, sub, group }, 'us').status;

describe('HALAL business screen', () => {
  it('passes ordinary operating businesses', () => {
    expect(us('AAPL', 'tech', 'Technology Hardware, Storage & Peripherals')).toBe('halal');
    expect(us('XOM', 'energy', 'Integrated Oil & Gas')).toBe('halal');
  });
  it('rejects interest, alcohol, tobacco and gambling', () => {
    expect(us('JPM', 'financials', 'Diversified Banks')).toBe('haram');
    expect(us('MET', 'financials', 'Life & Health Insurance')).toBe('haram');
    expect(us('STZ', 'staples', 'Distillers & Vintners')).toBe('haram');
    expect(us('MO', 'staples', 'Tobacco')).toBe('haram');
    expect(us('MGM', 'discretionary', 'Casinos & Gaming')).toBe('haram');
  });
  it('flags mixed businesses as doubtful', () => {
    expect(us('LMT', 'industrials', 'Aerospace & Defense')).toBe('doubtful');
    expect(us('V', 'financials', 'Transaction & Payment Processing Services')).toBe('doubtful');
    expect(us('SPY', 'etf', undefined, 'etf')).toBe('doubtful');
  });
  it('lets the overrides file win', () => {
    expect(us('HRL', 'staples', 'Packaged Foods & Meats')).toBe('haram');
    expect(us('TSM', 'popular', undefined, 'popular')).toBe('halal');
  });
  it('never calls a crypto perpetual halal', () => {
    expect(halalOf({ symbol: 'BTC', sector: 'majors' }, 'crypto').status).toBe('haram');
  });
});
