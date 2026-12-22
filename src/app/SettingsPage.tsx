import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Archive,
  CheckCircle2,
  Cloud,
  CloudDownload,
  CloudUpload,
  Database,
  Download,
  Eye,
  EyeOff,
  Image as ImageIcon,
  Lock,
  Palette,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  Sun,
  Moon,
  Upload,
} from 'lucide-react';
import {
  clearProviderApiKey,
  getImageProviderApiKey,
  getImageProviderPreset,
  getNanoGptSettings,
  getProviderApiKey,
  getTextBaseUrl,
  getTextProviderPreset,
  IMAGE_PROVIDER_PRESETS,
  isDevProxyAvailable,
  isLocalCustomEndpoint,
  nanoGptClient,
  normalizeCustomBaseUrl,
  saveNanoGptSettings,
  setProviderApiKey,
  TEXT_PROVIDER_PRESETS,
  type CreditUsageResult,
  type ImageProviderId,
  type NanoGptImageModel,
  type NanoGptModel,
  type NanoGptSettings,
  type TextProviderId,
} from '../core/ai';
import {
  exportBackupArchive,
  formatBackupBytes,
  inspectBackupArchive,
  restoreBackupArchive,
  triggerBackupDownload,
  type BackupInspection,
  type BackupProgress,
} from '../core/backup';
import { dbClient } from '../core/db';
import { mediaStore } from '../core/media';
import {
  clearSyncPassphrase,
  clearSyncToken,
  getSyncPassphrase,
  getSyncSettings,
  getSyncToken,
  isSyncConfigured,
  normalizeWorkerUrl,
  saveSyncSettings,
  setSyncPassphrase,
  setSyncToken,
  subscribeSyncSettings,
  syncClient,
  type SyncProgress,
  type SyncSettings,
} from '../core/sync';
import { SKIN_META, useTheme } from '../core/theme';
import { useWorld } from '../modules/worlds';
import { Badge, Button, Card } from '../shared';
import { useDb } from './DbContext';

export function SettingsPage(): React.JSX.Element {
  const { settings: theme, setSkin, setMode, setUiScale, setReadingFontSize, resetTheme } = useTheme();
  const { state: dbState, retry: retryDb, requestPersistence } = useDb();
  const { refreshWorlds } = useWorld();

  // AI Providers & Models state
  const [aiSettings, setAiSettings] = useState<NanoGptSettings>(() => getNanoGptSettings());
  const [apiKeyInput, setApiKeyInput] = useState<string>(() =>
    getProviderApiKey(getNanoGptSettings().textProvider),
  );
  const [showKey, setShowKey] = useState(false);
  const [keySavedFlash, setKeySavedFlash] = useState(false);
  const [keySavedVersion, setKeySavedVersion] = useState(0);

  // Separate image provider key input shown when imageProvider !== 'none' and !== textProvider
  const [imageKeyInput, setImageKeyInput] = useState<string>(() =>
    getImageProviderApiKey(getNanoGptSettings().imageProvider),
  );
  const [showImageKey, setShowImageKey] = useState(false);
  const [imageKeySavedFlash, setImageKeySavedFlash] = useState(false);
  const [imageModelIdInput, setImageModelIdInput] = useState<string>(
    () => getNanoGptSettings().defaultImageModel,
  );

  const [usage, setUsage] = useState<CreditUsageResult | null>(null);
  const [usageLoading, setUsageLoading] = useState(false);
  const [usageError, setUsageError] = useState<string | null>(null);

  const [models, setModels] = useState<NanoGptModel[]>([]);
  const [modelsLoading, setModelsLoading] = useState(false);
  const [modelsError, setModelsError] = useState<string | null>(null);
  const [modelFilter, setModelFilter] = useState('');
  const [modelIdInput, setModelIdInput] = useState<string>(() => getNanoGptSettings().defaultModel);

  const [showImageCatalog, setShowImageCatalog] = useState(false);
  const [imageModels, setImageModels] = useState<NanoGptImageModel[]>([]);
  const [imageModelsLoading, setImageModelsLoading] = useState(false);
  const [imageModelsError, setImageModelsError] = useState<string | null>(null);

  const [opfsMediaCount, setOpfsMediaCount] = useState<number | null>(null);

  // Portable Local Backup (.ww-backup) state
  const backupFileInputRef = useRef<HTMLInputElement | null>(null);
  const [backupBusy, setBackupBusy] = useState<'export' | 'inspect' | 'restore' | null>(null);
  const [backupProgress, setBackupProgress] = useState<BackupProgress | null>(null);
  const [backupNotice, setBackupNotice] = useState<string | null>(null);
  const [backupError, setBackupError] = useState<string | null>(null);
  const [pendingBackup, setPendingBackup] = useState<{
    bytes: Uint8Array;
    fileName: string;
    inspection: BackupInspection;
  } | null>(null);

  // Cloud Sync (Two-Lane R2) state
  const [syncSettings, setSyncSettings] = useState<SyncSettings>(() => getSyncSettings());
  const [workerUrlInput, setWorkerUrlInput] = useState<string>(() => getSyncSettings().workerUrl);
  const [syncTokenInput, setSyncTokenInput] = useState<string>(() => getSyncToken());
  const [showSyncToken, setShowSyncToken] = useState(false);
  const [syncPassphraseInput, setSyncPassphraseInput] = useState<string>(() => getSyncPassphrase());
  const [showSyncPassphrase, setShowSyncPassphrase] = useState(false);
  const [syncSavedFlash, setSyncSavedFlash] = useState(false);
  const [syncBusy, setSyncBusy] = useState<'ping' | 'pull' | 'push' | null>(null);
  const [syncProgress, setSyncProgress] = useState<SyncProgress | null>(null);
  const [syncNotice, setSyncNotice] = useState<string | null>(null);
  const [syncError, setSyncError] = useState<string | null>(null);
  const [confirmPullOpen, setConfirmPullOpen] = useState(false);
  const [confirmForcePushOpen, setConfirmForcePushOpen] = useState(false);
  const [mediaSyncCounts, setMediaSyncCounts] = useState<{ synced: number; total: number } | null>(
    null,
  );

  const refreshMediaCounts = () => {
    void mediaStore
      .list()
      .then((items) => setOpfsMediaCount(items.length))
      .catch(() => setOpfsMediaCount(null));
    if (dbState.status === 'ready') {
      void dbClient
        .query<{ total: number; synced: number }>(
          'SELECT COUNT(*) AS total, COALESCE(SUM(CASE WHEN r2_synced = 1 THEN 1 ELSE 0 END), 0) AS synced FROM media_assets;',
        )
        .then((rows) => {
          const row = rows[0];
          if (row) {
            setMediaSyncCounts({
              total: Number(row.total ?? 0),
              synced: Number(row.synced ?? 0),
            });
          }
        })
        .catch(() => setMediaSyncCounts(null));
    }
  };

  useEffect(() => {
    refreshMediaCounts();
  }, [dbState.status]);

  useEffect(() => {
    return subscribeSyncSettings((next) => setSyncSettings(next));
  }, []);

  const activeProviderPreset = getTextProviderPreset(aiSettings.textProvider);
  const activeImagePreset = getImageProviderPreset(aiSettings.imageProvider);
  const isNanoGptActive = aiSettings.textProvider === 'nanogpt';
  const isNanoGptImage = aiSettings.imageProvider === 'nanogpt';
  const isImageEnabled = aiSettings.imageProvider !== 'none';
  const imageSharesTextKey =
    isImageEnabled && aiSettings.imageProvider === aiSettings.textProvider;
  const activeSavedKey = useMemo(
    () => getProviderApiKey(aiSettings.textProvider),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [aiSettings.textProvider, keySavedVersion],
  );
  const activeSavedImageKey = useMemo(
    () => getImageProviderApiKey(aiSettings.imageProvider),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [aiSettings.imageProvider, keySavedVersion],
  );
  const normalizedCustomUrl =
    aiSettings.textProvider === 'custom' ? normalizeCustomBaseUrl(aiSettings.customBaseUrl) : '';
  const customUrlInvalid =
    aiSettings.textProvider === 'custom' &&
    aiSettings.customBaseUrl.trim().length > 0 &&
    !normalizedCustomUrl;
  const activeTextBaseUrl = getTextBaseUrl(aiSettings);
  const isLocalCustom = isLocalCustomEndpoint(aiSettings);

  const updateAiSettings = (patch: Partial<NanoGptSettings>) => {
    setAiSettings((prev) => {
      const next = saveNanoGptSettings({ ...prev, ...patch });
      if (patch.defaultModel !== undefined) {
        setModelIdInput(next.defaultModel);
      }
      if (patch.defaultImageModel !== undefined) {
        setImageModelIdInput(next.defaultImageModel);
      }
      return next;
    });
  };

  const handleSelectTextProvider = (provider: TextProviderId) => {
    if (provider === aiSettings.textProvider) return;
    updateAiSettings({ textProvider: provider });
    setApiKeyInput(getProviderApiKey(provider));
    setImageKeyInput(getImageProviderApiKey(aiSettings.imageProvider));
    setShowKey(false);
    setModels([]);
    setModelsError(null);
    setModelFilter('');
    setUsage(null);
    setUsageError(null);
  };

  const handleSelectImageProvider = (provider: ImageProviderId) => {
    if (provider === aiSettings.imageProvider) return;
    updateAiSettings({ imageProvider: provider, defaultImageModel: '' });
    setImageKeyInput(getImageProviderApiKey(provider));
    setShowImageKey(false);
    setImageModels([]);
    setImageModelsError(null);
  };

  const handleSaveKey = () => {
    setProviderApiKey(aiSettings.textProvider, apiKeyInput);
    if (imageSharesTextKey) {
      setImageKeyInput(apiKeyInput.trim());
    }
    setKeySavedVersion((v) => v + 1);
    setKeySavedFlash(true);
    window.setTimeout(() => setKeySavedFlash(false), 2000);
  };

  const handleClearKey = () => {
    clearProviderApiKey(aiSettings.textProvider);
    setApiKeyInput('');
    if (imageSharesTextKey) {
      setImageKeyInput('');
    }
    if (isNanoGptActive) {
      setUsage(null);
    }
    setKeySavedVersion((v) => v + 1);
  };

  const handleSaveImageKey = () => {
    if (aiSettings.imageProvider === 'none') return;
    setProviderApiKey(aiSettings.imageProvider, imageKeyInput);
    if (imageSharesTextKey) {
      setApiKeyInput(imageKeyInput.trim());
    }
    setKeySavedVersion((v) => v + 1);
    setImageKeySavedFlash(true);
    window.setTimeout(() => setImageKeySavedFlash(false), 2000);
  };

  const handleClearImageKey = () => {
    if (aiSettings.imageProvider === 'none') return;
    clearProviderApiKey(aiSettings.imageProvider);
    setImageKeyInput('');
    if (imageSharesTextKey) {
      setApiKeyInput('');
    }
    if (isNanoGptImage) {
      setUsage(null);
    }
    setKeySavedVersion((v) => v + 1);
  };

  const persistSyncInputs = (): SyncSettings => {
    const normalized = normalizeWorkerUrl(workerUrlInput);
    const urlChanged = normalized !== syncSettings.workerUrl;
    setWorkerUrlInput(normalized);
    setSyncToken(syncTokenInput);
    setSyncPassphrase(syncPassphraseInput);
    return saveSyncSettings({
      ...syncSettings,
      workerUrl: normalized,
      lastEtag: urlChanged ? null : syncSettings.lastEtag,
      lastStatus: urlChanged ? 'idle' : syncSettings.lastStatus,
      lastError: null,
    });
  };

  const handleSaveSync = () => {
    if (workerUrlInput.trim() && !normalizeWorkerUrl(workerUrlInput)) {
      setSyncError('Enter a valid https:// Worker URL (or http://localhost during local dev).');
      return;
    }
    setSyncError(null);
    setSyncNotice(null);
    persistSyncInputs();
    setSyncSavedFlash(true);
    window.setTimeout(() => setSyncSavedFlash(false), 2000);
  };

  const handleClearSyncCredentials = () => {
    clearSyncToken();
    clearSyncPassphrase();
    setSyncTokenInput('');
    setSyncPassphraseInput('');
    saveSyncSettings({
      ...syncSettings,
      lastEtag: null,
      lastStatus: 'idle',
      lastError: null,
    });
    setSyncNotice('Sync token and passphrase cleared from this device.');
    setSyncError(null);
  };

  const handleTestSync = async () => {
    persistSyncInputs();
    setSyncBusy('ping');
    setSyncError(null);
    setSyncNotice(null);
    try {
      const res = await syncClient.ping();
      const sizeKb = res.size > 0 ? `${(res.size / 1024).toFixed(1)} KB` : '0 KB';
      setSyncNotice(
        res.hasData
          ? `Connected to Worker. Cloud snapshot found (${sizeKb}).`
          : 'Connected to Worker. Bucket is empty and ready for your first push.',
      );
    } catch (err) {
      setSyncError(err instanceof Error ? err.message : String(err));
    } finally {
      setSyncBusy(null);
    }
  };

  const handlePushSync = async (force = false) => {
    persistSyncInputs();
    setSyncBusy('push');
    setSyncError(null);
    setSyncNotice(null);
    setConfirmPullOpen(false);
    setConfirmForcePushOpen(false);
    try {
      const res = await syncClient.push({
        force,
        onProgress: (p) => setSyncProgress(p),
      });
      if (res.status === 'conflict') {
        setSyncError(res.message);
      } else {
        const missingNote =
          res.missingLocalMedia > 0
            ? `, ${res.missingLocalMedia} missing locally (skipped)`
            : '';
        setSyncNotice(
          `Pushed snapshot to cloud · ${res.uploadedMedia} media uploaded, ${res.skippedMedia} already in cloud${missingNote}.`,
        );
        refreshMediaCounts();
      }
    } catch (err) {
      setSyncError(err instanceof Error ? err.message : String(err));
    } finally {
      setSyncBusy(null);
      setSyncProgress(null);
    }
  };

  const handlePullSync = async () => {
    persistSyncInputs();
    setConfirmPullOpen(false);
    setSyncBusy('pull');
    setSyncError(null);
    setSyncNotice(null);
    try {
      const res = await syncClient.pull({
        onProgress: (p) => setSyncProgress(p),
      });
      if (res.status === 'empty') {
        setSyncNotice(res.message);
      } else {
        await refreshWorlds();
        refreshMediaCounts();
        const missingNote =
          res.missingMedia > 0 ? `, ${res.missingMedia} missing in cloud` : '';
        setSyncNotice(
          `Pulled cloud snapshot · ${res.downloadedMedia} media downloaded, ${res.skippedMedia} already on device${missingNote}.`,
        );
      }
    } catch (err) {
      setSyncError(err instanceof Error ? err.message : String(err));
    } finally {
      setSyncBusy(null);
      setSyncProgress(null);
    }
  };

  const handleExportBackup = async () => {
    setBackupBusy('export');
    setBackupError(null);
    setBackupNotice(null);
    setBackupProgress(null);
    try {
      const result = await exportBackupArchive({
        onProgress: (p) => setBackupProgress(p),
      });
      triggerBackupDownload(result.bytes, result.filename);
      const missingNote =
        result.missingMedia > 0 ? ` (${result.missingMedia} missing local media skipped)` : '';
      setBackupNotice(
        `Exported ${result.filename} · ${formatBackupBytes(result.bytes.byteLength)} · ${result.manifest.worldCount} world(s), ${result.manifest.entityCount} entries, ${result.manifest.mapCount} maps, ${result.manifest.mediaCount} media files${missingNote}.`,
      );
    } catch (err) {
      setBackupError(err instanceof Error ? err.message : String(err));
    } finally {
      setBackupBusy(null);
      setBackupProgress(null);
    }
  };

  const handleSelectBackupFile = async (file: File | null) => {
    if (!file) return;
    setBackupBusy('inspect');
    setBackupError(null);
    setBackupNotice(null);
    setPendingBackup(null);
    try {
      const bytes = new Uint8Array(await file.arrayBuffer());
      const inspection = inspectBackupArchive(bytes);
      setPendingBackup({
        bytes,
        fileName: file.name,
        inspection,
      });
    } catch (err) {
      setBackupError(err instanceof Error ? err.message : String(err));
    } finally {
      setBackupBusy(null);
      if (backupFileInputRef.current) {
        backupFileInputRef.current.value = '';
      }
    }
  };

  const handleConfirmRestoreBackup = async () => {
    if (!pendingBackup) return;
    setBackupBusy('restore');
    setBackupError(null);
    setBackupNotice(null);
    try {
      const result = await restoreBackupArchive(pendingBackup.bytes, {
        onProgress: (p) => setBackupProgress(p),
      });
      await refreshWorlds();
      refreshMediaCounts();
      setPendingBackup(null);
      setBackupNotice(
        `Restored backup · ${result.manifest.worldCount} world(s), ${result.manifest.entityCount} entries, ${result.manifest.mapCount} maps, ${result.restoredMedia} media files restored. API keys, sync credentials, and appearance settings were left untouched.`,
      );
    } catch (err) {
      setBackupError(err instanceof Error ? err.message : String(err));
    } finally {
      setBackupBusy(null);
      setBackupProgress(null);
    }
  };

  const syncConfigured = isSyncConfigured(syncSettings, syncTokenInput);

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

      {/* 2. AI Providers & Models */}
      <Card elevated className="space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <Sparkles className="h-5 w-5 text-[var(--ww-accent)]" />
            <div>
              <h2 className="font-literary text-lg font-semibold">AI Providers &amp; Models</h2>
              <p className="text-xs text-[var(--ww-text-muted)]">
                Each provider’s API key stays only on this device and is never included in backups or cloud sync
              </p>
            </div>
          </div>
          {activeSavedKey ? (
            <Badge tone="success">
              <CheckCircle2 className="h-3.5 w-3.5" /> Key saved locally
            </Badge>
          ) : isLocalCustom ? (
            <Badge tone="accent">Local endpoint (key optional)</Badge>
          ) : (
            <Badge tone="neutral">No key set</Badge>
          )}
        </div>

        {/* Text / Chat Provider Selector */}
        <div className="space-y-2">
          <label className="block text-sm font-medium">Text / Chat Provider</label>
          <div className="flex flex-wrap gap-2">
            {TEXT_PROVIDER_PRESETS.map((preset) => {
              const active = aiSettings.textProvider === preset.id;
              return (
                <Button
                  key={preset.id}
                  size="sm"
                  variant={active ? 'primary' : 'secondary'}
                  onClick={() => handleSelectTextProvider(preset.id)}
                >
                  {preset.label}
                </Button>
              );
            })}
          </div>
          <p className="text-xs text-[var(--ww-text-muted)]">
            {activeProviderPreset.docsHint} {activeProviderPreset.browserNote}
          </p>
          {activeTextBaseUrl && !isNanoGptActive && (
            <p className="text-[11px] text-[var(--ww-text-muted)]">
              Endpoint: <code className="text-[var(--ww-text)]">{activeTextBaseUrl}</code>
            </p>
          )}
        </div>

        {/* Custom Base URL (only for custom provider) */}
        {aiSettings.textProvider === 'custom' && (
          <div className="space-y-1.5">
            <label className="block text-sm font-medium">Base URL (OpenAI-compatible)</label>
            <input
              type="url"
              value={aiSettings.customBaseUrl}
              onChange={(e) => updateAiSettings({ customBaseUrl: e.target.value })}
              placeholder="https://api.example.com/v1 or http://localhost:11434/v1"
              autoComplete="off"
              className="w-full rounded-lg border border-[var(--ww-border)] bg-[var(--ww-surface)] px-3 py-2 text-sm focus:border-[var(--ww-accent)] focus:outline-none"
            />
            {customUrlInvalid ? (
              <p className="text-xs text-[var(--ww-danger)]">
                Enter a valid https:// URL, or http://localhost / http://127.0.0.1 for local servers.
              </p>
            ) : normalizedCustomUrl ? (
              <p className="text-xs text-[var(--ww-text-muted)]">
                Normalized endpoint:{' '}
                <code className="text-[var(--ww-text)]">{normalizedCustomUrl}/chat/completions</code>
              </p>
            ) : (
              <p className="text-xs text-[var(--ww-text-muted)]">
                Example: Ollama uses <code className="text-[var(--ww-text)]">http://localhost:11434/v1</code>
                ; LM Studio uses <code className="text-[var(--ww-text)]">http://localhost:1234/v1</code>.
              </p>
            )}
          </div>
        )}

        {/* Active Provider API Key */}
        <div className="space-y-1.5">
          <label className="block text-sm font-medium">
            {activeProviderPreset.label} API Key
          </label>
          <div className="flex flex-col gap-2 sm:flex-row">
            <div className="relative flex-1">
              <input
                type={showKey ? 'text' : 'password'}
                value={apiKeyInput}
                onChange={(e) => setApiKeyInput(e.target.value)}
                placeholder={activeProviderPreset.apiKeyPlaceholder}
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
        </div>

        {/* NanoGPT-only billing, proxy, and usage controls */}
        {isNanoGptActive && (
          <>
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

              {isDevProxyAvailable() && (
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
              )}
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
          </>
        )}

        {/* Text Model Picker + Manual Model ID */}
        <div className="space-y-2.5 border-t border-[var(--ww-border)] pt-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <span className="text-sm font-medium">Default Text Model</span>
              <p className="text-xs text-[var(--ww-text-muted)]">
                Type or paste any model ID directly, or refresh the list from {activeProviderPreset.label}.
              </p>
            </div>
            <Button size="sm" onClick={handleLoadModels} disabled={modelsLoading}>
              <RefreshCw className={`h-3.5 w-3.5 ${modelsLoading ? 'animate-spin' : ''}`} />
              {modelsLoading ? 'Loading…' : 'Refresh Models'}
            </Button>
          </div>

          <div className="flex flex-col gap-2 sm:flex-row">
            <input
              type="text"
              value={modelIdInput}
              onChange={(e) => {
                const value = e.target.value;
                setModelIdInput(value);
                if (value.trim()) {
                  updateAiSettings({ defaultModel: value.trim() });
                }
              }}
              onBlur={() => {
                if (!modelIdInput.trim()) {
                  setModelIdInput(aiSettings.defaultModel);
                }
              }}
              placeholder={activeProviderPreset.defaultModelPlaceholder}
              autoComplete="off"
              className="flex-1 rounded-lg border border-[var(--ww-border)] bg-[var(--ww-surface)] px-3 py-2 text-sm focus:border-[var(--ww-accent)] focus:outline-none"
            />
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

        {/* Image Provider & Model Catalog (decoupled from Text Provider) */}
        <div className="space-y-3 border-t border-[var(--ww-border)] pt-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <ImageIcon className="h-4 w-4 text-[var(--ww-accent)]" />
              <span className="text-sm font-medium">Image Provider &amp; Catalog</span>
            </div>
            {aiSettings.imageProvider === 'none' ? (
              <Badge tone="neutral">Disabled</Badge>
            ) : activeSavedImageKey ? (
              <Badge tone="success">
                <CheckCircle2 className="h-3 w-3" /> {activeImagePreset.label} key ready
              </Badge>
            ) : (
              <Badge tone="warning">No {activeImagePreset.label} key</Badge>
            )}
          </div>

          <div className="flex flex-wrap gap-2">
            {IMAGE_PROVIDER_PRESETS.map((preset) => {
              const active = aiSettings.imageProvider === preset.id;
              return (
                <Button
                  key={preset.id}
                  size="sm"
                  variant={active ? 'primary' : 'secondary'}
                  onClick={() => handleSelectImageProvider(preset.id)}
                >
                  {preset.label}
                </Button>
              );
            })}
          </div>

          <p className="text-xs text-[var(--ww-text-muted)]">
            {activeImagePreset.docsHint} {activeImagePreset.billingNote}
          </p>

          {aiSettings.imageProvider === 'openrouter' && (
            <div className="flex items-start gap-2 rounded-xl border border-[var(--ww-warning)]/40 bg-[var(--ww-warning)]/10 px-3 py-2 text-xs text-[var(--ww-text)]">
              <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[var(--ww-warning)]" />
              <span>
                OpenRouter image generation uses paid account credits (no free-tier image models).
                Sketch-to-Map only enables models tagged <strong>Img2Img</strong>.
              </span>
            </div>
          )}

          {isImageEnabled && !imageSharesTextKey && (
            <div className="space-y-1.5 rounded-xl border border-[var(--ww-border)] bg-[var(--ww-surface)] p-3">
              <div className="flex items-center justify-between gap-2">
                <label className="text-xs font-medium text-[var(--ww-text)]">
                  {activeImagePreset.label} API Key (Images Only)
                </label>
                {activeSavedImageKey ? (
                  <Badge tone="success">
                    <CheckCircle2 className="h-3 w-3" /> Key saved locally
                  </Badge>
                ) : (
                  <Badge tone="neutral">No key set</Badge>
                )}
              </div>
              <div className="flex flex-col gap-2 sm:flex-row">
                <div className="relative flex-1">
                  <input
                    type={showImageKey ? 'text' : 'password'}
                    value={imageKeyInput}
                    onChange={(e) => setImageKeyInput(e.target.value)}
                    placeholder={activeImagePreset.apiKeyPlaceholder}
                    autoComplete="off"
                    className="w-full rounded-lg border border-[var(--ww-border)] bg-[var(--ww-bg)] px-3 py-1.5 pr-10 text-sm focus:border-[var(--ww-accent)] focus:outline-none"
                  />
                  <button
                    type="button"
                    onClick={() => setShowImageKey((v) => !v)}
                    aria-label={showImageKey ? 'Hide image API key' : 'Show image API key'}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[var(--ww-text-muted)] hover:text-[var(--ww-text)] cursor-pointer"
                  >
                    {showImageKey ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>
                <Button size="sm" variant="primary" onClick={handleSaveImageKey}>
                  {imageKeySavedFlash ? 'Saved!' : 'Save Key'}
                </Button>
                <Button size="sm" variant="secondary" onClick={handleClearImageKey}>
                  Clear
                </Button>
              </div>
            </div>
          )}

          {isImageEnabled && imageSharesTextKey && (
            <p className="text-[11px] text-[var(--ww-text-muted)]">
              Reusing your saved {activeImagePreset.label} API key from Text / Chat above.
            </p>
          )}

          {isImageEnabled && (
            <>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex-1 min-w-[200px]">
                  <input
                    type="text"
                    value={imageModelIdInput}
                    onChange={(e) => {
                      const val = e.target.value;
                      setImageModelIdInput(val);
                      updateAiSettings({ defaultImageModel: val.trim() });
                    }}
                    placeholder={
                      isNanoGptImage
                        ? 'Default image model ID (optional)…'
                        : 'e.g. bytedance-seed/seedream-4.5'
                    }
                    autoComplete="off"
                    className="w-full rounded-lg border border-[var(--ww-border)] bg-[var(--ww-surface)] px-3 py-1.5 text-sm focus:border-[var(--ww-accent)] focus:outline-none"
                  />
                </div>
                <div className="flex items-center gap-2">
                  {isNanoGptImage && (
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
                  )}
                  <Button
                    size="sm"
                    onClick={() => {
                      const next = !showImageCatalog;
                      setShowImageCatalog(next);
                      if (next && imageModels.length === 0) {
                        void handleLoadImageModels(
                          isNanoGptImage ? aiSettings.subscriptionOnlyImages : false,
                        );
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
                  {!imageModelsLoading && imageModels.length === 0 && !imageModelsError && (
                    <p className="text-xs text-[var(--ww-text-muted)]">
                      No image models matched the current filter.
                    </p>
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
                            <span className="ml-2 flex shrink-0 items-center gap-1.5 opacity-80">
                              {m.supportsImageToImage && (
                                <span className="rounded border border-current/30 px-1 py-0.2 text-[10px]">
                                  Img2Img
                                </span>
                              )}
                              <span>
                                {m.provider === 'openrouter'
                                  ? (m.pricingLabel ?? 'Paid credits')
                                  : m.subscriptionIncluded
                                    ? 'Included'
                                    : m.isPaid
                                      ? 'Paid'
                                      : m.id}
                              </span>
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}
            </>
          )}
        </div>
      </Card>

      {/* 3. Cloud Sync (Two-Lane Cloudflare R2) */}
      <Card elevated className="space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <Cloud className="h-5 w-5 text-[var(--ww-accent)]" />
            <div>
              <h2 className="font-literary text-lg font-semibold">Cloud Sync (Cloudflare R2)</h2>
              <p className="text-xs text-[var(--ww-text-muted)]">
                Manual two-lane sync for your worlds and media. Your token, passphrase, AI API keys, and font sizes never leave this device.
              </p>
            </div>
          </div>
          {syncSettings.lastStatus === 'conflict' ? (
            <Badge tone="warning">Conflict</Badge>
          ) : syncSettings.lastStatus === 'error' ? (
            <Badge tone="danger">Needs Attention</Badge>
          ) : syncSettings.lastStatus === 'synced' ? (
            <Badge tone="success">
              <CheckCircle2 className="h-3.5 w-3.5" /> Synced
            </Badge>
          ) : syncConfigured ? (
            <Badge tone="accent">Ready</Badge>
          ) : (
            <Badge tone="neutral">Not configured</Badge>
          )}
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <label className="space-y-1 text-xs">
            <span className="block font-medium text-[var(--ww-text)]">Sync Worker URL</span>
            <input
              type="url"
              value={workerUrlInput}
              onChange={(e) => setWorkerUrlInput(e.target.value)}
              placeholder="https://world-weaver-sync.your-account.workers.dev"
              autoComplete="off"
              className="w-full rounded-lg border border-[var(--ww-border)] bg-[var(--ww-surface)] px-3 py-2 text-sm focus:border-[var(--ww-accent)] focus:outline-none"
            />
          </label>

          <label className="space-y-1 text-xs">
            <span className="block font-medium text-[var(--ww-text)]">Sync Token (Bearer)</span>
            <div className="relative">
              <input
                type={showSyncToken ? 'text' : 'password'}
                value={syncTokenInput}
                onChange={(e) => setSyncTokenInput(e.target.value.replace(/[^\x21-\x7E]/g, ''))}
                placeholder="Paste your SYNC_TOKEN secret…"
                autoComplete="off"
                className="w-full rounded-lg border border-[var(--ww-border)] bg-[var(--ww-surface)] px-3 py-2 pr-10 text-sm focus:border-[var(--ww-accent)] focus:outline-none"
              />
              <button
                type="button"
                onClick={() => setShowSyncToken((v) => !v)}
                aria-label={showSyncToken ? 'Hide sync token' : 'Show sync token'}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[var(--ww-text-muted)] hover:text-[var(--ww-text)] cursor-pointer"
              >
                {showSyncToken ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>
            </div>
          </label>
        </div>

        <div className="space-y-3 rounded-xl border border-[var(--ww-border)] bg-[var(--ww-surface)] p-3.5">
          <label className="flex items-start gap-2.5 text-sm cursor-pointer">
            <input
              type="checkbox"
              checked={syncSettings.encryptionEnabled}
              onChange={(e) =>
                saveSyncSettings({ ...syncSettings, encryptionEnabled: e.target.checked })
              }
              className="mt-1 h-4 w-4 accent-[var(--ww-accent)]"
            />
            <span>
              <span className="flex items-center gap-1.5 font-medium">
                <Lock className="h-3.5 w-3.5 text-[var(--ww-accent)]" />
                Encrypt cloud ledger with a passphrase (AES-256-GCM)
              </span>
              <span className="block text-xs text-[var(--ww-text-muted)]">
                Your Worker only stores encrypted text. If you lose your passphrase, the cloud snapshot cannot be recovered.
              </span>
            </span>
          </label>

          {syncSettings.encryptionEnabled && (
            <div className="relative">
              <input
                type={showSyncPassphrase ? 'text' : 'password'}
                value={syncPassphraseInput}
                onChange={(e) => setSyncPassphraseInput(e.target.value)}
                placeholder="Enter encryption passphrase (stored on this device only)…"
                autoComplete="off"
                className="w-full rounded-lg border border-[var(--ww-border)] bg-[var(--ww-bg)] px-3 py-2 pr-10 text-sm focus:border-[var(--ww-accent)] focus:outline-none"
              />
              <button
                type="button"
                onClick={() => setShowSyncPassphrase((v) => !v)}
                aria-label={showSyncPassphrase ? 'Hide passphrase' : 'Show passphrase'}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[var(--ww-text-muted)] hover:text-[var(--ww-text)] cursor-pointer"
              >
                {showSyncPassphrase ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button variant="primary" size="sm" onClick={handleSaveSync}>
            {syncSavedFlash ? 'Saved!' : 'Save Sync Settings'}
          </Button>
          <Button variant="secondary" size="sm" onClick={handleClearSyncCredentials}>
            Clear Credentials
          </Button>
          <div className="h-4 w-px bg-[var(--ww-border)] mx-1 hidden sm:block" />
          <Button
            size="sm"
            onClick={() => void handleTestSync()}
            disabled={syncBusy !== null || !syncConfigured}
          >
            <RefreshCw className={`h-3.5 w-3.5 ${syncBusy === 'ping' ? 'animate-spin' : ''}`} />
            Test Connection
          </Button>
          <Button
            size="sm"
            onClick={() => setConfirmPullOpen(true)}
            disabled={syncBusy !== null || !syncConfigured || dbState.status !== 'ready'}
          >
            <CloudDownload className="h-3.5 w-3.5" />
            Pull from Cloud
          </Button>
          <Button
            size="sm"
            variant="primary"
            onClick={() => void handlePushSync(false)}
            disabled={syncBusy !== null || !syncConfigured || dbState.status !== 'ready'}
          >
            <CloudUpload className="h-3.5 w-3.5" />
            Push to Cloud
          </Button>
        </div>

        {confirmPullOpen && (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[var(--ww-warning)]/40 bg-[var(--ww-warning)]/10 p-3 text-xs">
            <span>
              Replace your local worlds on this device with the snapshot from Cloudflare R2?
            </span>
            <div className="flex items-center gap-2">
              <Button size="sm" variant="primary" onClick={() => void handlePullSync()}>
                Confirm Pull
              </Button>
              <Button size="sm" variant="ghost" onClick={() => setConfirmPullOpen(false)}>
                Cancel
              </Button>
            </div>
          </div>
        )}

        {syncSettings.lastStatus === 'conflict' && (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[var(--ww-warning)]/40 bg-[var(--ww-warning)]/10 p-3 text-xs">
            <div className="flex items-center gap-2">
              <AlertTriangle className="h-4 w-4 shrink-0 text-[var(--ww-warning)]" />
              <span>
                Another device pushed newer changes. Pull the latest snapshot first, or overwrite the cloud copy with this device.
              </span>
            </div>
            <div className="flex items-center gap-2">
              <Button
                size="sm"
                onClick={() => {
                  setConfirmForcePushOpen(false);
                  setConfirmPullOpen(true);
                }}
                disabled={syncBusy !== null}
              >
                Pull Latest
              </Button>
              <Button
                size="sm"
                variant="danger"
                onClick={() => {
                  setConfirmPullOpen(false);
                  setConfirmForcePushOpen(true);
                }}
                disabled={syncBusy !== null}
              >
                Overwrite Cloud
              </Button>
            </div>
          </div>
        )}

        {confirmForcePushOpen && (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[var(--ww-danger)]/40 bg-[var(--ww-danger)]/10 p-3 text-xs">
            <span>
              Overwrite the newer cloud snapshot in Cloudflare R2 with this device&apos;s data? This cannot be undone.
            </span>
            <div className="flex items-center gap-2">
              <Button size="sm" variant="danger" onClick={() => void handlePushSync(true)}>
                Confirm Overwrite
              </Button>
              <Button size="sm" variant="ghost" onClick={() => setConfirmForcePushOpen(false)}>
                Cancel
              </Button>
            </div>
          </div>
        )}

        {syncProgress && (
          <p className="text-xs text-[var(--ww-text-muted)]">{syncProgress.message}</p>
        )}
        {syncNotice && <p className="text-xs text-[var(--ww-success)]">{syncNotice}</p>}
        {(syncError || syncSettings.lastError) && syncSettings.lastStatus !== 'conflict' && (
          <p className="text-xs text-[var(--ww-danger)]">{syncError ?? syncSettings.lastError}</p>
        )}

        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--ww-border)] pt-3 text-xs text-[var(--ww-text-muted)]">
          <span>
            {syncSettings.lastSyncedAt
              ? `Last ${syncSettings.lastDirection === 'pull' ? 'pulled' : 'pushed'}: ${new Date(syncSettings.lastSyncedAt).toLocaleString()}`
              : 'No sync completed on this device yet.'}
          </span>
          {mediaSyncCounts && (
            <span>
              Lane 2 Media: {mediaSyncCounts.synced} of {mediaSyncCounts.total} blobs synced
            </span>
          )}
        </div>
      </Card>

      {/* 4. Storage & Database Safety */}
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

        {/* Portable Local Backup (.ww-backup) */}
        <div className="space-y-3 border-t border-[var(--ww-border)] pt-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Archive className="h-4 w-4 text-[var(--ww-accent)]" />
              <span className="text-sm font-medium">Portable Local Backup (.ww-backup)</span>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Button
                size="sm"
                variant="primary"
                disabled={dbState.status !== 'ready' || backupBusy !== null}
                onClick={() => void handleExportBackup()}
              >
                <Download className="h-3.5 w-3.5" />
                {backupBusy === 'export' ? 'Exporting…' : 'Export Backup (.ww-backup)'}
              </Button>
              <Button
                size="sm"
                variant="secondary"
                disabled={dbState.status !== 'ready' || backupBusy !== null}
                onClick={() => backupFileInputRef.current?.click()}
              >
                <Upload className="h-3.5 w-3.5" />
                {backupBusy === 'inspect' ? 'Reading…' : 'Import Backup (.ww-backup)'}
              </Button>
              <input
                ref={backupFileInputRef}
                type="file"
                accept=".ww-backup,.zip,application/zip,application/octet-stream"
                aria-label="Import backup archive"
                className="hidden"
                onChange={(e) => void handleSelectBackupFile(e.target.files?.[0] ?? null)}
              />
            </div>
          </div>

          <p className="text-xs text-[var(--ww-text-muted)]">
            Saves a single offline file containing your worlds, timeline branches, wiki, maps, play sessions, and local artwork/thumbnails. API keys, sync credentials, and theme/font sizes are excluded and stay strictly on each device.
          </p>

          {backupProgress && (
            <p className="rounded-lg border border-[var(--ww-border)] bg-[var(--ww-surface)] px-3 py-2 text-xs text-[var(--ww-accent)]">
              {backupProgress.message}
            </p>
          )}

          {backupNotice && (
            <p className="rounded-lg border border-[var(--ww-success)]/40 bg-[var(--ww-success)]/10 px-3 py-2 text-xs text-[var(--ww-success)]">
              {backupNotice}
            </p>
          )}

          {backupError && (
            <p className="rounded-lg border border-[var(--ww-danger)]/40 bg-[var(--ww-danger)]/10 px-3 py-2 text-xs text-[var(--ww-danger)]">
              {backupError}
            </p>
          )}

          {pendingBackup && (
            <div className="space-y-3 rounded-xl border border-[var(--ww-warning)]/50 bg-[var(--ww-warning)]/10 p-3.5 text-xs">
              <div className="flex items-start gap-2">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-[var(--ww-warning)]" />
                <div className="space-y-1">
                  <p className="font-medium text-[var(--ww-text)]">
                    Ready to restore <span className="font-semibold">{pendingBackup.fileName}</span> (
                    {formatBackupBytes(pendingBackup.inspection.fileSize)})
                  </p>
                  <p className="text-[var(--ww-text-muted)]">
                    Created {new Date(pendingBackup.inspection.manifest.createdAt).toLocaleString()} ·{' '}
                    Schema v{pendingBackup.inspection.manifest.schemaVersion} ·{' '}
                    {pendingBackup.inspection.manifest.worldCount} world(s),{' '}
                    {pendingBackup.inspection.manifest.entityCount} entries,{' '}
                    {pendingBackup.inspection.manifest.mapCount} maps,{' '}
                    {pendingBackup.inspection.mediaEntries.length} media files.
                  </p>
                  <p className="text-[var(--ww-text)]">
                    Restoring will <strong>replace all local worlds</strong> currently on this device. Your API keys, sync credentials, and appearance settings will not be changed.
                  </p>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <Button
                  size="sm"
                  variant="danger"
                  disabled={backupBusy !== null}
                  onClick={() => void handleConfirmRestoreBackup()}
                >
                  {backupBusy === 'restore' ? 'Restoring…' : 'Confirm Restore'}
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  disabled={backupBusy !== null}
                  onClick={() => setPendingBackup(null)}
                >
                  Cancel
                </Button>
              </div>
            </div>
          )}
        </div>
      </Card>
    </div>
  );
}
