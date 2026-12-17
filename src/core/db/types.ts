export type DbStatus = 'idle' | 'initializing' | 'ready' | 'locked-other-tab' | 'error';

export type StoragePersistenceState = 'unknown' | 'persisted' | 'not-persisted' | 'unsupported';

export type DbErrorCode =
  | 'LOCKED_BY_OTHER_TAB'
  | 'LOCK_FAILED'
  | 'OPFS_UNAVAILABLE'
  | 'DB_OPEN_FAILED'
  | 'MIGRATION_FAILED'
  | 'QUERY_FAILED'
  | 'NOT_INITIALIZED'
  | 'WORKER_ERROR';

export type SqlValue = string | number | null | Uint8Array;

export type SqlRow = Record<string, SqlValue>;

export interface BatchStatement {
  sql: string;
  bind?: SqlValue[];
}

export interface DbSnapshotState {
  status: DbStatus;
  persistence: StoragePersistenceState;
  schemaVersion: number;
  vfs: string | null;
  errorCode: DbErrorCode | null;
  errorMessage: string | null;
}

export type DbWorkerRequest =
  | { id: string; type: 'init' }
  | { id: string; type: 'exec'; sql: string; bind?: SqlValue[] }
  | { id: string; type: 'query'; sql: string; bind?: SqlValue[] }
  | { id: string; type: 'batch'; statements: BatchStatement[] }
  | { id: string; type: 'close' };

export type DbWorkerResponse =
  | {
      id: string;
      ok: true;
      type: 'init';
      schemaVersion: number;
      vfs: string;
    }
  | {
      id: string;
      ok: true;
      type: 'exec';
      changes: number;
    }
  | {
      id: string;
      ok: true;
      type: 'query';
      rows: SqlRow[];
    }
  | {
      id: string;
      ok: true;
      type: 'batch';
      changes: number;
    }
  | {
      id: string;
      ok: true;
      type: 'close';
    }
  | {
      id: string;
      ok: false;
      errorCode: DbErrorCode;
      errorMessage: string;
    };
