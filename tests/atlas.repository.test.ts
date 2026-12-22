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
        const rows = stmt.all(...toSqlParams(bind)) as SqlRow[];
        return rows;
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
  createMap,
  createMapPin,
  createMapStroke,
  deleteMap,
  listMapLayers,
  listMapPins,
  listMaps,
  listMapStrokes,
  listPinCountsByMapForWorld,
  searchAtlas,
  updateMap,
} from '../src/modules/atlas/repository';
import {
  buildMapHubEntries,
  deriveMapType,
  formatMapScale,
  formatQuickCounts,
  getMapParentLabel,
  matchesMapHubFilter,
  resolveInitialAtlasMapId,
} from '../src/modules/atlas/mapHub';
import {
  createDefaultTerrainRecipe,
  type ProceduralMapRecipe,
} from '../src/modules/atlas/proceduralTerrain';
import { createDefaultCityRecipe } from '../src/modules/atlas/proceduralCity';
import { createDefaultSectorRecipe } from '../src/modules/atlas/proceduralSector';

const WORLD_ID = 'world-1';
const BRANCH_ID = 'branch-canon';

function seedWorld(): void {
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
    .run(WORLD_ID, 'Aethelgard', now, now);
  memDb
    .prepare(
      'INSERT INTO timeline_branches (id, world_id, name, status, created_at) VALUES (?, ?, ?, ?, ?);',
    )
    .run(BRANCH_ID, WORLD_ID, 'Main Canon', 'canon', now);
}

describe('atlas repository (SQLite)', () => {
  beforeEach(() => {
    seedWorld();
  });

  it('creates a map with 4 default layers atomically', async () => {
    const map = await createMap({
      worldId: WORLD_ID,
      title: 'Shattered Coast',
      width: 2400,
      height: 1200,
      scaleValue: 500,
      scaleUnits: 'km',
    });

    expect(map.title).toBe('Shattered Coast');
    const maps = await listMaps(WORLD_ID);
    expect(maps).toHaveLength(1);

    const layers = await listMapLayers(map.id);
    expect(layers.map((l) => l.kind)).toEqual(['pins', 'borders', 'routes', 'annotations']);
    expect(layers.every((l) => l.visibleDefault)).toBe(true);
  });

  it('supports nested child maps, pin/stroke CRUD, and clean deletion', async () => {
    const parent = await createMap({ worldId: WORLD_ID, title: 'Continent' });
    const child = await createMap({
      worldId: WORLD_ID,
      parentMapId: parent.id,
      title: 'Port Valen',
    });

    const parentLayers = await listMapLayers(parent.id);
    const pinsLayer = parentLayers.find((l) => l.kind === 'pins');
    const routesLayer = parentLayers.find((l) => l.kind === 'routes');
    expect(pinsLayer).toBeDefined();
    expect(routesLayer).toBeDefined();
    if (!pinsLayer || !routesLayer) return;

    const pin = await createMapPin({
      mapId: parent.id,
      layerId: pinsLayer.id,
      branchId: BRANCH_ID,
      linkedChildMapId: child.id,
      xNorm: 1.5, // should clamp to 1
      yNorm: -0.2, // should clamp to 0
      icon: 'anchor',
      label: 'Port Valen Harbor',
    });
    expect(pin.xNorm).toBe(1);
    expect(pin.yNorm).toBe(0);

    const stroke = await createMapStroke({
      mapId: parent.id,
      layerId: routesLayer.id,
      branchId: BRANCH_ID,
      tool: 'ruler',
      points: [
        { x: 0.1, y: 0.2 },
        { x: 0.8, y: 0.6 },
      ],
      label: 'Sea Lane',
    });
    expect(stroke.points).toHaveLength(2);

    const hits = await searchAtlas(WORLD_ID, BRANCH_ID, 'Valen');
    expect(hits.some((h) => h.kind === 'map' && h.id === child.id)).toBe(true);
    expect(hits.some((h) => h.kind === 'pin' && h.id === pin.id)).toBe(true);

    const updatedParent = await updateMap(parent.id, { title: 'Western Continent' });
    expect(updatedParent?.title).toBe('Western Continent');

    await deleteMap(parent.id);
    const remainingMaps = await listMaps(WORLD_ID);
    expect(remainingMaps).toHaveLength(1);
    expect(remainingMaps[0]?.id).toBe(child.id);
    expect(remainingMaps[0]?.parentMapId).toBeNull();
    expect(await listMapPins(parent.id, BRANCH_ID)).toHaveLength(0);
    expect(await listMapStrokes(parent.id, BRANCH_ID)).toHaveLength(0);
  });

  it('derives map type badges, hierarchy labels, counts, filters, and default route behavior', async () => {
    const continent = await createMap({
      worldId: WORLD_ID,
      title: 'Aurelia',
      scaleValue: 1200,
      scaleUnits: 'km',
    });
    const city = await createMap({
      worldId: WORLD_ID,
      parentMapId: continent.id,
      title: 'Port Valen',
      scaleValue: 12,
      scaleUnits: 'km',
    });
    memDb
      .prepare(
        `INSERT INTO media_assets
         (id, world_id, kind, mime_type, byte_size, width, height, opfs_path, created_at)
         VALUES (?, ?, 'map', 'image/png', 1024, 1600, 1000, 'maps/old-chart.png', ?);`,
      )
      .run('media-123', WORLD_ID, Date.now());
    const uploaded = await createMap({
      worldId: WORLD_ID,
      title: 'Old Chart',
      baseMediaId: 'media-123',
      scaleValue: 400,
      scaleUnits: 'mi',
    });

    const terrainRecipe = createDefaultTerrainRecipe({ seed: 'seed-t' });
    const cityRecipe = createDefaultCityRecipe({ seed: 'seed-c' });
    const sectorRecipe = createDefaultSectorRecipe({ seed: 'seed-s' });

    expect(deriveMapType(continent, terrainRecipe)).toEqual({ kind: 'terrain', label: 'Terrain' });
    expect(deriveMapType(city, cityRecipe)).toEqual({ kind: 'city', label: 'City' });
    expect(deriveMapType(continent, sectorRecipe)).toEqual({ kind: 'sector', label: 'Sector' });
    expect(deriveMapType(uploaded, null)).toEqual({ kind: 'uploaded', label: 'Uploaded' });
    expect(deriveMapType(continent, null)).toEqual({ kind: 'blank', label: 'Blank' });

    expect(formatMapScale(1200, 'km')).toBe('1,200 km');
    expect(formatMapScale(12.5, 'mi')).toBe('12.5 mi');
    expect(formatQuickCounts({ pins: 1, vectorPlaces: 0, children: 0 })).toEqual(['1 pin']);
    expect(formatQuickCounts({ pins: 3, vectorPlaces: 14, children: 2 })).toEqual([
      '3 pins',
      '14 places',
      '2 child maps',
    ]);

    const maps = await listMaps(WORLD_ID);
    const mapsById = new Map(maps.map((m) => [m.id, m]));
    expect(getMapParentLabel(continent, mapsById)).toBeNull();
    expect(getMapParentLabel(city, mapsById)).toBe('Child of Aurelia');

    // Default /atlas route opens All Maps hub (null) when ?map= is absent or invalid
    expect(resolveInitialAtlasMapId(null, maps)).toBeNull();
    expect(resolveInitialAtlasMapId('missing-map', maps)).toBeNull();
    expect(resolveInitialAtlasMapId(city.id, maps)).toBe(city.id);

    const layers = await listMapLayers(continent.id);
    const pinsLayer = layers.find((l) => l.kind === 'pins');
    if (pinsLayer) {
      await createMapPin({
        mapId: continent.id,
        layerId: pinsLayer.id,
        branchId: BRANCH_ID,
        xNorm: 0.4,
        yNorm: 0.6,
        icon: 'pin',
        label: 'Capital',
      });
    }

    const pinCounts = await listPinCountsByMapForWorld(WORLD_ID, BRANCH_ID);
    expect(pinCounts.get(continent.id)).toBe(1);
    expect(pinCounts.get(city.id) ?? 0).toBe(0);

    const entries = buildMapHubEntries(
      maps,
      new Map<string, ProceduralMapRecipe | null>([
        [continent.id, terrainRecipe],
        [city.id, cityRecipe],
        [uploaded.id, null],
      ]),
      pinCounts,
      new Map([[continent.id, 18]]),
    );

    // Ordered parent -> child right beneath its parent
    const continentIdx = entries.findIndex((e) => e.map.id === continent.id);
    const cityIdx = entries.findIndex((e) => e.map.id === city.id);
    expect(cityIdx).toBe(continentIdx + 1);
    expect(entries[cityIdx]?.depth).toBe(1);
    expect(entries[cityIdx]?.parentTitle).toBe('Aurelia');
    expect(entries[continentIdx]?.counts).toEqual({ pins: 1, vectorPlaces: 18, children: 1 });

    expect(matchesMapHubFilter(entries[continentIdx]!, 'terrain', '')).toBe(true);
    expect(matchesMapHubFilter(entries[continentIdx]!, 'city', '')).toBe(false);
    expect(matchesMapHubFilter(entries[cityIdx]!, 'all', 'aurelia')).toBe(true);
    expect(matchesMapHubFilter(entries.find((e) => e.map.id === uploaded.id)!, 'uploaded', 'chart')).toBe(true);
  });

  it('clears maps cleanly when deleting the last map in a world', async () => {
    const only = await createMap({ worldId: WORLD_ID, title: 'Lone Island' });
    expect(await listMaps(WORLD_ID)).toHaveLength(1);

    await deleteMap(only.id);
    expect(await listMaps(WORLD_ID)).toHaveLength(0);
    expect(await listPinCountsByMapForWorld(WORLD_ID, BRANCH_ID)).toEqual(new Map());
  });
});
