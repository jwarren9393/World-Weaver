import { describe, expect, it } from 'vitest';
import {
  DEFAULT_THEME_SETTINGS,
  loadThemeSettings,
  sanitizeThemeSettings,
  saveThemeSettings,
  SKIN_META,
  SKIN_PALETTES,
} from '../src/core/theme';

describe('literary theme engine', () => {
  it('defaults to Parchment light mode', () => {
    expect(DEFAULT_THEME_SETTINGS.skin).toBe('parchment');
    expect(DEFAULT_THEME_SETTINGS.mode).toBe('light');
  });

  it('defines complete light and dark palettes for all 5 skins', () => {
    expect(SKIN_META.map((s) => s.id)).toEqual([
      'parchment',
      'ink',
      'slate',
      'crimson',
      'forest',
    ]);
    for (const meta of SKIN_META) {
      const palette = SKIN_PALETTES[meta.id];
      expect(palette.light.bg).toMatch(/^#[0-9a-f]{6}$/i);
      expect(palette.dark.bg).toMatch(/^#[0-9a-f]{6}$/i);
      expect(palette.light.accent).toMatch(/^#[0-9a-f]{6}$/i);
      expect(palette.dark.accent).toMatch(/^#[0-9a-f]{6}$/i);
    }
  });

  it('sanitizes out-of-range scales and invalid skin ids', () => {
    const clean = sanitizeThemeSettings({
      skin: 'neon-cyber',
      mode: 'invalid',
      uiScale: 99,
      readingFontSize: 4,
    });
    expect(clean).toEqual({
      skin: 'parchment',
      mode: 'light',
      uiScale: 1.2,
      readingFontSize: 14,
    });

    const map = new Map<string, string>();
    const storage = {
      getItem: (k: string) => map.get(k) ?? null,
      setItem: (k: string, v: string) => {
        map.set(k, v);
      },
    };
    saveThemeSettings({ skin: 'forest', mode: 'dark', uiScale: 1.05, readingFontSize: 18 }, storage);
    expect(loadThemeSettings(storage)).toEqual({
      skin: 'forest',
      mode: 'dark',
      uiScale: 1.05,
      readingFontSize: 18,
    });
  });

  it('rejects Object.prototype property names as skin ids (F-23)', () => {
    for (const protoKey of ['toString', 'constructor', '__proto__', 'valueOf', 'hasOwnProperty']) {
      expect(sanitizeThemeSettings({ skin: protoKey, mode: 'light' }).skin).toBe('parchment');
    }
  });
});
