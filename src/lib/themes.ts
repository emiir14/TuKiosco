export type ThemeId =
  | 'vercel'
  | 'claude'
  | 'discord'
  | 'supabase'
  | 'mono'
  | 'notebook'
  | 'light-green'
  | 'zen'
  | 'astro-vista'
  | 'whatsapp';

export interface ThemeOption {
  value: ThemeId;
  name: string;
  swatch: string;
}

export const DEFAULT_THEME: ThemeId = 'vercel';

export const THEMES: ThemeOption[] = [
  { value: 'claude', name: 'Claude', swatch: '#d97757' },
  { value: 'discord', name: 'Discord', swatch: '#5865f2' },
  { value: 'supabase', name: 'Supabase', swatch: '#3ecf8e' },
  { value: 'vercel', name: 'Vercel', swatch: '#171717' },
  { value: 'mono', name: 'Mono', swatch: '#737373' },
  { value: 'notebook', name: 'Notebook', swatch: '#8a8160' },
  { value: 'light-green', name: 'Light Green', swatch: '#84cc16' },
  { value: 'zen', name: 'Zen', swatch: '#d97736' },
  { value: 'astro-vista', name: 'Astro Vista', swatch: '#e76f51' },
  { value: 'whatsapp', name: 'WhatsApp', swatch: '#25d366' },
];

export type FontScaleId = 'xs' | 'sm' | 'md' | 'lg' | 'xl';

export interface FontScaleOption {
  id: FontScaleId;
  label: string;
  pctLabel: string;
  rootPx: number;
}

export const DEFAULT_FONT_SCALE: FontScaleId = 'md';

export const FONT_SCALE_OPTIONS: FontScaleOption[] = [
  { id: 'xs', label: 'Chica', pctLabel: '88%', rootPx: 14 },
  { id: 'sm', label: 'Compacta', pctLabel: '94%', rootPx: 15 },
  { id: 'md', label: 'Normal', pctLabel: '100%', rootPx: 16 },
  { id: 'lg', label: 'Grande', pctLabel: '112%', rootPx: 18 },
  { id: 'xl', label: 'Extra grande', pctLabel: '125%', rootPx: 20 },
];

const THEME_STORAGE_KEY = 'kioscovoz_theme';
const MODE_STORAGE_KEY = 'kioscovoz_dark_mode';
const FONT_SCALE_STORAGE_KEY = 'tukiosco_font_scale';

export function isValidFontScaleId(val: string | null | undefined): val is FontScaleId {
  return FONT_SCALE_OPTIONS.some((o) => o.id === val);
}

export function getStoredFontScale(): FontScaleId {
  if (typeof window === 'undefined') return DEFAULT_FONT_SCALE;
  try {
    const raw = window.localStorage.getItem(FONT_SCALE_STORAGE_KEY);
    return isValidFontScaleId(raw) ? raw : DEFAULT_FONT_SCALE;
  } catch {
    return DEFAULT_FONT_SCALE;
  }
}

export function setStoredFontScale(scale: FontScaleId): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(FONT_SCALE_STORAGE_KEY, scale);
  } catch {
    // ignore
  }
}

export function applyFontScaleToDocument(scale: FontScaleId): void {
  if (typeof document === 'undefined') return;
  const option =
    FONT_SCALE_OPTIONS.find((o) => o.id === scale) ||
    FONT_SCALE_OPTIONS.find((o) => o.id === DEFAULT_FONT_SCALE)!;
  const root = document.documentElement;
  root.style.fontSize = `${option.rootPx}px`;
  root.setAttribute('data-font-scale', option.id);
}

export function isValidThemeId(val: string | null | undefined): val is ThemeId {
  return THEMES.some((t) => t.value === val);
}

export function getStoredTheme(): ThemeId {
  if (typeof window === 'undefined') return DEFAULT_THEME;
  try {
    const raw = window.localStorage.getItem(THEME_STORAGE_KEY);
    return isValidThemeId(raw) ? raw : DEFAULT_THEME;
  } catch {
    return DEFAULT_THEME;
  }
}

export function setStoredTheme(theme: ThemeId): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(THEME_STORAGE_KEY, theme);
  } catch {
    // ignore
  }
}

export function getStoredDarkMode(): boolean {
  if (typeof window === 'undefined') return true;
  try {
    const raw = window.localStorage.getItem(MODE_STORAGE_KEY);
    if (raw === '0') return false;
    if (raw === '1') return true;
    return true;
  } catch {
    return true;
  }
}

export function setStoredDarkMode(dark: boolean): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(MODE_STORAGE_KEY, dark ? '1' : '0');
  } catch {
    // ignore
  }
}

export function applyThemeToDocument(theme: ThemeId, darkMode: boolean): void {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  root.setAttribute('data-theme', theme);
  if (darkMode) {
    root.classList.add('dark');
  } else {
    root.classList.remove('dark');
  }
}

export function startThemeTransition(
  apply: () => void,
  origin?: { clientX: number; clientY: number }
): void {
  if (typeof document === 'undefined') {
    apply();
    return;
  }
  const prefersReduced =
    typeof window !== 'undefined' &&
    window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  const docWithTransition = document as Document & {
    startViewTransition?: (cb: () => void) => unknown;
  };
  if (prefersReduced || !docWithTransition.startViewTransition) {
    apply();
    return;
  }
  const root = document.documentElement;
  if (origin) {
    root.style.setProperty('--x', `${origin.clientX}px`);
    root.style.setProperty('--y', `${origin.clientY}px`);
  }
  docWithTransition.startViewTransition(apply);
}
