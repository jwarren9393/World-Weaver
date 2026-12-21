import { DatabaseSync } from 'node:sqlite';
import { describe, expect, it } from 'vitest';
import { applyMigrations, type BatchStatement, type SqlRow, type SqlValue } from '../src/core/db';
import {
  exportWorldLedger,
  isExcludedKvKey,
  restoreWorldLedger,
  SyncError,
  type SyncDbAdapter,
} from '../src/core/sync';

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
      const rows = bind && bind.length > 0 ? stmt.all(...bind) : stmt.all();
      return rows as T[];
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
          // ignore rollback error
        }
        throw err;
      }
    },
  };

  return { db, adapter };
}

describe('sync world ledger snapshot export & restore', () => {
  it('excludes secrets and UI scale keys from app_kv', () => {
    expect(isExcludedKvKey('ww_secret_nanogpt_api_key')).toBe(true);
    expect(isExcludedKvKey('ww_secret_openrouter_api_key')).toBe(true);
    expect(isExcludedKvKey('ww_secret_openai_api_key')).toBe(true);
    expect(isExcludedKvKey('ww_secret_gemini_api_key')).toBe(true);
    expect(isExcludedKvKey('ww_secret_custom_api_key')).toBe(true);
    expect(isExcludedKvKey('ww_secret_sync_token')).toBe(true);
    expect(isExcludedKvKey('my_api_key')).toBe(true);
    expect(isExcludedKvKey('ui_scale')).toBe(true);
    expect(isExcludedKvKey('reading_font_size')).toBe(true);
    expect(isExcludedKvKey('active_world_id')).toBe(false);
    expect(isExcludedKvKey('notebook_draft')).toBe(false);
  });

  it('round-trips branches, v2 CoW overrides/tombstones, media_assets, and rebuilds FTS5 search', async () => {
    const source = createNodeDbAdapter();
    const target = createNodeDbAdapter();

    // Pre-populate target with an old entity that should vanish from FTS5 after restore
    await target.adapter.batch([
      {
        sql: `INSERT INTO worlds (id, name, created_at, updated_at) VALUES ('old-w', 'Old World', 1, 1);`,
      },
      {
        sql: `INSERT INTO timeline_branches (id, world_id, name, status, created_at) VALUES ('old-b', 'old-w', 'Main Canon', 'canon', 1);`,
      },
      {
        sql: `INSERT INTO entities (id, world_id, branch_id, entity_type, name, summary, body, created_at, updated_at)
              VALUES ('old-e', 'old-w', 'old-b', 'character', 'ObsoleteGhost', 'Should disappear', 'ObsoleteGhost', 1, 1);`,
      },
    ]);

    // Populate source with multi-branch, v2 overrides, tombstones, media thumb, and app_kv
    const thumbId = 'b'.repeat(64);
    const origId = 'a'.repeat(64);
    await source.adapter.batch([
      {
        sql: `INSERT INTO app_kv (key, value, updated_at) VALUES ('active_world_id', 'w1', 10);`,
      },
      {
        sql: `INSERT INTO app_kv (key, value, updated_at) VALUES ('ww_secret_leak', 'nope', 10);`,
      },
      {
        sql: `INSERT INTO app_kv (key, value, updated_at) VALUES ('ww_secret_openrouter_api_key', 'nope', 10);`,
      },
      {
        sql: `INSERT INTO app_kv (key, value, updated_at) VALUES ('ww_secret_openai_api_key', 'nope', 10);`,
      },
      {
        sql: `INSERT INTO app_kv (key, value, updated_at) VALUES ('ww_secret_gemini_api_key', 'nope', 10);`,
      },
      {
        sql: `INSERT INTO app_kv (key, value, updated_at) VALUES ('ww_secret_custom_api_key', 'nope', 10);`,
      },
      {
        sql: `INSERT INTO app_kv (key, value, updated_at) VALUES ('ui_scale', '1.1', 10);`,
      },
      {
        sql: `INSERT INTO worlds (id, name, tagline, created_at, updated_at) VALUES ('w1', 'Highbridge', 'Coastal', 10, 10);`,
      },
      {
        sql: `INSERT INTO timeline_branches (id, world_id, name, parent_branch_id, fork_date_order, status, created_at)
              VALUES ('b-canon', 'w1', 'Main Canon', NULL, 0, 'canon', 10);`,
      },
      {
        sql: `INSERT INTO timeline_branches (id, world_id, name, parent_branch_id, fork_date_order, status, created_at)
              VALUES ('b-alt', 'w1', 'Shattered Coast', 'b-canon', 50, 'active', 20);`,
      },
      {
        sql: `INSERT INTO media_assets (id, world_id, kind, mime_type, byte_size, opfs_path, thumb_media_id, r2_synced, created_at)
              VALUES (?, 'w1', 'thumb', 'image/webp', 120, ?, NULL, 0, 10);`,
        bind: [thumbId, `/media/${origId}_thumb.webp`],
      },
      {
        sql: `INSERT INTO media_assets (id, world_id, kind, mime_type, byte_size, opfs_path, thumb_media_id, r2_synced, created_at)
              VALUES (?, 'w1', 'map', 'image/png', 400, ?, ?, 0, 10);`,
        bind: [origId, `/media/${origId}.png`, thumbId],
      },
      {
        sql: `INSERT INTO entities (id, world_id, branch_id, entity_type, name, summary, body, avatar_media_id, created_at, updated_at)
              VALUES ('e-canon', 'w1', 'b-canon', 'character', 'Captain Rowan', 'Harbormaster', 'Guards the Ash Lantern.', ?, 10, 10);`,
        bind: [origId],
      },
      {
        sql: `INSERT INTO entities (id, world_id, branch_id, overrides_entity_id, is_deleted, entity_type, name, summary, body, created_at, updated_at)
              VALUES ('e-alt', 'w1', 'b-alt', 'e-canon', 0, 'character', 'Admiral Rowan', 'Exiled', 'Joined the reef pirates.', 20, 20);`,
      },
      {
        sql: `INSERT INTO eras (id, world_id, branch_id, name, start_order, end_order)
              VALUES ('era-1', 'w1', 'b-canon', 'Age of Lanterns', 0, 100);`,
      },
      {
        sql: `INSERT INTO eras (id, world_id, branch_id, name, start_order, end_order, overrides_era_id, is_deleted)
              VALUES ('era-1-alt', 'w1', 'b-alt', 'Age of Lanterns', 0, 60, 'era-1', 1);`,
      },
      {
        sql: `INSERT INTO maps (id, world_id, title, base_media_id, width, height)
              VALUES ('m1', 'w1', 'Coastline', ?, 1024, 768);`,
        bind: [origId],
      },
      {
        sql: `INSERT INTO map_layers (id, map_id, name, kind) VALUES ('l1', 'm1', 'Pins', 'pins');`,
      },
      {
        sql: `INSERT INTO map_pins (id, map_id, layer_id, branch_id, entity_id, x_norm, y_norm, label)
              VALUES ('p1', 'm1', 'l1', 'b-canon', 'e-canon', 0.4, 0.6, 'Harbor');`,
      },
      {
        sql: `INSERT INTO map_pins (id, map_id, layer_id, branch_id, entity_id, x_norm, y_norm, label, overrides_pin_id, is_deleted)
              VALUES ('p1-alt', 'm1', 'l1', 'b-alt', 'e-canon', 0.5, 0.7, 'Ruined Harbor', 'p1', 0);`,
      },
      {
        sql: `INSERT INTO events (id, world_id, branch_id, era_id, title, sort_order)
              VALUES ('ev1', 'w1', 'b-canon', 'era-1', 'Treaty Signed', 40);`,
      },
      {
        sql: `INSERT INTO events (id, world_id, branch_id, era_id, title, sort_order, overrides_event_id, is_deleted)
              VALUES ('ev1-alt', 'w1', 'b-alt', 'era-1', 'Treaty Burned', 55, 'ev1', 0);`,
      },
      {
        sql: `INSERT INTO relationships (id, world_id, branch_id, source_entity_id, target_entity_id, category, label, source_to_target_score, target_to_source_score)
              VALUES ('rel1', 'w1', 'b-canon', 'e-canon', 'e-canon', 'personal', 'Self-doubt', -10, -10);`,
      },
      {
        sql: `INSERT INTO entity_perspectives (id, world_id, branch_id, subject_entity_id, perspective_kind, claim_summary, confidence)
              VALUES ('per1', 'w1', 'b-canon', 'e-canon', 'objective', 'Keeper of the light', 'fact');`,
      },
    ]);

    const ledger = await exportWorldLedger(source.adapter);
    expect(ledger.tables.app_kv.map((r) => r['key'])).toEqual(['active_world_id']);

    await restoreWorldLedger(ledger, target.adapter);

    const worlds = await target.adapter.query('SELECT id, name FROM worlds;');
    expect(worlds).toEqual([{ id: 'w1', name: 'Highbridge' }]);

    const branches = await target.adapter.query(
      'SELECT id, parent_branch_id FROM timeline_branches ORDER BY created_at ASC;',
    );
    expect(branches).toEqual([
      { id: 'b-canon', parent_branch_id: null },
      { id: 'b-alt', parent_branch_id: 'b-canon' },
    ]);

    const eras = await target.adapter.query(
      'SELECT id, overrides_era_id, is_deleted FROM eras ORDER BY id ASC;',
    );
    expect(eras).toEqual([
      { id: 'era-1', overrides_era_id: null, is_deleted: 0 },
      { id: 'era-1-alt', overrides_era_id: 'era-1', is_deleted: 1 },
    ]);

    // FTS5 rebuild check: old entity is gone, restored entities are searchable
    const oldHits = await target.adapter.query(
      "SELECT name FROM entities_fts WHERE entities_fts MATCH 'ObsoleteGhost';",
    );
    expect(oldHits).toHaveLength(0);

    const newHits = await target.adapter.query(
      "SELECT name FROM entities_fts WHERE entities_fts MATCH 'Rowan';",
    );
    expect(newHits).toHaveLength(2);
  });

  it('rejects newer schema versions and rolls back atomically on FK errors', async () => {
    const target = createNodeDbAdapter();
    await target.adapter.exec(
      `INSERT INTO worlds (id, name, created_at, updated_at) VALUES ('keep-w', 'Keep Me', 1, 1);`,
    );

    const validLedger = await exportWorldLedger(target.adapter);
    await expect(
      restoreWorldLedger({ ...validLedger, schemaVersion: 999 }, target.adapter),
    ).rejects.toMatchObject({
      name: 'SyncError',
      code: 'SCHEMA_MISMATCH',
    });

    // Inject broken FK (timeline_branch referencing non-existent world)
    const broken = {
      ...validLedger,
      tables: {
        ...validLedger.tables,
        timeline_branches: [
          {
            id: 'bad-b',
            world_id: 'missing-world',
            name: 'Broken',
            parent_branch_id: null,
            fork_date_order: 0,
            status: 'canon',
            summary: '',
            created_at: 1,
          },
        ],
      },
    };
    await expect(restoreWorldLedger(broken, target.adapter)).rejects.toThrow();

    // Original row must still be intact
    const worlds = await target.adapter.query('SELECT id FROM worlds;');
    expect(worlds).toEqual([{ id: 'keep-w' }]);
  });

  it('throws INVALID_SNAPSHOT on malformed input', async () => {
    const target = createNodeDbAdapter();
    await expect(
      restoreWorldLedger({ format: 'wrong' } as unknown as never, target.adapter),
    ).rejects.toBeInstanceOf(SyncError);
  });
});
