import { APP_VERSION } from '../version';
import type { WorldLedgerV1 } from '../sync';

export const BACKUP_FORMAT = 'ww_backup_v1' as const;
export const BACKUP_APP_VERSION = APP_VERSION;

export interface BackupManifest {
  format: typeof BACKUP_FORMAT;
  createdAt: number;
  appVersion: string;
  schemaVersion: number;
  worldCount: number;
  entityCount: number;
  mapCount: number;
  mediaCount: number;
}

export interface BackupMediaAdapter {
  get(opfsPath: string): Promise<Blob | null>;
  putAtPath(opfsPath: string, data: Blob | Uint8Array | ArrayBuffer): Promise<void>;
  delete?(opfsPath: string): Promise<boolean>;
  list?(): Promise<string[]>;
}

export interface BackupProgress {
  phase: 'ledger' | 'media' | 'packing' | 'inspecting' | 'verifying' | 'restoring';
  message: string;
  current?: number;
  total?: number;
}

export interface BackupExportResult {
  bytes: Uint8Array;
  filename: string;
  manifest: BackupManifest;
  missingMedia: number;
}

export interface BackupInspection {
  manifest: BackupManifest;
  fileSize: number;
  mediaEntries: string[];
  ledger: WorldLedgerV1;
}

export interface BackupRestoreResult {
  manifest: BackupManifest;
  restoredMedia: number;
  skippedMedia: number;
}

export type BackupErrorCode =
  | 'INVALID_ZIP'
  | 'MISSING_ENTRY'
  | 'INVALID_MANIFEST'
  | 'INVALID_LEDGER'
  | 'PATH_TRAVERSAL'
  | 'HASH_MISMATCH'
  | 'RESTORE_FAILED';

export class BackupError extends Error {
  readonly code: BackupErrorCode;

  constructor(code: BackupErrorCode, message: string) {
    super(message);
    this.name = 'BackupError';
    this.code = code;
  }
}
