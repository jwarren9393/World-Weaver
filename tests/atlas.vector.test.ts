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
  getDefaultScaleForTemplate,
} from '../src/modules/atlas/proceduralTerrain';
import { resolveInitialAtlasMapId } from '../src/modules/atlas/mapHub';
import {
  createMap,
  createMapLayer,
  createMapStroke,
  deleteMap,
  listMapPins,
  listMapStrokes,
} from '../src/modules/atlas/repository';
import { generateTerrainVectorData } from '../src/modules/atlas/terrainVectorGen';
import { generateCityVectorData } from '../src/modules/atlas/cityVectorGen';
import {
  createDefaultCityRecipe,
  generateCityLayout,
  getDefaultScaleForCityTemplate,
} from '../src/modules/atlas/proceduralCity';
import {
  addVectorNode,
  addVectorRegion,
  connectVectorNodesWithRoad,
  createEmptyMapVectorData,
  createVectorHistoryState,
  deleteMapVectorData,
  findVectorRegionAtPoint,
  getMaxVisibleVectorTier,
  isVectorTierVisible,
  listRoadsForNode,
  loadMapVectorData,
  MAP_VECTOR_DATA_KV_PREFIX,
  parseMapVectorData,
  pointInVectorPolygon,
  pushVectorHistory,
  REGION_COLOR_PALETTE,
  removeVectorFeature,
  removeVectorNode,
  removeVectorRegion,
  saveMapVectorData,
  stepVectorRedo,
  stepVectorUndo,
  updateVectorNode,
  updateVectorRegion,
  VECTOR_HISTORY_LIMIT,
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

  it('enforces relative-zoom LOD thresholds (< 1.25, 1.25..2.2, >= 2.2) with fitScale baseline', () => {
    // Default fitScale = 1.0
    expect(getMaxVisibleVectorTier(0.8)).toBe(1);
    expect(getMaxVisibleVectorTier(1.24)).toBe(1);
    expect(isVectorTierVisible(1, 1.0)).toBe(true);
    expect(isVectorTierVisible(2, 1.0)).toBe(false);
    expect(isVectorTierVisible(3, 1.0)).toBe(false);

    expect(getMaxVisibleVectorTier(1.25)).toBe(2);
    expect(getMaxVisibleVectorTier(1.8)).toBe(2);
    expect(getMaxVisibleVectorTier(2.19)).toBe(2);
    expect(isVectorTierVisible(1, 1.5)).toBe(true);
    expect(isVectorTierVisible(2, 1.5)).toBe(true);
    expect(isVectorTierVisible(3, 1.5)).toBe(false);

    expect(getMaxVisibleVectorTier(2.2)).toBe(3);
    expect(getMaxVisibleVectorTier(3.5)).toBe(3);
    expect(isVectorTierVisible(3, 2.2)).toBe(true);

    // Realistic 2048px map fitting desktop viewport at fitScale = 0.45
    const fitScale = 0.45;
    expect(getMaxVisibleVectorTier(0.45, false, fitScale)).toBe(1); // 1.0x overview
    expect(getMaxVisibleVectorTier(0.55, false, fitScale)).toBe(1); // ~1.22x
    expect(getMaxVisibleVectorTier(0.57, false, fitScale)).toBe(2); // ~1.27x mid zoom
    expect(isVectorTierVisible(2, 0.72, false, fitScale)).toBe(true); // 1.6x mid zoom
    expect(isVectorTierVisible(3, 0.72, false, fitScale)).toBe(false); // still < 2.2x
    expect(getMaxVisibleVectorTier(fitScale * 2.2, false, fitScale)).toBe(3); // exact 2.2x close zoom
    expect(isVectorTierVisible(3, 1.0, false, fitScale)).toBe(true); // ~2.22x

    // Override toggle reveals all tiers regardless of zoom
    expect(isVectorTierVisible(3, 0.4, true, fitScale)).toBe(true);
  });

  it('defaults new Terrain and City Grid map scale units to miles (mi)', () => {
    for (const tpl of ['continents', 'twin-continents', 'inland-sea', 'peninsula', 'archipelago', 'island', 'volcano-island'] as const) {
      expect(getDefaultScaleForTemplate(tpl).scaleUnits).toBe('mi');
    }
    for (const tpl of ['grid-metro', 'river-city', 'coastal-city', 'island-city'] as const) {
      expect(getDefaultScaleForCityTemplate(tpl).scaleUnits).toBe('mi');
    }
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

    // Arterials, streets, and bridges present with in-bounds points (zero highways in v0.10.3)
    expect(vecA.features.some((f) => f.kind === 'highway')).toBe(false);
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

  it('cleans up unreferenced base_media_id on deleteMap() while preserving shared media', async () => {
    const now = Date.now();
    // Insert unreferenced media asset + thumb
    memDb
      .prepare(
        `INSERT INTO media_assets (id, world_id, kind, mime_type, byte_size, width, height, opfs_path, thumb_media_id, prompt_used, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?);`,
      )
      .run('thumb-solo', WORLD_ID, 'thumb', 'image/webp', 100, 128, 80, 'thumbs/solo.webp', null, '', now);
    memDb
      .prepare(
        `INSERT INTO media_assets (id, world_id, kind, mime_type, byte_size, width, height, opfs_path, thumb_media_id, prompt_used, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?);`,
      )
      .run('media-solo', WORLD_ID, 'map', 'image/png', 1000, 1600, 1000, 'maps/solo.png', 'thumb-solo', '', now);

    // Insert shared media asset referenced by TWO maps
    memDb
      .prepare(
        `INSERT INTO media_assets (id, world_id, kind, mime_type, byte_size, width, height, opfs_path, thumb_media_id, prompt_used, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?);`,
      )
      .run('media-shared', WORLD_ID, 'map', 'image/png', 1000, 1600, 1000, 'maps/shared.png', null, '', now);

    const soloMap = await createMap({
      worldId: WORLD_ID,
      title: 'Solo Map',
      baseMediaId: 'media-solo',
    });
    const sharedMapA = await createMap({
      worldId: WORLD_ID,
      title: 'Shared A',
      baseMediaId: 'media-shared',
    });
    await createMap({
      worldId: WORLD_ID,
      title: 'Shared B',
      baseMediaId: 'media-shared',
    });

    // Deleting soloMap removes both media-solo and its unreferenced thumb-solo
    await deleteMap(soloMap.id);
    const soloRow = memDb.prepare('SELECT id FROM media_assets WHERE id = ?;').get('media-solo');
    const thumbRow = memDb.prepare('SELECT id FROM media_assets WHERE id = ?;').get('thumb-solo');
    expect(soloRow).toBeUndefined();
    expect(thumbRow).toBeUndefined();

    // Deleting sharedMapA MUST preserve media-shared because Shared B still references it
    await deleteMap(sharedMapA.id);
    const sharedRow = memDb.prepare('SELECT id FROM media_assets WHERE id = ?;').get('media-shared');
    expect(sharedRow).toBeDefined();
  });

  it('never leaks raw modern city names into Terrain settlements or City Grid districts', () => {
    const forbiddenModernCities = [
      'barcelona', 'las vegas', 'detroit', 'chicago', 'miami', 'tokyo',
      'london', 'paris', 'berlin', 'sydney', 'toronto', 'boston', 'seattle',
    ];

    // Check Terrain settlements across multiple seeds
    for (const seed of ['fant-1', 'fant-2', 'fant-3', 'fant-4']) {
      const recipe = createDefaultTerrainRecipe({ seed, template: 'continents' });
      const field = generateTerrainField(recipe);
      const vec = generateTerrainVectorData(field, recipe);
      for (const node of vec.nodes) {
        const lower = node.name.toLowerCase();
        for (const banned of forbiddenModernCities) {
          expect(lower.includes(banned), `Terrain leaked modern city "${banned}" in "${node.name}"`).toBe(false);
        }
      }
      for (const reg of vec.regions) {
        const lower = reg.name.toLowerCase();
        for (const banned of forbiddenModernCities) {
          expect(lower.includes(banned), `Terrain region leaked "${banned}" in "${reg.name}"`).toBe(false);
        }
      }
    }

    // Check City Grid districts across multiple seeds
    for (const seed of ['city-clean-1', 'city-clean-2', 'city-clean-3', 'city-clean-4']) {
      const recipe = createDefaultCityRecipe({ seed, template: 'river-city' });
      const layout = generateCityLayout(recipe);
      const vec = generateCityVectorData(layout, recipe);
      for (const reg of vec.regions) {
        const lower = reg.name.toLowerCase();
        for (const banned of forbiddenModernCities) {
          expect(lower.includes(banned), `City district leaked "${banned}" in "${reg.name}"`).toBe(false);
        }
      }
    }
  });

  it('emits zero City Grid highways and stitches continuous arterials/streets without tiny stubs', () => {
    for (const tpl of ['grid-metro', 'river-city', 'coastal-city'] as const) {
      const recipe = createDefaultCityRecipe({
        seed: `cont-roads-${tpl}`,
        template: tpl,
        sliders: {
          density: 62,
          gridRegularity: 68,
          waterfront: 50,
          greenSpace: 30,
        },
      });
      const layout = generateCityLayout(recipe);
      const vec = generateCityVectorData(layout, recipe);

      // Highways were removed in v0.10.3
      expect(vec.features.filter((f) => f.kind === 'highway')).toHaveLength(0);

      // Arterials and streets must be stitched continuous polylines (no tiny isolated stubs)
      const calcLen = (pts: ReadonlyArray<readonly [number, number]>) => {
        let len = 0;
        for (let i = 0; i < pts.length - 1; i++) {
          len += Math.hypot(pts[i + 1]![0] - pts[i]![0], pts[i + 1]![1] - pts[i]![1]);
        }
        return len;
      };

      const artFeatures = vec.features.filter((f) => f.kind === 'arterial');
      expect(artFeatures.length).toBeGreaterThan(0);
      for (const art of artFeatures) {
        expect(calcLen(art.points)).toBeGreaterThanOrEqual(0.044);
      }
      // At least some stitched arterials should span multiple blocks (>= 3 vertices)
      expect(artFeatures.some((f) => f.points.length >= 3)).toBe(true);

      const stFeatures = vec.features.filter((f) => f.kind === 'street');
      for (const st of stFeatures) {
        expect(calcLen(st.points)).toBeGreaterThanOrEqual(0.039);
      }
    }
  });

  it('supports unified region polygon CRUD, hit-testing, undo snapshot restore, and legacy map_strokes polygons', async () => {
    const base = createEmptyMapVectorData('terrain');
    const outerAdded = addVectorRegion(base, {
      id: 'reg-outer',
      name: 'Marin Duchy',
      kind: 'realm',
      polygon: [
        [0.1, 0.1],
        [0.9, 0.1],
        [0.9, 0.9],
        [0.1, 0.9],
      ],
      tier: 1,
    });
    const innerAdded = addVectorRegion(outerAdded.data, {
      id: 'reg-inner',
      name: 'Midtown Quarter',
      kind: 'province',
      polygon: [
        [0.35, 0.35],
        [0.65, 0.35],
        [0.65, 0.65],
        [0.35, 0.65],
      ],
      color: REGION_COLOR_PALETTE[1],
      tier: 2,
    });

    // Point-in-polygon hit testing selects smallest nested region and respects LOD tiers
    expect(pointInVectorPolygon(0.5, 0.5, innerAdded.region.polygon!)).toBe(true);
    expect(pointInVectorPolygon(0.02, 0.02, outerAdded.region.polygon!)).toBe(false);
    expect(findVectorRegionAtPoint(innerAdded.data, 0.5, 0.5, { zoomScale: 1.5 })?.id).toBe('reg-inner');
    expect(findVectorRegionAtPoint(innerAdded.data, 0.5, 0.5, { zoomScale: 0.9, showAllTiers: false })?.id).toBe('reg-outer');
    expect(findVectorRegionAtPoint(innerAdded.data, 0.2, 0.2, { zoomScale: 1.5 })?.id).toBe('reg-outer');
    expect(findVectorRegionAtPoint(innerAdded.data, 0.05, 0.05, { zoomScale: 1.5 })).toBeNull();

    // Update name, summary, color, and reshape polygon (auto-recomputes centroid)
    const reshaped = updateVectorRegion(innerAdded.data, 'reg-inner', {
      name: 'Old Quarter',
      summary: 'Cobblestone merchant ward.',
      color: REGION_COLOR_PALETTE[4],
      polygon: [
        [0.4, 0.4],
        [0.8, 0.4],
        [0.8, 0.8],
        [0.4, 0.8],
      ],
    });
    const updatedInner = reshaped.regions.find((r) => r.id === 'reg-inner')!;
    expect(updatedInner.name).toBe('Old Quarter');
    expect(updatedInner.summary).toBe('Cobblestone merchant ward.');
    expect(updatedInner.color).toBe(REGION_COLOR_PALETTE[4]);
    expect(updatedInner.centerX).toBeCloseTo(0.6, 4);
    expect(updatedInner.centerY).toBeCloseTo(0.6, 4);

    // Delete & Undo snapshot restore
    const snapshot = reshaped;
    const afterDelete = removeVectorRegion(reshaped, 'reg-inner');
    expect(afterDelete.regions.some((r) => r.id === 'reg-inner')).toBe(false);
    expect(snapshot.regions.some((r) => r.id === 'reg-inner')).toBe(true);

    // Legacy SQLite map_strokes polygon remains readable alongside MapVectorData
    const map = await createMap({
      worldId: WORLD_ID,
      title: 'Legacy Poly Map',
      width: 1600,
      height: 1000,
    });
    const layer = await createMapLayer({
      mapId: map.id,
      name: 'Borders',
      kind: 'borders',
      visibleDefault: true,
    });
    const now = Date.now();
    memDb
      .prepare('INSERT INTO timeline_branches (id, world_id, name, status, created_at) VALUES (?, ?, ?, ?, ?);')
      .run('branch-main', WORLD_ID, 'Main Canon', 'active', now);
    await createMapStroke({
      mapId: map.id,
      layerId: layer.id,
      branchId: 'branch-main',
      tool: 'polygon',
      color: '#9c3d3d',
      strokeWidth: 3,
      fillOpacity: 0.2,
      label: 'Legacy Realm',
      points: [
        { x: 0.1, y: 0.1 },
        { x: 0.4, y: 0.1 },
        { x: 0.4, y: 0.4 },
      ],
    });
    const strokes = await listMapStrokes(map.id, 'branch-main');
    expect(strokes.length).toBe(1);
    expect(strokes[0]?.tool).toBe('polygon');
    expect(strokes[0]?.label).toBe('Legacy Realm');
  });

  it('tracks Wiki-linked vector nodes cleanly without spawning duplicate pins (v0.10.5)', async () => {
    const now = Date.now();
    memDb
      .prepare('INSERT INTO timeline_branches (id, world_id, name, status, created_at) VALUES (?, ?, ?, ?, ?);')
      .run('branch-main', WORLD_ID, 'Main Canon', 'active', now);

    const map = await createMap({
      worldId: WORLD_ID,
      title: 'Single Marker Realm',
      width: 1600,
      height: 1000,
    });

    const base = createEmptyMapVectorData('terrain');
    const added = addVectorNode(base, {
      id: 'vnode-port',
      name: 'Westport',
      kind: 'port',
      x: 0.42,
      y: 0.58,
      tier: 2,
      summary: 'A salt-worn harbor.',
    });
    expect(added.node.entityId).toBeUndefined();

    // Promote to Wiki links entityId on the vector node itself (zero map_pins created)
    const promoted = updateVectorNode(added.data, 'vnode-port', { entityId: 'ent-westport' });
    await saveMapVectorData(map.id, promoted);

    const loaded = await loadMapVectorData(map.id);
    const node = loaded?.nodes.find((n) => n.id === 'vnode-port');
    expect(node?.entityId).toBe('ent-westport');

    const pins = await listMapPins(map.id, 'branch-main');
    expect(pins).toHaveLength(0);
  });

  it('supports 20-step vector Undo/Redo round-trips and clears redo on new edits (v0.10.5)', () => {
    let history = createVectorHistoryState();
    let current = createEmptyMapVectorData('terrain');

    // Step 1: add place A
    history = pushVectorHistory(history, current);
    const addA = addVectorNode(current, {
      id: 'n-a',
      name: 'Ashford',
      kind: 'town',
      x: 0.25,
      y: 0.35,
      tier: 2,
    });
    current = addA.data;

    // Step 2: add place B
    history = pushVectorHistory(history, current);
    const addB = addVectorNode(current, {
      id: 'n-b',
      name: 'Briarhold',
      kind: 'city',
      x: 0.65,
      y: 0.45,
      tier: 1,
    });
    current = addB.data;

    // Step 3: connect road
    history = pushVectorHistory(history, current);
    const conn = connectVectorNodesWithRoad(current, 'n-a', 'n-b', 'King Road');
    expect(conn.feature).not.toBeNull();
    current = conn.data;
    expect(current.features).toHaveLength(1);

    // Step 4: delete node A (auto-cleans anchored road)
    history = pushVectorHistory(history, current);
    current = removeVectorNode(current, 'n-a');
    expect(current.nodes.some((n) => n.id === 'n-a')).toBe(false);
    expect(current.features).toHaveLength(0);

    // Undo restores node A + anchored road
    const undo1 = stepVectorUndo(history, current);
    expect(undo1.next).not.toBeNull();
    history = undo1.history;
    current = undo1.next!;
    expect(current.nodes.some((n) => n.id === 'n-a')).toBe(true);
    expect(current.features).toHaveLength(1);
    expect(history.future).toHaveLength(1);

    // Redo re-applies delete
    const redo1 = stepVectorRedo(history, current);
    expect(redo1.next).not.toBeNull();
    history = redo1.history;
    current = redo1.next!;
    expect(current.nodes.some((n) => n.id === 'n-a')).toBe(false);
    expect(current.features).toHaveLength(0);
    expect(history.future).toHaveLength(0);

    // Undo again, then make a NEW edit -> future (redo stack) MUST clear
    const undo2 = stepVectorUndo(history, current);
    history = undo2.history;
    current = undo2.next!;
    expect(history.future).toHaveLength(1);

    history = pushVectorHistory(history, current);
    current = addVectorNode(current, {
      id: 'n-c',
      name: 'Cinderkeep',
      kind: 'capital',
      x: 0.5,
      y: 0.5,
      tier: 1,
    }).data;
    expect(history.future).toHaveLength(0);

    // Cap enforcement at VECTOR_HISTORY_LIMIT (20)
    for (let i = 0; i < VECTOR_HISTORY_LIMIT + 8; i++) {
      history = pushVectorHistory(history, current);
      current = addVectorNode(current, {
        id: `n-cap-${i}`,
        name: `Place ${i}`,
        kind: 'village',
        x: 0.1 + (i % 5) * 0.1,
        y: 0.1 + Math.floor(i / 5) * 0.05,
        tier: 3,
      }).data;
    }
    expect(history.past).toHaveLength(VECTOR_HISTORY_LIMIT);
  });

  it('defaults Atlas navigation to All Maps hub unless ?map=<id> matches a real map (v0.10.5)', async () => {
    const m1 = await createMap({ worldId: WORLD_ID, title: 'Alpha Realm', width: 1200, height: 800 });
    const m2 = await createMap({ worldId: WORLD_ID, title: 'Beta City', width: 1200, height: 800 });
    const allMaps = [m1, m2];

    expect(resolveInitialAtlasMapId(null, allMaps)).toBeNull();
    expect(resolveInitialAtlasMapId('', allMaps)).toBeNull();
    expect(resolveInitialAtlasMapId('missing-id', allMaps)).toBeNull();
    expect(resolveInitialAtlasMapId(m1.id, allMaps)).toBe(m1.id);
    expect(resolveInitialAtlasMapId(m2.id, allMaps)).toBe(m2.id);
  });

  it('keeps City Grid district polygons non-overlapping and preserves all river bridges', () => {
    for (const tpl of ['river-city', 'island-city', 'coastal-city'] as const) {
      for (const seed of ['704218', 'metro-alpha-101', 'city-vec-808']) {
        const recipe = createDefaultCityRecipe({
          seed: `${seed}-${tpl}`,
          template: tpl,
          sliders: {
            density: 62,
            gridRegularity: 100,
            waterfront: 60,
            greenSpace: 35,
          },
        });
        const layout = generateCityLayout(recipe);
        const vec = generateCityVectorData(layout, recipe);

        // Every bridge from CityLayout must be preserved in MapVectorData
        const vecBridges = vec.features.filter((f) => f.kind === 'bridge');
        expect(vecBridges.length).toBe(layout.bridges.length);
        if (tpl === 'river-city' || tpl === 'island-city') {
          expect(vecBridges.length).toBeGreaterThan(0);
        }

        // District polygons must never overlap each other (sample a dense 50x50 grid)
        const districtPolys = vec.regions
          .map((r) => ({ name: r.name, poly: r.polygon }))
          .filter((r): r is { name: string; poly: [number, number][] } => Boolean(r.poly && r.poly.length >= 3));
        expect(districtPolys.length).toBeGreaterThanOrEqual(3);

        let overlappingSamples = 0;
        const steps = 50;
        for (let gy = 0; gy < steps; gy++) {
          const y = (gy + 0.5) / steps;
          for (let gx = 0; gx < steps; gx++) {
            const x = (gx + 0.5) / steps;
            let hitCount = 0;
            for (const d of districtPolys) {
              if (pointInVectorPolygon(x, y, d.poly)) {
                hitCount++;
              }
            }
            if (hitCount > 1) overlappingSamples++;
          }
        }
        expect(
          overlappingSamples,
          `${tpl}/${seed} had ${overlappingSamples} overlapping district sample points`,
        ).toBe(0);
      }
    }
  });
});
