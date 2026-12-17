import React from 'react';
import ReactDOM from 'react-dom/client';
import { applyTheme, loadThemeSettings } from './core/theme';
import { App } from './app/App';
import './index.css';

// Apply saved theme immediately to avoid any flash of unstyled content.
applyTheme(loadThemeSettings());

const rootEl = document.getElementById('root');
if (!rootEl) {
  throw new Error('Root element #root not found.');
}

ReactDOM.createRoot(rootEl).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
