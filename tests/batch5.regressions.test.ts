import { DatabaseSync } from 'node:sqlite';
import { strToU8, zipSync } from 'fflate';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  decodeBase64ImageToBlob,
  getApiOrigin,
  NanoGptClient,
  NanoGptError,
  normalizeOpenRouterImageModels,
  parseSseStream,
  sanitizeApiKey,
} from '../src/core/ai';
import {
  BACKUP_APP_VERSION,
  BACKUP_FORMAT,
  BackupError,
  restoreBackupArchive,
} from '../src/core/backup';
import { buildCardV2FromEntity } from '../src/core/cards';
import { MIGRATION_V1_SQL, MIGRATION_V2_SQL, SCHEMA_VERSION } from '../src/core/db/schema';
import type { BatchStatement, SqlRow, SqlValue } from '../src/core/db/types';
import {
  OpfsMediaStore,
  sha256Hex,
  type OpfsDirectoryLike,
  type OpfsFileHandleLike,
} from '../src/core/media';
import { SyncClient, type SyncSettings } from '../src/core/sync';
import { generateLineageTree } from '../src/modules/generators';

let sqlite: DatabaseSync;

const mockDbClient = vi.hoisted(() => ({
  query: async <T extends SqlRow = SqlRow>(sql: string, bind?: SqlValue[]): Promise<T[]> => {
    const stmt = sqlite.prepare(sql);
    return (bind ? stmt.all(...bind) : stmt.all()) as T[];
  },
  exec: async (sql: string, bind?: SqlValue[]): Promise<number> => {
    const stmt = sqlite.prepare(sql);
    const info = bind ? stmt.run(...bind) : stmt.run();
    return Number(info.changes ?? 0);
  },
  batch: async (statements: BatchStatement[]): Promise<number> => {
    sqlite.exec('BEGIN IMMEDIATE');
    try {
      let changes = 0;
      for (const s of statements) {
        const stmt = sqlite.prepare(s.sql);
        const info = s.bind ? stmt.run(...s.bind) : stmt.run();
        changes += Number(info.changes ?? 0);
      }
      sqlite.exec('COMMIT');
      return changes;
    } catch (err) {
      sqlite.exec('ROLLBACK');
      throw err;
    }
  },
  getKv: async (key: string): Promise<string | null> => {
    const row = sqlite.prepare('SELECT value FROM app_kv WHERE key = ?').get(key) as
      | { value?: string }
      | undefined;
    return row?.value ?? null;
  },
  setKv: async (key: string, value: string): Promise<void> => {
    sqlite
      .prepare(
        `INSERT INTO app_kv (key, value, updated_at)
         VALUES (?, ?, ?)
         ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at;`,
      )
      .run(key, value, Date.now());
  },
}));

vi.mock('../src/core/db', async () => {
  const actual = await vi.importActual<typeof import('../src/core/db')>('../src/core/db');
  return {
    ...actual,
    dbClient: mockDbClient,
  };
});

import { createWorld, deleteWorld } from '../src/modules/worlds';

function createMemoryOpfs(): {
  dir: OpfsDirectoryLike;
  files: Map<string, Uint8Array>;
  writes: string[];
} {
  const files = new Map<string, Uint8Array>();
  const writes: string[] = [];
  const dir: OpfsDirectoryLike = {
    async getFileHandle(name: string, options?: { create?: boolean }): Promise<OpfsFileHandleLike> {
      const existing = files.get(name);
      if (!existing && !options?.create) {
        throw new Error(`File not found: ${name}`);
      }
      if (!existing && options?.create) {
        files.set(name, new Uint8Array());
      }
      return {
        async getFile(): Promise<Blob> {
          const data = files.get(name);
          if (!data) throw new Error(`File not found: ${name}`);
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
              writes.push(name);
            },
          };
        },
      };
    },
    async removeEntry(name: string) {
      if (!files.delete(name)) throw new Error(`Not found: ${name}`);
    },
    async *keys() {
      for (const k of files.keys()) yield k;
    },
  };
  return { dir, files, writes };
}

function makeEmptyLedger() {
  return {
    format: 'world-weaver-ledger',
    version: 1,
    schemaVersion: SCHEMA_VERSION,
    exportedAt: Date.now(),
    tables: {
      app_kv: [],
      worlds: [],
      timeline_branches: [],
      media_assets: [],
      entities: [],
      eras: [],
      maps: [],
      map_layers: [],
      map_pins: [],
      map_strokes: [],
      events: [],
      entity_perspectives: [],
      relationships: [],
      play_sessions: [],
      play_messages: [],
      living_memory_states: [],
      canon_proposals: [],
    },
  };
}

describe('Batch 5 regression tests', () => {
  beforeEach(() => {
    sqlite = new DatabaseSync(':memory:');
    sqlite.exec('PRAGMA foreign_keys = ON;');
    sqlite.exec(MIGRATION_V1_SQL);
    sqlite.exec(MIGRATION_V2_SQL);
  });

  it('F-21: names thumbnail files by thumb hash, skips overwrite, and preserves shared thumbnails across world delete', async () => {
    const { dir, writes } = createMemoryOpfs();
    let thumbByte = 1;
    const store = new OpfsMediaStore({
      getMediaDirectory: async () => dir,
      dimensionReader: async () => ({ width: 512, height: 512 }),
      thumbnailer: async () => ({
        blob: new Blob([new Uint8Array([thumbByte, 2, 3])], { type: 'image/png' }),
        width: 128,
        height: 128,
      }),
    });

    const orig = new Blob([new Uint8Array([9, 8, 7])], { type: 'image/png' });
    const first = await store.put(orig, { kind: 'portrait' });
    expect(first.thumbnail?.opfsPath).toBe(`/media/${first.thumbnail?.id}_thumb.png`);
    expect(first.thumbnail?.mimeType).toBe('image/png');

    // Re-putting identical thumb bytes skips rewriting the thumb file
    const writesAfterFirst = writes.length;
    await store.put(orig, { kind: 'portrait' });
    expect(writes.length).toBe(writesAfterFirst);

    // Different thumb bytes get a separate content-addressed path without overwriting the first
    thumbByte = 2;
    const second = await store.put(orig, { kind: 'portrait' });
    expect(second.thumbnail?.id).not.toBe(first.thumbnail?.id);
    expect(second.thumbnail?.opfsPath).toBe(`/media/${second.thumbnail?.id}_thumb.png`);
    expect(await store.exists(first.thumbnail!.opfsPath)).toBe(true);
    expect(await store.exists(second.thumbnail!.opfsPath)).toBe(true);

    // Cross-world thumbnail preservation on deleteWorld
    const worldA = await createWorld({ name: 'World A' });
    const worldB = await createWorld({ name: 'World B' });
    const sharedThumbId = 'a'.repeat(64);
    const mediaBId = 'b'.repeat(64);

    await mockDbClient.batch([
      {
        sql: `INSERT INTO media_assets (id, world_id, kind, mime_type, byte_size, opfs_path, r2_synced, created_at)
              VALUES (?, ?, 'thumb', 'image/webp', 100, ?, 0, 1)`,
        bind: [sharedThumbId, worldA.world.id, `/media/${sharedThumbId}_thumb.webp`],
      },
      {
        sql: `INSERT INTO media_assets (id, world_id, kind, mime_type, byte_size, opfs_path, thumb_media_id, r2_synced, created_at)
              VALUES (?, ?, 'portrait', 'image/png', 200, ?, ?, 0, 1)`,
        bind: [mediaBId, worldB.world.id, `/media/${mediaBId}.png`, sharedThumbId],
      },
    ]);

    await deleteWorld(worldA.world.id);
    const surviving = await mockDbClient.query(
      'SELECT id, world_id FROM media_assets WHERE id = ?',
      [sharedThumbId],
    );
    expect(surviving).toEqual([{ id: sharedThumbId, world_id: worldB.world.id }]);
  });

  it('F-22: rejects unsafe ZIP paths, skips undeclared media, and rolls back OPFS on restore failure', async () => {
    const manifest = {
      format: BACKUP_FORMAT,
      createdAt: 1000,
      appVersion: BACKUP_APP_VERSION,
      schemaVersion: SCHEMA_VERSION,
      worldCount: 0,
      entityCount: 0,
      mapCount: 0,
      mediaCount: 0,
    };

    const unsafeZip = zipSync({
      'manifest.json': strToU8(JSON.stringify(manifest)),
      'ledger.json': strToU8(JSON.stringify(makeEmptyLedger())),
      'media/../evil.txt': strToU8('nope'),
    });

    await expect(
      restoreBackupArchive(unsafeZip, {
        db: { query: async () => [], exec: async () => 0, batch: async () => 0 },
        media: { get: async () => null, putAtPath: async () => {} },
      }),
    ).rejects.toMatchObject({ code: 'PATH_TRAVERSAL' });

    const mediaBytes = new Uint8Array([1, 2, 3, 4, 5]);
    const mediaHash = await sha256Hex(mediaBytes);
    const ledger = makeEmptyLedger();
    ledger.tables.media_assets.push({
      id: mediaHash,
      world_id: 'w1',
      kind: 'map',
      mime_type: 'image/png',
      byte_size: mediaBytes.byteLength,
      opfs_path: `/media/${mediaHash}.png`,
      r2_synced: 0,
      created_at: 1,
    } as never);

    const zip = zipSync({
      'manifest.json': strToU8(JSON.stringify(manifest)),
      'ledger.json': strToU8(JSON.stringify(ledger)),
      [`media/${mediaHash}.png`]: mediaBytes,
      'media/undeclared.bin': new Uint8Array([9, 9, 9]),
    });

    const written = new Map<string, Uint8Array>();
    const deleted: string[] = [];
    await expect(
      restoreBackupArchive(zip, {
        db: {
          query: async () => [],
          exec: async () => 0,
          batch: async () => {
            throw new Error('SQLite CHECK constraint failed');
          },
        },
        media: {
          get: async (p) => (written.has(p) ? new Blob([new Uint8Array(written.get(p)!)]) : null),
          putAtPath: async (p, data) => {
            written.set(
              p,
              data instanceof Uint8Array
                ? data
                : new Uint8Array(await (data as Blob).arrayBuffer()),
            );
          },
          delete: async (p) => {
            deleted.push(p);
            return written.delete(p);
          },
        },
      }),
    ).rejects.toMatchObject({
      name: 'BackupError',
      code: 'RESTORE_FAILED',
    } satisfies Partial<BackupError>);

    expect(written.has('/media/undeclared.bin')).toBe(false);
    expect(deleted).toContain(`/media/${mediaHash}.png`);
    expect(written.size).toBe(0);
  });

  it('F-24: handles multi-line SSE data, throws on mid-stream error, cancels/releases reader, and gates dev proxy', async () => {
    const encoder = new TextEncoder();
    const cancel = vi.fn().mockResolvedValue(undefined);
    const releaseLock = vi.fn();
    const chunks = [
      encoder.encode('data: {"choices":[{"delta":\n'),
      encoder.encode('data: {"content":"Hello multi"}}]}\n\n'),
      encoder.encode('event: error\ndata: {"error":{"message":"Provider exploded"}}\n\n'),
    ];
    let idx = 0;
    const reader = {
      async read() {
        if (idx >= chunks.length) return { done: true, value: undefined };
        return { done: false, value: chunks[idx++] };
      },
      cancel,
      releaseLock,
    };

    const deltas: string[] = [];
    await expect(parseSseStream(reader, (d) => deltas.push(d))).rejects.toThrow(
      'Provider exploded',
    );
    expect(deltas).toEqual(['Hello multi']);
    expect(cancel).toHaveBeenCalledTimes(1);
    expect(releaseLock).toHaveBeenCalledTimes(1);

    expect(getApiOrigin({ useDevProxy: false })).toBe('https://nano-gpt.com');
  });

  it('F-25: filters false/null OpenRouter supported_parameters and rejects input_references: false', () => {
    const models = normalizeOpenRouterImageModels({
      data: [
        {
          id: 'test/no-img2img',
          name: 'No Img2Img',
          input_modalities: ['text', 'image'],
          supported_parameters: {
            input_references: false,
            size: null,
            resolution: { values: ['1K'] },
          },
        },
      ],
    });
    expect(models).toHaveLength(1);
    expect(models[0]?.supportsImageToImage).toBe(false);
    expect(models[0]?.maxInputReferences).toBe(0);
    expect(models[0]?.supportedParameters).toEqual(['resolution']);
  });

  it('F-26: reports missingLocalMedia separately from skippedMedia in SyncClient.push()', async () => {
    const world = await createWorld({ name: 'Sync Test' });
    const missingId = 'c'.repeat(64);
    await mockDbClient.exec(
      `INSERT INTO media_assets (id, world_id, kind, mime_type, byte_size, opfs_path, r2_synced, created_at)
       VALUES (?, ?, 'portrait', 'image/png', 100, ?, 0, 1)`,
      [missingId, world.world.id, `/media/${missingId}.png`],
    );

    let settings: SyncSettings = {
      workerUrl: 'https://sync.example.workers.dev',
      encryptionEnabled: false,
      lastSyncedAt: null,
      lastEtag: null,
      lastDirection: null,
      lastStatus: 'idle',
      lastError: null,
    };
    const client = new SyncClient({
      db: mockDbClient,
      media: {
        exists: async () => false,
        get: async () => null,
        putAtPath: async () => {},
      },
      getSettings: () => settings,
      saveSettings: (next) => {
        settings = next;
        return next;
      },
      getToken: () => 'super-secret-sync-token',
      getPassphrase: () => '',
      fetchImpl: async (input) => {
        const url = String(input);
        if (url.endsWith('/media')) {
          return new Response(JSON.stringify({ keys: [] }), { status: 200 });
        }
        if (url.endsWith('/sync')) {
          return new Response(JSON.stringify({ ok: true }), {
            status: 200,
            headers: { ETag: '"etag-1"' },
          });
        }
        return new Response('{}', { status: 404 });
      },
    });

    const res = await client.push();
    expect(res.status).toBe('pushed');
    if (res.status === 'pushed') {
      expect(res.skippedMedia).toBe(0);
      expect(res.missingLocalMedia).toBe(1);
    }
  });

  it('F-30: generates unique member fullNames in Neutral/Modern bloodlines', () => {
    const result = generateLineageTree({
      mode: 'family',
      seed: 42,
      packId: 'modern',
      generations: 4,
      size: 16,
      dramaLevel: 'realistic',
    });
    const entityNames = result.proposals
      .filter((p) => p.proposalKind === 'create_entity')
      .map((p) => p.title.toLowerCase());
    expect(entityNames.length).toBeGreaterThanOrEqual(10);
    expect(new Set(entityNames).size).toBe(entityNames.length);
  });

  it('F-38: deduplicates summary prefix in buildCardV2FromEntity', () => {
    const body = 'A veteran cartographer who mapped the northern archipelagos in winter.';
    const card = buildCardV2FromEntity({
      name: 'Elena',
      entityType: 'character',
      summary: body.slice(0, 35) + '…',
      body,
      tags: [],
      fields: {},
    });
    expect(card.data.description).toBe(body);
  });

  it('F-39: redacts active secrets & Bearer tokens and sanitizes API keys & empty MIME hints', async () => {
    expect(sanitizeApiKey(' sk-test\u200B123 \n')).toBe('sk-test123');
    const decoded = decodeBase64ImageToBlob('aGVsbG8=', '');
    expect(decoded.mimeType).toBe('image/png');

    const secret = 'sk-super-secret-value-999';
    const ai = new NanoGptClient({
      getApiKey: () => secret,
      getSettings: () => ({
        textProvider: 'nanogpt',
        imageProvider: 'nanogpt',
        customBaseUrl: '',
        billingMode: 'payg',
        useDevProxy: false,
        defaultModel: 'test-model',
        defaultImageModel: '',
        subscriptionOnlyImages: false,
        sampling: { temperature: 0.7, topP: 0.9 },
      }),
      fetchFn: async () =>
        new Response(
          JSON.stringify({
            error: { message: `Invalid token Bearer abcdef123 and key ${secret}` },
          }),
          { status: 401 },
        ),
    });

    let caught: unknown;
    try {
      await ai.listModels();
    } catch (err) {
      caught = err;
    }
    expect(caught).toBeInstanceOf(NanoGptError);
    const msg = (caught as Error).message;
    expect(msg).not.toContain(secret);
    expect(msg).not.toContain('abcdef123');
    expect(msg).toContain('[REDACTED]');
  });
});
