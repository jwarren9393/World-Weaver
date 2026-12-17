import sqlite3InitModule, { type Database, type SqlValue as WasmSqlValue } from '@sqlite.org/sqlite-wasm';
import { applyMigrations } from './migrations';
import type { DbErrorCode, DbWorkerRequest, DbWorkerResponse, SqlRow, SqlValue } from './types';

let db: Database | null = null;
const VFS_NAME = 'world-weaver-sahpool';
const VFS_DIRECTORY = '/world-weaver-db';
const DB_FILENAME = '/world-weaver.sqlite3';

function post(response: DbWorkerResponse): void {
  self.postMessage(response);
}

function fail(id: string, errorCode: DbErrorCode, error: unknown): void {
  const errorMessage = error instanceof Error ? error.message : String(error);
  post({ id, ok: false, errorCode, errorMessage });
}

function toWasmBind(bind?: SqlValue[]): WasmSqlValue[] | undefined {
  if (!bind || bind.length === 0) return undefined;
  return bind as WasmSqlValue[];
}

async function handleInit(id: string): Promise<void> {
  if (db) {
    const rows = db.exec('SELECT COALESCE(MAX(version), 0) AS v FROM schema_migrations;', {
      rowMode: 'object',
      returnValue: 'resultRows',
    });
    const schemaVersion = Number(rows[0]?.['v'] ?? 0);
    post({ id, ok: true, type: 'init', schemaVersion, vfs: VFS_NAME });
    return;
  }

  let sqlite3: Awaited<ReturnType<typeof sqlite3InitModule>>;
  try {
    sqlite3 = await sqlite3InitModule();
  } catch (error) {
    fail(id, 'DB_OPEN_FAILED', error);
    return;
  }

  if (typeof sqlite3.installOpfsSAHPoolVfs !== 'function') {
    fail(id, 'OPFS_UNAVAILABLE', 'OPFS SAHPool VFS is unavailable in this browser.');
    return;
  }

  let poolUtil: Awaited<ReturnType<typeof sqlite3.installOpfsSAHPoolVfs>>;
  try {
    // CRITICAL SAFETY: clearOnInit MUST remain false and preserveOnInitFailure MUST remain true.
    // Never wipe user data on startup or open failure.
    poolUtil = await sqlite3.installOpfsSAHPoolVfs({
      name: VFS_NAME,
      directory: VFS_DIRECTORY,
      clearOnInit: false,
      preserveOnInitFailure: true,
      initialCapacity: 6,
    });
  } catch (error) {
    fail(id, 'OPFS_UNAVAILABLE', error);
    return;
  }

  try {
    db = new poolUtil.OpfsSAHPoolDb(DB_FILENAME);
    db.exec('PRAGMA foreign_keys = ON;');
  } catch (error) {
    db = null;
    fail(id, 'DB_OPEN_FAILED', error);
    return;
  }

  try {
    const activeDb = db;
    const schemaVersion = applyMigrations({
      exec: (sql: string) => {
        activeDb.exec(sql);
      },
      queryCurrentVersion: () => {
        const rows = activeDb.exec('SELECT COALESCE(MAX(version), 0) AS v FROM schema_migrations;', {
          rowMode: 'object',
          returnValue: 'resultRows',
        });
        return Number(rows[0]?.['v'] ?? 0);
      },
      recordVersion: (version: number, name: string, appliedAt: number) => {
        activeDb.exec(
          'INSERT INTO schema_migrations (version, name, applied_at) VALUES (?, ?, ?);',
          { bind: [version, name, appliedAt] },
        );
      },
    });
    post({ id, ok: true, type: 'init', schemaVersion, vfs: VFS_NAME });
  } catch (error) {
    try {
      db?.close();
    } catch {
      // ignore close error after migration failure
    } finally {
      db = null;
    }
    fail(id, 'MIGRATION_FAILED', error);
  }
}

function handleExec(id: string, sql: string, bind?: SqlValue[]): void {
  if (!db) {
    fail(id, 'NOT_INITIALIZED', 'Database is not initialized.');
    return;
  }
  try {
    db.exec(sql, { bind: toWasmBind(bind) });
    post({ id, ok: true, type: 'exec', changes: db.changes() });
  } catch (error) {
    fail(id, 'QUERY_FAILED', error);
  }
}

function handleQuery(id: string, sql: string, bind?: SqlValue[]): void {
  if (!db) {
    fail(id, 'NOT_INITIALIZED', 'Database is not initialized.');
    return;
  }
  try {
    const rows = db.exec(sql, {
      bind: toWasmBind(bind),
      rowMode: 'object',
      returnValue: 'resultRows',
    }) as SqlRow[];
    post({ id, ok: true, type: 'query', rows });
  } catch (error) {
    fail(id, 'QUERY_FAILED', error);
  }
}

function handleBatch(
  id: string,
  statements: Array<{ sql: string; bind?: SqlValue[] }>,
): void {
  if (!db) {
    fail(id, 'NOT_INITIALIZED', 'Database is not initialized.');
    return;
  }
  let totalChanges = 0;
  try {
    db.exec('BEGIN;');
    for (const stmt of statements) {
      db.exec(stmt.sql, { bind: toWasmBind(stmt.bind) });
      totalChanges += db.changes();
    }
    db.exec('COMMIT;');
    post({ id, ok: true, type: 'batch', changes: totalChanges });
  } catch (error) {
    try {
      db.exec('ROLLBACK;');
    } catch {
      // ignore rollback error
    }
    fail(id, 'QUERY_FAILED', error);
  }
}

function handleClose(id: string): void {
  if (db) {
    try {
      db.close();
    } finally {
      db = null;
    }
  }
  post({ id, ok: true, type: 'close' });
}

self.onmessage = async (event: MessageEvent<DbWorkerRequest>) => {
  const req = event.data;
  switch (req.type) {
    case 'init':
      await handleInit(req.id);
      break;
    case 'exec':
      handleExec(req.id, req.sql, req.bind);
      break;
    case 'query':
      handleQuery(req.id, req.sql, req.bind);
      break;
    case 'batch':
      handleBatch(req.id, req.statements);
      break;
    case 'close':
      handleClose(req.id);
      break;
  }
};
