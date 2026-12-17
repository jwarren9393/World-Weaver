import { SKIN_PALETTES } from './skins';
import type { ThemeSettings } from './types';

export function applyTheme(settings: ThemeSettings): void {
  if (typeof document === 'undefined') return;

  const palette = SKIN_PALETTES[settings.skin][settings.mode];
  const root = document.documentElement;

  root.dataset['skin'] = settings.skin;
  root.dataset['mode'] = settings.mode;
  root.style.colorScheme = settings.mode;

  root.style.setProperty('--ww-bg', palette.bg);
  root.style.setProperty('--ww-surface', palette.surface);
  root.style.setProperty('--ww-surface-elevated', palette.surfaceElevated);
  root.style.setProperty('--ww-text', palette.text);
  root.style.setProperty('--ww-text-muted', palette.textMuted);
  root.style.setProperty('--ww-accent', palette.accent);
  root.style.setProperty('--ww-accent-contrast', palette.accentContrast);
  root.style.setProperty('--ww-border', palette.border);
  root.style.setProperty('--ww-danger', palette.danger);
  root.style.setProperty('--ww-success', palette.success);
  root.style.setProperty('--ww-warning', palette.warning);
  root.style.setProperty('--ww-ui-scale', String(settings.uiScale));
  root.style.setProperty('--ww-reading-size', `${settings.readingFontSize}px`);

  const metaThemeColor = document.querySelector('meta[name="theme-color"]');
  if (metaThemeColor) {
    metaThemeColor.setAttribute('content', palette.bg);
  }
}
