import { DatabaseSync } from 'node:sqlite';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { applyMigrations, type BatchStatement, type SqlRow, type SqlValue } from '../src/core/db';

let memDb: DatabaseSync;

function toSqlParams(bind?: SqlValue[]): Array<string | number | Uint8Array | null> {
  return (bind ?? []).map((v) => v ?? null);
}

vi.mock('../src/core/db', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../src/core/db')>();
  return {
    ...actual,
    dbClient: {
      query: async (sql: string, bind?: SqlValue[]): Promise<SqlRow[]> => {
        const stmt = memDb.prepare(sql);
        return stmt.all(...toSqlParams(bind)) as SqlRow[];
      },
      exec: async (sql: string, bind?: SqlValue[]): Promise<number> => {
        const stmt = memDb.prepare(sql);
        const res = stmt.run(...toSqlParams(bind));
        return Number(res.changes ?? 0);
      },
      batch: async (statements: BatchStatement[]): Promise<number> => {
        let total = 0;
        memDb.exec('BEGIN;');
        try {
          for (const st of statements) {
            const res = memDb.prepare(st.sql).run(...toSqlParams(st.bind));
            total += Number(res.changes ?? 0);
          }
          memDb.exec('COMMIT;');
        } catch (err) {
          memDb.exec('ROLLBACK;');
          throw err;
        }
        return total;
      },
    },
  };
});

import { parseProceduralMapRecipe } from '../src/modules/atlas';
import { deleteBranch } from '../src/modules/timeline';
import { deleteWorld } from '../src/modules/worlds';

describe('Batch 3 regressions (F-12 & F-19)', () => {
  beforeEach(() => {
    memDb = new DatabaseSync(':memory:');
    memDb.exec('PRAGMA foreign_keys = ON;');
    applyMigrations({
      exec: (sql: string) => memDb.exec(sql),
      queryCurrentVersion: () => {
        const row = memDb
          .prepare('SELECT COALESCE(MAX(version), 0) AS v FROM schema_migrations;')
          .get() as { v: number } | undefined;
        return Number(row?.v ?? 0);
      },
      recordVersion: (version: number, name: string, appliedAt: number) => {
        memDb
          .prepare('INSERT INTO schema_migrations (version, name, applied_at) VALUES (?, ?, ?);')
          .run(version, name, appliedAt);
      },
    });
  });

  it('rejects unknown generatorKind and sanitizes invalid enums and NaN sliders (F-12)', () => {
    // Unknown generatorKind returns null
    expect(
      parseProceduralMapRecipe(
        JSON.stringify({
          version: 1,
          generatorKind: 'unknown-gen',
          seed: 'abc',
          template: 'island',
          orientation: 'landscape',
          style: 'parchment-ink',
          sliders: {},
        }),
      ),
    ).toBeNull();

    // Legacy 'sector' returns null
    expect(
      parseProceduralMapRecipe(
        JSON.stringify({
          version: 1,
          generatorKind: 'sector',
          seed: 'abc',
          template: 'spiral',
          orientation: 'landscape',
          style: 'star-chart',
          sliders: {},
        }),
      ),
    ).toBeNull();

    // Terrain with bad template/style/orientation and NaN/string sliders falls back cleanly
    const terrain = parseProceduralMapRecipe(
      JSON.stringify({
        version: 1,
        generatorKind: 'terrain',
        seed: 's1',
        template: 'nonexistent-template',
        orientation: 'diagonal',
        style: 'neon-vaporwave',
        sliders: {
          seaLevel: 'not-a-number',
          roughness: 999,
          mountains: -50,
          moisture: null,
          rivers: 'bad',
        },
      }),
    );
    expect(terrain).not.toBeNull();
    expect(terrain?.generatorKind).toBe('terrain');
    expect(terrain?.orientation).toBe('landscape');
    if (terrain && terrain.generatorKind === 'terrain') {
      expect(Number.isFinite(terrain.sliders.seaLevel)).toBe(true);
      expect(terrain.sliders.seaLevel).toBe(48);
      expect(terrain.sliders.roughness).toBe(100);
      expect(terrain.sliders.mountains).toBe(0);
      expect(terrain.sliders.moisture).toBe(55);
      expect(terrain.sliders.rivers).toBe(50);
    }

    // City with bad template/style/orientation and NaN sliders falls back cleanly
    const city = parseProceduralMapRecipe(
      JSON.stringify({
        version: 1,
        generatorKind: 'city',
        seed: 'c1',
        template: 'space-station',
        orientation: 'panoramic',
        style: 'invalid-style',
        sliders: {
          density: 'oops',
          gridRegularity: 150,
          waterfront: -10,
          greenSpace: Number.NaN,
        },
      }),
    );
    expect(city).not.toBeNull();
    expect(city?.generatorKind).toBe('city');
    expect(city?.orientation).toBe('landscape');
    if (city && city.generatorKind === 'city') {
      expect(city.sliders.density).toBe(58);
      expect(city.sliders.gridRegularity).toBe(100);
      expect(city.sliders.waterfront).toBe(0);
      expect(city.sliders.greenSpace).toBe(38);
    }
  });

  it('cleans up all dependent app_kv keys in deleteWorld and deleteBranch (F-19)', async () => {
    const now = Date.now();
    memDb
      .prepare('INSERT INTO worlds (id, name, created_at, updated_at) VALUES (?, ?, ?, ?)')
      .run('w-1', 'Alpha', now, now);
    memDb
      .prepare(
        "INSERT INTO timeline_branches (id, world_id, name, status, fork_date_order, created_at) VALUES (?, ?, 'Main Canon', 'canon', 0, ?)",
      )
      .run('b-canon', 'w-1', now);
    memDb
      .prepare(
        "INSERT INTO timeline_branches (id, world_id, name, parent_branch_id, status, fork_date_order, created_at) VALUES (?, ?, 'Alt', 'b-canon', 'active', 10, ?)",
      )
      .run('b-alt', 'w-1', now);
    memDb
      .prepare(
        'INSERT INTO maps (id, world_id, title, width, height, scale_value, scale_units) VALUES (?, ?, ?, 1000, 1000, 100, ?)',
      )
      .run('m-1', 'w-1', 'Main Map', 'mi');
    memDb
      .prepare(
        'INSERT INTO entities (id, world_id, branch_id, entity_type, name, summary, body, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
      )
      .run('e-canon', 'w-1', 'b-canon', 'character', 'Canon Hero', '', '', now, now);
    memDb
      .prepare(
        'INSERT INTO entities (id, world_id, branch_id, entity_type, name, summary, body, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
      )
      .run('e-alt', 'w-1', 'b-alt', 'character', 'Alt Hero', '', '', now, now);
    memDb
      .prepare(
        'INSERT INTO play_sessions (id, world_id, branch_id, title, cast_entity_ids_json, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
      )
      .run('s-canon', 'w-1', 'b-canon', 'Canon Play', '[]', now, now);
    memDb
      .prepare(
        'INSERT INTO play_sessions (id, world_id, branch_id, title, cast_entity_ids_json, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
      )
      .run('s-alt', 'w-1', 'b-alt', 'Alt Play', '[]', now, now);

    const insertKv = memDb.prepare(
      'INSERT INTO app_kv (key, value, updated_at) VALUES (?, ?, ?)',
    );
    for (const key of [
      'world_setting_pack:w-1',
      'active_branch_id:w-1',
      'oracle_bag_state:w-1',
      'sim_state:w-1:b-canon',
      'map_terrain_recipe:m-1',
      'map_overlay_meta:m-1',
      'map_vector_data:m-1',
      'custom_name_profile:e-canon',
      'custom_name_profile:e-alt',
      'play_session_meta:s-canon',
      'play_session_meta:s-alt',
      'unrelated_key',
    ]) {
      insertKv.run(key, '{}', now);
    }

    // 1. Deleting branch removes only branch-scoped session/entity keys
    await deleteBranch('b-alt');
    const afterBranch = (
      memDb.prepare('SELECT key FROM app_kv ORDER BY key ASC').all() as Array<{ key: string }>
    ).map((r) => r.key);
    expect(afterBranch).not.toContain('play_session_meta:s-alt');
    expect(afterBranch).not.toContain('custom_name_profile:e-alt');
    expect(afterBranch).toContain('play_session_meta:s-canon');
    expect(afterBranch).toContain('custom_name_profile:e-canon');

    // 2. Deleting world removes all remaining world/map/entity/session/sim_state keys
    await deleteWorld('w-1');
    const afterWorld = (
      memDb.prepare('SELECT key FROM app_kv ORDER BY key ASC').all() as Array<{ key: string }>
    ).map((r) => r.key);
    expect(afterWorld).toEqual(['unrelated_key']);
  });
});
