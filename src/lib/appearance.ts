export type ThemeMode = 'dark' | 'light' | 'system';

export interface AppearanceSettings {
  theme: ThemeMode;
  accent: string;
  customFavicon: string | null;
}

export const APPEARANCE_KEY = 'ritsu_appearance_v1';
export const DEFAULT_ACCENT = '#5df3ff';

export const ACCENT_PRESETS = [
  { name: 'Ritsu Cyan', value: '#5df3ff' },
  { name: 'Rose', value: '#ff7eb6' },
  { name: 'Mint', value: '#6eeb5e' },
  { name: 'Amber', value: '#ffca5f' },
  { name: 'Lavender', value: '#b89cff' },
] as const;

export function loadAppearance(): AppearanceSettings {
  try {
    const raw = localStorage.getItem(APPEARANCE_KEY);
    if (!raw) return { theme: 'dark', accent: DEFAULT_ACCENT, customFavicon: null };
    const parsed = JSON.parse(raw) as Partial<AppearanceSettings>;
    return {
      theme: parsed.theme === 'light' || parsed.theme === 'system' ? parsed.theme : 'dark',
      accent: typeof parsed.accent === 'string' && /^#[0-9a-fA-F]{6}$/.test(parsed.accent) ? parsed.accent : DEFAULT_ACCENT,
      customFavicon: typeof parsed.customFavicon === 'string' ? parsed.customFavicon : null,
    };
  } catch {
    return { theme: 'dark', accent: DEFAULT_ACCENT, customFavicon: null };
  }
}

export const DEFAULT_LIGHT_ACCENT = '#088395';

let systemListenerBound = false;

export function applyAppearance(settings: AppearanceSettings): void {
  const root = document.documentElement;
  const mq = window.matchMedia?.('(prefers-color-scheme: light)');
  const resolved = settings.theme === 'system' ? (mq?.matches ? 'light' : 'dark') : settings.theme;
  root.dataset.theme = resolved;
  const useLightDefault = resolved === 'light' && settings.accent.toLowerCase() === DEFAULT_ACCENT;
  root.style.setProperty('--accent', useLightDefault ? DEFAULT_LIGHT_ACCENT : settings.accent);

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
  try {
    localStorage.setItem(APPEARANCE_KEY, JSON.stringify(settings));
  } catch {
    // Ignore storage quota errors so live preview still applies.
  }
  applyAppearance(settings);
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
