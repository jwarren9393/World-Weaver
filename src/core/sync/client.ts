import { dbClient } from '../db';
import { extensionForMime, mediaStore, sha256Hex } from '../media';
import { decryptLedger, encryptLedger, isEncryptedEnvelope } from './crypto';
import {
  getSyncPassphrase,
  getSyncSettings,
  getSyncToken,
  isSyncConfigured,
  normalizeWorkerUrl,
  sanitizeSyncToken,
  saveSyncSettings,
} from './settings';
import { exportWorldLedger, restoreWorldLedger, validateWorldLedger } from './snapshot';
import {
  SyncError,
  type PullResult,
  type PushResult,
  type SyncDbAdapter,
  type SyncMediaAdapter,
  type SyncPingResult,
  type SyncProgress,
  type SyncSettings,
} from './types';

export interface SyncClientDeps {
  db?: SyncDbAdapter;
  media?: SyncMediaAdapter;
  fetchImpl?: typeof fetch;
  getSettings?: () => SyncSettings;
  saveSettings?: (settings: SyncSettings) => SyncSettings;
  getToken?: () => string;
  getPassphrase?: () => string;
  now?: () => number;
}

interface MediaAssetRow {
  id: string;
  kind: string;
  mime_type: string;
  opfs_path: string;
  r2_synced: number;
}

const SHA256_RE = /^[0-9a-f]{64}$/;
const EXT_RE = /^[a-z0-9]{1,8}$/;

export function mediaFileNameForAsset(id: string, mimeType: string): string | null {
  if (!SHA256_RE.test(id)) return null;
  const ext = extensionForMime(mimeType);
  if (!EXT_RE.test(ext)) return null;
  return `${id}.${ext}`;
}

function redactSyncSecrets(text: string, token?: string): string {
  let clean = text.replace(/Bearer\s+\S+/gi, 'Bearer [REDACTED]');
  if (token && token.length >= 4) {
    clean = clean.split(token).join('[REDACTED]');
  }
  return clean;
}

async function readErrorMessage(response: Response, token?: string): Promise<string> {
  try {
    const data = (await response.json()) as { error?: unknown };
    if (typeof data?.error === 'string' && data.error.trim()) {
      return redactSyncSecrets(data.error.trim(), token);
    }
  } catch {
    // ignore non-JSON error bodies
  }
  return `Sync server returned HTTP ${response.status}.`;
}

export class SyncClient {
  private readonly db: SyncDbAdapter;
  private readonly media: SyncMediaAdapter;
  private readonly fetchImpl: typeof fetch;
  private readonly getSettingsFn: () => SyncSettings;
  private readonly saveSettingsFn: (settings: SyncSettings) => SyncSettings;
  private readonly getTokenFn: () => string;
  private readonly getPassphraseFn: () => string;
  private readonly nowFn: () => number;
  private inFlight = false;

  constructor(deps: SyncClientDeps = {}) {
    this.db = deps.db ?? dbClient;
    this.media = deps.media ?? mediaStore;
    this.fetchImpl = deps.fetchImpl ?? ((input, init) => fetch(input, init));
    this.getSettingsFn = deps.getSettings ?? (() => getSyncSettings());
    this.saveSettingsFn = deps.saveSettings ?? ((s) => saveSyncSettings(s));
    this.getTokenFn = deps.getToken ?? (() => getSyncToken());
    this.getPassphraseFn = deps.getPassphrase ?? (() => getSyncPassphrase());
    this.nowFn = deps.now ?? (() => Date.now());
  }

  private requireConfig(): { settings: SyncSettings; workerUrl: string; token: string } {
    const settings = this.getSettingsFn();
    const token = sanitizeSyncToken(this.getTokenFn());
    const workerUrl = normalizeWorkerUrl(settings.workerUrl);
    if (!isSyncConfigured(settings, token) || !workerUrl) {
      throw new SyncError(
        'NOT_CONFIGURED',
        'Enter both your Sync Worker URL and Sync Token in Settings before syncing.',
      );
    }
    return { settings, workerUrl, token };
  }

  private async request(
    workerUrl: string,
    token: string,
    path: string,
    init: RequestInit = {},
  ): Promise<Response> {
    try {
      const headers = new Headers(init.headers);
      headers.set('Authorization', `Bearer ${token}`);
      return await this.fetchImpl(`${workerUrl}${path}`, { ...init, headers });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      throw new SyncError('NETWORK_ERROR', `Could not reach your Sync Worker: ${msg}`);
    }
  }

  async ping(): Promise<SyncPingResult> {
    const { workerUrl, token } = this.requireConfig();
    const res = await this.request(workerUrl, token, '/ping', { method: 'GET' });
    if (res.status === 401) {
      throw new SyncError('UNAUTHORIZED', 'Sync token was rejected by the Worker.');
    }
    if (!res.ok) {
      throw new SyncError('SERVER_ERROR', await readErrorMessage(res, token));
    }
    const body = (await res.json()) as {
      ok?: boolean;
      hasData?: boolean;
      size?: number;
      etag?: string | null;
    };
    return {
      ok: true,
      hasData: Boolean(body.hasData),
      size: typeof body.size === 'number' ? body.size : 0,
      etag: typeof body.etag === 'string' && body.etag ? body.etag : null,
    };
  }

  async push(options: {
    force?: boolean;
    onProgress?: (progress: SyncProgress) => void;
  } = {}): Promise<PushResult> {
    if (this.inFlight) {
      throw new SyncError('NETWORK_ERROR', 'Another sync operation is already in progress.');
    }
    const { settings, workerUrl, token } = this.requireConfig();
    const passphrase = this.getPassphraseFn();
    if (settings.encryptionEnabled && !passphrase) {
      throw new SyncError(
        'PASSPHRASE_REQUIRED',
        'Enter your encryption passphrase before pushing an encrypted snapshot.',
      );
    }

    this.inFlight = true;
    try {
      options.onProgress?.({ phase: 'media', message: 'Checking cloud media library…' });

      const rawAssetRows = await this.db.query(
        'SELECT id, kind, mime_type, opfs_path, r2_synced FROM media_assets;',
      );
      const assetRows: MediaAssetRow[] = rawAssetRows.map((row) => ({
        id: String(row['id'] ?? ''),
        kind: String(row['kind'] ?? ''),
        mime_type: String(row['mime_type'] ?? 'application/octet-stream'),
        opfs_path: String(row['opfs_path'] ?? ''),
        r2_synced: Number(row['r2_synced'] ?? 0),
      }));

      const listRes = await this.request(workerUrl, token, '/media', { method: 'GET' });
      if (listRes.status === 401) {
        throw new SyncError('UNAUTHORIZED', 'Sync token was rejected by the Worker.');
      }
      if (!listRes.ok) {
        throw new SyncError('SERVER_ERROR', await readErrorMessage(listRes, token));
      }
      const listData = (await listRes.json()) as { keys?: unknown };
      const remoteKeys = new Set<string>(
        Array.isArray(listData.keys)
          ? listData.keys.filter((k): k is string => typeof k === 'string')
          : [],
      );

      let uploadedMedia = 0;
      let skippedMedia = 0;
      let missingLocalMedia = 0;
      const syncedIds = new Set<string>();
      const seenAssetIds = new Set<string>();

      for (let i = 0; i < assetRows.length; i += 1) {
        const asset = assetRows[i];
        if (!asset || seenAssetIds.has(asset.id)) continue;
        seenAssetIds.add(asset.id);

        const fileName = mediaFileNameForAsset(asset.id, asset.mime_type);
        if (!fileName) {
          missingLocalMedia += 1;
          continue;
        }
        const remoteKey = `media/${fileName}`;
        if (remoteKeys.has(remoteKey)) {
          skippedMedia += 1;
          syncedIds.add(asset.id);
          continue;
        }

        const blob = await this.media.get(asset.opfs_path);
        if (!blob) {
          missingLocalMedia += 1;
          continue;
        }

        options.onProgress?.({
          phase: 'media',
          message: `Uploading media (${uploadedMedia + 1})…`,
          completed: i + 1,
          total: assetRows.length,
        });

        const bytes = await blob.arrayBuffer();
        const putMediaRes = await this.request(workerUrl, token, `/media/${fileName}`, {
          method: 'PUT',
          headers: {
            'Content-Type': asset.mime_type || 'application/octet-stream',
            'If-None-Match': '*',
          },
          body: bytes,
        });

        if (putMediaRes.status === 401) {
          throw new SyncError('UNAUTHORIZED', 'Sync token was rejected by the Worker.');
        }
        if (putMediaRes.ok || putMediaRes.status === 412) {
          if (putMediaRes.ok) uploadedMedia += 1;
          else skippedMedia += 1;
          syncedIds.add(asset.id);
        } else {
          throw new SyncError('SERVER_ERROR', await readErrorMessage(putMediaRes, token));
        }
      }

      if (syncedIds.size > 0) {
        await this.db.batch(
          Array.from(syncedIds).map((id) => ({
            sql: 'UPDATE media_assets SET r2_synced = 1 WHERE id = ?;',
            bind: [id],
          })),
        );
      }

      options.onProgress?.({ phase: 'ledger', message: 'Packing world ledger…' });
      const ledger = await exportWorldLedger(this.db);
      const payload = settings.encryptionEnabled
        ? await encryptLedger(ledger, passphrase)
        : ledger;

      let ifMatch = settings.lastEtag;
      if (options.force) {
        const ping = await this.ping();
        ifMatch = ping.hasData ? ping.etag : null;
      }

      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
      };
      if (ifMatch) {
        headers['If-Match'] = ifMatch;
      } else {
        headers['If-None-Match'] = '*';
      }

      options.onProgress?.({ phase: 'ledger', message: 'Uploading world ledger…' });
      const putRes = await this.request(workerUrl, token, '/sync', {
        method: 'PUT',
        headers,
        body: JSON.stringify(payload),
      });

      if (putRes.status === 401) {
        throw new SyncError('UNAUTHORIZED', 'Sync token was rejected by the Worker.');
      }
      if (putRes.status === 412) {
        const message =
          'Another device pushed a newer snapshot since your last sync. Pull the latest snapshot or overwrite cloud.';
        this.saveSettingsFn({
          ...this.getSettingsFn(),
          lastStatus: 'conflict',
          lastError: message,
        });
        return { status: 'conflict', message };
      }
      if (!putRes.ok) {
        throw new SyncError('SERVER_ERROR', await readErrorMessage(putRes, token));
      }

      const etag = putRes.headers.get('ETag') ?? '';
      const now = this.nowFn();
      this.saveSettingsFn({
        ...this.getSettingsFn(),
        lastSyncedAt: now,
        lastEtag: etag || null,
        lastDirection: 'push',
        lastStatus: 'synced',
        lastError: null,
      });

      options.onProgress?.({ phase: 'done', message: 'Push complete.' });
      return {
        status: 'pushed',
        etag,
        uploadedMedia,
        skippedMedia,
        missingLocalMedia,
        exportedAt: ledger.exportedAt,
      };
    } catch (err) {
      const message = redactSyncSecrets(err instanceof Error ? err.message : String(err), token);
      this.saveSettingsFn({
        ...this.getSettingsFn(),
        lastStatus: 'error',
        lastError: message,
      });
      throw err;
    } finally {
      this.inFlight = false;
    }
  }

  async pull(options: { onProgress?: (progress: SyncProgress) => void } = {}): Promise<PullResult> {
    if (this.inFlight) {
      throw new SyncError('NETWORK_ERROR', 'Another sync operation is already in progress.');
    }
    const { workerUrl, token } = this.requireConfig();

    this.inFlight = true;
    try {
      options.onProgress?.({ phase: 'ledger', message: 'Downloading world ledger…' });
      const res = await this.request(workerUrl, token, '/sync', { method: 'GET' });

      if (res.status === 401) {
        throw new SyncError('UNAUTHORIZED', 'Sync token was rejected by the Worker.');
      }
      if (res.status === 404) {
        return { status: 'empty', message: 'No cloud snapshot has been uploaded yet.' };
      }
      if (!res.ok) {
        throw new SyncError('SERVER_ERROR', await readErrorMessage(res));
      }

      const etag = res.headers.get('ETag') ?? '';
      let parsed: unknown;
      try {
        parsed = await res.json();
      } catch {
        throw new SyncError('INVALID_SNAPSHOT', 'The cloud snapshot is not valid JSON.');
      }

      let rawLedger: unknown = parsed;
      if (isEncryptedEnvelope(parsed)) {
        const passphrase = this.getPassphraseFn();
        rawLedger = await decryptLedger(parsed, passphrase);
      }

      const ledger = validateWorldLedger(rawLedger);

      options.onProgress?.({ phase: 'media', message: 'Checking missing local media…' });
      const rawAssetRows = ledger.tables.media_assets ?? [];
      const assetRows: MediaAssetRow[] = rawAssetRows.map((row) => ({
        id: String(row['id'] ?? ''),
        kind: String(row['kind'] ?? ''),
        mime_type: String(row['mime_type'] ?? 'application/octet-stream'),
        opfs_path: String(row['opfs_path'] ?? ''),
        r2_synced: Number(row['r2_synced'] ?? 0),
      }));

      let downloadedMedia = 0;
      let skippedMedia = 0;
      let missingMedia = 0;
      const syncedIds: string[] = [];

      for (let i = 0; i < assetRows.length; i += 1) {
        const asset = assetRows[i];
        if (!asset) continue;

        const fileName = mediaFileNameForAsset(asset.id, asset.mime_type);
        if (!fileName) {
          missingMedia += 1;
          continue;
        }

        const expectedPath = `/media/${fileName}`;
        const isValidThumbPath =
          asset.kind === 'thumb' && /^\/media\/[0-9a-f]{64}_thumb\.[a-z0-9]{1,8}$/.test(asset.opfs_path);
        if (asset.opfs_path !== expectedPath && !isValidThumbPath) {
          throw new SyncError(
            'INVALID_SNAPSHOT',
            `Media asset "${asset.id}" has an unexpected OPFS path "${asset.opfs_path}".`,
          );
        }

        if (await this.media.exists(asset.opfs_path)) {
          skippedMedia += 1;
          if (asset.r2_synced === 1) {
            syncedIds.push(asset.id);
          }
          continue;
        }

        options.onProgress?.({
          phase: 'media',
          message: `Downloading media (${downloadedMedia + 1})…`,
          completed: i + 1,
          total: assetRows.length,
        });

        const mediaRes = await this.request(workerUrl, token, `/media/${fileName}`, {
          method: 'GET',
        });
        if (mediaRes.status === 404) {
          missingMedia += 1;
          continue;
        }
        if (mediaRes.status === 401) {
          throw new SyncError('UNAUTHORIZED', 'Sync token was rejected by the Worker.');
        }
        if (!mediaRes.ok) {
          throw new SyncError('SERVER_ERROR', await readErrorMessage(mediaRes, token));
        }

        const buffer = await mediaRes.arrayBuffer();
        const actualHash = await sha256Hex(buffer);
        if (actualHash !== asset.id) {
          throw new SyncError(
            'MEDIA_HASH_MISMATCH',
            `Downloaded media "${fileName}" did not match its SHA-256 fingerprint.`,
          );
        }

        await this.media.putAtPath(asset.opfs_path, new Uint8Array(buffer));
        downloadedMedia += 1;
        syncedIds.push(asset.id);
      }

      options.onProgress?.({ phase: 'ledger', message: 'Restoring local database…' });
      await restoreWorldLedger(ledger, this.db);

      if (syncedIds.length > 0) {
        await this.db.batch(
          syncedIds.map((id) => ({
            sql: 'UPDATE media_assets SET r2_synced = 1 WHERE id = ?;',
            bind: [id],
          })),
        );
      }

      const now = this.nowFn();
      this.saveSettingsFn({
        ...this.getSettingsFn(),
        lastSyncedAt: now,
        lastEtag: etag || null,
        lastDirection: 'pull',
        lastStatus: 'synced',
        lastError: null,
      });

      options.onProgress?.({ phase: 'done', message: 'Pull complete.' });
      return {
        status: 'pulled',
        etag,
        downloadedMedia,
        skippedMedia,
        missingMedia,
        exportedAt: ledger.exportedAt,
      };
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      this.saveSettingsFn({
        ...this.getSettingsFn(),
        lastStatus: 'error',
        lastError: message,
      });
      throw err;
    } finally {
      this.inFlight = false;
    }
  }
}

export const syncClient = new SyncClient();
