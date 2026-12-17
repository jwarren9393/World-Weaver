import { DatabaseSync } from 'node:sqlite';
import { describe, expect, it } from 'vitest';
import { applyMigrations, SCHEMA_VERSION } from '../src/core/db';

function openMemoryDb() {
  const db = new DatabaseSync(':memory:');
  db.exec('PRAGMA foreign_keys = ON;');
  return db;
}

function runSchemaMigrations(db: DatabaseSync): number {
  return applyMigrations({
    exec: (sql: string) => {
      db.exec(sql);
    },
    queryCurrentVersion: () => {
      const row = db
        .prepare('SELECT COALESCE(MAX(version), 0) AS v FROM schema_migrations;')
        .get() as { v: number } | undefined;
      return Number(row?.v ?? 0);
    },
    recordVersion: (version: number, name: string, appliedAt: number) => {
      db.prepare(
        'INSERT INTO schema_migrations (version, name, applied_at) VALUES (?, ?, ?);',
      ).run(version, name, appliedAt);
    },
  });
}

describe('v1 SQLite schema & migrations', () => {
  it('creates all 19 tables and applies migrations idempotently', () => {
    const db = openMemoryDb();
    const version1 = runSchemaMigrations(db);
    expect(version1).toBe(SCHEMA_VERSION);

    // Re-running should be a clean no-op
    const version2 = runSchemaMigrations(db);
    expect(version2).toBe(SCHEMA_VERSION);

    const tables = db
      .prepare(
        `SELECT name FROM sqlite_master WHERE type IN ('table') AND name NOT LIKE 'sqlite_%' ORDER BY name;`,
      )
      .all() as Array<{ name: string }>;
    const tableNames = tables.map((t) => t.name);

    const expectedTables = [
      'app_kv',
      'canon_proposals',
      'entities',
      'entities_fts',
      'entity_perspectives',
      'eras',
      'events',
      'living_memory_states',
      'map_layers',
      'map_pins',
      'map_strokes',
      'maps',
      'media_assets',
      'play_messages',
      'play_sessions',
      'relationships',
      'schema_migrations',
      'timeline_branches',
      'worlds',
    ];

    for (const expected of expectedTables) {
      expect(tableNames).toContain(expected);
    }
    db.close();
  });

  it('enforces foreign keys and CHECK constraints', () => {
    const db = openMemoryDb();
    runSchemaMigrations(db);

    const now = Date.now();
    db.prepare('INSERT INTO worlds (id, name, created_at, updated_at) VALUES (?, ?, ?, ?);').run(
      'w1',
      'Aethelgard',
      now,
      now,
    );
    db.prepare(
      'INSERT INTO timeline_branches (id, world_id, name, status, created_at) VALUES (?, ?, ?, ?, ?);',
    ).run('b1', 'w1', 'Main Canon', 'canon', now);

    // Foreign key violation (missing world)
    expect(() =>
      db
        .prepare(
          'INSERT INTO timeline_branches (id, world_id, name, status, created_at) VALUES (?, ?, ?, ?, ?);',
        )
        .run('b_bad', 'missing_world', 'Orphan', 'active', now),
    ).toThrow();

    // Invalid entity_type CHECK
    expect(() =>
      db
        .prepare(
          `INSERT INTO entities (id, world_id, branch_id, entity_type, name, status, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?);`,
        )
        .run('e_bad', 'w1', 'b1', 'spaceship', 'Bad', 'draft', now, now),
    ).toThrow();

    // Invalid relationship score CHECK (> 100)
    db.prepare(
      `INSERT INTO entities (id, world_id, branch_id, entity_type, name, status, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?);`,
    ).run('e1', 'w1', 'b1', 'faction', 'Iron Guild', 'canon', now, now);
    db.prepare(
      `INSERT INTO entities (id, world_id, branch_id, entity_type, name, status, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?);`,
    ).run('e2', 'w1', 'b1', 'faction', 'Sun Crown', 'canon', now, now);

    expect(() =>
      db
        .prepare(
          `INSERT INTO relationships (id, world_id, branch_id, source_entity_id, target_entity_id, category, source_to_target_score, target_to_source_score)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?);`,
        )
        .run('r_bad', 'w1', 'b1', 'e1', 'e2', 'diplomacy', 150, 0),
    ).toThrow();

    db.close();
  });

  it('keeps entities_fts synchronized across insert, update, and delete', () => {
    const db = openMemoryDb();
    runSchemaMigrations(db);

    const now = Date.now();
    db.prepare('INSERT INTO worlds (id, name, created_at, updated_at) VALUES (?, ?, ?, ?);').run(
      'w1',
      'Aethelgard',
      now,
      now,
    );
    db.prepare(
      'INSERT INTO timeline_branches (id, world_id, name, status, created_at) VALUES (?, ?, ?, ?, ?);',
    ).run('b1', 'w1', 'Main Canon', 'canon', now);

    db.prepare(
      `INSERT INTO entities (id, world_id, branch_id, entity_type, name, summary, body, status, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?);`,
    ).run(
      'e1',
      'w1',
      'b1',
      'character',
      'Lyra Vance',
      'Cartographer of the Highbridge',
      'She mapped the obsidian coast.',
      'canon',
      now,
      now,
    );

    const hit1 = db
      .prepare("SELECT name FROM entities_fts WHERE entities_fts MATCH 'obsidian';")
      .all() as Array<{ name: string }>;
    expect(hit1.map((r) => r.name)).toEqual(['Lyra Vance']);

    db.prepare('UPDATE entities SET body = ? WHERE id = ?;').run(
      'She mapped the silver archipelago.',
      'e1',
    );

    const hitOld = db
      .prepare("SELECT name FROM entities_fts WHERE entities_fts MATCH 'obsidian';")
      .all();
    expect(hitOld).toHaveLength(0);

    const hitNew = db
      .prepare("SELECT name FROM entities_fts WHERE entities_fts MATCH 'archipelago';")
      .all() as Array<{ name: string }>;
    expect(hitNew.map((r) => r.name)).toEqual(['Lyra Vance']);

    db.prepare('DELETE FROM entities WHERE id = ?;').run('e1');
    const hitAfterDelete = db
      .prepare("SELECT name FROM entities_fts WHERE entities_fts MATCH 'archipelago';")
      .all();
    expect(hitAfterDelete).toHaveLength(0);

    db.close();
  });

  it('adds branch override and soft-delete columns in v2 migration', () => {
    const db = openMemoryDb();
    runSchemaMigrations(db);

    const tablesToCheck = [
      { table: 'map_pins', col: 'overrides_pin_id' },
      { table: 'map_strokes', col: 'overrides_stroke_id' },
      { table: 'eras', col: 'overrides_era_id' },
      { table: 'events', col: 'overrides_event_id' },
      { table: 'relationships', col: 'overrides_relationship_id' },
      { table: 'entity_perspectives', col: 'overrides_perspective_id' },
    ];

    for (const { table, col } of tablesToCheck) {
      const cols = db.prepare(`PRAGMA table_info(${table});`).all() as Array<{ name: string }>;
      const names = cols.map((c) => c.name);
      expect(names).toContain(col);
      expect(names).toContain('is_deleted');
    }

    const now = Date.now();
    db.prepare('INSERT INTO worlds (id, name, created_at, updated_at) VALUES (?, ?, ?, ?);').run(
      'w1',
      'Aethelgard',
      now,
      now,
    );
    db.prepare(
      'INSERT INTO timeline_branches (id, world_id, name, status, created_at) VALUES (?, ?, ?, ?, ?);',
    ).run('b1', 'w1', 'Main Canon', 'canon', now);

    // CHECK (is_deleted IN (0, 1))
    expect(() =>
      db
        .prepare(
          'INSERT INTO eras (id, world_id, branch_id, name, start_order, is_deleted) VALUES (?, ?, ?, ?, ?, ?);',
        )
        .run('era_bad', 'w1', 'b1', 'Bad Era', 0, 2),
    ).toThrow();

    db.close();
  });
});
