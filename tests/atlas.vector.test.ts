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

import {
  createDefaultTerrainRecipe,
  generateTerrainField,
} from '../src/modules/atlas/proceduralTerrain';
import { createMap, deleteMap } from '../src/modules/atlas/repository';
import { generateTerrainVectorData } from '../src/modules/atlas/terrainVectorGen';
import {
  deleteMapVectorData,
  getMaxVisibleVectorTier,
  isVectorTierVisible,
  loadMapVectorData,
  MAP_VECTOR_DATA_KV_PREFIX,
  parseMapVectorData,
  removeVectorNode,
  saveMapVectorData,
  updateVectorNode,
  vectorDataKvKey,
} from '../src/modules/atlas/vectorData';

const WORLD_ID = 'world-vec-1';

function seedDb(): void {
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

  const now = Date.now();
  memDb
    .prepare('INSERT INTO worlds (id, name, created_at, updated_at) VALUES (?, ?, ?, ?);')
    .run(WORLD_ID, 'Vectoria', now, now);
}

describe('atlas interactive vector overlay (Slice 1)', () => {
  beforeEach(() => {
    seedDb();
  });

  it('generates deterministic MapVectorData from the same seed and recipe', () => {
    const recipe = createDefaultTerrainRecipe({
      seed: 'vec-seed-101',
      template: 'continents',
      orientation: 'landscape',
    });
    const fieldA = generateTerrainField(recipe);
    const fieldB = generateTerrainField(recipe);

    const vecA = generateTerrainVectorData(fieldA, recipe);
    const vecB = generateTerrainVectorData(fieldB, recipe);

    expect(vecA).toEqual(vecB);
    expect(vecA.version).toBe(1);
    expect(vecA.generatorKind).toBe('terrain');
    expect(vecA.nodes.filter((n) => n.kind === 'capital').length).toBeGreaterThanOrEqual(1);
    expect(vecA.nodes.filter((n) => n.kind === 'capital').length).toBeLessThanOrEqual(3);
    expect(vecA.regions.filter((r) => r.kind === 'realm').length).toBeGreaterThanOrEqual(1);
  });

  it('places all settlements strictly on confirmed land with finite normalized 0..1 coordinates', () => {
    const templates = ['island', 'continents', 'archipelago', 'inland-sea'] as const;
    for (const template of templates) {
      const recipe = createDefaultTerrainRecipe({
        seed: `land-check-${template}`,
        template,
        orientation: 'landscape',
      });
      const field = generateTerrainField(recipe);
      const data = generateTerrainVectorData(field, recipe);

      expect(data.nodes.length).toBeGreaterThan(0);

      for (const node of data.nodes) {
        expect(Number.isFinite(node.x)).toBe(true);
        expect(Number.isFinite(node.y)).toBe(true);
        expect(node.x).toBeGreaterThanOrEqual(0);
        expect(node.x).toBeLessThanOrEqual(1);
        expect(node.y).toBeGreaterThanOrEqual(0);
        expect(node.y).toBeLessThanOrEqual(1);

        const gx = Math.max(0, Math.min(field.width - 1, Math.round(node.x * (field.width - 1))));
        const gy = Math.max(0, Math.min(field.height - 1, Math.round(node.y * (field.height - 1))));
        const isWater = field.waterMask[gy * field.width + gx] === 1;
        expect(isWater, `${template}:${node.kind}:${node.name} placed on water`).toBe(false);
      }

      for (const feat of data.features) {
        expect(feat.points.length).toBeGreaterThanOrEqual(2);
        for (const [px, py] of feat.points) {
          expect(Number.isFinite(px) && Number.isFinite(py)).toBe(true);
          expect(px).toBeGreaterThanOrEqual(0);
          expect(px).toBeLessThanOrEqual(1);
          expect(py).toBeGreaterThanOrEqual(0);
          expect(py).toBeLessThanOrEqual(1);
        }
      }
    }
  });

  it('produces zero empty and zero duplicate settlement names', () => {
    const recipe = createDefaultTerrainRecipe({
      seed: 'unique-names-777',
      template: 'twin-continents',
      orientation: 'landscape',
    });
    const field = generateTerrainField(recipe);
    const data = generateTerrainVectorData(field, recipe);

    const seen = new Set<string>();
    for (const node of data.nodes) {
      const trimmed = node.name.trim();
      expect(trimmed.length).toBeGreaterThan(0);
      const key = trimmed.toLowerCase();
      expect(seen.has(key), `Duplicate settlement name: ${trimmed}`).toBe(false);
      seen.add(key);
    }
  });

  it('enforces Azgaar-style LOD visibility thresholds (< 0.9, 0.9..1.6, >= 1.6)', () => {
    expect(getMaxVisibleVectorTier(0.6)).toBe(1);
    expect(getMaxVisibleVectorTier(0.89)).toBe(1);
    expect(isVectorTierVisible(1, 0.7)).toBe(true);
    expect(isVectorTierVisible(2, 0.7)).toBe(false);
    expect(isVectorTierVisible(3, 0.7)).toBe(false);

    expect(getMaxVisibleVectorTier(0.9)).toBe(2);
    expect(getMaxVisibleVectorTier(1.25)).toBe(2);
    expect(getMaxVisibleVectorTier(1.59)).toBe(2);
    expect(isVectorTierVisible(1, 1.2)).toBe(true);
    expect(isVectorTierVisible(2, 1.2)).toBe(true);
    expect(isVectorTierVisible(3, 1.2)).toBe(false);

    expect(getMaxVisibleVectorTier(1.6)).toBe(3);
    expect(getMaxVisibleVectorTier(3.0)).toBe(3);
    expect(isVectorTierVisible(3, 1.6)).toBe(true);

    // Override toggle reveals all tiers regardless of zoom
    expect(isVectorTierVisible(3, 0.4, true)).toBe(true);
  });

  it('round-trips through app_kv without ww_secret_ prefix and cleans up on deleteMap()', async () => {
    const map = await createMap({
      worldId: WORLD_ID,
      title: 'Test Realm',
      width: 2048,
      height: 1280,
    });

    const kvKey = vectorDataKvKey(map.id);
    expect(kvKey.startsWith(MAP_VECTOR_DATA_KV_PREFIX)).toBe(true);
    expect(kvKey.startsWith('ww_secret_')).toBe(false);

    const recipe = createDefaultTerrainRecipe({ seed: 'kv-roundtrip-99' });
    const field = generateTerrainField(recipe);
    const data = generateTerrainVectorData(field, recipe);

    await saveMapVectorData(map.id, data);
    const loaded = await loadMapVectorData(map.id);
    expect(loaded).toEqual(data);

    // Verify immutable node rename + delete helpers
    const firstNode = loaded!.nodes[0]!;
    const renamed = updateVectorNode(loaded!, firstNode.id, { name: 'Renamed Hold', entityId: 'ent-1' });
    expect(renamed.nodes[0]?.name).toBe('Renamed Hold');
    expect(renamed.nodes[0]?.entityId).toBe('ent-1');
    const removed = removeVectorNode(renamed, firstNode.id);
    expect(removed.nodes.some((n) => n.id === firstNode.id)).toBe(false);

    // Verify explicit delete
    await deleteMapVectorData(map.id);
    expect(await loadMapVectorData(map.id)).toBeNull();

    // Verify deleteMap() cleans up map_vector_data:<mapId>
    await saveMapVectorData(map.id, data);
    expect(await loadMapVectorData(map.id)).not.toBeNull();
    await deleteMap(map.id);
    expect(await loadMapVectorData(map.id)).toBeNull();

    // Malformed payloads return null cleanly
    expect(parseMapVectorData('not-json')).toBeNull();
    expect(parseMapVectorData({ version: 99 })).toBeNull();
  });
});
