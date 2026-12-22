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
  createDefaultTerrainRecipe,
  generateCityLayout,
  getRecipeGeneratorKind,
  loadMapTerrainRecipe,
  loadProceduralMapRecipe,
  parseProceduralMapRecipe,
  saveProceduralMapRecipe,
  terrainRecipeKvKey,
  type CityLayout,
  type CityPoint,
  type CityPolygon,
} from '../src/modules/atlas';
import { getSettingPack } from '../src/modules/worlds';

function pointInPoly(x: number, y: number, poly: CityPolygon): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const xi = poly[i]!.x;
    const yi = poly[i]!.y;
    const xj = poly[j]!.x;
    const yj = poly[j]!.y;
    const intersect = yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi + 1e-12) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

function distToSeg(px: number, py: number, a: CityPoint, b: CityPoint): number {
  const vx = b.x - a.x;
  const vy = b.y - a.y;
  const wx = px - a.x;
  const wy = py - a.y;
  const c1 = vx * wx + vy * wy;
  if (c1 <= 0) return Math.hypot(px - a.x, py - a.y);
  const c2 = vx * vx + vy * vy;
  if (c2 <= c1) return Math.hypot(px - b.x, py - b.y);
  const t = c1 / c2;
  return Math.hypot(px - (a.x + t * vx), py - (a.y + t * vy));
}

function isInOpenOcean(x: number, y: number, layout: CityLayout): boolean {
  return layout.waterPolygons.some((poly) => pointInPoly(x, y, poly));
}

function isInAnyWater(x: number, y: number, layout: CityLayout): boolean {
  if (isInOpenOcean(x, y, layout)) return true;
  const aspect = layout.width / Math.max(1, layout.height);
  const sx = aspect >= 1 ? aspect : 1;
  const sy = aspect >= 1 ? 1 : 1 / Math.max(0.25, aspect);
  const px = x * sx;
  const py = y * sy;
  for (const river of layout.riverPaths) {
    for (let i = 0; i < river.points.length - 1; i++) {
      const a = river.points[i]!;
      const b = river.points[i + 1]!;
      if (
        distToSeg(px, py, { x: a.x * sx, y: a.y * sy }, { x: b.x * sx, y: b.y * sy }) <=
        river.halfWidth
      ) {
        return true;
      }
    }
  }
  return false;
}


describe('Procedural Terrain & Modern City Generators', () => {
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
            },
          }),
        );

        expect(layout.roads.length).toBeGreaterThan(20);
        expect(layout.roads.length).toBeLessThan(2500);
        expect(layout.roads.every((r) => r.kind === 'arterial' || r.kind === 'street')).toBe(true);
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

        // Every bridge must be anchored on land at BOTH endpoints and span actual water
        for (const b of layout.bridges) {
          expect(b.isBridge).toBe(true);
          expect(isInAnyWater(b.x0, b.y0, layout)).toBe(false);
          expect(isInAnyWater(b.x1, b.y1, layout)).toBe(false);
          const mx = (b.x0 + b.x1) * 0.5;
          const my = (b.y0 + b.y1) * 0.5;
          expect(isInAnyWater(mx, my, layout)).toBe(true);
        }
      }
    });

    it('produces zero water and zero bridges when waterfront is 0 across all templates', () => {
      for (const tpl of CITY_TEMPLATES) {
        const layout = generateCityLayout(
          createDefaultCityRecipe({
            seed: `dry-${tpl.id}`,
            template: tpl.id,
            sliders: {
              density: 60,
              gridRegularity: 65,
              waterfront: 0,
              greenSpace: 35,
            },
          }),
        );
        expect(layout.waterPolygons).toHaveLength(0);
        expect(layout.riverPaths).toHaveLength(0);
        expect(layout.bridges).toHaveLength(0);
      }
    });

    it('generates clean highway-free City Grid layouts and ignores legacy highways slider on load', () => {
      for (const tpl of CITY_TEMPLATES) {
        const layout = generateCityLayout(
          createDefaultCityRecipe({
            seed: `legacy-hw-${tpl.id}`,
            template: tpl.id,
            sliders: {
              density: 15,
              gridRegularity: 60,
              waterfront: 65,
              greenSpace: 30,
              highways: 95,
            },
          }),
        );

        expect(layout.roads.every((r) => r.kind === 'arterial' || r.kind === 'street')).toBe(true);
        // Low density still keeps sparse arterials so map is never empty
        expect(layout.roads.filter((r) => r.kind === 'arterial').length).toBeGreaterThanOrEqual(2);
      }
    });

    it('holds determinism, zero highways, and finite bounds across all 4 templates x 3 styles', () => {
      for (const tpl of CITY_TEMPLATES) {
        for (const st of CITY_STYLES) {
          const recipe = createDefaultCityRecipe({
            seed: `matrix-${tpl.id}-${st.id}`,
            template: tpl.id,
            style: st.id,
          });
          const a = generateCityLayout(recipe);
          const b = generateCityLayout(recipe);
          expect(a).toEqual(b);
          expect(a.roads.every((r) => r.kind === 'arterial' || r.kind === 'street')).toBe(true);
          for (const r of a.roads) {
            expect(Number.isFinite(r.x0)).toBe(true);
            expect(Number.isFinite(r.y0)).toBe(true);
            expect(Number.isFinite(r.x1)).toBe(true);
            expect(Number.isFinite(r.y1)).toBe(true);
          }
        }
      }
    });

    it('produces zero diagonal arterial slashes at gridRegularity = 100', () => {
      for (const tpl of CITY_TEMPLATES) {
        for (const seed of ['ortho-1', 'ortho-2', '704218']) {
          const layout = generateCityLayout(
            createDefaultCityRecipe({
              seed: `${seed}-${tpl.id}`,
              template: tpl.id,
              sliders: {
                density: 62,
                gridRegularity: 100,
                waterfront: 55,
                greenSpace: 30,
              },
            }),
          );
          expect(layout.roads.length).toBeGreaterThan(20);
          for (const r of layout.roads) {
            const dx = Math.abs(r.x1 - r.x0);
            const dy = Math.abs(r.y1 - r.y0);
            const isAxisAligned = dx < 1e-4 || dy < 1e-4;
            expect(
              isAxisAligned,
              `${tpl.id}/${seed} emitted diagonal ${r.kind} segment (${r.x0.toFixed(3)},${r.y0.toFixed(3)})->(${r.x1.toFixed(3)},${r.y1.toFixed(3)})`,
            ).toBe(true);
          }
        }
      }
    });
  });

  describe('Discriminated Recipe Persistence & Setting Pack Defaults', () => {
    it('round-trips terrain and city recipes via app_kv and degrades legacy sector recipes safely', async () => {
      const terrain = createDefaultTerrainRecipe({ seed: 'terra-1', template: 'island' });
      const city = createDefaultCityRecipe({ seed: 'city-2', template: 'coastal-city' });

      await saveProceduralMapRecipe('map-terrain', terrain);
      await saveProceduralMapRecipe('map-city', city);

      const loadedTerrain = await loadProceduralMapRecipe('map-terrain');
      const loadedCity = await loadProceduralMapRecipe('map-city');

      expect(getRecipeGeneratorKind(loadedTerrain)).toBe('terrain');
      expect(loadedTerrain?.seed).toBe('terra-1');

      expect(getRecipeGeneratorKind(loadedCity)).toBe('city');
      expect(loadedCity?.seed).toBe('city-2');
      expect(loadedCity?.template).toBe('coastal-city');

      // Legacy removed Star Sector recipe degrades gracefully to null without throwing
      const legacySectorPayload = JSON.stringify({
        version: 1,
        generatorKind: 'sector',
        seed: 'sector-3',
        template: 'spiral-arm',
        orientation: 'landscape',
        style: 'blueprint',
        sliders: { starCount: 50, laneConnectivity: 40, nebulaIntensity: 55, sectorGrid: 48, hazards: 42 },
      });
      expect(parseProceduralMapRecipe(legacySectorPayload)).toBeNull();
      memDb
        .prepare('INSERT INTO app_kv (key, value, updated_at) VALUES (?, ?, ?);')
        .run(terrainRecipeKvKey('map-sector'), legacySectorPayload, Date.now());
      expect(await loadProceduralMapRecipe('map-sector')).toBeNull();
      expect(await loadMapTerrainRecipe('map-sector')).toBeNull();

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
    });

    it('maps Setting Packs to expected default map generator modes and falls back legacy scifi to neutral', () => {
      expect(getSettingPack('modern').defaultMapGenerator).toBe('city');
      expect(getSettingPack('scifi').id).toBe('neutral');
      expect(getSettingPack('scifi').defaultMapGenerator).toBe('terrain');
      expect(getSettingPack('fantasy').defaultMapGenerator).toBe('terrain');
      expect(getSettingPack('neutral').defaultMapGenerator).toBe('terrain');
    });
  });
});
