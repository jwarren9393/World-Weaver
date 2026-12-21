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
import { generateCityVectorData } from '../src/modules/atlas/cityVectorGen';
import {
  createDefaultCityRecipe,
  generateCityLayout,
} from '../src/modules/atlas/proceduralCity';
import {
  addVectorNode,
  connectVectorNodesWithRoad,
  deleteMapVectorData,
  getMaxVisibleVectorTier,
  isVectorTierVisible,
  listRoadsForNode,
  loadMapVectorData,
  MAP_VECTOR_DATA_KV_PREFIX,
  parseMapVectorData,
  removeVectorFeature,
  removeVectorNode,
  saveMapVectorData,
  updateVectorNode,
  updateVectorRegion,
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

  it('removes roads anchored by ID or legacy coordinates and restores both via snapshot undo', async () => {
    const base = {
      version: 1 as const,
      generatorKind: 'terrain' as const,
      seed: 'cleanup-undo-1',
      regions: [
        {
          id: 'reg-1',
          name: 'Highvale',
          kind: 'realm' as const,
          centerX: 0.4,
          centerY: 0.4,
          tier: 1 as const,
        },
      ],
      features: [
        {
          id: 'road-legacy',
          name: 'Old Track',
          kind: 'road' as const,
          points: [
            [0.2, 0.3] as [number, number],
            [0.5, 0.3] as [number, number],
          ],
          width: 1.4,
          tier: 2 as const,
        },
        {
          id: 'road-unrelated',
          name: 'Far Road',
          kind: 'road' as const,
          points: [
            [0.7, 0.7] as [number, number],
            [0.9, 0.8] as [number, number],
          ],
          width: 1.4,
          tier: 2 as const,
        },
        {
          id: 'river-1',
          name: 'Blue River',
          kind: 'river' as const,
          points: [
            [0.2, 0.3] as [number, number],
            [0.25, 0.6] as [number, number],
          ],
          width: 2.0,
          tier: 1 as const,
        },
      ],
      nodes: [
        { id: 'n-a', name: 'Battle', kind: 'town' as const, x: 0.2, y: 0.3, tier: 2 as const },
        { id: 'n-b', name: 'Oakhaven', kind: 'city' as const, x: 0.5, y: 0.3, tier: 1 as const },
        { id: 'n-c', name: 'Farport', kind: 'port' as const, x: 0.7, y: 0.7, tier: 2 as const },
      ],
    };

    // Add a linked road via fromNodeId/toNodeId
    const { data: withLinkedRoad, feature: linkedRoad } = connectVectorNodesWithRoad(base, 'n-a', 'n-c', 'Battle–Farport Road');
    expect(linkedRoad).not.toBeNull();
    expect(linkedRoad?.fromNodeId).toBe('n-a');
    expect(linkedRoad?.toNodeId).toBe('n-c');

    // Snapshot for undo
    const snapshot = withLinkedRoad;

    // Removing Battle removes both road-legacy (coord fallback) AND linkedRoad (node ID),
    // while keeping road-unrelated and river-1 untouched.
    const afterDelete = removeVectorNode(withLinkedRoad, 'n-a');
    expect(afterDelete.nodes.some((n) => n.id === 'n-a')).toBe(false);
    expect(afterDelete.features.some((f) => f.id === 'road-legacy')).toBe(false);
    expect(afterDelete.features.some((f) => f.id === linkedRoad!.id)).toBe(false);
    expect(afterDelete.features.some((f) => f.id === 'road-unrelated')).toBe(true);
    expect(afterDelete.features.some((f) => f.id === 'river-1')).toBe(true);

    // Restoring snapshot restores both node and connected roads
    expect(snapshot.nodes.some((n) => n.id === 'n-a')).toBe(true);
    expect(snapshot.features.some((f) => f.id === 'road-legacy')).toBe(true);
    expect(snapshot.features.some((f) => f.id === linkedRoad!.id)).toBe(true);
  });

  it('round-trips node and region summaries, new places, and connected roads in app_kv', async () => {
    const map = await createMap({
      worldId: WORLD_ID,
      title: 'Summary Test Map',
      width: 2048,
      height: 1280,
    });

    const seed = {
      version: 1 as const,
      generatorKind: 'terrain' as const,
      seed: 'place-summary-42',
      regions: [
        {
          id: 'reg-1',
          name: 'Redmarch',
          kind: 'realm' as const,
          centerX: 0.4,
          centerY: 0.5,
          tier: 1 as const,
        },
      ],
      features: [],
      nodes: [
        { id: 'n-1', name: 'Ironhold', kind: 'capital' as const, x: 0.3, y: 0.4, tier: 1 as const, regionId: 'reg-1' },
      ],
    };

    const withPlace = addVectorNode(seed, {
      name: 'Saltwick',
      kind: 'port',
      x: 1.2, // should clamp to 1
      y: -0.1, // should clamp to 0
      tier: 2,
      regionId: 'reg-1',
      summary: 'A misty harbor ruled by lantern-keepers.',
    });
    expect(withPlace.node.x).toBe(1);
    expect(withPlace.node.y).toBe(0);

    const withSummaries = updateVectorRegion(
      updateVectorNode(withPlace.data, 'n-1', { summary: 'High seat of the iron wardens.' }),
      'reg-1',
      { summary: 'Wind-scoured borderland kingdom.' },
    );

    const connected = connectVectorNodesWithRoad(withSummaries, 'n-1', withPlace.node.id);
    expect(connected.feature).not.toBeNull();
    // Duplicate connection attempt returns null
    const dup = connectVectorNodesWithRoad(connected.data, withPlace.node.id, 'n-1');
    expect(dup.feature).toBeNull();

    await saveMapVectorData(map.id, connected.data);
    const loaded = await loadMapVectorData(map.id);
    expect(loaded).not.toBeNull();
    expect(loaded!.nodes.find((n) => n.id === 'n-1')?.summary).toBe('High seat of the iron wardens.');
    expect(loaded!.nodes.find((n) => n.id === withPlace.node.id)?.summary).toBe('A misty harbor ruled by lantern-keepers.');
    expect(loaded!.regions.find((r) => r.id === 'reg-1')?.summary).toBe('Wind-scoured borderland kingdom.');

    const roads = listRoadsForNode(loaded!, 'n-1');
    expect(roads.length).toBe(1);
    expect(roads[0]?.otherNode?.id).toBe(withPlace.node.id);

    const withoutRoad = removeVectorFeature(loaded!, roads[0]!.feature.id);
    expect(withoutRoad.features.length).toBe(0);
  });

  it('generates named tapering Terrain rivers with non-empty names', () => {
    const recipe = createDefaultTerrainRecipe({
      seed: 'river-polish-505',
      template: 'continents',
      orientation: 'landscape',
      sliders: { seaLevel: 44, roughness: 52, mountains: 58, moisture: 60, rivers: 75 },
    });
    const field = generateTerrainField(recipe);
    expect(field.rivers.length).toBeGreaterThan(0);

    for (const r of field.rivers) {
      expect(r.points.length).toBeGreaterThanOrEqual(4);
      const firstW = r.points[0]!.width;
      const lastW = r.points[r.points.length - 1]!.width;
      expect(lastW).toBeGreaterThan(firstW);
    }

    const vec = generateTerrainVectorData(field, recipe);
    const riverFeatures = vec.features.filter((f) => f.kind === 'river');
    expect(riverFeatures.length).toBeGreaterThan(0);
    for (const rf of riverFeatures) {
      expect(rf.name.trim().length).toBeGreaterThan(0);
      expect(rf.points.length).toBeGreaterThanOrEqual(2);
      expect(rf.tier === 1 || rf.tier === 2).toBe(true);
    }
  });

  it('generates deterministic, in-bounds, uniquely named City Grid MapVectorData', async () => {
    const recipe = createDefaultCityRecipe({
      seed: 'city-vec-808',
      template: 'river-city',
      style: 'dark-metro',
      sliders: {
        density: 62,
        gridRegularity: 58,
        waterfront: 60,
        greenSpace: 38,
        highways: 70,
      },
    });
    const layout = generateCityLayout(recipe);
    const vecA = generateCityVectorData(layout, recipe);
    const vecB = generateCityVectorData(layout, recipe);

    expect(vecA).toEqual(vecB);
    expect(vecA.version).toBe(1);
    expect(vecA.generatorKind).toBe('city');
    expect(vecA.styleHint).toBe('dark-metro');

    // Named districts (3..6), zero empty or duplicate names
    expect(vecA.regions.length).toBeGreaterThanOrEqual(3);
    expect(vecA.regions.length).toBeLessThanOrEqual(6);
    const seenRegions = new Set<string>();
    for (const reg of vecA.regions) {
      expect(reg.kind).toBe('district');
      expect(reg.name.trim().length).toBeGreaterThan(0);
      const k = reg.name.trim().toLowerCase();
      expect(seenRegions.has(k), `Duplicate district name: ${reg.name}`).toBe(false);
      seenRegions.add(k);
    }

    // Named landmarks, zero empty or duplicate names, all coordinates in [0, 1]
    expect(vecA.nodes.length).toBeGreaterThanOrEqual(3);
    const seenNodes = new Set<string>();
    for (const node of vecA.nodes) {
      expect(node.name.trim().length).toBeGreaterThan(0);
      const k = node.name.trim().toLowerCase();
      expect(seenNodes.has(k), `Duplicate landmark name: ${node.name}`).toBe(false);
      seenNodes.add(k);
      expect(node.x).toBeGreaterThanOrEqual(0);
      expect(node.x).toBeLessThanOrEqual(1);
      expect(node.y).toBeGreaterThanOrEqual(0);
      expect(node.y).toBeLessThanOrEqual(1);
    }

    // Highways, arterials, streets, and bridges present with in-bounds points
    expect(vecA.features.some((f) => f.kind === 'highway')).toBe(true);
    expect(vecA.features.some((f) => f.kind === 'arterial')).toBe(true);
    expect(vecA.features.some((f) => f.kind === 'bridge')).toBe(true);
    for (const feat of vecA.features) {
      expect(feat.name.trim().length).toBeGreaterThan(0);
      for (const [px, py] of feat.points) {
        expect(px).toBeGreaterThanOrEqual(0);
        expect(px).toBeLessThanOrEqual(1);
        expect(py).toBeGreaterThanOrEqual(0);
        expect(py).toBeLessThanOrEqual(1);
      }
    }

    // Round-trips cleanly through app_kv
    const map = await createMap({
      worldId: WORLD_ID,
      title: 'Metro Vector Test',
      width: 2048,
      height: 1280,
    });
    await saveMapVectorData(map.id, vecA);
    const loaded = await loadMapVectorData(map.id);
    expect(loaded).toEqual(vecA);
  });
});
