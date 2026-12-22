import { DatabaseSync } from 'node:sqlite';
import { describe, expect, it } from 'vitest';
import { applyMigrations, type BatchStatement, type SqlRow, type SqlValue } from '../src/core/db';
import { OpfsMediaStore, sha256Hex, type OpfsDirectoryLike, type OpfsFileHandleLike } from '../src/core/media';
import {
  DEFAULT_SYNC_SETTINGS,
  SyncClient,
  SyncError,
  type SyncDbAdapter,
  type SyncSettings,
} from '../src/core/sync';
import syncWorker from '../worker/sync-worker.js';

function createNodeDbAdapter(): { db: DatabaseSync; adapter: SyncDbAdapter } {
  const db = new DatabaseSync(':memory:');
  db.exec('PRAGMA foreign_keys = ON;');
  applyMigrations({
    exec: (sql: string) => db.exec(sql),
    queryCurrentVersion: () => {
      const row = db
        .prepare('SELECT COALESCE(MAX(version), 0) AS v FROM schema_migrations;')
        .get() as { v: number } | undefined;
      return Number(row?.v ?? 0);
    },
    recordVersion: (version: number, name: string, appliedAt: number) => {
      db.prepare('INSERT INTO schema_migrations (version, name, applied_at) VALUES (?, ?, ?);').run(
        version,
        name,
        appliedAt,
      );
    },
  });

  const adapter: SyncDbAdapter = {
    async query<T extends SqlRow = SqlRow>(sql: string, bind?: SqlValue[]): Promise<T[]> {
      const stmt = db.prepare(sql);
      return (bind && bind.length > 0 ? stmt.all(...bind) : stmt.all()) as T[];
    },
    async exec(sql: string, bind?: SqlValue[]): Promise<number> {
      const stmt = db.prepare(sql);
      const info = bind && bind.length > 0 ? stmt.run(...bind) : stmt.run();
      return Number(info.changes ?? 0);
    },
    async batch(statements: BatchStatement[]): Promise<number> {
      let total = 0;
      db.exec('BEGIN;');
      try {
        for (const s of statements) {
          if (s.sql.trim().toUpperCase().startsWith('PRAGMA ')) {
            db.exec(s.sql);
            continue;
          }
          const stmt = db.prepare(s.sql);
          const info = s.bind && s.bind.length > 0 ? stmt.run(...s.bind) : stmt.run();
          total += Number(info.changes ?? 0);
        }
        db.exec('COMMIT;');
        return total;
      } catch (err) {
        try {
          db.exec('ROLLBACK;');
        } catch {
          // ignore
        }
        throw err;
      }
    },
  };
  return { db, adapter };
}

function createInMemoryOpfsDir(): OpfsDirectoryLike {
  const files = new Map<string, Uint8Array>();
  return {
    async getFileHandle(name: string, options?: { create?: boolean }): Promise<OpfsFileHandleLike> {
      const existing = files.get(name);
      if (!existing && !options?.create) throw new Error(`Missing: ${name}`);
      if (!existing && options?.create) files.set(name, new Uint8Array());
      return {
        async getFile(): Promise<Blob> {
          const data = files.get(name);
          if (!data) throw new Error(`Missing: ${name}`);
          return new Blob([new Uint8Array(data)]);
        },
        async createWritable() {
          const chunks: Uint8Array[] = [];
          return {
            async write(data: Uint8Array | ArrayBuffer | Blob) {
              if (data instanceof Uint8Array) chunks.push(new Uint8Array(data));
              else if (data instanceof ArrayBuffer) chunks.push(new Uint8Array(data));
              else chunks.push(new Uint8Array(await data.arrayBuffer()));
            },
            async close() {
              const total = chunks.reduce((acc, c) => acc + c.byteLength, 0);
              const merged = new Uint8Array(total);
              let offset = 0;
              for (const c of chunks) {
                merged.set(c, offset);
                offset += c.byteLength;
              }
              files.set(name, merged);
            },
          };
        },
      };
    },
    async removeEntry(name: string) {
      files.delete(name);
    },
    async *keys() {
      for (const k of files.keys()) yield k;
    },
  };
}

interface MockR2Object {
  key: string;
  body: Uint8Array;
  size: number;
  httpEtag: string;
  httpMetadata?: { contentType?: string };
}

function createMockR2Env(syncToken = 'secret-sync-token') {
  const store = new Map<string, MockR2Object>();
  let etagSeq = 0;

  const BUCKET = {
    async head(key: string) {
      const obj = store.get(key);
      if (!obj) return null;
      return { size: obj.size, httpEtag: obj.httpEtag, httpMetadata: obj.httpMetadata };
    },
    async get(key: string) {
      const obj = store.get(key);
      if (!obj) return null;
      return {
        body: new Uint8Array(obj.body),
        size: obj.size,
        httpEtag: obj.httpEtag,
        httpMetadata: obj.httpMetadata,
      };
    },
    async put(
      key: string,
      value: ArrayBuffer,
      options?: { onlyIf?: { etagMatches?: string; etagDoesNotMatch?: string }; httpMetadata?: { contentType?: string } },
    ) {
      const existing = store.get(key);
      if (options?.onlyIf?.etagDoesNotMatch === '*' && existing) {
        return null;
      }
      if (options?.onlyIf?.etagMatches !== undefined) {
        const currentBare = existing ? existing.httpEtag.replace(/"/g, '') : '';
        if (!existing || currentBare !== options.onlyIf.etagMatches.replace(/"/g, '')) {
          return null;
        }
      }
      etagSeq += 1;
      const bytes = new Uint8Array(value);
      const httpEtag = `"etag-${etagSeq}"`;
      const record: MockR2Object = {
        key,
        body: bytes,
        size: bytes.byteLength,
        httpEtag,
        httpMetadata: options?.httpMetadata,
      };
      store.set(key, record);
      return { httpEtag, size: bytes.byteLength };
    },
    async list(options?: { prefix?: string; cursor?: string }) {
      const prefix = options?.prefix ?? '';
      const objects = Array.from(store.values())
        .filter((o) => o.key.startsWith(prefix))
        .map((o) => ({ key: o.key, size: o.size, httpEtag: o.httpEtag }));
      return { objects, truncated: false, cursor: undefined };
    },
  };

  const env = {
    BUCKET,
    SYNC_TOKEN: syncToken,
    ALLOWED_ORIGIN: 'http://localhost:5173',
    OBJECT_KEY: 'world_ledger_v1.json',
  };

  const fetchImpl: typeof fetch = async (input, init) => {
    const req = new Request(typeof input === 'string' ? input : input.toString(), init);
    return syncWorker.fetch(req, env);
  };

  return { env, store, fetchImpl };
}

function createDeviceHarness(
  fetchImpl: typeof fetch,
  overrides: { token?: string; passphrase?: string; encryptionEnabled?: boolean } = {},
) {
  const { adapter } = createNodeDbAdapter();
  const opfsDir = createInMemoryOpfsDir();
  const media = new OpfsMediaStore({
    getMediaDirectory: async () => opfsDir,
    dimensionReader: async () => ({ width: 512, height: 512 }),
    thumbnailer: async () => ({
      blob: new Blob([new Uint8Array([9, 8, 7, 6])], { type: 'image/webp' }),
      width: 256,
      height: 256,
    }),
  });

  let settings: SyncSettings = {
    ...DEFAULT_SYNC_SETTINGS,
    workerUrl: 'https://world-weaver-sync.example.workers.dev',
    encryptionEnabled: overrides.encryptionEnabled ?? false,
  };
  let token = overrides.token ?? 'secret-sync-token';
  let passphrase = overrides.passphrase ?? '';

  const client = new SyncClient({
    db: adapter,
    media,
    fetchImpl,
    getSettings: () => settings,
    saveSettings: (next) => {
      settings = next;
      return next;
    },
    getToken: () => token,
    getPassphrase: () => passphrase,
    now: () => 1_700_000_000_123,
  });

  return {
    db: adapter,
    media,
    client,
    getSettings: () => settings,
    setPassphrase: (p: string) => {
      passphrase = p;
    },
    setToken: (t: string) => {
      token = t;
    },
  };
}

describe('Two-Lane R2 SyncClient + sync-worker integration', () => {
  it('pushes Lane 1 encrypted ledger + Lane 2 media/thumbs and pulls onto a second device', async () => {
    const { store, fetchImpl } = createMockR2Env();
    const deviceA = createDeviceHarness(fetchImpl, {
      encryptionEnabled: true,
      passphrase: 'starlight-passphrase',
    });
    const deviceB = createDeviceHarness(fetchImpl, {
      encryptionEnabled: true,
      passphrase: 'starlight-passphrase',
    });

    // Store an image + thumb in Device A's OPFS and register in SQLite
    const origBytes = new Uint8Array([11, 22, 33, 44, 55]);
    const putRes = await deviceA.media.put(new Blob([origBytes], { type: 'image/png' }), {
      kind: 'portrait',
    });
    expect(putRes.thumbnail).not.toBeNull();
    const thumb = putRes.thumbnail!;

    await deviceA.db.batch([
      {
        sql: `INSERT INTO worlds (id, name, created_at, updated_at) VALUES ('w1', 'Aethel', 1, 1);`,
      },
      {
        sql: `INSERT INTO timeline_branches (id, world_id, name, status, created_at) VALUES ('b1', 'w1', 'Main Canon', 'canon', 1);`,
      },
      {
        sql: `INSERT INTO media_assets (id, world_id, kind, mime_type, byte_size, opfs_path, thumb_media_id, r2_synced, created_at)
              VALUES (?, 'w1', 'thumb', 'image/webp', ?, ?, NULL, 0, 1);`,
        bind: [thumb.id, thumb.byteSize, thumb.opfsPath],
      },
      {
        sql: `INSERT INTO media_assets (id, world_id, kind, mime_type, byte_size, opfs_path, thumb_media_id, r2_synced, created_at)
              VALUES (?, 'w1', 'portrait', 'image/png', ?, ?, ?, 0, 1);`,
        bind: [putRes.asset.id, putRes.asset.byteSize, putRes.asset.opfsPath, thumb.id],
      },
      {
        sql: `INSERT INTO entities (id, world_id, branch_id, entity_type, name, avatar_media_id, created_at, updated_at)
              VALUES ('e1', 'w1', 'b1', 'character', 'Lyra', ?, 1, 1);`,
        bind: [putRes.asset.id],
      },
    ]);

    const push1 = await deviceA.client.push();
    expect(push1.status).toBe('pushed');
    if (push1.status === 'pushed') {
      expect(push1.uploadedMedia).toBe(2);
      expect(push1.skippedMedia).toBe(0);
    }

    // Stored ledger in R2 must be encrypted ciphertext
    const rawStoredLedger = new TextDecoder().decode(store.get('world_ledger_v1.json')!.body);
    expect(rawStoredLedger).not.toContain('Aethel');
    expect(rawStoredLedger).toContain('world-weaver-encrypted');

    // Second push skips already-uploaded Lane 2 media
    const push2 = await deviceA.client.push();
    expect(push2.status).toBe('pushed');
    if (push2.status === 'pushed') {
      expect(push2.uploadedMedia).toBe(0);
      expect(push2.skippedMedia).toBe(2);
    }

    // Device B pulls encrypted ledger + downloads both original and _thumb.webp to exact opfs_path
    const pullRes = await deviceB.client.pull();
    expect(pullRes.status).toBe('pulled');
    if (pullRes.status === 'pulled') {
      expect(pullRes.downloadedMedia).toBe(2);
      expect(pullRes.missingMedia).toBe(0);
    }

    const pulledWorld = await deviceB.db.query('SELECT name FROM worlds;');
    expect(pulledWorld).toEqual([{ name: 'Aethel' }]);

    const pulledOrig = await deviceB.media.get(putRes.asset.opfsPath);
    const pulledThumb = await deviceB.media.get(thumb.opfsPath);
    expect(pulledOrig).not.toBeNull();
    expect(pulledThumb).not.toBeNull();
    expect(await sha256Hex(await pulledOrig!.arrayBuffer())).toBe(putRes.asset.id);
    expect(await sha256Hex(await pulledThumb!.arrayBuffer())).toBe(thumb.id);

    const syncedFlags = await deviceB.db.query('SELECT r2_synced FROM media_assets;');
    expect(syncedFlags).toEqual([{ r2_synced: 1 }, { r2_synced: 1 }]);
  });

  it('enforces ETag concurrency (412 conflict) and allows force overwrite', async () => {
    const { fetchImpl } = createMockR2Env();
    const deviceA = createDeviceHarness(fetchImpl);
    const deviceB = createDeviceHarness(fetchImpl);

    await deviceA.db.exec(
      `INSERT INTO worlds (id, name, created_at, updated_at) VALUES ('w1', 'First', 1, 1);`,
    );
    expect((await deviceA.client.push()).status).toBe('pushed');

    await deviceB.client.pull();
    await deviceB.db.exec(`UPDATE worlds SET name = 'From B' WHERE id = 'w1';`);
    expect((await deviceB.client.push()).status).toBe('pushed');

    // Device A still holds the old ETag -> conflict
    await deviceA.db.exec(`UPDATE worlds SET name = 'From A' WHERE id = 'w1';`);
    const stalePush = await deviceA.client.push();
    expect(stalePush.status).toBe('conflict');
    expect(deviceA.getSettings().lastStatus).toBe('conflict');

    // Force overwrite succeeds
    const forced = await deviceA.client.push({ force: true });
    expect(forced.status).toBe('pushed');
    expect(deviceA.getSettings().lastStatus).toBe('synced');
  });

  it('preserves local DB if encrypted pull fails due to wrong passphrase', async () => {
    const { fetchImpl } = createMockR2Env();
    const deviceA = createDeviceHarness(fetchImpl, {
      encryptionEnabled: true,
      passphrase: 'right-password',
    });
    const deviceB = createDeviceHarness(fetchImpl, {
      encryptionEnabled: true,
      passphrase: 'wrong-password',
    });

    await deviceA.db.exec(
      `INSERT INTO worlds (id, name, created_at, updated_at) VALUES ('w-cloud', 'Cloud', 1, 1);`,
    );
    await deviceA.client.push();

    await deviceB.db.exec(
      `INSERT INTO worlds (id, name, created_at, updated_at) VALUES ('w-local', 'Local Safe', 1, 1);`,
    );

    await expect(deviceB.client.pull()).rejects.toMatchObject({
      name: 'SyncError',
      code: 'DECRYPT_FAILED',
    });

    const localWorlds = await deviceB.db.query('SELECT id FROM worlds;');
    expect(localWorlds).toEqual([{ id: 'w-local' }]);
  });

  it('enforces worker auth, preconditions, and media key validation', async () => {
    const { env } = createMockR2Env('top-secret');

    const unauth = await syncWorker.fetch(
      new Request('https://sync.test/ping', { headers: { Authorization: 'Bearer wrong' } }),
      env,
    );
    expect(unauth.status).toBe(401);

    const noPrecondition = await syncWorker.fetch(
      new Request('https://sync.test/sync', {
        method: 'PUT',
        headers: {
          Authorization: 'Bearer top-secret',
          'Content-Type': 'application/json',
        },
        body: '{}',
      }),
      env,
    );
    expect(noPrecondition.status).toBe(428);

    const badMediaKey = await syncWorker.fetch(
      new Request('https://sync.test/media/not-a-sha256.png', {
        method: 'GET',
        headers: { Authorization: 'Bearer top-secret' },
      }),
      env,
    );
    expect(badMediaKey.status).toBe(400);

    const ping = await syncWorker.fetch(
      new Request('https://sync.test/ping', {
        headers: { Authorization: 'Bearer top-secret' },
      }),
      env,
    );
    expect(ping.status).toBe(200);
    expect(await ping.json()).toEqual({ ok: true, hasData: false, size: 0, etag: null });

    // Unused SyncError import check
    expect(SyncError).toBeDefined();
  });

  it('strips invisible clipboard characters from sync token and worker URL before setting Headers', async () => {
    const { fetchImpl } = createMockR2Env('top-secret');
    const client = new SyncClient({
      db: { query: async () => [], exec: async () => 0, batch: async () => 0 },
      media: { exists: async () => false, get: async () => null, putAtPath: async () => {} },
      fetchImpl,
      getSettings: () => ({
        ...DEFAULT_SYNC_SETTINGS,
        workerUrl: ' https://sync.test\u200B/\n ',
      }),
      saveSettings: (s) => s,
      getToken: () => 'top-\u200Bsecret\r\n ',
      getPassphrase: () => '',
    });

    const res = await client.ping();
    expect(res.ok).toBe(true);
  });

  it('keeps local DB and lastEtag untouched if pull fails during media validation, download, or hash check (F-01)', async () => {
    const { store, fetchImpl } = createMockR2Env();
    const deviceA = createDeviceHarness(fetchImpl);
    const putRes = await deviceA.media.put(new Blob([new Uint8Array([1, 2, 3, 4])], { type: 'image/png' }), {
      kind: 'portrait',
    });

    await deviceA.db.batch([
      { sql: `INSERT INTO worlds (id, name, created_at, updated_at) VALUES ('w-cloud', 'Cloud', 1, 1);` },
      { sql: `INSERT INTO timeline_branches (id, world_id, name, status, created_at) VALUES ('b1', 'w-cloud', 'Main Canon', 'canon', 1);` },
      {
        sql: `INSERT INTO media_assets (id, world_id, kind, mime_type, byte_size, opfs_path, thumb_media_id, r2_synced, created_at)
              VALUES (?, 'w-cloud', 'portrait', 'image/png', ?, ?, NULL, 0, 1);`,
        bind: [putRes.asset.id, putRes.asset.byteSize, putRes.asset.opfsPath],
      },
    ]);
    const pushRes = await deviceA.client.push();
    expect(pushRes.status).toBe('pushed');
    const cloudMediaKey = `media/${putRes.asset.id}.png`;

    // Case 1: Hash mismatch (corrupted media blob in R2)
    const origObj = store.get(cloudMediaKey)!;
    store.set(cloudMediaKey, { ...origObj, body: new Uint8Array([99, 99, 99, 99]) });

    const deviceB = createDeviceHarness(fetchImpl);
    await deviceB.db.exec(`INSERT INTO worlds (id, name, created_at, updated_at) VALUES ('w-local', 'Local Safe', 1, 1);`);
    const prevEtag = deviceB.getSettings().lastEtag;

    await expect(deviceB.client.pull()).rejects.toMatchObject({
      name: 'SyncError',
      code: 'MEDIA_HASH_MISMATCH',
    });
    expect(await deviceB.db.query('SELECT id FROM worlds;')).toEqual([{ id: 'w-local' }]);
    expect(deviceB.getSettings().lastEtag).toBe(prevEtag);
    expect(deviceB.getSettings().lastStatus).toBe('error');

    // Case 2: Media download HTTP 500
    const failingFetch: typeof fetch = async (input, init) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url.includes('/media/')) {
        return new Response(JSON.stringify({ error: 'boom' }), {
          status: 500,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      return fetchImpl(input, init);
    };
    const deviceC = createDeviceHarness(failingFetch);
    await deviceC.db.exec(`INSERT INTO worlds (id, name, created_at, updated_at) VALUES ('w-safe-c', 'Local C', 1, 1);`);
    await expect(deviceC.client.pull()).rejects.toMatchObject({
      name: 'SyncError',
      code: 'SERVER_ERROR',
    });
    expect(await deviceC.db.query('SELECT id FROM worlds;')).toEqual([{ id: 'w-safe-c' }]);
    expect(deviceC.getSettings().lastEtag).toBeNull();
    expect(deviceC.getSettings().lastStatus).toBe('error');

    // Case 3: Invalid opfs_path in ledger.tables.media_assets
    const badPathLedger = {
      schemaVersion: 2,
      exportedAt: Date.now(),
      tables: {
        media_assets: [
          {
            id: putRes.asset.id,
            world_id: 'w-cloud',
            kind: 'portrait',
            mime_type: 'image/png',
            byte_size: 4,
            opfs_path: '/media/../evil.png',
            thumb_media_id: null,
            r2_synced: 0,
            created_at: 1,
          },
        ],
      },
    };
    const badPathFetch: typeof fetch = async (input) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url.endsWith('/sync')) {
        return new Response(JSON.stringify(badPathLedger), {
          status: 200,
          headers: { 'Content-Type': 'application/json', ETag: '"etag-bad"' },
        });
      }
      return new Response('unexpected', { status: 500 });
    };
    const deviceD = createDeviceHarness(badPathFetch);
    await deviceD.db.exec(`INSERT INTO worlds (id, name, created_at, updated_at) VALUES ('w-safe-d', 'Local D', 1, 1);`);
    await expect(deviceD.client.pull()).rejects.toMatchObject({
      name: 'SyncError',
      code: 'INVALID_SNAPSHOT',
    });
    expect(await deviceD.db.query('SELECT id FROM worlds;')).toEqual([{ id: 'w-safe-d' }]);
    expect(deviceD.getSettings().lastEtag).toBeNull();
    expect(deviceD.getSettings().lastStatus).toBe('error');
  });
});
