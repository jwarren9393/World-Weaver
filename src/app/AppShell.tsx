import React, { useEffect, useState } from 'react';
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import {
  BookOpen,
  Cloud,
  Compass,
  Feather,
  GitBranch,
  Globe,
  NotebookPen,
  Plus,
  ScrollText,
  Search,
  Settings,
  AlertTriangle,
  Maximize2,
  Minimize2,
  RefreshCw,
} from 'lucide-react';
import { useRegisterSW } from 'virtual:pwa-register/react';
import {
  getSyncSettings,
  getSyncToken,
  isSyncConfigured,
  subscribeSyncSettings,
  type SyncSettings,
} from '../core/sync';
import { searchAtlas } from '../modules/atlas';
import { createEntity, SearchModal } from '../modules/entities';
import { nameCategoryToEntityType, type NameCategory } from '../modules/generators';
import { useWorld, WorldModal, type WorldRecord } from '../modules/worlds';
import { Badge, Button, NotebookDrawer, type PromoteToWikiOptions } from '../shared';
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
  const navigate = useNavigate();
  const { state: dbState, retry } = useDb();
  const {
    worlds,
    branches,
    activeWorld,
    activeBranch,
    activeSettingPack,
    selectWorld,
    selectBranch,
    createWorld,
    updateWorld,
    deleteWorld,
  } = useWorld();

  const [notebookOpen, setNotebookOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [worldModalOpen, setWorldModalOpen] = useState(false);
  const [editingWorld, setEditingWorld] = useState<WorldRecord | null>(null);
  const [syncSettings, setSyncSettings] = useState<SyncSettings>(() => getSyncSettings());
  const [isOsFullscreen, setIsOsFullscreen] = useState<boolean>(() =>
    typeof document !== 'undefined' ? Boolean(document.fullscreenElement) : false,
  );

  useEffect(() => {
    const onFsChange = () => {
      setIsOsFullscreen(Boolean(document.fullscreenElement));
    };
    document.addEventListener('fullscreenchange', onFsChange);
    return () => document.removeEventListener('fullscreenchange', onFsChange);
  }, []);

  useEffect(() => {
    return subscribeSyncSettings((next) => setSyncSettings(next));
  }, []);

  const {
    needRefresh: [needRefresh, setNeedRefresh],
    updateServiceWorker,
  } = useRegisterSW();

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key === '/') {
        e.preventDefault();
        setSearchOpen(false);
        setNotebookOpen((prev) => !prev);
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setNotebookOpen(false);
        setSearchOpen((prev) => !prev);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const handlePromoteToWiki = async (content: string, options?: PromoteToWikiOptions) => {
    if (!activeWorld || !activeBranch) {
      setEditingWorld(null);
      setWorldModalOpen(true);
      return;
    }
    const lines = content
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);
    const title = (options?.title ?? lines[0] ?? 'Notebook Spark').slice(0, 80);
    const summarySource = options?.title ? content : lines.slice(1).join(' ');
    const created = await createEntity({
      worldId: activeWorld.id,
      branchId: activeBranch.id,
      entityType: options?.entityType ?? 'concept',
      status: 'spark',
      name: title,
      summary: summarySource.slice(0, 200),
      body: content,
    });
    setNotebookOpen(false);
    navigate(`/wiki?entity=${created.id}`);
  };

  const handleSendNameToWiki = async (name: string, category: NameCategory) => {
    if (!activeWorld || !activeBranch) {
      setEditingWorld(null);
      setWorldModalOpen(true);
      return;
    }
    const created = await createEntity({
      worldId: activeWorld.id,
      branchId: activeBranch.id,
      entityType: nameCategoryToEntityType(category),
      status: 'spark',
      name,
    });
    setNotebookOpen(false);
    navigate(`/wiki?entity=${created.id}`);
  };

  const currentTitle = MODE_TITLES[location.pathname] ?? 'World Weaver';
  const isAtlas = location.pathname === '/atlas';
  const hasBanner =
    dbState.status === 'locked-other-tab' ||
    dbState.status === 'error' ||
    Boolean(activeBranch && activeBranch.status !== 'canon') ||
    needRefresh;

  const toggleFullscreen = () => {
    if (typeof document === 'undefined') return;
    if (document.fullscreenElement) {
      void document.exitFullscreen?.().catch(() => {});
    } else {
      void document.documentElement.requestFullscreen?.().catch(() => {});
    }
  };

  return (
    <div
      className={`flex flex-col bg-[var(--ww-bg)] text-[var(--ww-text)] md:flex-row ${
        isAtlas ? 'h-dvh overflow-hidden' : 'min-h-dvh'
      }`}
    >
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
      <div
        className={`flex min-h-0 min-w-0 flex-1 flex-col pb-16 md:pb-0 ${
          isAtlas ? 'overflow-hidden' : ''
        }`}
      >
        {/* Quiet Top Bar */}
        <header className="sticky top-0 z-20 flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-[var(--ww-border)] bg-[var(--ww-surface)]/90 px-3 py-2.5 backdrop-blur-sm sm:px-6 sm:py-3">
          <div className="flex items-center gap-2 sm:gap-3">
            <h1 className="font-literary text-lg font-semibold tracking-tight sm:text-xl">{currentTitle}</h1>
            {dbState.status === 'initializing' && <Badge tone="neutral">Opening local world…</Badge>}
            {dbState.status === 'locked-other-tab' && (
              <Badge tone="warning">Open in another tab</Badge>
            )}
            {dbState.status === 'error' && <Badge tone="danger">Storage issue</Badge>}
          </div>

          <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
            {worlds.length > 0 ? (
              <div className="flex items-center gap-1 rounded-xl border border-[var(--ww-border)] bg-[var(--ww-bg)] px-2 py-1">
                <Globe className="h-3.5 w-3.5 text-[var(--ww-accent)]" />
                <select
                  aria-label="Active world"
                  value={activeWorld?.id ?? ''}
                  onChange={(e) => void selectWorld(e.target.value)}
                  className="max-w-[140px] bg-transparent text-xs font-medium text-[var(--ww-text)] focus:outline-none sm:max-w-[200px]"
                >
                  {worlds.map((w) => (
                    <option key={w.id} value={w.id}>
                      {w.name}
                    </option>
                  ))}
                </select>
                {activeWorld && (
                  <button
                    type="button"
                    onClick={() => {
                      setEditingWorld(activeWorld);
                      setWorldModalOpen(true);
                    }}
                    title="World Settings (Spine, Art Style, Calendar)"
                    className="rounded px-1.5 py-0.5 text-[11px] text-[var(--ww-text-muted)] hover:bg-[var(--ww-surface-elevated)] hover:text-[var(--ww-text)] cursor-pointer"
                  >
                    Edit
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    setEditingWorld(null);
                    setWorldModalOpen(true);
                  }}
                  title="Create New World"
                  className="rounded p-0.5 text-[var(--ww-text-muted)] hover:bg-[var(--ww-surface-elevated)] hover:text-[var(--ww-accent)] cursor-pointer"
                >
                  <Plus className="h-3.5 w-3.5" />
                </button>
              </div>
            ) : (
              <Button
                size="sm"
                variant="secondary"
                onClick={() => {
                  setEditingWorld(null);
                  setWorldModalOpen(true);
                }}
              >
                <Globe className="h-3.5 w-3.5 text-[var(--ww-accent)]" />
                <span className="hidden sm:inline">New World</span>
              </Button>
            )}

            {activeWorld && branches.length > 0 && (
              <div
                className={`flex items-center gap-1 rounded-xl border px-2 py-1 ${
                  activeBranch && activeBranch.status !== 'canon'
                    ? 'border-[var(--ww-accent)]/60 bg-[var(--ww-accent)]/10 text-[var(--ww-accent)]'
                    : 'border-[var(--ww-border)] bg-[var(--ww-bg)] text-[var(--ww-text)]'
                }`}
                title="Active Timeline Branch"
              >
                <GitBranch className="h-3.5 w-3.5 shrink-0 text-[var(--ww-accent)]" />
                <select
                  aria-label="Active timeline branch"
                  value={activeBranch?.id ?? ''}
                  onChange={(e) => void selectBranch(e.target.value)}
                  className="max-w-[120px] bg-transparent text-xs font-medium focus:outline-none sm:max-w-[170px]"
                >
                  {[...branches]
                    .sort((a, b) => {
                      const rank = (s: string) => (s === 'canon' ? 0 : s === 'active' ? 1 : 2);
                      return rank(a.status) - rank(b.status);
                    })
                    .map((b) => (
                      <option key={b.id} value={b.id}>
                        {b.name}
                        {b.status === 'merged'
                          ? ' (merged)'
                          : b.status === 'archived'
                            ? ' (archived)'
                            : ''}
                      </option>
                    ))}
                </select>
              </div>
            )}

            <Button
              size="sm"
              variant="secondary"
              onClick={() => setSearchOpen(true)}
              title="Universal Search (Ctrl + K)"
            >
              <Search className="h-4 w-4 text-[var(--ww-accent)]" />
              <span className="hidden sm:inline">Search</span>
            </Button>

            <Button
              size="sm"
              variant="secondary"
              onClick={() => setNotebookOpen(true)}
              title="Open Notebook (Ctrl + /)"
            >
              <NotebookPen className="h-4 w-4 text-[var(--ww-accent)]" />
              <span className="hidden sm:inline">Notebook</span>
            </Button>

            <Button
              size="sm"
              variant="secondary"
              onClick={toggleFullscreen}
              title={isOsFullscreen ? 'Exit Fullscreen' : 'Enter Fullscreen (hide browser/OS bars)'}
              aria-label={isOsFullscreen ? 'Exit Fullscreen' : 'Enter Fullscreen'}
            >
              {isOsFullscreen ? (
                <Minimize2 className="h-4 w-4 text-[var(--ww-accent)]" />
              ) : (
                <Maximize2 className="h-4 w-4 text-[var(--ww-accent)]" />
              )}
            </Button>

            {(isSyncConfigured(syncSettings, getSyncToken()) ||
              syncSettings.lastStatus === 'conflict' ||
              syncSettings.lastStatus === 'error') && (
              <Button
                size="sm"
                variant="secondary"
                onClick={() => navigate('/settings')}
                title={
                  syncSettings.lastStatus === 'conflict'
                    ? 'Cloud Sync conflict — click to resolve'
                    : syncSettings.lastStatus === 'error'
                      ? 'Cloud Sync issue — click to inspect'
                      : syncSettings.lastSyncedAt
                        ? `Cloud Sync (${syncSettings.lastDirection ?? 'synced'} ${new Date(syncSettings.lastSyncedAt).toLocaleString()})`
                        : 'Cloud Sync configured'
                }
              >
                <Cloud
                  className={`h-4 w-4 ${
                    syncSettings.lastStatus === 'conflict'
                      ? 'text-[var(--ww-warning)]'
                      : syncSettings.lastStatus === 'error'
                        ? 'text-[var(--ww-danger)]'
                        : 'text-[var(--ww-accent)]'
                  }`}
                />
              </Button>
            )}
          </div>
        </header>

        {/* Banners (Tab Lock / DB Error / PWA Update) */}
        {hasBanner && (
          <div className="shrink-0 space-y-2 px-4 pt-3 sm:px-6">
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

          {activeBranch && activeBranch.status !== 'canon' && (
            <div className="mx-auto flex max-w-4xl flex-wrap items-center justify-between gap-2 rounded-xl border border-[var(--ww-accent)]/40 bg-[var(--ww-accent)]/10 px-4 py-2 text-xs">
              <div className="flex items-center gap-2">
                <GitBranch className="h-3.5 w-3.5 shrink-0 text-[var(--ww-accent)]" />
                <span>
                  Viewing alternate timeline: <strong>{activeBranch.name}</strong> — Main Canon is unchanged until you merge.
                </span>
              </div>
              {branches.find((b) => b.status === 'canon') && (
                <button
                  type="button"
                  onClick={() => {
                    const canon = branches.find((b) => b.status === 'canon');
                    if (canon) void selectBranch(canon.id);
                  }}
                  className="font-medium text-[var(--ww-accent)] hover:underline cursor-pointer"
                >
                  Return to Main Canon
                </button>
              )}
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
        )}

        {/* Route Content */}
        <main
          className={`flex min-h-0 flex-1 flex-col ${
            isAtlas ? 'overflow-hidden p-2 sm:p-3' : 'px-4 py-6 sm:px-6'
          }`}
        >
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

      <NotebookDrawer
        open={notebookOpen}
        onClose={() => setNotebookOpen(false)}
        settingPackId={activeSettingPack.id}
        worldId={activeWorld?.id ?? null}
        branchId={activeBranch?.id ?? null}
        onPromoteToWiki={handlePromoteToWiki}
        onSendNameToWiki={handleSendNameToWiki}
      />

      <SearchModal
        open={searchOpen}
        worldId={activeWorld?.id ?? null}
        branchId={activeBranch?.id ?? null}
        onClose={() => setSearchOpen(false)}
        onSelectEntity={(entityId) => navigate(`/wiki?entity=${entityId}`)}
        onSearchAtlas={searchAtlas}
        onSelectAtlasHit={(hit) =>
          navigate(
            hit.kind === 'pin'
              ? `/atlas?map=${hit.mapId}&pin=${hit.id}`
              : `/atlas?map=${hit.mapId}`,
          )
        }
      />

      <WorldModal
        open={worldModalOpen}
        world={editingWorld}
        onClose={() => setWorldModalOpen(false)}
        onSave={async (input, existingId) => {
          if (existingId) {
            await updateWorld(existingId, input);
          } else {
            await createWorld(input);
          }
        }}
        onDelete={async (worldId) => {
          await deleteWorld(worldId);
        }}
      />
    </div>
  );
}
