export type SkinId = 'parchment' | 'ink' | 'slate' | 'crimson' | 'forest';

export type ColorMode = 'light' | 'dark';

export interface ThemeTokens {
  bg: string;
  surface: string;
  surfaceElevated: string;
  text: string;
  textMuted: string;
  accent: string;
  accentContrast: string;
  border: string;
  danger: string;
  success: string;
  warning: string;
}

export interface ThemeSettings {
  skin: SkinId;
  mode: ColorMode;
  uiScale: number;
  readingFontSize: number;
}

export interface SkinMeta {
  id: SkinId;
  label: string;
  description: string;
  swatchLight: string;
  swatchDark: string;
  accentPreview: string;
}
