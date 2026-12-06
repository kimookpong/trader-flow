import sp500 from './sp500.json';
import { US_ETFS, US_POPULAR } from './sectors';
import { CRYPTO_ASSETS } from './universe';
import { SET100 } from './set50';
import type { MarketId } from './types';

export interface SearchEntry { market: MarketId; symbol: string; name: string }

/** Every name the board can show, across all three markets, so search works from any tab. */
export const SEARCH_INDEX: SearchEntry[] = [
  ...(sp500.members as unknown as string[][]).map(m => ({ market: 'us' as const, symbol: m[0], name: m[1] })),
  ...[...US_ETFS, ...US_POPULAR].map(([symbol, name]) => ({ market: 'us' as const, symbol, name })),
  ...SET100.map(([symbol, name]) => ({ market: 'th' as const, symbol, name })),
  ...Object.entries(CRYPTO_ASSETS).map(([symbol, [name]]) => ({ market: 'crypto' as const, symbol, name })),
];
