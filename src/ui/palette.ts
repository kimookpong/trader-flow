/**
 * The colours, in one place. They are written to CSS variables for the page,
 * and passed to the SVG as presentation attributes, so a saved image (which
 * cannot see the stylesheet) looks exactly like the screen.
 */
export type Theme = 'light' | 'dark';

export interface Palette {
  bg: string;
  panel: string;
  panel2: string;
  ink: string;
  ink2: string;
  muted: string;
  line: string;
  line2: string;
  grid: string;
  bull: string;
  bullInk: string;
  bullLine: string;
  bullSoft: string;
  bullRgb: string;
  bear: string;
  bearInk: string;
  bearLine: string;
  bearSoft: string;
  bearRgb: string;
  flat: string;
  bench: string;
  shadow: string;
  shadowHot: string;
}

export const PALETTES: Record<Theme, Palette> = {
  light: {
    bg: '#eaf0f7', panel: '#ffffff', panel2: '#f3f7fc', ink: '#0a1a2f', ink2: '#2f4160', muted: '#6b7c95',
    line: '#d9e2ee', line2: '#e8eef6', grid: '#e2e9f2',
    bull: '#0d9488', bullInk: '#0b756b', bullLine: '#14b8a6', bullSoft: '#e0f5f2', bullRgb: '13 148 136',
    bear: '#e11d48', bearInk: '#be123c', bearLine: '#f43f5e', bearSoft: '#fdecf0', bearRgb: '225 29 72',
    flat: '#94a3b8', bench: '#d97706',
    shadow: '0 1px 2px rgba(10, 26, 47, 0.05), 0 2px 8px rgba(10, 26, 47, 0.05)', shadowHot: '0 6px 24px rgba(10, 26, 47, 0.18)',
  },
  dark: {
    bg: '#050b17', panel: '#0b1424', panel2: '#0f1a2e', ink: '#e6eefb', ink2: '#b6c4dc', muted: '#7487a6',
    line: '#1a2942', line2: '#132038', grid: '#12203a',
    bull: '#2dd4bf', bullInk: '#5eead4', bullLine: '#2dd4bf', bullSoft: '#08241f', bullRgb: '45 212 191',
    bear: '#fb7185', bearInk: '#fda4af', bearLine: '#fb7185', bearSoft: '#2b1019', bearRgb: '251 113 133',
    flat: '#55688a', bench: '#fbbf24',
    shadow: '0 1px 2px rgba(0, 0, 0, 0.45)', shadowHot: '0 8px 30px rgba(0, 0, 0, 0.65)',
  },
};

const VARS: Array<[keyof Palette, string]> = [
  ['bg', '--bg'], ['panel', '--panel'], ['panel2', '--panel-2'], ['ink', '--ink'], ['ink2', '--ink-2'], ['muted', '--muted'],
  ['line', '--line'], ['line2', '--line-2'], ['grid', '--grid'],
  ['bull', '--bull'], ['bullInk', '--bull-ink'], ['bullLine', '--bull-line'], ['bullSoft', '--bull-soft'], ['bullRgb', '--bull-tile'],
  ['bear', '--bear'], ['bearInk', '--bear-ink'], ['bearLine', '--bear-line'], ['bearSoft', '--bear-soft'], ['bearRgb', '--bear-tile'],
  ['flat', '--flat'], ['bench', '--bench'], ['shadow', '--shadow'], ['shadowHot', '--shadow-hot'],
];

export function applyTheme(theme: Theme) {
  const root = document.documentElement;
  const p = PALETTES[theme];
  root.dataset.theme = theme;
  root.style.colorScheme = theme;
  for (const [key, name] of VARS) root.style.setProperty(name, p[key]);
}

export const FONT = "Geist, 'Noto Sans Thai', 'Leelawadee UI', Tahoma, ui-sans-serif, system-ui, -apple-system, 'Segoe UI', sans-serif";
export const MONO = "'Geist Mono', ui-monospace, SFMono-Regular, Menlo, monospace";

export const sideColor = (p: Palette, side: 'bullish' | 'bearish' | 'rangebound') => (side === 'bullish' ? p.bullLine : side === 'bearish' ? p.bearLine : p.flat);
export const sideInk = (p: Palette, side: 'bullish' | 'bearish' | 'rangebound') => (side === 'bullish' ? p.bullInk : side === 'bearish' ? p.bearInk : p.muted);
