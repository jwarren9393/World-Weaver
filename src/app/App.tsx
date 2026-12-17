import React from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { ThemeProvider } from '../core/theme';
import { AtlasPage } from '../modules/atlas';
import { WikiPage } from '../modules/entities';
import { PlayPage } from '../modules/play';
import { ChroniclePage } from '../modules/timeline';
import { WorldProvider } from '../modules/worlds';
import { AppShell } from './AppShell';
import { DbProvider } from './DbContext';
import { SettingsPage } from './SettingsPage';

export function App(): React.JSX.Element {
  return (
    <ThemeProvider>
      <DbProvider>
        <WorldProvider>
          <BrowserRouter>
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
          </BrowserRouter>
        </WorldProvider>
      </DbProvider>
    </ThemeProvider>
  );
}
