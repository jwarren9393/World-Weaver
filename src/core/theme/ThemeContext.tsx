import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { applyTheme } from './applyTheme';
import { DEFAULT_THEME_SETTINGS } from './skins';
import { loadThemeSettings, sanitizeThemeSettings, saveThemeSettings } from './storage';
import type { ColorMode, SkinId, ThemeSettings } from './types';

interface ThemeContextValue {
  settings: ThemeSettings;
  setSkin: (skin: SkinId) => void;
  setMode: (mode: ColorMode) => void;
  setUiScale: (scale: number) => void;
  setReadingFontSize: (size: number) => void;
  resetTheme: () => void;
}

const ThemeContext = createContext<ThemeContextValue | null>(null);

export function ThemeProvider({ children }: { children: React.ReactNode }): React.JSX.Element {
  const [settings, setSettings] = useState<ThemeSettings>(() => loadThemeSettings());

  useEffect(() => {
    applyTheme(settings);
    saveThemeSettings(settings);
  }, [settings]);

  const update = useCallback((patch: Partial<ThemeSettings>) => {
    setSettings((prev) => sanitizeThemeSettings({ ...prev, ...patch }));
  }, []);

  const setSkin = useCallback((skin: SkinId) => update({ skin }), [update]);
  const setMode = useCallback((mode: ColorMode) => update({ mode }), [update]);
  const setUiScale = useCallback((uiScale: number) => update({ uiScale }), [update]);
  const setReadingFontSize = useCallback(
    (readingFontSize: number) => update({ readingFontSize }),
    [update],
  );
  const resetTheme = useCallback(() => {
    setSettings({ ...DEFAULT_THEME_SETTINGS });
  }, []);

  return (
    <ThemeContext.Provider
      value={{ settings, setSkin, setMode, setUiScale, setReadingFontSize, resetTheme }}
    >
      {children}
    </ThemeContext.Provider>
  );
}

export function useTheme(): ThemeContextValue {
  const ctx = useContext(ThemeContext);
  if (!ctx) {
    throw new Error('useTheme must be used within ThemeProvider');
  }
  return ctx;
}
