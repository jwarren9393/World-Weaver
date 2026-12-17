import React, { useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  Database,
  Eye,
  EyeOff,
  Image as ImageIcon,
  Palette,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  Sun,
  Moon,
} from 'lucide-react';
import {
  clearNanoGptApiKey,
  getNanoGptApiKey,
  getNanoGptSettings,
  nanoGptClient,
  saveNanoGptSettings,
  setNanoGptApiKey,
  type CreditUsageResult,
  type NanoGptImageModel,
  type NanoGptModel,
  type NanoGptSettings,
} from '../core/ai';
import { mediaStore } from '../core/media';
import { SKIN_META, useTheme } from '../core/theme';
import { Badge, Button, Card } from '../shared';
import { useDb } from './DbContext';

export function SettingsPage(): React.JSX.Element {
  const { settings: theme, setSkin, setMode, setUiScale, setReadingFontSize, resetTheme } = useTheme();
  const { state: dbState, retry: retryDb, requestPersistence } = useDb();

  // NanoGPT state
  const [apiKeyInput, setApiKeyInput] = useState<string>(() => getNanoGptApiKey());
  const [showKey, setShowKey] = useState(false);
  const [keySavedFlash, setKeySavedFlash] = useState(false);
  const [aiSettings, setAiSettings] = useState<NanoGptSettings>(() => getNanoGptSettings());

  const [usage, setUsage] = useState<CreditUsageResult | null>(null);
  const [usageLoading, setUsageLoading] = useState(false);
  const [usageError, setUsageError] = useState<string | null>(null);

  const [models, setModels] = useState<NanoGptModel[]>([]);
  const [modelsLoading, setModelsLoading] = useState(false);
  const [modelsError, setModelsError] = useState<string | null>(null);
  const [modelFilter, setModelFilter] = useState('');

  const [showImageCatalog, setShowImageCatalog] = useState(false);
  const [imageModels, setImageModels] = useState<NanoGptImageModel[]>([]);
  const [imageModelsLoading, setImageModelsLoading] = useState(false);
  const [imageModelsError, setImageModelsError] = useState<string | null>(null);

  const [opfsMediaCount, setOpfsMediaCount] = useState<number | null>(null);

  useEffect(() => {
    void mediaStore
      .list()
      .then((items) => setOpfsMediaCount(items.length))
      .catch(() => setOpfsMediaCount(null));
  }, []);

  const updateAiSettings = (patch: Partial<NanoGptSettings>) => {
    setAiSettings((prev) => saveNanoGptSettings({ ...prev, ...patch }));
  };

  const handleSaveKey = () => {
    setNanoGptApiKey(apiKeyInput);
    setKeySavedFlash(true);
    window.setTimeout(() => setKeySavedFlash(false), 2000);
  };

  const handleClearKey = () => {
    clearNanoGptApiKey();
    setApiKeyInput('');
    setUsage(null);
  };

  const handleCheckUsage = async () => {
    setUsageLoading(true);
    setUsageError(null);
    try {
      const result = await nanoGptClient.fetchCreditUsage();
      setUsage(result);
    } catch (err) {
      setUsageError(err instanceof Error ? err.message : String(err));
    } finally {
      setUsageLoading(false);
    }
  };

  const handleLoadModels = async () => {
    setModelsLoading(true);
    setModelsError(null);
    try {
      const list = await nanoGptClient.listModels();
      setModels(list);
    } catch (err) {
      setModelsError(err instanceof Error ? err.message : String(err));
    } finally {
      setModelsLoading(false);
    }
  };

  const handleLoadImageModels = async (subscriptionOnly: boolean) => {
    setImageModelsLoading(true);
    setImageModelsError(null);
    try {
      const list = await nanoGptClient.listImageModels({ subscriptionOnly });
      setImageModels(list);
    } catch (err) {
      setImageModelsError(err instanceof Error ? err.message : String(err));
    } finally {
      setImageModelsLoading(false);
    }
  };

  const filteredModels = useMemo(() => {
    const q = modelFilter.trim().toLowerCase();
    if (!q) return models;
    return models.filter(
      (m) => m.name.toLowerCase().includes(q) || m.id.toLowerCase().includes(q),
    );
  }, [models, modelFilter]);

  return (
    <div className="mx-auto max-w-4xl space-y-6 pb-10">
      {/* 1. Appearance & Literary Skins */}
      <Card elevated className="space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <Palette className="h-5 w-5 text-[var(--ww-accent)]" />
            <div>
              <h2 className="font-literary text-lg font-semibold">Appearance &amp; Literary Skins</h2>
              <p className="text-xs text-[var(--ww-text-muted)]">
                Choose a calm reading palette and typography scale
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <Button
              size="sm"
              variant={theme.mode === 'light' ? 'primary' : 'secondary'}
              onClick={() => setMode('light')}
            >
              <Sun className="h-3.5 w-3.5" /> Light
            </Button>
            <Button
              size="sm"
              variant={theme.mode === 'dark' ? 'primary' : 'secondary'}
              onClick={() => setMode('dark')}
            >
              <Moon className="h-3.5 w-3.5" /> Dark
            </Button>
            <Button size="sm" variant="ghost" onClick={resetTheme}>
              Reset
            </Button>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {SKIN_META.map((skin) => {
            const active = theme.skin === skin.id;
            const swatchBg = theme.mode === 'dark' ? skin.swatchDark : skin.swatchLight;
            return (
              <button
                key={skin.id}
                type="button"
                onClick={() => setSkin(skin.id)}
                className={`flex items-start gap-3 rounded-xl border p-3 text-left transition-colors cursor-pointer ${
                  active
                    ? 'border-[var(--ww-accent)] bg-[var(--ww-accent)]/8'
                    : 'border-[var(--ww-border)] bg-[var(--ww-surface)] hover:border-[var(--ww-accent)]/60'
                }`}
              >
                <span
                  className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-[var(--ww-border)]"
                  style={{ backgroundColor: swatchBg }}
                >
                  <span
                    className="h-3 w-3 rounded-full"
                    style={{ backgroundColor: skin.accentPreview }}
                  />
                </span>
                <span className="min-w-0">
                  <span className="block text-sm font-semibold">{skin.label}</span>
                  <span className="block text-xs text-[var(--ww-text-muted)]">
                    {skin.description}
                  </span>
                </span>
              </button>
            );
          })}
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <label className="space-y-1.5 text-sm">
            <span className="flex justify-between font-medium">
              <span>Interface scale</span>
              <span className="text-[var(--ww-text-muted)]">{Math.round(theme.uiScale * 100)}%</span>
            </span>
            <input
              type="range"
              min={0.85}
              max={1.2}
              step={0.05}
              value={theme.uiScale}
              onChange={(e) => setUiScale(Number(e.target.value))}
              className="w-full accent-[var(--ww-accent)]"
            />
          </label>

          <label className="space-y-1.5 text-sm">
            <span className="flex justify-between font-medium">
              <span>Reading font size</span>
              <span className="text-[var(--ww-text-muted)]">{theme.readingFontSize}px</span>
            </span>
            <input
              type="range"
              min={14}
              max={22}
              step={1}
              value={theme.readingFontSize}
              onChange={(e) => setReadingFontSize(Number(e.target.value))}
              className="w-full accent-[var(--ww-accent)]"
            />
          </label>
        </div>

        <div className="rounded-xl border border-[var(--ww-border)] bg-[var(--ww-bg)] p-4">
          <p className="font-literary text-sm font-semibold text-[var(--ww-accent)]">
            Typography Preview
          </p>
          <p className="ww-reading-prose mt-1 text-[var(--ww-text)]">
            “In the third year of the Ash Lantern, the cartographers of Highbridge redrew the coast — not as it was, but as the crown wished it remembered.”
          </p>
        </div>
      </Card>

      {/* 2. AI & NanoGPT */}
      <Card elevated className="space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <Sparkles className="h-5 w-5 text-[var(--ww-accent)]" />
            <div>
              <h2 className="font-literary text-lg font-semibold">AI &amp; NanoGPT</h2>
              <p className="text-xs text-[var(--ww-text-muted)]">
                Your API key stays only on this device and is never included in backups or cloud sync
              </p>
            </div>
          </div>
          {getNanoGptApiKey() ? (
            <Badge tone="success">
              <CheckCircle2 className="h-3.5 w-3.5" /> Key saved locally
            </Badge>
          ) : (
            <Badge tone="neutral">No key set</Badge>
          )}
        </div>

        <div className="flex flex-col gap-2 sm:flex-row">
          <div className="relative flex-1">
            <input
              type={showKey ? 'text' : 'password'}
              value={apiKeyInput}
              onChange={(e) => setApiKeyInput(e.target.value)}
              placeholder="Paste your NanoGPT API key…"
              autoComplete="off"
              className="w-full rounded-lg border border-[var(--ww-border)] bg-[var(--ww-surface)] px-3 py-2 pr-10 text-sm focus:border-[var(--ww-accent)] focus:outline-none"
            />
            <button
              type="button"
              onClick={() => setShowKey((v) => !v)}
              aria-label={showKey ? 'Hide API key' : 'Show API key'}
              className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[var(--ww-text-muted)] hover:text-[var(--ww-text)] cursor-pointer"
            >
              {showKey ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
            </button>
          </div>
          <Button variant="primary" onClick={handleSaveKey}>
            {keySavedFlash ? 'Saved!' : 'Save Key'}
          </Button>
          <Button variant="secondary" onClick={handleClearKey}>
            Clear
          </Button>
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div className="space-y-1.5">
            <span className="block text-sm font-medium">Billing Mode</span>
            <div className="flex gap-2">
              <Button
                size="sm"
                variant={aiSettings.billingMode === 'payg' ? 'primary' : 'secondary'}
                onClick={() => updateAiSettings({ billingMode: 'payg' })}
              >
                Pay-as-you-go
              </Button>
              <Button
                size="sm"
                variant={aiSettings.billingMode === 'subscription' ? 'primary' : 'secondary'}
                onClick={() => updateAiSettings({ billingMode: 'subscription' })}
              >
                Subscription
              </Button>
            </div>
          </div>

          <div className="flex items-center justify-between rounded-xl border border-[var(--ww-border)] bg-[var(--ww-surface)] px-3.5 py-2.5">
            <div>
              <span className="block text-sm font-medium">Use local dev proxy</span>
              <span className="block text-xs text-[var(--ww-text-muted)]">
                Routes via /nano-gpt during local Vite dev/preview
              </span>
            </div>
            <input
              type="checkbox"
              checked={aiSettings.useDevProxy}
              onChange={(e) => updateAiSettings({ useDevProxy: e.target.checked })}
              className="h-4 w-4 accent-[var(--ww-accent)]"
            />
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <Button size="sm" onClick={handleCheckUsage} disabled={usageLoading}>
            <RefreshCw className={`h-3.5 w-3.5 ${usageLoading ? 'animate-spin' : ''}`} />
            {usageLoading ? 'Checking…' : 'Check Balance & Usage'}
          </Button>
          {usage && (
            <div className="flex flex-wrap items-center gap-2 text-xs">
              {usage.balanceUsd !== null && (
                <Badge tone="success">Balance: ${usage.balanceUsd.toFixed(4)}</Badge>
              )}
              {usage.subscriptionRemainingLabel && (
                <Badge tone="accent">Subscription: {usage.subscriptionRemainingLabel}</Badge>
              )}
            </div>
          )}
          {usageError && <span className="text-xs text-[var(--ww-danger)]">{usageError}</span>}
        </div>

        {/* Text Model Picker */}
        <div className="space-y-2.5 border-t border-[var(--ww-border)] pt-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <span className="text-sm font-medium">Default Text Model</span>
              <p className="text-xs text-[var(--ww-text-muted)]">
                Current: <code className="text-[var(--ww-text)]">{aiSettings.defaultModel}</code>
              </p>
            </div>
            <Button size="sm" onClick={handleLoadModels} disabled={modelsLoading}>
              <RefreshCw className={`h-3.5 w-3.5 ${modelsLoading ? 'animate-spin' : ''}`} />
              {modelsLoading ? 'Loading…' : 'Refresh Models'}
            </Button>
          </div>
          {modelsError && <p className="text-xs text-[var(--ww-danger)]">{modelsError}</p>}

          {models.length > 0 && (
            <div className="space-y-2">
              <input
                type="search"
                value={modelFilter}
                onChange={(e) => setModelFilter(e.target.value)}
                placeholder="Filter models by name or ID…"
                className="w-full rounded-lg border border-[var(--ww-border)] bg-[var(--ww-surface)] px-3 py-1.5 text-sm focus:border-[var(--ww-accent)] focus:outline-none"
              />
              <div className="max-h-48 space-y-1 overflow-y-auto rounded-lg border border-[var(--ww-border)] bg-[var(--ww-surface)] p-1.5">
                {filteredModels.slice(0, 60).map((m) => {
                  const selected = m.id === aiSettings.defaultModel;
                  return (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => updateAiSettings({ defaultModel: m.id })}
                      className={`flex w-full items-center justify-between rounded-md px-2.5 py-1.5 text-left text-xs cursor-pointer ${
                        selected
                          ? 'bg-[var(--ww-accent)] text-[var(--ww-accent-contrast)]'
                          : 'hover:bg-[var(--ww-bg)]'
                      }`}
                    >
                      <span className="truncate font-medium">{m.name}</span>
                      <span className="ml-2 shrink-0 opacity-75">{m.id}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </div>

        {/* Image Model Catalog */}
        <div className="space-y-2.5 border-t border-[var(--ww-border)] pt-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <ImageIcon className="h-4 w-4 text-[var(--ww-accent)]" />
              <span className="text-sm font-medium">Image Model Catalog</span>
            </div>
            <div className="flex items-center gap-2">
              <label className="flex items-center gap-1.5 text-xs text-[var(--ww-text-muted)] cursor-pointer">
                <input
                  type="checkbox"
                  checked={aiSettings.subscriptionOnlyImages}
                  onChange={(e) => {
                    const checked = e.target.checked;
                    updateAiSettings({ subscriptionOnlyImages: checked });
                    if (showImageCatalog) {
                      void handleLoadImageModels(checked);
                    }
                  }}
                  className="accent-[var(--ww-accent)]"
                />
                Subscription-included only
              </label>
              <Button
                size="sm"
                onClick={() => {
                  const next = !showImageCatalog;
                  setShowImageCatalog(next);
                  if (next && imageModels.length === 0) {
                    void handleLoadImageModels(aiSettings.subscriptionOnlyImages);
                  }
                }}
              >
                {showImageCatalog ? 'Hide Catalog' : 'Browse Image Models'}
              </Button>
            </div>
          </div>

          {showImageCatalog && (
            <div className="space-y-2">
              {imageModelsLoading && (
                <p className="text-xs text-[var(--ww-text-muted)]">Loading image catalog…</p>
              )}
              {imageModelsError && (
                <p className="text-xs text-[var(--ww-danger)]">{imageModelsError}</p>
              )}
              {!imageModelsLoading && imageModels.length > 0 && (
                <div className="max-h-48 space-y-1 overflow-y-auto rounded-lg border border-[var(--ww-border)] bg-[var(--ww-surface)] p-1.5">
                  {imageModels.slice(0, 60).map((m) => {
                    const selected = m.id === aiSettings.defaultImageModel;
                    return (
                      <button
                        key={m.id}
                        type="button"
                        onClick={() => updateAiSettings({ defaultImageModel: m.id })}
                        className={`flex w-full items-center justify-between rounded-md px-2.5 py-1.5 text-left text-xs cursor-pointer ${
                          selected
                            ? 'bg-[var(--ww-accent)] text-[var(--ww-accent-contrast)]'
                            : 'hover:bg-[var(--ww-bg)]'
                        }`}
                      >
                        <span className="truncate font-medium">{m.name}</span>
                        <span className="ml-2 shrink-0 opacity-75">
                          {m.subscriptionIncluded ? 'Included' : m.isPaid ? 'Paid' : m.id}
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          )}
        </div>
      </Card>

      {/* 3. Storage & Database Safety */}
      <Card elevated className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <Database className="h-5 w-5 text-[var(--ww-accent)]" />
            <div>
              <h2 className="font-literary text-lg font-semibold">Storage &amp; Database Safety</h2>
              <p className="text-xs text-[var(--ww-text-muted)]">
                Local-first SQLite WASM + OPFS storage on your device
              </p>
            </div>
          </div>
          <Badge
            tone={
              dbState.status === 'ready'
                ? 'success'
                : dbState.status === 'locked-other-tab'
                  ? 'warning'
                  : dbState.status === 'error'
                    ? 'danger'
                    : 'neutral'
            }
          >
            {dbState.status === 'ready'
              ? 'Database Ready'
              : dbState.status === 'locked-other-tab'
                ? 'Locked by Another Tab'
                : dbState.status === 'error'
                  ? 'Needs Attention'
                  : 'Starting…'}
          </Badge>
        </div>

        <div className="grid grid-cols-1 gap-3 text-sm sm:grid-cols-2">
          <div className="rounded-xl border border-[var(--ww-border)] bg-[var(--ww-surface)] p-3">
            <span className="block text-xs text-[var(--ww-text-muted)]">Schema &amp; VFS</span>
            <span className="font-medium">
              v{dbState.schemaVersion || 1} · {dbState.vfs ?? 'opfs-sahpool'}
            </span>
          </div>

          <div className="rounded-xl border border-[var(--ww-border)] bg-[var(--ww-surface)] p-3">
            <span className="block text-xs text-[var(--ww-text-muted)]">Auto-Wipe Protection</span>
            <span className="inline-flex items-center gap-1.5 font-medium text-[var(--ww-success)]">
              <ShieldCheck className="h-4 w-4" /> Enabled (never wipes on open failure)
            </span>
          </div>

          <div className="rounded-xl border border-[var(--ww-border)] bg-[var(--ww-surface)] p-3">
            <span className="block text-xs text-[var(--ww-text-muted)]">Browser Persistent Storage</span>
            <div className="mt-1 flex items-center justify-between gap-2">
              <span className="font-medium capitalize">{dbState.persistence}</span>
              {dbState.persistence !== 'persisted' && (
                <Button size="sm" onClick={() => void requestPersistence()}>
                  Request
                </Button>
              )}
            </div>
          </div>

          <div className="rounded-xl border border-[var(--ww-border)] bg-[var(--ww-surface)] p-3">
            <span className="block text-xs text-[var(--ww-text-muted)]">OPFS Media Files</span>
            <span className="font-medium">
              {opfsMediaCount !== null ? `${opfsMediaCount} stored blobs` : 'Ready'}
            </span>
          </div>
        </div>

        {dbState.status !== 'ready' && (
          <div className="flex items-center justify-between gap-3 rounded-xl border border-[var(--ww-warning)]/40 bg-[var(--ww-warning)]/10 p-3 text-xs">
            <span>{dbState.errorMessage ?? 'Database is initializing…'}</span>
            <Button size="sm" onClick={() => void retryDb()}>
              Retry Connection
            </Button>
          </div>
        )}
      </Card>
    </div>
  );
}
