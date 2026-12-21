import { DatabaseSync } from 'node:sqlite';
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import { beforeEach, describe, expect, it } from 'vitest';
import { applyMigrations, SCHEMA_VERSION, type BatchStatement, type SqlRow, type SqlValue } from '../src/core/db';
import { sha256Hex } from '../src/core/media';
import type { SyncDbAdapter } from '../src/core/sync';
import {
  BACKUP_FORMAT,
  BackupError,
  exportBackupArchive,
  formatBackupFilename,
  inspectBackupArchive,
  restoreBackupArchive,
  type BackupMediaAdapter,
} from '../src/core/backup';

function toSqlParams(bind?: SqlValue[]): Array<string | number | Uint8Array | null> {
  return (bind ?? []).map((v) => v ?? null);
}

function createSqliteAdapter(db: DatabaseSync): SyncDbAdapter {
  return {
    query: async <T = SqlRow>(sql: string, bind?: SqlValue[]): Promise<T[]> => {
      const stmt = db.prepare(sql);
      return stmt.all(...toSqlParams(bind)) as T[];
    },
    exec: async (sql: string, bind?: SqlValue[]): Promise<number> => {
      const stmt = db.prepare(sql);
      const res = stmt.run(...toSqlParams(bind));
      return Number(res.changes ?? 0);
    },
    batch: async (statements: BatchStatement[]): Promise<number> => {
      let total = 0;
      db.exec('BEGIN;');
      try {
        for (const st of statements) {
          const res = db.prepare(st.sql).run(...toSqlParams(st.bind));
          total += Number(res.changes ?? 0);
        }
        db.exec('COMMIT;');
      } catch (err) {
        db.exec('ROLLBACK;');
        throw err;
      }
      return total;
    },
  };
}

function createMemoryMediaAdapter(): {
  adapter: BackupMediaAdapter;
  files: Map<string, Uint8Array>;
} {
  const files = new Map<string, Uint8Array>();
  const adapter: BackupMediaAdapter = {
    get: async (opfsPath: string): Promise<Blob | null> => {
      const bytes = files.get(opfsPath);
      if (!bytes) return null;
      const copy = new Uint8Array(bytes.byteLength);
      copy.set(bytes);
      return new Blob([copy]);
    },
    putAtPath: async (opfsPath: string, data: Blob | Uint8Array | ArrayBuffer): Promise<void> => {
      if (data instanceof Blob) {
        files.set(opfsPath, new Uint8Array(await data.arrayBuffer()));
      } else if (data instanceof Uint8Array) {
        const copy = new Uint8Array(data.byteLength);
        copy.set(data);
        files.set(opfsPath, copy);
      } else {
        files.set(opfsPath, new Uint8Array(data.slice(0)));
      }
    },
    list: async (): Promise<string[]> => [...files.keys()].sort(),
  };
  return { adapter, files };
}

function createMigratedDb(): DatabaseSync {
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
  return db;
}

describe('.ww-backup portable archive', () => {
  let sourceDb: DatabaseSync;
  let sourceAdapter: SyncDbAdapter;
  let sourceMedia: ReturnType<typeof createMemoryMediaAdapter>;
  let mapBytes: Uint8Array;
  let thumbBytes: Uint8Array;
  let mapHash: string;
  let thumbHash: string;

  beforeEach(async () => {
    sourceDb = createMigratedDb();
    sourceAdapter = createSqliteAdapter(sourceDb);
    sourceMedia = createMemoryMediaAdapter();

    mapBytes = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10, 1, 2, 3, 4, 5]);
    thumbBytes = new Uint8Array([82, 73, 70, 70, 9, 8, 7, 6]);
    mapHash = await sha256Hex(mapBytes);
    thumbHash = await sha256Hex(thumbBytes);

    const mapPath = `/media/${mapHash}.png`;
    const thumbPath = `/media/${mapHash}_thumb.webp`;
    sourceMedia.files.set(mapPath, mapBytes);
    sourceMedia.files.set(thumbPath, thumbBytes);

    const now = Date.now();
    // Safe app_kv entry + excluded secret/UI entries
    sourceDb
      .prepare('INSERT INTO app_kv (key, value, updated_at) VALUES (?, ?, ?);')
      .run('notebook_draft', 'Remember the sunken bell tower', now);
    sourceDb
      .prepare('INSERT INTO app_kv (key, value, updated_at) VALUES (?, ?, ?);')
      .run('ww_secret_nanogpt_api_key', 'sk-should-never-export', now);
    sourceDb
      .prepare('INSERT INTO app_kv (key, value, updated_at) VALUES (?, ?, ?);')
      .run('ww_secret_sync_token', 'tok-should-never-export', now);
    sourceDb
      .prepare('INSERT INTO app_kv (key, value, updated_at) VALUES (?, ?, ?);')
      .run('ui_scale', '1.15', now);

    // World + Main Canon + forked branch
    sourceDb
      .prepare(
        `INSERT INTO worlds (id, name, tagline, genre_tone, world_spine, art_style_prompt, calendar_json, default_skin, created_at, updated_at)
         VALUES ('w1', 'Aethelgard', 'Shattered spires', 'High fantasy', 'Magic costs memory', 'sepia ink', '{}', 'parchment', ?, ?);`,
      )
      .run(now, now);

    sourceDb
      .prepare(
        `INSERT INTO timeline_branches (id, world_id, name, parent_branch_id, fork_date_order, status, summary, created_at)
         VALUES ('b-canon', 'w1', 'Main Canon', NULL, 0, 'canon', '', ?);`,
      )
      .run(now);
    sourceDb
      .prepare(
        `INSERT INTO timeline_branches (id, world_id, name, parent_branch_id, fork_date_order, status, summary, created_at)
         VALUES ('b-fork', 'w1', 'Ashen Fork', 'b-canon', 100, 'active', 'What if the gate broke?', ?);`,
      )
      .run(now);

    // Media assets (thumb + original)
    sourceDb
      .prepare(
        `INSERT INTO media_assets (id, world_id, kind, mime_type, byte_size, width, height, opfs_path, thumb_media_id, r2_synced, prompt_used, created_at)
         VALUES (?, 'w1', 'thumb', 'image/webp', ?, 320, 200, ?, NULL, 0, '', ?);`,
      )
      .run(thumbHash, thumbBytes.byteLength, thumbPath, now);
    sourceDb
      .prepare(
        `INSERT INTO media_assets (id, world_id, kind, mime_type, byte_size, width, height, opfs_path, thumb_media_id, r2_synced, prompt_used, created_at)
         VALUES (?, 'w1', 'map', 'image/png', ?, 1600, 1000, ?, ?, 0, 'Antique coast', ?);`,
      )
      .run(mapHash, mapBytes.byteLength, mapPath, thumbHash, now);

    // Base entity + branch override + tombstone
    sourceDb
      .prepare(
        `INSERT INTO entities (id, world_id, branch_id, overrides_entity_id, is_deleted, entity_type, name, aliases_json, status, summary, body, fields_json, avatar_media_id, tags_json, is_player_persona, created_at, updated_at)
         VALUES ('e1', 'w1', 'b-canon', NULL, 0, 'location', 'Port Cinder', '[]', 'canon', 'Volcanic harbor city', 'Built on black basalt.', '{}', NULL, '[]', 0, ?, ?);`,
      )
      .run(now, now);
    sourceDb
      .prepare(
        `INSERT INTO entities (id, world_id, branch_id, overrides_entity_id, is_deleted, entity_type, name, aliases_json, status, summary, body, fields_json, avatar_media_id, tags_json, is_player_persona, created_at, updated_at)
         VALUES ('e1-fork', 'w1', 'b-fork', 'e1', 0, 'location', 'Port Cinder (Ruined)', '[]', 'canon', 'Ash-buried harbor', 'Fell in the eruption.', '{}', NULL, '[]', 0, ?, ?);`,
      )
      .run(now, now);
    sourceDb
      .prepare(
        `INSERT INTO entities (id, world_id, branch_id, overrides_entity_id, is_deleted, entity_type, name, aliases_json, status, summary, body, fields_json, avatar_media_id, tags_json, is_player_persona, created_at, updated_at)
         VALUES ('e2-tomb', 'w1', 'b-fork', 'e1', 1, 'location', 'Port Cinder', '[]', 'retired', '', '', '{}', NULL, '[]', 0, ?, ?);`,
      )
      .run(now, now);

    // Map + layer + pin
    sourceDb
      .prepare(
        `INSERT INTO maps (id, world_id, parent_map_id, title, base_media_id, width, height, scale_units, scale_value)
         VALUES ('m1', 'w1', NULL, 'Western Reach', ?, 1600, 1000, 'km', 500);`,
      )
      .run(mapHash);
    sourceDb
      .prepare(
        `INSERT INTO map_layers (id, map_id, name, kind, visible_default, era_filter_id)
         VALUES ('l1', 'm1', 'Pins', 'pins', 1, NULL);`,
      )
      .run();
    sourceDb
      .prepare(
        `INSERT INTO map_pins (id, map_id, layer_id, branch_id, entity_id, linked_child_map_id, x_norm, y_norm, icon, label, valid_from_order, valid_to_order, overrides_pin_id, is_deleted)
         VALUES ('p1', 'm1', 'l1', 'b-canon', 'e1', NULL, 0.4, 0.6, 'anchor', 'Port Cinder', NULL, NULL, NULL, 0);`,
      )
      .run();
  });

  it('round-trips multi-branch ledger, overrides/tombstones, FTS5, and binary media + thumbs while excluding secrets', async () => {
    const exported = await exportBackupArchive({
      db: sourceAdapter,
      media: sourceMedia.adapter,
    });

    expect(exported.filename).toBe(formatBackupFilename(exported.manifest.createdAt));
    expect(exported.filename).toMatch(/^world-weaver-\d{4}-\d{2}-\d{2}\.ww-backup$/);
    expect(exported.missingMedia).toBe(0);
    expect(exported.manifest).toMatchObject({
      format: BACKUP_FORMAT,
      schemaVersion: SCHEMA_VERSION,
      worldCount: 1,
      entityCount: 3,
      mapCount: 1,
      mediaCount: 2,
    });

    // Verify secrets & UI prefs never enter manifest.json or ledger.json
    const rawZip = unzipSync(exported.bytes);
    const manifestText = strFromU8(rawZip['manifest.json']!);
    const ledgerText = strFromU8(rawZip['ledger.json']!);
    expect(manifestText).not.toContain('sk-should-never-export');
    expect(ledgerText).not.toContain('sk-should-never-export');
    expect(ledgerText).not.toContain('tok-should-never-export');
    expect(ledgerText).not.toContain('ww_secret_');
    expect(ledgerText).not.toContain('ui_scale');
    expect(ledgerText).toContain('Remember the sunken bell tower');

    // Inspect preview
    const inspection = inspectBackupArchive(exported.bytes);
    expect(inspection.manifest.worldCount).toBe(1);
    expect(inspection.mediaEntries).toEqual([
      `media/${mapHash}.png`,
      `media/${mapHash}_thumb.webp`,
    ]);

    // Restore into a fresh DB that already has a device-local excluded app_kv key
    const destDb = createMigratedDb();
    destDb
      .prepare('INSERT INTO app_kv (key, value, updated_at) VALUES (?, ?, ?);')
      .run('ww_secret_local_only', 'keep-me', Date.now());
    const destAdapter = createSqliteAdapter(destDb);
    const destMedia = createMemoryMediaAdapter();

    const restored = await restoreBackupArchive(exported.bytes, {
      db: destAdapter,
      media: destMedia.adapter,
    });
    expect(restored.restoredMedia).toBe(2);
    expect(restored.skippedMedia).toBe(0);

    // Check binary media & thumb restored verbatim
    expect(destMedia.files.get(`/media/${mapHash}.png`)).toEqual(mapBytes);
    expect(destMedia.files.get(`/media/${mapHash}_thumb.webp`)).toEqual(thumbBytes);

    // Check branches, override & tombstone
    const branches = destDb.prepare('SELECT id FROM timeline_branches ORDER BY id;').all() as Array<{ id: string }>;
    expect(branches.map((b) => b.id)).toEqual(['b-canon', 'b-fork']);
    const tomb = destDb.prepare("SELECT is_deleted, overrides_entity_id FROM entities WHERE id = 'e2-tomb';").get() as {
      is_deleted: number;
      overrides_entity_id: string;
    };
    expect(tomb).toEqual({ is_deleted: 1, overrides_entity_id: 'e1' });

    // Check FTS5 rebuilt cleanly
    const ftsHits = destDb
      .prepare("SELECT name FROM entities_fts WHERE entities_fts MATCH 'Ruined*';")
      .all() as Array<{ name: string }>;
    expect(ftsHits.length).toBeGreaterThanOrEqual(1);

    // Check local excluded kv preserved & notebook_draft restored
    const localKv = destDb.prepare("SELECT value FROM app_kv WHERE key = 'ww_secret_local_only';").get() as {
      value: string;
    };
    expect(localKv.value).toBe('keep-me');
    const draft = destDb.prepare("SELECT value FROM app_kv WHERE key = 'notebook_draft';").get() as {
      value: string;
    };
    expect(draft.value).toBe('Remember the sunken bell tower');
  });

  it('rejects malformed ZIPs, missing manifest/ledger, unsupported formats, and path traversal entries', () => {
    expect(() => inspectBackupArchive(new Uint8Array())).toThrow(BackupError);
    expect(() => inspectBackupArchive(new Uint8Array([1, 2, 3, 4]))).toThrow(/corrupted|ZIP/i);

    const noManifest = zipSync({ 'ledger.json': strToU8('{}') });
    expect(() => inspectBackupArchive(noManifest)).toThrow(/manifest\.json/i);

    const noLedger = zipSync({
      'manifest.json': strToU8(
        JSON.stringify({
          format: BACKUP_FORMAT,
          createdAt: Date.now(),
          appVersion: '0.7.3',
          schemaVersion: SCHEMA_VERSION,
          worldCount: 0,
          entityCount: 0,
          mapCount: 0,
          mediaCount: 0,
        }),
      ),
    });
    expect(() => inspectBackupArchive(noLedger)).toThrow(/ledger\.json/i);

    const badFormat = zipSync({
      'manifest.json': strToU8(JSON.stringify({ format: 'wrong_format', schemaVersion: 1 })),
      'ledger.json': strToU8('{}'),
    });
    expect(() => inspectBackupArchive(badFormat)).toThrow(/Unsupported backup format/i);

    const traversal = zipSync({
      '../evil.txt': strToU8('pwned'),
      'manifest.json': strToU8(
        JSON.stringify({
          format: BACKUP_FORMAT,
          createdAt: Date.now(),
          appVersion: '0.7.3',
          schemaVersion: SCHEMA_VERSION,
          worldCount: 0,
          entityCount: 0,
          mapCount: 0,
          mediaCount: 0,
        }),
      ),
      'ledger.json': strToU8('{}'),
    });
    expect(() => inspectBackupArchive(traversal)).toThrow(/unsafe file path/i);
  });

  it('detects SHA-256 mismatches on tampered media without mutating destination DB or OPFS', async () => {
    const exported = await exportBackupArchive({
      db: sourceAdapter,
      media: sourceMedia.adapter,
    });
    const unzipped = unzipSync(exported.bytes);
    const mapEntry = `media/${mapHash}.png`;
    // Flip a single byte in the archived PNG
    const tamperedBytes = new Uint8Array(unzipped[mapEntry]!);
    const lastIndex = tamperedBytes.length - 1;
    tamperedBytes[lastIndex] = (tamperedBytes[lastIndex] ?? 0) ^ 0xff;
    unzipped[mapEntry] = tamperedBytes;
    const tamperedZip = zipSync(unzipped);

    const destDb = createMigratedDb();
    const destAdapter = createSqliteAdapter(destDb);
    const destMedia = createMemoryMediaAdapter();

    await expect(
      restoreBackupArchive(tamperedZip, { db: destAdapter, media: destMedia.adapter }),
    ).rejects.toThrow(/Integrity check failed/i);

    // Nothing should have been written to destination OPFS or SQLite
    expect(destMedia.files.size).toBe(0);
    const worldCount = destDb.prepare('SELECT COUNT(*) AS c FROM worlds;').get() as { c: number };
    expect(worldCount.c).toBe(0);
  });
});
