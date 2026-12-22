import { DEFAULT_THEME_SETTINGS, SKIN_PALETTES } from './skins';
import type { ColorMode, SkinId, ThemeSettings } from './types';

const STORAGE_KEY = 'ww_theme_settings';

function isSkinId(value: unknown): value is SkinId {
  return typeof value === 'string' && Object.prototype.hasOwnProperty.call(SKIN_PALETTES, value);
}

function isColorMode(value: unknown): value is ColorMode {
  return value === 'light' || value === 'dark';
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

export function sanitizeThemeSettings(raw: unknown): ThemeSettings {
  if (!raw || typeof raw !== 'object') {
    return { ...DEFAULT_THEME_SETTINGS };
  }
  const obj = raw as Record<string, unknown>;
  const skin = isSkinId(obj['skin']) ? obj['skin'] : DEFAULT_THEME_SETTINGS.skin;
  const mode = isColorMode(obj['mode']) ? obj['mode'] : DEFAULT_THEME_SETTINGS.mode;
  const rawScale = typeof obj['uiScale'] === 'number' && Number.isFinite(obj['uiScale'])
    ? obj['uiScale']
    : DEFAULT_THEME_SETTINGS.uiScale;
  const rawReading = typeof obj['readingFontSize'] === 'number' && Number.isFinite(obj['readingFontSize'])
    ? obj['readingFontSize']
    : DEFAULT_THEME_SETTINGS.readingFontSize;

  return {
    skin,
    mode,
    uiScale: Math.round(clamp(rawScale, 0.85, 1.2) * 100) / 100,
    readingFontSize: Math.round(clamp(rawReading, 14, 22)),
  };
}

export function loadThemeSettings(storage: Pick<Storage, 'getItem'> | null = typeof localStorage !== 'undefined' ? localStorage : null): ThemeSettings {
  if (!storage) return { ...DEFAULT_THEME_SETTINGS };
  try {
    const raw = storage.getItem(STORAGE_KEY);
    if (!raw) return { ...DEFAULT_THEME_SETTINGS };
    return sanitizeThemeSettings(JSON.parse(raw));
  } catch {
    return { ...DEFAULT_THEME_SETTINGS };
  }
}

export function saveThemeSettings(
  settings: ThemeSettings,
  storage: Pick<Storage, 'setItem'> | null = typeof localStorage !== 'undefined' ? localStorage : null,
): void {
  if (!storage) return;
  try {
    storage.setItem(STORAGE_KEY, JSON.stringify(sanitizeThemeSettings(settings)));
  } catch {
    // Ignore storage quota errors for theme prefs
  }
}
