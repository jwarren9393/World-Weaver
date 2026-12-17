import React, { useEffect, useState } from 'react';
import { NavLink, Outlet, useLocation } from 'react-router-dom';
import {
  BookOpen,
  Compass,
  Feather,
  NotebookPen,
  ScrollText,
  Settings,
  AlertTriangle,
  RefreshCw,
} from 'lucide-react';
import { useRegisterSW } from 'virtual:pwa-register/react';
import { Badge, Button, NotebookDrawer } from '../shared';
import { useDb } from './DbContext';

interface NavItem {
  to: string;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}

const NAV_ITEMS: readonly NavItem[] = [
  { to: '/atlas', label: 'Atlas', icon: Compass },
  { to: '/chronicle', label: 'Chronicle', icon: ScrollText },
  { to: '/wiki', label: 'Wiki', icon: BookOpen },
  { to: '/play', label: 'Play', icon: Feather },
  { to: '/settings', label: 'Settings', icon: Settings },
];

const MODE_TITLES: Record<string, string> = {
  '/atlas': 'Atlas',
  '/chronicle': 'Chronicle',
  '/wiki': 'Wiki',
  '/play': 'Play',
  '/settings': 'Settings',
};

export function AppShell(): React.JSX.Element {
  const location = useLocation();
  const { state: dbState, retry } = useDb();
  const [notebookOpen, setNotebookOpen] = useState(false);

  const {
    needRefresh: [needRefresh, setNeedRefresh],
    updateServiceWorker,
  } = useRegisterSW();

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key === '/') {
        e.preventDefault();
        setNotebookOpen((prev) => !prev);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const currentTitle = MODE_TITLES[location.pathname] ?? 'World Weaver';

  return (
    <div className="flex min-h-dvh flex-col bg-[var(--ww-bg)] text-[var(--ww-text)] md:flex-row">
      {/* Slim Desktop / Tablet Rail */}
      <aside className="hidden md:flex md:w-20 md:shrink-0 md:flex-col md:items-center md:border-r md:border-[var(--ww-border)] md:bg-[var(--ww-surface)] md:py-5">
        <div
          className="mb-6 flex h-10 w-10 items-center justify-center rounded-xl border border-[var(--ww-border)] bg-[var(--ww-bg)] font-literary text-sm font-bold text-[var(--ww-accent)]"
          title="World Weaver"
        >
          WW
        </div>
        <nav className="flex flex-1 flex-col items-center gap-2" aria-label="Primary modes">
          {NAV_ITEMS.map(({ to, label, icon: Icon }) => (
            <NavLink
              key={to}
              to={to}
              className={({ isActive }) =>
                `flex w-14 flex-col items-center gap-1 rounded-xl py-2.5 text-[11px] font-medium transition-colors ${
                  isActive
                    ? 'bg-[var(--ww-accent)]/12 text-[var(--ww-accent)]'
                    : 'text-[var(--ww-text-muted)] hover:bg-[var(--ww-bg)] hover:text-[var(--ww-text)]'
                }`
              }
            >
              <Icon className="h-5 w-5" />
              <span>{label}</span>
            </NavLink>
          ))}
        </nav>
      </aside>

      {/* Main Column */}
      <div className="flex min-w-0 flex-1 flex-col pb-16 md:pb-0">
        {/* Quiet Top Bar */}
        <header className="sticky top-0 z-20 flex items-center justify-between border-b border-[var(--ww-border)] bg-[var(--ww-surface)]/90 px-4 py-3 backdrop-blur-sm sm:px-6">
          <div className="flex items-center gap-3">
            <h1 className="font-literary text-xl font-semibold tracking-tight">{currentTitle}</h1>
            {dbState.status === 'initializing' && <Badge tone="neutral">Opening local world…</Badge>}
            {dbState.status === 'locked-other-tab' && (
              <Badge tone="warning">Open in another tab</Badge>
            )}
            {dbState.status === 'error' && <Badge tone="danger">Storage issue</Badge>}
          </div>

          <div className="flex items-center gap-2">
            <Button
              size="sm"
              variant="secondary"
              onClick={() => setNotebookOpen(true)}
              title="Open Notebook (Ctrl + /)"
            >
              <NotebookPen className="h-4 w-4 text-[var(--ww-accent)]" />
              <span className="hidden sm:inline">Notebook</span>
            </Button>
          </div>
        </header>

        {/* Banners (Tab Lock / DB Error / PWA Update) */}
        <div className="space-y-2 px-4 pt-3 sm:px-6">
          {dbState.status === 'locked-other-tab' && (
            <div className="mx-auto flex max-w-4xl flex-wrap items-center justify-between gap-3 rounded-xl border border-[var(--ww-warning)]/40 bg-[var(--ww-warning)]/10 px-4 py-3 text-sm">
              <div className="flex items-center gap-2.5">
                <AlertTriangle className="h-4 w-4 shrink-0 text-[var(--ww-warning)]" />
                <span>
                  World Weaver is currently open in another browser tab. Close the other tab to edit safely here.
                </span>
              </div>
              <Button size="sm" onClick={() => void retry()}>
                <RefreshCw className="h-3.5 w-3.5" /> Retry
              </Button>
            </div>
          )}

          {dbState.status === 'error' && (
            <div className="mx-auto flex max-w-4xl flex-wrap items-center justify-between gap-3 rounded-xl border border-[var(--ww-danger)]/40 bg-[var(--ww-danger)]/10 px-4 py-3 text-sm">
              <div className="flex items-center gap-2.5">
                <AlertTriangle className="h-4 w-4 shrink-0 text-[var(--ww-danger)]" />
                <span>
                  Could not open local database ({dbState.errorMessage ?? 'unknown error'}). Your existing data was not deleted.
                </span>
              </div>
              <Button size="sm" onClick={() => void retry()}>
                Retry
              </Button>
            </div>
          )}

          {needRefresh && (
            <div className="mx-auto flex max-w-4xl flex-wrap items-center justify-between gap-3 rounded-xl border border-[var(--ww-accent)]/40 bg-[var(--ww-surface-elevated)] px-4 py-2.5 text-sm">
              <span>A newer version of World Weaver is ready.</span>
              <div className="flex items-center gap-2">
                <Button size="sm" variant="primary" onClick={() => void updateServiceWorker(true)}>
                  Reload
                </Button>
                <Button size="sm" variant="ghost" onClick={() => setNeedRefresh(false)}>
                  Later
                </Button>
              </div>
            </div>
          )}
        </div>

        {/* Route Content */}
        <main className="flex-1 px-4 py-6 sm:px-6">
          <Outlet />
        </main>
      </div>

      {/* Mobile Bottom Navigation */}
      <nav
        className="fixed inset-x-0 bottom-0 z-30 flex items-center justify-around border-t border-[var(--ww-border)] bg-[var(--ww-surface)] py-1.5 md:hidden"
        aria-label="Primary modes"
      >
        {NAV_ITEMS.map(({ to, label, icon: Icon }) => (
          <NavLink
            key={to}
            to={to}
            className={({ isActive }) =>
              `flex flex-col items-center gap-0.5 rounded-lg px-3 py-1 text-[11px] font-medium ${
                isActive ? 'text-[var(--ww-accent)]' : 'text-[var(--ww-text-muted)]'
              }`
            }
          >
            <Icon className="h-5 w-5" />
            <span>{label}</span>
          </NavLink>
        ))}
      </nav>

      <NotebookDrawer open={notebookOpen} onClose={() => setNotebookOpen(false)} />
    </div>
  );
}
