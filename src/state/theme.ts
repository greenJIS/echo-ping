import type { MotionPref, SettingsState, ThemePref } from './storage';

export type ResolvedTheme = 'dark' | 'light';

export interface PaletteColors {
  bg: string;
  surfaceGlass: string;
  borderGlass: string;
  text: string;
  textMuted: string;
  sonar: string;
  sonarSoft: string;
  sonarGlow: string;
  moss: string;
  mossSoft: string;
  glass: string;
  glassSoft: string;
  hunter: string;
  hunterSoft: string;
  exit: string;
  exitSoft: string;
  chime: string;
  chimeSoft: string;
}

export const THEME_TRANSITION_MS = 260;

export const THEME_PALETTES: Record<ResolvedTheme, PaletteColors> = {
  dark: {
    bg: '#060c0a',
    surfaceGlass: 'rgba(10, 22, 18, 0.72)',
    borderGlass: 'rgba(45, 212, 191, 0.24)',
    text: '#f8fafc',
    textMuted: '#94a3b8',
    sonar: '#2dd4bf',
    sonarSoft: 'rgba(45, 212, 191, 0.16)',
    sonarGlow: 'rgba(45, 212, 191, 0.34)',
    moss: '#a78bfa',
    mossSoft: 'rgba(167, 139, 250, 0.18)',
    glass: '#38bdf8',
    glassSoft: 'rgba(56, 189, 248, 0.18)',
    hunter: '#f43f5e',
    hunterSoft: 'rgba(244, 63, 94, 0.18)',
    exit: '#10b981',
    exitSoft: 'rgba(16, 185, 129, 0.18)',
    chime: '#fbbf24',
    chimeSoft: 'rgba(251, 191, 36, 0.18)',
  },
  light: {
    bg: '#edf2ef',
    surfaceGlass: 'rgba(255, 255, 255, 0.78)',
    borderGlass: 'rgba(13, 148, 136, 0.22)',
    text: '#0f172a',
    textMuted: '#475569',
    sonar: '#0d9488',
    sonarSoft: 'rgba(13, 148, 136, 0.14)',
    sonarGlow: 'rgba(13, 148, 136, 0.28)',
    moss: '#6d28d9',
    mossSoft: 'rgba(109, 40, 217, 0.14)',
    glass: '#0284c7',
    glassSoft: 'rgba(2, 132, 199, 0.14)',
    hunter: '#e11d48',
    hunterSoft: 'rgba(225, 29, 72, 0.14)',
    exit: '#059669',
    exitSoft: 'rgba(5, 150, 105, 0.14)',
    chime: '#d97706',
    chimeSoft: 'rgba(217, 119, 6, 0.15)',
  },
};

function queryMatches(query: string): boolean {
  try {
    if (typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
      return window.matchMedia(query).matches;
    }
  } catch {
    // Ignore missing/restricted matchMedia
  }
  return false;
}

export function resolveTheme(pref: ThemePref): ResolvedTheme {
  if (pref === 'dark' || pref === 'light') {
    return pref;
  }
  return queryMatches('(prefers-color-scheme: light)') ? 'light' : 'dark';
}

export function resolveReducedMotion(pref: MotionPref): boolean {
  if (pref === 'reduced') return true;
  if (pref === 'full') return false;
  return queryMatches('(prefers-reduced-motion: reduce)');
}

export function applyThemeToDom(
  settings: Pick<SettingsState, 'theme' | 'motion' | 'highContrast'>,
): { resolvedTheme: ResolvedTheme; reducedMotion: boolean } {
  const resolvedTheme = resolveTheme(settings.theme);
  const reducedMotion = resolveReducedMotion(settings.motion);

  if (typeof document !== 'undefined' && document.documentElement) {
    const root = document.documentElement;
    root.setAttribute('data-theme', resolvedTheme);
    root.setAttribute('data-motion', reducedMotion ? 'reduced' : 'full');

    if (settings.highContrast) {
      root.setAttribute('data-contrast', 'high');
    } else {
      root.removeAttribute('data-contrast');
    }

    const schemeMeta = document.querySelector?.('meta[name="color-scheme"]');
    if (schemeMeta) {
      schemeMeta.setAttribute(
        'content',
        settings.theme === 'system' ? 'light dark' : resolvedTheme,
      );
    }

    const themeMeta = document.querySelector?.('meta[name="theme-color"]');
    if (themeMeta) {
      themeMeta.setAttribute('content', THEME_PALETTES[resolvedTheme].bg);
    }
  }

  return { resolvedTheme, reducedMotion };
}

export function watchSystemTheme(onChange: () => void): () => void {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return () => {};
  }

  const queries = [
    window.matchMedia('(prefers-color-scheme: light)'),
    window.matchMedia('(prefers-reduced-motion: reduce)'),
  ];

  const cleanups: Array<() => void> = [];
  for (const mq of queries) {
    if (!mq) continue;
    if (typeof mq.addEventListener === 'function') {
      mq.addEventListener('change', onChange);
      cleanups.push(() => mq.removeEventListener('change', onChange));
    } else if (typeof mq.addListener === 'function') {
      mq.addListener(onChange);
      cleanups.push(() => mq.removeListener(onChange));
    }
  }

  return () => {
    for (const cleanup of cleanups) {
      cleanup();
    }
  };
}

interface RgbaColor {
  r: number;
  g: number;
  b: number;
  a: number;
}

function parseCssColor(color: string): RgbaColor | null {
  const trimmed = color.trim();
  if (trimmed.startsWith('#')) {
    const hex = trimmed.slice(1);
    if (hex.length === 3) {
      const r = parseInt(hex[0] + hex[0], 16);
      const g = parseInt(hex[1] + hex[1], 16);
      const b = parseInt(hex[2] + hex[2], 16);
      if ([r, g, b].some(Number.isNaN)) return null;
      return { r, g, b, a: 1 };
    }
    if (hex.length === 6) {
      const r = parseInt(hex.slice(0, 2), 16);
      const g = parseInt(hex.slice(2, 4), 16);
      const b = parseInt(hex.slice(4, 6), 16);
      if ([r, g, b].some(Number.isNaN)) return null;
      return { r, g, b, a: 1 };
    }
    return null;
  }

  const match = /^rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)(?:\s*,\s*([\d.]+))?\s*\)$/i.exec(
    trimmed,
  );
  if (!match) return null;

  return {
    r: Number(match[1]),
    g: Number(match[2]),
    b: Number(match[3]),
    a: match[4] !== undefined ? Number(match[4]) : 1,
  };
}

function toHexByte(value: number): string {
  return Math.max(0, Math.min(255, Math.round(value)))
    .toString(16)
    .padStart(2, '0');
}

function lerpColor(from: string, to: string, t: number): string {
  const a = parseCssColor(from);
  const b = parseCssColor(to);
  if (!a || !b) return t < 0.5 ? from : to;

  const r = Math.round(a.r + (b.r - a.r) * t);
  const g = Math.round(a.g + (b.g - a.g) * t);
  const bl = Math.round(a.b + (b.b - a.b) * t);
  const alpha = a.a + (b.a - a.a) * t;

  if (alpha >= 0.999) {
    return `#${toHexByte(r)}${toHexByte(g)}${toHexByte(bl)}`;
  }

  const cleanAlpha = Number(Math.max(0, Math.min(1, alpha)).toFixed(3));
  return `rgba(${r}, ${g}, ${bl}, ${cleanAlpha})`;
}

export function lerpPalette(from: PaletteColors, to: PaletteColors, t: number): PaletteColors {
  if (t <= 0) return { ...from };
  if (t >= 1) return { ...to };

  const keys = Object.keys(from) as Array<keyof PaletteColors>;
  const out = {} as PaletteColors;
  for (const key of keys) {
    out[key] = lerpColor(from[key], to[key], t);
  }
  return out;
}
