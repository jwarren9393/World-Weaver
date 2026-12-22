import type { BatchStatement, SqlRow, SqlValue } from '../db';

export const LEDGER_FORMAT = 'world-weaver-ledger' as const;
export const LEDGER_VERSION = 1 as const;
export const ENCRYPTED_ENVELOPE_FORMAT = 'world-weaver-encrypted' as const;

export type SyncTableName =
  | 'app_kv'
  | 'worlds'
  | 'timeline_branches'
  | 'media_assets'
  | 'entities'
  | 'eras'
  | 'maps'
  | 'map_layers'
  | 'map_pins'
  | 'map_strokes'
  | 'events'
  | 'entity_perspectives'
  | 'relationships'
  | 'play_sessions'
  | 'play_messages'
  | 'living_memory_states'
  | 'canon_proposals';

export type SyncStatus = 'idle' | 'synced' | 'conflict' | 'error';

export interface SyncSettings {
  workerUrl: string;
  encryptionEnabled: boolean;
  lastSyncedAt: number | null;
  lastEtag: string | null;
  lastDirection: 'pull' | 'push' | null;
  lastStatus: SyncStatus;
  lastError: string | null;
}

export interface WorldLedgerV1 {
  format: typeof LEDGER_FORMAT;
  version: typeof LEDGER_VERSION;
  schemaVersion: number;
  exportedAt: number;
  tables: Record<SyncTableName, SqlRow[]>;
}

export interface EncryptedLedgerEnvelope {
  format: typeof ENCRYPTED_ENVELOPE_FORMAT;
  version: 1;
  kdf: 'PBKDF2-SHA256';
  iterations: number;
  salt: string;
  iv: string;
  ciphertext: string;
}

export interface SyncDbAdapter {
  query<T extends SqlRow = SqlRow>(sql: string, bind?: SqlValue[]): Promise<T[]>;
  exec(sql: string, bind?: SqlValue[]): Promise<number>;
  batch(statements: BatchStatement[]): Promise<number>;
}

export interface SyncMediaAdapter {
  exists(opfsPath: string): Promise<boolean>;
  get(opfsPath: string): Promise<Blob | null>;
  putAtPath(opfsPath: string, data: Blob | Uint8Array): Promise<void>;
}

export interface SyncProgress {
  phase: 'ledger' | 'media' | 'done';
  message: string;
  completed?: number;
  total?: number;
}

export interface SyncPingResult {
  ok: true;
  hasData: boolean;
  size: number;
  etag: string | null;
}

export type PushResult =
  | {
      status: 'pushed';
      etag: string;
      uploadedMedia: number;
      skippedMedia: number;
      missingLocalMedia: number;
      exportedAt: number;
    }
  | {
      status: 'conflict';
      message: string;
    };

export type PullResult =
  | {
      status: 'pulled';
      etag: string;
      downloadedMedia: number;
      skippedMedia: number;
      missingMedia: number;
      exportedAt: number;
    }
  | {
      status: 'empty';
      message: string;
    };

export type SyncErrorCode =
  | 'NOT_CONFIGURED'
  | 'UNAUTHORIZED'
  | 'CONFLICT'
  | 'PASSPHRASE_REQUIRED'
  | 'DECRYPT_FAILED'
  | 'INVALID_SNAPSHOT'
  | 'SCHEMA_MISMATCH'
  | 'MEDIA_HASH_MISMATCH'
  | 'NETWORK_ERROR'
  | 'SERVER_ERROR';

export class SyncError extends Error {
  readonly code: SyncErrorCode;

  constructor(code: SyncErrorCode, message: string) {
    super(message);
    this.name = 'SyncError';
    this.code = code;
  }
}
