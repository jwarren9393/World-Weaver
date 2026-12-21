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
              highways: 60,
            },
          }),
        );
        expect(layout.waterPolygons).toHaveLength(0);
        expect(layout.riverPaths).toHaveLength(0);
        expect(layout.bridges).toHaveLength(0);
      }
    });

    it('keeps highway segments out of open ocean water in coastal-city and respects highways slider', () => {
      const noHw = generateCityLayout(
        createDefaultCityRecipe({
          seed: 'coast-no-hw',
          template: 'coastal-city',
          sliders: {
            density: 60,
            gridRegularity: 55,
            waterfront: 85,
            greenSpace: 30,
            highways: 0,
          },
        }),
      );
      expect(noHw.roads.filter((r) => r.kind === 'highway')).toHaveLength(0);

      for (const seed of ['coast-1', 'coast-2', 'coast-3', 'coast-4']) {
        const layout = generateCityLayout(
          createDefaultCityRecipe({
            seed,
            template: 'coastal-city',
            sliders: {
              density: 60,
              gridRegularity: 50,
              waterfront: 85,
              greenSpace: 35,
              highways: 95,
            },
          }),
        );
        const hwSegs = layout.roads.filter((r) => r.kind === 'highway');
        expect(hwSegs.length).toBeGreaterThan(0);
        for (const s of hwSegs) {
          const mx = (s.x0 + s.x1) * 0.5;
          const my = (s.y0 + s.y1) * 0.5;
          expect(isInOpenOcean(mx, my, layout)).toBe(false);
        }
      }
    });

    it('produces zero dangling mid-map highway dead ends and preserves sparse arterials at low density', () => {
      const isOnEdge = (p: CityPoint) =>
        p.x <= 0.015 || p.x >= 0.985 || p.y <= 0.015 || p.y >= 0.985;

      const distPtToPolyline = (p: CityPoint, pts: CityPoint[]): number => {
        let best = Infinity;
        for (let i = 0; i < pts.length - 1; i++) {
          best = Math.min(best, distToSeg(p.x, p.y, pts[i]!, pts[i + 1]!));
        }
        return best;
      };

      for (const tpl of CITY_TEMPLATES) {
        const layout = generateCityLayout(
          createDefaultCityRecipe({
            seed: `hw-junction-${tpl.id}`,
            template: tpl.id,
            sliders: {
              density: 10,
              gridRegularity: 60,
              waterfront: 65,
              greenSpace: 30,
              highways: 85,
            },
          }),
        );

        // Low density still keeps sparse arterials so map is never just a floating highway
        expect(layout.roads.filter((r) => r.kind === 'arterial').length).toBeGreaterThanOrEqual(2);

        // Every highway endpoint must be a closed loop, touch a map edge, OR snap to another highway
        for (let i = 0; i < layout.highwayPolylines.length; i++) {
          const hw = layout.highwayPolylines[i]!;
          expect(hw.points.length).toBeGreaterThanOrEqual(2);
          if (hw.isLoop) {
            const first = hw.points[0]!;
            const last = hw.points[hw.points.length - 1]!;
            expect(Math.hypot(first.x - last.x, first.y - last.y)).toBeLessThan(0.01);
            continue;
          }
          for (const end of [hw.points[0]!, hw.points[hw.points.length - 1]!]) {
            const onEdge = isOnEdge(end);
            const onOtherHw = layout.highwayPolylines.some(
              (other, j) => j !== i && distPtToPolyline(end, other.points) < 0.02,
            );
            expect(onEdge || onOtherHw, `${tpl.id}:${hw.id} has dangling endpoint (${end.x}, ${end.y})`).toBe(true);
          }
        }
      }
    });

    it('holds determinism and finite bounds across all 4 templates x 3 styles', () => {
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
          for (const r of a.roads) {
            expect(Number.isFinite(r.x0)).toBe(true);
            expect(Number.isFinite(r.y0)).toBe(true);
            expect(Number.isFinite(r.x1)).toBe(true);
            expect(Number.isFinite(r.y1)).toBe(true);
          }
        }
      }
    });

    it('varies secondary highway topology across seeds instead of stamping the same centered oval', () => {
      const ids = new Set<string>();
      for (let i = 0; i < 16; i++) {
        const layout = generateCityLayout(
          createDefaultCityRecipe({
            seed: `hw-variety-${i}`,
            template: 'grid-metro',
            sliders: {
              density: 60,
              gridRegularity: 65,
              waterfront: 0,
              greenSpace: 35,
              highways: 80,
            },
          }),
        );
        for (const hw of layout.highwayPolylines) {
          ids.add(hw.id);
        }
      }
      // Should produce at least 2 distinct secondary highway topologies (e.g. bypass arc, diag expressway, ring loop)
      const secondaryIds = [...ids].filter((id) => !id.startsWith('hw-corridor-'));
      expect(secondaryIds.length).toBeGreaterThanOrEqual(2);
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
