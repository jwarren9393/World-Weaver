import { strFromU8, strToU8, unzipSync, zipSync, type Zippable } from 'fflate';
import { dbClient, SCHEMA_VERSION } from '../db';
import { mediaStore, sha256Hex } from '../media';
import {
  exportWorldLedger,
  isExcludedKvKey,
  restoreWorldLedger,
  validateWorldLedger,
  type SyncDbAdapter,
} from '../sync';
import {
  BACKUP_APP_VERSION,
  BACKUP_FORMAT,
  BackupError,
  type BackupExportResult,
  type BackupInspection,
  type BackupManifest,
  type BackupMediaAdapter,
  type BackupProgress,
  type BackupRestoreResult,
} from './types';

export function formatBackupFilename(timestamp: number = Date.now()): string {
  const date = new Date(timestamp);
  const year = date.getUTCFullYear();
  const month = String(date.getUTCMonth() + 1).padStart(2, '0');
  const day = String(date.getUTCDate()).padStart(2, '0');
  return `world-weaver-${year}-${month}-${day}.ww-backup`;
}

export function formatBackupBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 1024) return `${Math.max(0, Math.round(bytes))} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function hasUnsafePathChars(rawPath: string): boolean {
  if (!rawPath || rawPath.includes('\0') || rawPath.includes('\\')) return true;
  if (rawPath.startsWith('/') || /^[a-zA-Z]:/.test(rawPath)) return true;
  const segments = rawPath.split('/');
  return segments.some((seg) => seg === '..' || seg === '.');
}

export function extractSafeMediaFileName(entryPath: string): string | null {
  if (hasUnsafePathChars(entryPath)) return null;
  if (!entryPath.startsWith('media/')) return null;
  const fileName = entryPath.slice('media/'.length);
  if (!fileName || fileName === '.' || fileName === '..' || fileName.includes('/')) {
    return null;
  }
  return fileName;
}

export function mediaFileNameFromOpfsPath(opfsPath: string): string | null {
  const trimmed = opfsPath.replace(/^\/+/, '');
  if (!trimmed || trimmed.includes('\0') || trimmed.includes('\\')) return null;
  const candidate = trimmed.startsWith('media/') ? trimmed.slice('media/'.length) : trimmed;
  if (!candidate || candidate === '.' || candidate === '..' || candidate.includes('/')) {
    return null;
  }
  return candidate;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function parseManifest(raw: unknown): BackupManifest {
  if (!isPlainObject(raw)) {
    throw new BackupError('INVALID_MANIFEST', 'Backup manifest.json is not a valid object.');
  }
  if (raw['format'] !== BACKUP_FORMAT) {
    throw new BackupError(
      'INVALID_MANIFEST',
      `Unsupported backup format "${String(raw['format'] ?? 'unknown')}". Expected "${BACKUP_FORMAT}".`,
    );
  }
  const schemaVersion = raw['schemaVersion'];
  if (typeof schemaVersion !== 'number' || !Number.isInteger(schemaVersion) || schemaVersion < 1) {
    throw new BackupError('INVALID_MANIFEST', 'Backup manifest has an invalid schemaVersion.');
  }
  if (schemaVersion > SCHEMA_VERSION) {
    throw new BackupError(
      'INVALID_MANIFEST',
      `This backup was created by a newer version of World Weaver (schema v${schemaVersion}). Update the app before importing.`,
    );
  }

  const readCount = (key: string): number => {
    const val = raw[key];
    return typeof val === 'number' && Number.isFinite(val) && val >= 0 ? Math.floor(val) : 0;
  };

  return {
    format: BACKUP_FORMAT,
    createdAt:
      typeof raw['createdAt'] === 'number' && Number.isFinite(raw['createdAt'])
        ? raw['createdAt']
        : Date.now(),
    appVersion: typeof raw['appVersion'] === 'string' ? raw['appVersion'] : BACKUP_APP_VERSION,
    schemaVersion,
    worldCount: readCount('worldCount'),
    entityCount: readCount('entityCount'),
    mapCount: readCount('mapCount'),
    mediaCount: readCount('mediaCount'),
  };
}

function safeUnzip(zipBytes: Uint8Array): Record<string, Uint8Array> {
  if (zipBytes.byteLength === 0) {
    throw new BackupError('INVALID_ZIP', 'The selected backup file is empty.');
  }
  try {
    return unzipSync(zipBytes);
  } catch (err) {
    const detail = err instanceof Error ? err.message : String(err);
    throw new BackupError('INVALID_ZIP', `Could not read backup archive (corrupted or not a ZIP file): ${detail}`);
  }
}

export interface ExportBackupOptions {
  db?: SyncDbAdapter;
  media?: BackupMediaAdapter;
  appVersion?: string;
  onProgress?: (progress: BackupProgress) => void;
}

export async function exportBackupArchive(
  options: ExportBackupOptions = {},
): Promise<BackupExportResult> {
  const db = options.db ?? dbClient;
  const media = options.media ?? mediaStore;
  const onProgress = options.onProgress;

  onProgress?.({ phase: 'ledger', message: 'Reading worlds, lore, maps, and timelines…' });
  const ledger = await exportWorldLedger(db);

  // Defense-in-depth: never allow excluded secret/UI keys inside ledger.json.
  ledger.tables.app_kv = ledger.tables.app_kv.filter((row) => {
    const key = row['key'];
    return typeof key === 'string' && !isExcludedKvKey(key);
  });

  const mediaRows = ledger.tables.media_assets;
  const uniquePaths: string[] = [];
  const seen = new Set<string>();
  for (const row of mediaRows) {
    const rawPath = row['opfs_path'];
    if (typeof rawPath !== 'string') continue;
    const fileName = mediaFileNameFromOpfsPath(rawPath);
    if (!fileName || seen.has(fileName)) continue;
    seen.add(fileName);
    uniquePaths.push(fileName);
  }

  const archiveEntries: Zippable = {};
  let archivedMediaCount = 0;
  let missingMedia = 0;

  for (let i = 0; i < uniquePaths.length; i++) {
    const fileName = uniquePaths[i]!;
    onProgress?.({
      phase: 'media',
      message: `Packing media ${i + 1} of ${uniquePaths.length}…`,
      current: i + 1,
      total: uniquePaths.length,
    });
    const blob = await media.get(`/media/${fileName}`);
    if (!blob) {
      missingMedia += 1;
      continue;
    }
    const bytes = new Uint8Array(await blob.arrayBuffer());
    // Store level 0 for already-compressed images/media to keep export fast.
    archiveEntries[`media/${fileName}`] = [bytes, { level: 0 }];
    archivedMediaCount += 1;
  }

  const createdAt = Date.now();
  const manifest: BackupManifest = {
    format: BACKUP_FORMAT,
    createdAt,
    appVersion: options.appVersion ?? BACKUP_APP_VERSION,
    schemaVersion: ledger.schemaVersion,
    worldCount: ledger.tables.worlds.length,
    entityCount: ledger.tables.entities.length,
    mapCount: ledger.tables.maps.length,
    mediaCount: archivedMediaCount,
  };

  archiveEntries['manifest.json'] = [strToU8(JSON.stringify(manifest, null, 2)), { level: 6 }];
  archiveEntries['ledger.json'] = [strToU8(JSON.stringify(ledger)), { level: 6 }];

  onProgress?.({ phase: 'packing', message: 'Compressing backup archive…' });
  const bytes = zipSync(archiveEntries);

  return {
    bytes,
    filename: formatBackupFilename(createdAt),
    manifest,
    missingMedia,
  };
}

export function inspectBackupArchive(zipBytes: Uint8Array): BackupInspection {
  const entries = safeUnzip(zipBytes);
  const entryNames = Object.keys(entries);

  for (const name of entryNames) {
    if (hasUnsafePathChars(name)) {
      throw new BackupError(
        'PATH_TRAVERSAL',
        `Backup archive contains an unsafe file path: "${name}". Import cancelled.`,
      );
    }
    if (name.startsWith('media/') && name !== 'media/' && !extractSafeMediaFileName(name)) {
      throw new BackupError(
        'PATH_TRAVERSAL',
        `Backup archive contains an invalid media path: "${name}". Import cancelled.`,
      );
    }
  }

  const manifestBytes = entries['manifest.json'];
  if (!manifestBytes) {
    throw new BackupError('MISSING_ENTRY', 'Backup archive is missing manifest.json.');
  }

  const ledgerBytes = entries['ledger.json'];
  if (!ledgerBytes) {
    throw new BackupError('MISSING_ENTRY', 'Backup archive is missing ledger.json.');
  }

  let manifestJson: unknown;
  try {
    manifestJson = JSON.parse(strFromU8(manifestBytes));
  } catch {
    throw new BackupError('INVALID_MANIFEST', 'Backup manifest.json contains invalid JSON.');
  }
  const manifest = parseManifest(manifestJson);

  let ledgerJson: unknown;
  try {
    ledgerJson = JSON.parse(strFromU8(ledgerBytes));
  } catch {
    throw new BackupError('INVALID_LEDGER', 'Backup ledger.json contains invalid JSON.');
  }

  let ledger;
  try {
    ledger = validateWorldLedger(ledgerJson);
  } catch (err) {
    const detail = err instanceof Error ? err.message : String(err);
    throw new BackupError('INVALID_LEDGER', detail);
  }

  const mediaEntries = entryNames
    .filter((name) => name.startsWith('media/') && name !== 'media/')
    .sort();

  return {
    manifest,
    fileSize: zipBytes.byteLength,
    mediaEntries,
    ledger,
  };
}

export interface RestoreBackupOptions {
  db?: SyncDbAdapter;
  media?: BackupMediaAdapter;
  onProgress?: (progress: BackupProgress) => void;
}

export async function restoreBackupArchive(
  zipBytes: Uint8Array,
  options: RestoreBackupOptions = {},
): Promise<BackupRestoreResult> {
  const db = options.db ?? dbClient;
  const media = options.media ?? mediaStore;
  const onProgress = options.onProgress;

  onProgress?.({ phase: 'inspecting', message: 'Validating backup archive…' });
  const inspection = inspectBackupArchive(zipBytes);
  const entries = safeUnzip(zipBytes);

  // Map safe media filenames to expected SHA-256 IDs from media_assets.
  const expectedHashes = new Map<string, string>();
  const originalFileNames = new Set<string>();
  for (const row of inspection.ledger.tables.media_assets) {
    const id = row['id'];
    const rawPath = row['opfs_path'];
    const kind = row['kind'];
    if (typeof id !== 'string' || typeof rawPath !== 'string') continue;
    const fileName = mediaFileNameFromOpfsPath(rawPath);
    if (!fileName) continue;
    expectedHashes.set(fileName, id.toLowerCase());
    if (kind !== 'thumb') {
      originalFileNames.add(fileName);
    }
  }

  // Verify every matching media entry before mutating OPFS or SQLite.
  const verifiedMedia: Array<{ fileName: string; bytes: Uint8Array }> = [];
  let skippedMedia = 0;

  for (let i = 0; i < inspection.mediaEntries.length; i++) {
    const entryName = inspection.mediaEntries[i]!;
    const fileName = extractSafeMediaFileName(entryName);
    if (!fileName) {
      throw new BackupError('PATH_TRAVERSAL', `Invalid media entry path: "${entryName}".`);
    }
    const rawBytes = entries[entryName];
    if (!rawBytes) {
      skippedMedia += 1;
      continue;
    }

    onProgress?.({
      phase: 'verifying',
      message: `Verifying media ${i + 1} of ${inspection.mediaEntries.length}…`,
      current: i + 1,
      total: inspection.mediaEntries.length,
    });

    const expectedHash = expectedHashes.get(fileName);
    if (expectedHash && (originalFileNames.has(fileName) || /^[0-9a-f]{64}$/.test(expectedHash))) {
      const actualHash = (await sha256Hex(rawBytes)).toLowerCase();
      if (actualHash !== expectedHash) {
        throw new BackupError(
          'HASH_MISMATCH',
          `Integrity check failed for "${fileName}". The backup file may be corrupted or tampered with.`,
        );
      }
    }

    verifiedMedia.push({ fileName, bytes: rawBytes });
  }

  for (let i = 0; i < verifiedMedia.length; i++) {
    const item = verifiedMedia[i]!;
    onProgress?.({
      phase: 'restoring',
      message: `Restoring media ${i + 1} of ${verifiedMedia.length}…`,
      current: i + 1,
      total: verifiedMedia.length,
    });
    await media.putAtPath(`/media/${item.fileName}`, item.bytes);
  }

  onProgress?.({ phase: 'restoring', message: 'Restoring database and rebuilding search index…' });
  await restoreWorldLedger(inspection.ledger, db);

  return {
    manifest: inspection.manifest,
    restoredMedia: verifiedMedia.length,
    skippedMedia,
  };
}

export function triggerBackupDownload(bytes: Uint8Array, filename: string): void {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  const blob = new Blob([copy], { type: 'application/octet-stream' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.style.display = 'none';
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}
