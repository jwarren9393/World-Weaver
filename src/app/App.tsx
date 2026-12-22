import React, { Suspense, lazy } from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { ThemeProvider } from '../core/theme';
import { WorldProvider } from '../modules/worlds';
import { AppShell } from './AppShell';
import { DbProvider } from './DbContext';

const AtlasPage = lazy(() =>
  import('../modules/atlas/AtlasPage').then((m) => ({ default: m.AtlasPage })),
);
const ChroniclePage = lazy(() =>
  import('../modules/timeline/ChroniclePage').then((m) => ({ default: m.ChroniclePage })),
);
const WikiPage = lazy(() =>
  import('../modules/entities/WikiPage').then((m) => ({ default: m.WikiPage })),
);
const PlayPage = lazy(() =>
  import('../modules/play/PlayPage').then((m) => ({ default: m.PlayPage })),
);
const SettingsPage = lazy(() =>
  import('./SettingsPage').then((m) => ({ default: m.SettingsPage })),
);

function RouteLoadingFallback(): React.JSX.Element {
  return (
    <div
      role="status"
      aria-live="polite"
      className="flex min-h-[40vh] items-center justify-center p-8 text-sm text-[var(--ww-text-muted)]"
    >
      Loading…
    </div>
  );
}

export function App(): React.JSX.Element {
  return (
    <ThemeProvider>
      <DbProvider>
        <WorldProvider>
          <BrowserRouter>
            <Suspense fallback={<RouteLoadingFallback />}>
              <Routes>
                <Route element={<AppShell />}>
                  <Route path="/" element={<Navigate to="/atlas" replace />} />
                  <Route path="/atlas" element={<AtlasPage />} />
                  <Route path="/chronicle" element={<ChroniclePage />} />
                  <Route path="/wiki" element={<WikiPage />} />
                  <Route path="/play" element={<PlayPage />} />
                  <Route path="/settings" element={<SettingsPage />} />
                  <Route path="*" element={<Navigate to="/atlas" replace />} />
                </Route>
              </Routes>
            </Suspense>
          </BrowserRouter>
        </WorldProvider>
      </DbProvider>
    </ThemeProvider>
  );
}
