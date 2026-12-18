import type { SyncSettings, SyncStatus } from './types';

export const SYNC_SETTINGS_KEY = 'ww_sync_settings';
export const SYNC_TOKEN_KEY = 'ww_secret_sync_token';
export const SYNC_PASSPHRASE_KEY = 'ww_secret_sync_passphrase';

export const DEFAULT_SYNC_SETTINGS: SyncSettings = {
  workerUrl: '',
  encryptionEnabled: false,
  lastSyncedAt: null,
  lastEtag: null,
  lastDirection: null,
  lastStatus: 'idle',
  lastError: null,
};

type StorageLike = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

const listeners = new Set<(settings: SyncSettings) => void>();

function defaultStorage(): StorageLike | null {
  return typeof localStorage !== 'undefined' ? localStorage : null;
}

function notifySyncListeners(settings: SyncSettings): void {
  const snapshot = { ...settings };
  for (const listener of listeners) {
    listener(snapshot);
  }
}

export function subscribeSyncSettings(listener: (settings: SyncSettings) => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function sanitizeSyncToken(token: string): string {
  // Strip whitespace, newlines, zero-width chars, and any non-ASCII header-unsafe characters
  return token.replace(/[^\x21-\x7E]/g, '');
}

export function normalizeWorkerUrl(url: string): string {
  const trimmed = url.replace(/[\s\u200B-\u200D\uFEFF]/g, '').replace(/\/+$/, '');
  if (!trimmed) return '';
  try {
    const parsed = new URL(trimmed);
    const isLocalhost =
      parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1';
    if (parsed.protocol === 'https:' || (parsed.protocol === 'http:' && isLocalhost)) {
      return parsed.origin + parsed.pathname.replace(/\/+$/, '');
    }
    return '';
  } catch {
    return '';
  }
}

function isSyncStatus(value: unknown): value is SyncStatus {
  return value === 'idle' || value === 'synced' || value === 'conflict' || value === 'error';
}

export function sanitizeSyncSettings(raw: unknown): SyncSettings {
  if (!raw || typeof raw !== 'object') {
    return { ...DEFAULT_SYNC_SETTINGS };
  }
  const obj = raw as Record<string, unknown>;
  const workerUrl =
    typeof obj['workerUrl'] === 'string' ? normalizeWorkerUrl(obj['workerUrl']) : '';
  const encryptionEnabled =
    typeof obj['encryptionEnabled'] === 'boolean' ? obj['encryptionEnabled'] : false;
  const lastSyncedAt =
    typeof obj['lastSyncedAt'] === 'number' && Number.isFinite(obj['lastSyncedAt'])
      ? obj['lastSyncedAt']
      : null;
  const lastEtag =
    typeof obj['lastEtag'] === 'string' && obj['lastEtag'].trim()
      ? obj['lastEtag'].trim()
      : null;
  const lastDirection =
    obj['lastDirection'] === 'pull' || obj['lastDirection'] === 'push'
      ? obj['lastDirection']
      : null;
  const lastStatus = isSyncStatus(obj['lastStatus']) ? obj['lastStatus'] : 'idle';
  const lastError =
    typeof obj['lastError'] === 'string' && obj['lastError'].trim()
      ? obj['lastError'].trim()
      : null;

  return {
    workerUrl,
    encryptionEnabled,
    lastSyncedAt,
    lastEtag,
    lastDirection,
    lastStatus,
    lastError,
  };
}

export function getSyncSettings(storage: StorageLike | null = defaultStorage()): SyncSettings {
  if (!storage) return { ...DEFAULT_SYNC_SETTINGS };
  try {
    const raw = storage.getItem(SYNC_SETTINGS_KEY);
    if (!raw) return { ...DEFAULT_SYNC_SETTINGS };
    return sanitizeSyncSettings(JSON.parse(raw));
  } catch {
    return { ...DEFAULT_SYNC_SETTINGS };
  }
}

export function saveSyncSettings(
  settings: SyncSettings,
  storage: StorageLike | null = defaultStorage(),
): SyncSettings {
  const clean = sanitizeSyncSettings(settings);
  if (storage) {
    try {
      storage.setItem(SYNC_SETTINGS_KEY, JSON.stringify(clean));
    } catch {
      // ignore storage quota errors
    }
  }
  notifySyncListeners(clean);
  return clean;
}

export function updateSyncSettings(
  patch: Partial<SyncSettings>,
  storage: StorageLike | null = defaultStorage(),
): SyncSettings {
  const current = getSyncSettings(storage);
  return saveSyncSettings({ ...current, ...patch }, storage);
}

export function getSyncToken(storage: StorageLike | null = defaultStorage()): string {
  if (!storage) return '';
  try {
    return sanitizeSyncToken(storage.getItem(SYNC_TOKEN_KEY) ?? '');
  } catch {
    return '';
  }
}

export function setSyncToken(
  token: string,
  storage: StorageLike | null = defaultStorage(),
): void {
  if (!storage) return;
  const cleaned = sanitizeSyncToken(token);
  if (!cleaned) {
    storage.removeItem(SYNC_TOKEN_KEY);
  } else {
    storage.setItem(SYNC_TOKEN_KEY, cleaned);
  }
  notifySyncListeners(getSyncSettings(storage));
}

export function clearSyncToken(storage: StorageLike | null = defaultStorage()): void {
  if (!storage) return;
  storage.removeItem(SYNC_TOKEN_KEY);
  notifySyncListeners(getSyncSettings(storage));
}

export function getSyncPassphrase(storage: StorageLike | null = defaultStorage()): string {
  if (!storage) return '';
  try {
    return storage.getItem(SYNC_PASSPHRASE_KEY) ?? '';
  } catch {
    return '';
  }
}

export function setSyncPassphrase(
  passphrase: string,
  storage: StorageLike | null = defaultStorage(),
): void {
  if (!storage) return;
  if (!passphrase) {
    storage.removeItem(SYNC_PASSPHRASE_KEY);
  } else {
    storage.setItem(SYNC_PASSPHRASE_KEY, passphrase);
  }
}

export function clearSyncPassphrase(storage: StorageLike | null = defaultStorage()): void {
  if (!storage) return;
  storage.removeItem(SYNC_PASSPHRASE_KEY);
}

export function isSyncConfigured(
  settings: Pick<SyncSettings, 'workerUrl'>,
  token: string,
): boolean {
  return normalizeWorkerUrl(settings.workerUrl).length > 0 && sanitizeSyncToken(token).length > 0;
}
