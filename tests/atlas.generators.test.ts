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
  CITY_STYLES,
  CITY_TEMPLATES,
  createDefaultCityRecipe,
  createDefaultSectorRecipe,
  createDefaultTerrainRecipe,
  generateCityLayout,
  generateSectorLayout,
  getRecipeGeneratorKind,
  loadMapTerrainRecipe,
  loadProceduralMapRecipe,
  saveProceduralMapRecipe,
  SECTOR_STYLES,
  SECTOR_TEMPLATES,
  terrainRecipeKvKey,
} from '../src/modules/atlas';
import { getSettingPack } from '../src/modules/worlds';

function isGraphConnected(nodeCount: number, edges: Array<{ from: number; to: number }>): boolean {
  if (nodeCount <= 1) return true;
  const adj: number[][] = Array.from({ length: nodeCount }, () => []);
  for (const e of edges) {
    adj[e.from]!.push(e.to);
    adj[e.to]!.push(e.from);
  }
  const visited = new Uint8Array(nodeCount);
  const stack: number[] = [0];
  visited[0] = 1;
  let seen = 1;
  while (stack.length > 0) {
    const u = stack.pop()!;
    for (const v of adj[u]!) {
      if (!visited[v]) {
        visited[v] = 1;
        seen++;
        stack.push(v);
      }
    }
  }
  return seen === nodeCount;
}

describe('Procedural Modern City & Sci-Fi Star-Sector Generators', () => {
  beforeEach(() => {
    memDb = new DatabaseSync(':memory:');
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

  describe('City Grid Generator', () => {
    it('is deterministic for identical seeds and diverges for different seeds', () => {
      const recipeA = createDefaultCityRecipe({
        seed: 'metro-alpha-101',
        template: 'river-city',
        orientation: 'landscape',
      });
      const layout1 = generateCityLayout(recipeA);
      const layout2 = generateCityLayout(recipeA);
      expect(layout1).toEqual(layout2);

      const recipeB = { ...recipeA, seed: 'harbor-beta-202' };
      const layoutB = generateCityLayout(recipeB);
      expect(layoutB.roads).not.toEqual(layout1.roads);
    });

    it('produces bounded, finite geometry for all 4 templates and exposes all 3 styles', () => {
      expect(CITY_TEMPLATES).toHaveLength(4);
      expect(CITY_STYLES).toHaveLength(3);

      for (const tpl of CITY_TEMPLATES) {
        const layout = generateCityLayout(
          createDefaultCityRecipe({
            seed: `tpl-${tpl.id}`,
            template: tpl.id,
            sliders: {
              density: 65,
              gridRegularity: 60,
              waterfront: 60,
              greenSpace: 40,
              highways: 65,
            },
          }),
        );

        expect(layout.roads.length).toBeGreaterThan(20);
        expect(layout.roads.length).toBeLessThan(2500);
        expect(layout.blocks.length).toBeGreaterThan(10);
        expect(layout.blocks.length).toBeLessThan(1200);
        expect(layout.bridges.length).toBeLessThanOrEqual(layout.roads.length);

        for (const r of layout.roads) {
          expect(Number.isFinite(r.x0)).toBe(true);
          expect(Number.isFinite(r.y0)).toBe(true);
          expect(Number.isFinite(r.x1)).toBe(true);
          expect(Number.isFinite(r.y1)).toBe(true);
        }

        if (tpl.id === 'river-city' || tpl.id === 'island-city') {
          expect(layout.bridges.length).toBeGreaterThan(0);
        }
      }
    });
  });

  describe('Sci-Fi Star-Sector Generator', () => {
    it('is deterministic for identical seeds and diverges for different seeds', () => {
      const recipeA = createDefaultSectorRecipe({
        seed: 'vela-sector-09',
        template: 'balanced-cluster',
      });
      const layout1 = generateSectorLayout(recipeA);
      const layout2 = generateSectorLayout(recipeA);
      expect(layout1).toEqual(layout2);

      const layoutB = generateSectorLayout({ ...recipeA, seed: 'orion-drift-88' });
      expect(layoutB.stars).not.toEqual(layout1.stars);
    });

    it('keeps stars in bounds, maintains connected MST jump lanes across all templates, and increases edges with connectivity', () => {
      expect(SECTOR_TEMPLATES).toHaveLength(4);
      expect(SECTOR_STYLES).toHaveLength(3);

      for (const tpl of SECTOR_TEMPLATES) {
        const sparse = generateSectorLayout(
          createDefaultSectorRecipe({
            seed: `sec-${tpl.id}`,
            template: tpl.id,
            sliders: {
              starCount: 50,
              laneConnectivity: 0,
              nebulaIntensity: 55,
              sectorGrid: 50,
              hazards: 45,
            },
          }),
        );
        const dense = generateSectorLayout(
          createDefaultSectorRecipe({
            seed: `sec-${tpl.id}`,
            template: tpl.id,
            sliders: {
              starCount: 50,
              laneConnectivity: 100,
              nebulaIntensity: 55,
              sectorGrid: 50,
              hazards: 45,
            },
          }),
        );

        expect(sparse.stars.length).toBeGreaterThanOrEqual(12);
        expect(sparse.stars.length).toBeLessThanOrEqual(80);

        for (const s of sparse.stars) {
          expect(s.x).toBeGreaterThanOrEqual(0);
          expect(s.x).toBeLessThanOrEqual(1);
          expect(s.y).toBeGreaterThanOrEqual(0);
          expect(s.y).toBeLessThanOrEqual(1);
        }

        // Minimum spacing sanity check
        for (let i = 0; i < sparse.stars.length; i++) {
          for (let j = i + 1; j < sparse.stars.length; j++) {
            const a = sparse.stars[i]!;
            const b = sparse.stars[j]!;
            expect(Math.hypot(a.x - b.x, a.y - b.y)).toBeGreaterThan(0.02);
          }
        }

        expect(isGraphConnected(sparse.stars.length, sparse.lanes)).toBe(true);
        expect(isGraphConnected(dense.stars.length, dense.lanes)).toBe(true);
        expect(dense.lanes.length).toBeGreaterThanOrEqual(sparse.lanes.length);
        expect(dense.lanes.length).toBeGreaterThan(sparse.lanes.length);
      }
    });
  });

  describe('Discriminated Recipe Persistence & Setting Pack Defaults', () => {
    it('round-trips terrain, city, and sector recipes via app_kv and preserves legacy v0.8.x terrain compatibility', async () => {
      const terrain = createDefaultTerrainRecipe({ seed: 'terra-1', template: 'island' });
      const city = createDefaultCityRecipe({ seed: 'city-2', template: 'coastal-city' });
      const sector = createDefaultSectorRecipe({ seed: 'sector-3', template: 'spiral-arm' });

      await saveProceduralMapRecipe('map-terrain', terrain);
      await saveProceduralMapRecipe('map-city', city);
      await saveProceduralMapRecipe('map-sector', sector);

      const loadedTerrain = await loadProceduralMapRecipe('map-terrain');
      const loadedCity = await loadProceduralMapRecipe('map-city');
      const loadedSector = await loadProceduralMapRecipe('map-sector');

      expect(getRecipeGeneratorKind(loadedTerrain)).toBe('terrain');
      expect(loadedTerrain?.seed).toBe('terra-1');

      expect(getRecipeGeneratorKind(loadedCity)).toBe('city');
      expect(loadedCity?.seed).toBe('city-2');
      expect(loadedCity?.template).toBe('coastal-city');

      expect(getRecipeGeneratorKind(loadedSector)).toBe('sector');
      expect(loadedSector?.seed).toBe('sector-3');
      expect(loadedSector?.template).toBe('spiral-arm');

      // Legacy v0.8.x recipe without generatorKind field
      const legacyPayload = JSON.stringify({
        version: 1,
        seed: 'legacy-77',
        template: 'archipelago',
        orientation: 'landscape',
        style: 'parchment-ink',
        sliders: { seaLevel: 50, roughness: 55, mountains: 40, moisture: 60, rivers: 35 },
      });
      memDb
        .prepare('INSERT INTO app_kv (key, value, updated_at) VALUES (?, ?, ?);')
        .run(terrainRecipeKvKey('map-legacy'), legacyPayload, Date.now());

      const legacyAny = await loadProceduralMapRecipe('map-legacy');
      expect(getRecipeGeneratorKind(legacyAny)).toBe('terrain');
      const legacyTyped = await loadMapTerrainRecipe('map-legacy');
      expect(legacyTyped?.seed).toBe('legacy-77');
      expect(legacyTyped?.template).toBe('archipelago');

      // loadMapTerrainRecipe returns null for non-terrain maps
      expect(await loadMapTerrainRecipe('map-city')).toBeNull();
      expect(await loadMapTerrainRecipe('map-sector')).toBeNull();
    });

    it('maps Setting Packs to expected default map generator modes', () => {
      expect(getSettingPack('modern').defaultMapGenerator).toBe('city');
      expect(getSettingPack('scifi').defaultMapGenerator).toBe('sector');
      expect(getSettingPack('fantasy').defaultMapGenerator).toBe('terrain');
      expect(getSettingPack('neutral').defaultMapGenerator).toBe('terrain');
    });
  });
});
