export type ThemeMode = 'dark' | 'light' | 'system';
export type PaletteMode = 'default' | 'preset' | 'custom';
export type SurfaceStyle = 'tinted' | 'neutral';

export type ThemeVars = Record<
  | '--bg'
  | '--panel'
  | '--card'
  | '--card-soft'
  | '--text'
  | '--muted'
  | '--faint'
  | '--accent'
  | '--accent-fg'
  | '--rank'
  | '--line',
  string
>;

export interface AppearanceSettings {
  theme: ThemeMode;
  palette: PaletteMode;
  presetId: string;
  customDark: string;
  customLight: string;
  surfaceStyle: SurfaceStyle;
  customFavicon: string | null;
  /** Cached resolved CSS tokens read pre-paint by index.html to avoid FOUC. */
  resolvedVars?: { dark: ThemeVars; light: ThemeVars };
}

export interface ThemePreset {
  id: string;
  name: string;
  dark: string;
  light: string;
}

export const APPEARANCE_KEY = 'ritsu_appearance_v1';
export const DEFAULT_ACCENT = '#5df3ff';
export const DEFAULT_LIGHT_ACCENT = '#088395';

export const THEME_PRESETS: readonly ThemePreset[] = [
  { id: 'cyan', name: 'Ritsu Cyan', dark: '#5df3ff', light: '#088395' },
  { id: 'rose', name: 'Rose', dark: '#ff7eb6', light: '#c22567' },
  { id: 'mint', name: 'Mint', dark: '#6eeb5e', light: '#1e7f24' },
  { id: 'amber', name: 'Amber', dark: '#ffca5f', light: '#a66200' },
  { id: 'lavender', name: 'Lavender', dark: '#b89cff', light: '#6441d6' },
  { id: 'crimson', name: 'Crimson', dark: '#ff7575', light: '#c62828' },
  { id: 'ocean', name: 'Ocean', dark: '#6cb8ff', light: '#0b63c7' },
  { id: 'slate', name: 'Slate', dark: '#94a3b8', light: '#475569' },
] as const;

export const DEFAULT_APPEARANCE: AppearanceSettings = {
  theme: 'dark',
  palette: 'default',
  presetId: 'cyan',
  customDark: DEFAULT_ACCENT,
  customLight: DEFAULT_LIGHT_ACCENT,
  surfaceStyle: 'tinted',
  customFavicon: null,
};

export const DEFAULT_DARK_VARS: ThemeVars = {
  '--bg': '#081625',
  '--panel': '#102338',
  '--card': '#13304f',
  '--card-soft': 'rgba(19, 48, 79, 0.7)',
  '--text': '#e6f3f4',
  '--muted': '#aabed0',
  '--faint': '#92a9bf',
  '--accent': '#5df3ff',
  '--accent-fg': '#081625',
  '--rank': '#7ed8fa',
  '--line': 'rgba(230, 243, 244, 0.16)',
};

export const DEFAULT_LIGHT_VARS: ThemeVars = {
  '--bg': '#eef4fa',
  '--panel': '#ffffff',
  '--card': '#d9e6f4',
  '--card-soft': 'rgba(217, 230, 244, 0.78)',
  '--text': '#0b1c2c',
  '--muted': '#455e76',
  '--faint': '#4b6178',
  '--accent': '#066d7d',
  '--accent-fg': '#ffffff',
  '--rank': '#0a5fa3',
  '--line': 'rgba(11, 28, 44, 0.16)',
};

const THEME_VAR_KEYS = Object.keys(DEFAULT_DARK_VARS) as Array<keyof ThemeVars>;
const HEX_RE = /^#[0-9a-fA-F]{6}$/;

function isHex(v: unknown): v is string {
  return typeof v === 'string' && HEX_RE.test(v);
}

function hexToRgb(hex: string): [number, number, number] {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function rgbToHex(r: number, g: number, b: number): string {
  const c = (x: number) => Math.max(0, Math.min(255, Math.round(x))).toString(16).padStart(2, '0');
  return `#${c(r)}${c(g)}${c(b)}`;
}

function rgbToHsl(r: number, g: number, b: number): [number, number, number] {
  const rn = r / 255;
  const gn = g / 255;
  const bn = b / 255;
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  const l = (max + min) / 2;
  if (max === min) return [0, 0, l];
  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  let h: number;
  if (max === rn) h = ((gn - bn) / d + (gn < bn ? 6 : 0)) / 6;
  else if (max === gn) h = ((bn - rn) / d + 2) / 6;
  else h = ((rn - gn) / d + 4) / 6;
  return [h * 360, s, l];
}

function hslToRgb(h: number, s: number, l: number): [number, number, number] {
  const hn = ((h % 360) + 360) % 360 / 360;
  if (s === 0) {
    const v = Math.round(l * 255);
    return [v, v, v];
  }
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
  const p = 2 * l - q;
  const hue = (t: number) => {
    let tt = t;
    if (tt < 0) tt += 1;
    if (tt > 1) tt -= 1;
    if (tt < 1 / 6) return p + (q - p) * 6 * tt;
    if (tt < 1 / 2) return q;
    if (tt < 2 / 3) return p + (q - p) * (2 / 3 - tt) * 6;
    return p;
  };
  return [Math.round(hue(hn + 1 / 3) * 255), Math.round(hue(hn) * 255), Math.round(hue(hn - 1 / 3) * 255)];
}

function hslToHex(h: number, s: number, l: number): string {
  const [r, g, b] = hslToRgb(h, s, l);
  return rgbToHex(r, g, b);
}

function relLuminance(hex: string): number {
  const [r, g, b] = hexToRgb(hex).map((v) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

export function contrastRatio(hexA: string, hexB: string): number {
  const la = relLuminance(hexA);
  const lb = relLuminance(hexB);
  const hi = Math.max(la, lb);
  const lo = Math.min(la, lb);
  return (hi + 0.05) / (lo + 0.05);
}

function ensureContrast(seedHex: string, bgHex: string, mode: 'dark' | 'light', minRatio = 4.5): string {
  const [h, s, initL] = rgbToHsl(...hexToRgb(seedHex));
  let l = initL;
  let candidate = hslToHex(h, s, l);
  if (contrastRatio(candidate, bgHex) >= minRatio) return candidate;
  const step = mode === 'dark' ? 0.03 : -0.03;
  for (let i = 0; i < 24; i++) {
    l = Math.max(0.18, Math.min(0.88, l + step));
    candidate = hslToHex(h, s, l);
    if (contrastRatio(candidate, bgHex) >= minRatio) return candidate;
  }
  return candidate;
}

function pickReadableFg(bgHex: string): string {
  return contrastRatio(bgHex, '#081625') >= contrastRatio(bgHex, '#ffffff') ? '#081625' : '#ffffff';
}

export function buildThemeVars(seedHex: string, mode: 'dark' | 'light', surfaceStyle: SurfaceStyle): ThemeVars {
  const safeSeed = isHex(seedHex) ? seedHex : (mode === 'dark' ? DEFAULT_ACCENT : DEFAULT_LIGHT_ACCENT);
  const [h, s] = rgbToHsl(...hexToRgb(safeSeed));
  const tinted = surfaceStyle === 'tinted';

  if (mode === 'dark') {
    const bgHex = hslToHex(h, tinted ? Math.min(s * 0.52, 0.42) : 0.05, 0.085);
    const panelHex = hslToHex(h, tinted ? Math.min(s * 0.48, 0.38) : 0.05, 0.135);
    const cardRgb = hslToRgb(h, tinted ? Math.min(s * 0.5, 0.42) : 0.06, 0.195);
    const cardHex = rgbToHex(...cardRgb);
    const textRgb = hslToRgb(h, tinted ? 0.25 : 0.05, 0.94);
    const accent = ensureContrast(safeSeed, cardHex, 'dark', 4.5);
    const rankSeed = hslToHex((h + 20) % 360, Math.min(s * 0.85, 0.82), 0.74);
    const rank = ensureContrast(rankSeed, cardHex, 'dark', 4.5);
    return {
      '--bg': bgHex,
      '--panel': panelHex,
      '--card': cardHex,
      '--card-soft': `rgba(${cardRgb[0]}, ${cardRgb[1]}, ${cardRgb[2]}, 0.72)`,
      '--text': rgbToHex(...textRgb),
      '--muted': hslToHex(h, tinted ? 0.22 : 0.06, 0.72),
      '--faint': ensureContrast(hslToHex(h, tinted ? 0.2 : 0.05, 0.62), cardHex, 'dark', 4.5),
      '--accent': accent,
      '--accent-fg': pickReadableFg(accent),
      '--rank': rank,
      '--line': `rgba(${textRgb[0]}, ${textRgb[1]}, ${textRgb[2]}, 0.16)`,
    };
  }

  const bgHex = hslToHex(h, tinted ? Math.min(s * 0.36, 0.35) : 0.05, 0.955);
  const panelHex = '#ffffff';
  const cardRgb = hslToRgb(h, tinted ? Math.min(s * 0.42, 0.38) : 0.06, 0.895);
  const cardHex = rgbToHex(...cardRgb);
  const textRgb = hslToRgb(h, tinted ? 0.35 : 0.08, 0.12);
  const accent = ensureContrast(safeSeed, cardHex, 'light', 4.5);
  const rankSeed = hslToHex((h + 22) % 360, Math.min(s * 0.82, 0.78), 0.42);
  const rank = ensureContrast(rankSeed, cardHex, 'light', 4.5);
  return {
    '--bg': bgHex,
    '--panel': panelHex,
    '--card': cardHex,
    '--card-soft': `rgba(${cardRgb[0]}, ${cardRgb[1]}, ${cardRgb[2]}, 0.78)`,
    '--text': rgbToHex(...textRgb),
    '--muted': hslToHex(h, tinted ? 0.24 : 0.07, 0.34),
    '--faint': ensureContrast(hslToHex(h, tinted ? 0.2 : 0.06, 0.38), cardHex, 'light', 4.5),
    '--accent': accent,
    '--accent-fg': pickReadableFg(accent),
    '--rank': rank,
    '--line': `rgba(${textRgb[0]}, ${textRgb[1]}, ${textRgb[2]}, 0.16)`,
  };
}

export function resolveThemeVars(settings: AppearanceSettings, mode: 'dark' | 'light'): ThemeVars {
  if (settings.palette === 'default') {
    return mode === 'light' ? DEFAULT_LIGHT_VARS : DEFAULT_DARK_VARS;
  }
  if (settings.palette === 'preset') {
    const preset = THEME_PRESETS.find((p) => p.id === settings.presetId) ?? THEME_PRESETS[0];
    if (preset.id === 'cyan' && settings.surfaceStyle === 'tinted') {
      return mode === 'light' ? DEFAULT_LIGHT_VARS : DEFAULT_DARK_VARS;
    }
    return buildThemeVars(mode === 'light' ? preset.light : preset.dark, mode, settings.surfaceStyle);
  }
  return buildThemeVars(mode === 'light' ? settings.customLight : settings.customDark, mode, settings.surfaceStyle);
}

export function resolveThemeMode(theme: ThemeMode): 'dark' | 'light' {
  if (theme === 'light' || theme === 'dark') return theme;
  return window.matchMedia?.('(prefers-color-scheme: light)').matches ? 'light' : 'dark';
}

export function loadAppearance(): AppearanceSettings {
  try {
    const raw = localStorage.getItem(APPEARANCE_KEY);
    if (!raw) return { ...DEFAULT_APPEARANCE };
    const parsed = JSON.parse(raw) as Partial<AppearanceSettings> & { accent?: string };
    const theme: ThemeMode = parsed.theme === 'light' || parsed.theme === 'system' ? parsed.theme : 'dark';
    const customFavicon = typeof parsed.customFavicon === 'string' ? parsed.customFavicon : null;
    const surfaceStyle: SurfaceStyle = parsed.surfaceStyle === 'neutral' ? 'neutral' : 'tinted';

    if (parsed.palette === 'default' || parsed.palette === 'preset' || parsed.palette === 'custom') {
      const presetId = THEME_PRESETS.some((p) => p.id === parsed.presetId) ? parsed.presetId! : 'cyan';
      return {
        theme,
        palette: parsed.palette,
        presetId,
        customDark: isHex(parsed.customDark) ? parsed.customDark : DEFAULT_ACCENT,
        customLight: isHex(parsed.customLight) ? parsed.customLight : DEFAULT_LIGHT_ACCENT,
        surfaceStyle,
        customFavicon,
      };
    }

    // Migrate legacy v1 shape (`{ theme, accent, customFavicon }`).
    if (isHex(parsed.accent) && parsed.accent.toLowerCase() !== DEFAULT_ACCENT) {
      const match = THEME_PRESETS.find((p) => p.dark.toLowerCase() === parsed.accent!.toLowerCase());
      if (match) {
        return { ...DEFAULT_APPEARANCE, theme, palette: 'preset', presetId: match.id, customFavicon };
      }
      return {
        ...DEFAULT_APPEARANCE,
        theme,
        palette: 'custom',
        customDark: parsed.accent,
        customLight: parsed.accent,
        customFavicon,
      };
    }

    return { ...DEFAULT_APPEARANCE, theme, customFavicon };
  } catch {
    return { ...DEFAULT_APPEARANCE };
  }
}

let systemListenerBound = false;

export function applyAppearance(settings: AppearanceSettings): void {
  const root = document.documentElement;
  const resolved = resolveThemeMode(settings.theme);
  root.dataset.theme = resolved;

  const vars = resolveThemeVars(settings, resolved);
  for (const key of THEME_VAR_KEYS) {
    root.style.setProperty(key, vars[key]);
  }

  const mq = window.matchMedia?.('(prefers-color-scheme: light)');
  if (mq && !systemListenerBound) {
    systemListenerBound = true;
    mq.addEventListener?.('change', () => {
      const cur = loadAppearance();
      if (cur.theme === 'system') applyAppearance(cur);
    });
  }

  const link = document.querySelector<HTMLLinkElement>('link[rel="icon"]');
  if (link) {
    link.href = settings.customFavicon || '/favicon.svg';
  }
}

export function saveAppearance(settings: AppearanceSettings): void {
  const stored: AppearanceSettings = {
    ...settings,
    resolvedVars: {
      dark: resolveThemeVars(settings, 'dark'),
      light: resolveThemeVars(settings, 'light'),
    },
  };
  try {
    localStorage.setItem(APPEARANCE_KEY, JSON.stringify(stored));
  } catch {
    // Ignore storage quota errors so live preview still applies.
  }
  applyAppearance(stored);
}

/** Resize an uploaded image (center-cropped square) to a 64x64 PNG data URL for use as a custom favicon. */
export async function fileToFaviconDataUrl(file: File): Promise<string> {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Could not decode image'));
      el.src = url;
    });
    const canvas = document.createElement('canvas');
    canvas.width = 64;
    canvas.height = 64;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas 2D unavailable');
    const side = Math.min(img.width, img.height);
    const sx = (img.width - side) / 2;
    const sy = (img.height - side) / 2;
    ctx.drawImage(img, sx, sy, side, side, 0, 0, 64, 64);
    return canvas.toDataURL('image/png');
  } finally {
    URL.revokeObjectURL(url);
  }
}
