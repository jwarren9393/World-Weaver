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
  applySculptBrush,
  brushCellsToRadiusNorm,
  brushSliderToGridCells,
  composeRegionBounds,
  createDefaultTerrainRecipe,
  createEmptySculptMask,
  cropSculptMask,
  decodeSculptMask,
  deleteMapTerrainRecipe,
  encodeSculptMask,
  generateTerrainField,
  getOrientationMeta,
  hasSculptMaskEdits,
  loadMapTerrainRecipe,
  normalizeRegionBounds,
  saveMapTerrainRecipe,
  TERRAIN_STYLES,
  TERRAIN_TEMPLATES,
  terrainRecipeKvKey,
  type TerrainStyleId,
  type TerrainTemplateId,
} from '../src/modules/atlas/proceduralTerrain';
import { createMap, deleteMap } from '../src/modules/atlas/repository';

describe('Offline Procedural Terrain Studio Engine & Recipe Persistence', () => {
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

    const now = Date.now();
    memDb
      .prepare(
        `INSERT INTO worlds (id, name, tagline, genre_tone, world_spine, art_style_prompt, calendar_json, default_skin, created_at, updated_at)
         VALUES (?, ?, '', '', '', '', '{}', 'parchment', ?, ?)`,
      )
      .run('world-1', 'Aethelgard', now, now);
  });

  it('generates deterministic heightmaps and rivers for identical seeds and differs for new seeds', () => {
    const recipeA = createDefaultTerrainRecipe({
      seed: 'iron-coast-77',
      template: 'continents',
      orientation: 'landscape',
      sliders: { seaLevel: 46, roughness: 60, mountains: 65, moisture: 55, rivers: 70 },
    });

    const field1 = generateTerrainField(recipeA);
    const field2 = generateTerrainField(recipeA);

    expect(field1.width).toBe(256);
    expect(field1.height).toBe(160);
    expect(Array.from(field1.elevation)).toEqual(Array.from(field2.elevation));
    expect(Array.from(field1.moisture)).toEqual(Array.from(field2.moisture));
    expect(field1.rivers).toEqual(field2.rivers);

    const recipeB = { ...recipeA, seed: 'obsidian-bay-99' };
    const fieldB = generateTerrainField(recipeB);
    let diffCount = 0;
    for (let i = 0; i < field1.elevation.length; i++) {
      if (Math.abs(field1.elevation[i]! - fieldB.elevation[i]!) > 0.01) {
        diffCount += 1;
      }
    }
    expect(diffCount).toBeGreaterThan(field1.elevation.length * 0.5);
  });

  it('resolves all 7 landmass templates and 5 offline styles with valid normalized elevation bounds', () => {
    const expectedTemplates: TerrainTemplateId[] = [
      'island',
      'volcano-island',
      'continents',
      'archipelago',
      'peninsula',
      'inland-sea',
      'twin-continents',
    ];
    expect(TERRAIN_TEMPLATES.map((t) => t.id)).toEqual(expectedTemplates);

    const expectedStyles: TerrainStyleId[] = [
      'parchment-ink',
      'biome-atlas',
      'bw-line-art',
      'topographic',
      'tactical-blueprint',
    ];
    expect(TERRAIN_STYLES.map((s) => s.id)).toEqual(expectedStyles);

    for (const tpl of TERRAIN_TEMPLATES) {
      const recipe = createDefaultTerrainRecipe({
        seed: `tpl-${tpl.id}`,
        template: tpl.id,
        orientation: 'landscape',
      });
      const field = generateTerrainField(recipe);
      let minE = Infinity;
      let maxE = -Infinity;
      let minM = Infinity;
      let maxM = -Infinity;
      let landCells = 0;
      let waterCells = 0;

      for (let i = 0; i < field.elevation.length; i++) {
        const e = field.elevation[i]!;
        const m = field.moisture[i]!;
        if (e < minE) minE = e;
        if (e > maxE) maxE = e;
        if (m < minM) minM = m;
        if (m > maxM) maxM = m;
        if (field.waterMask[i] === 1) waterCells++;
        else landCells++;
      }

      // Every template should produce valid [0, 1] bounds and both land and water with meaningful relief
      expect(minE).toBeGreaterThanOrEqual(0);
      expect(maxE).toBeLessThanOrEqual(1);
      expect(minM).toBeGreaterThanOrEqual(0);
      expect(maxM).toBeLessThanOrEqual(1);
      expect(maxE - minE).toBeGreaterThan(0.2);
      expect(landCells).toBeGreaterThan(100);
      expect(waterCells).toBeGreaterThan(100);
    }
  });

  it('applies all 4 sculpt brushes predictably and keeps mask values clamped', () => {
    const orient = getOrientationMeta('landscape');
    const mask = createEmptySculptMask(orient.gridWidth, orient.gridHeight);
    expect(hasSculptMaskEdits(mask)).toBe(false);

    const centerIdx = Math.floor(orient.gridHeight / 2) * orient.gridWidth + Math.floor(orient.gridWidth / 2);

    // 1. Raise Land increases elevation at target
    applySculptBrush(mask, 0.5, 0.5, 'raise-land', 0.1, 0.4);
    expect(hasSculptMaskEdits(mask)).toBe(true);
    expect(mask.elevation[centerIdx]!).toBeGreaterThan(0.2);

    // 2. Raise Peak pushes elevation higher and clamps at 1
    for (let i = 0; i < 10; i++) {
      applySculptBrush(mask, 0.5, 0.5, 'raise-peak', 0.08, 0.4);
    }
    expect(mask.elevation[centerIdx]!).toBeLessThanOrEqual(1);
    expect(mask.elevation[centerIdx]!).toBeGreaterThan(0.8);

    // 3. Paint Forest increases forest mask and clamps at 1
    for (let i = 0; i < 10; i++) {
      applySculptBrush(mask, 0.25, 0.25, 'paint-forest', 0.08, 0.4);
    }
    const forestIdx = Math.floor(orient.gridHeight * 0.25) * orient.gridWidth + Math.floor(orient.gridWidth * 0.25);
    expect(mask.forest[forestIdx]!).toBeGreaterThan(0.7);
    expect(mask.forest[forestIdx]!).toBeLessThanOrEqual(1);

    // 4. Carve Water lowers elevation and clamps at -1
    for (let i = 0; i < 15; i++) {
      applySculptBrush(mask, 0.75, 0.75, 'carve-water', 0.1, 0.4);
    }
    const waterIdx = Math.floor(orient.gridHeight * 0.75) * orient.gridWidth + Math.floor(orient.gridWidth * 0.75);
    expect(mask.elevation[waterIdx]!).toBeLessThan(-0.7);
    expect(mask.elevation[waterIdx]!).toBeGreaterThanOrEqual(-1);

    // Verify sculpt mask influences generated terrain field
    const recipe = createDefaultTerrainRecipe({ seed: 'sculpt-test', template: 'island' });
    const baseField = generateTerrainField(recipe);

    const raiseMask = createEmptySculptMask(orient.gridWidth, orient.gridHeight);
    applySculptBrush(raiseMask, 0.12, 0.5, 'raise-land', 0.12, 0.8);
    applySculptBrush(raiseMask, 0.5, 0.5, 'carve-water', 0.12, 0.8);
    const sculptedField = generateTerrainField(recipe, raiseMask);

    const oceanIdx = Math.floor(orient.gridHeight * 0.5) * orient.gridWidth + Math.floor(orient.gridWidth * 0.12);
    expect(sculptedField.elevation[oceanIdx]!).toBeGreaterThan(baseField.elevation[oceanIdx]!);
    expect(sculptedField.elevation[centerIdx]!).toBeLessThan(baseField.elevation[centerIdx]!);
  });

  it('round-trips terrain recipes (including encoded sculpt masks) via app_kv and cleans up on map delete', async () => {
    const map = await createMap({
      worldId: 'world-1',
      title: 'Procedural Realm',
      width: 1600,
      height: 1000,
    });

    const orient = getOrientationMeta('landscape');
    const mask = createEmptySculptMask(orient.gridWidth, orient.gridHeight);
    applySculptBrush(mask, 0.4, 0.6, 'raise-peak', 0.12, 0.5);
    applySculptBrush(mask, 0.2, 0.3, 'paint-forest', 0.1, 0.5);

    const recipe = createDefaultTerrainRecipe({
      seed: 'roundtrip-551',
      template: 'volcano-island',
      orientation: 'landscape',
      style: 'topographic',
      sliders: { seaLevel: 42, roughness: 72, mountains: 80, moisture: 35, rivers: 60 },
      sculptMask: encodeSculptMask(mask),
    });

    await saveMapTerrainRecipe(map.id, recipe);
    expect(terrainRecipeKvKey(map.id)).toBe(`map_terrain_recipe:${map.id}`);

    const loaded = await loadMapTerrainRecipe(map.id);
    expect(loaded).not.toBeNull();
    expect(loaded?.seed).toBe('roundtrip-551');
    expect(loaded?.template).toBe('volcano-island');
    expect(loaded?.style).toBe('topographic');
    expect(loaded?.sliders).toEqual(recipe.sliders);
    expect(loaded?.sculptMask).toBeTruthy();

    const decoded = decodeSculptMask(loaded?.sculptMask, orient.gridWidth, orient.gridHeight);
    expect(hasSculptMaskEdits(decoded)).toBe(true);

    // Deleting the map also cleans up its app_kv recipe
    await deleteMap(map.id);
    const afterDelete = await loadMapTerrainRecipe(map.id);
    expect(afterDelete).toBeNull();

    // Direct helper delete also works cleanly
    await saveMapTerrainRecipe('temp-map', recipe);
    await deleteMapTerrainRecipe('temp-map');
    expect(await loadMapTerrainRecipe('temp-map')).toBeNull();
  });

  it('produces curved non-horizontal rivers, distinct template silhouettes, and open lowlands at default settings', () => {
    // 1. skipRivers omits river tracing cleanly during mid-drag sculpting
    const riverRecipe = createDefaultTerrainRecipe({
      seed: 'river-check-42',
      template: 'continents',
      sliders: { seaLevel: 46, roughness: 55, mountains: 60, moisture: 55, rivers: 80 },
    });
    expect(generateTerrainField(riverRecipe, null, { skipRivers: true }).rivers).toHaveLength(0);

    const riverField = generateTerrainField(riverRecipe);
    expect(riverField.rivers.length).toBeGreaterThan(0);
    for (const river of riverField.rivers) {
      expect(river.points.length).toBeGreaterThanOrEqual(10);
      const ys = river.points.map((p) => p.y);
      const ySpan = Math.max(...ys) - Math.min(...ys);
      const xs = river.points.map((p) => p.x);
      const xSpan = Math.max(...xs) - Math.min(...xs);
      // No dead-flat horizontal straight lines
      expect(Math.max(ySpan, 0.001)).toBeGreaterThan(0.008);
      // Rivers should be meaningful paths, not stubby orphan ticks
      expect(Math.hypot(xSpan, ySpan)).toBeGreaterThan(0.03);
      // Width tapers upward from headwaters to mouth
      expect(river.points[river.points.length - 1]!.width).toBeGreaterThan(river.points[0]!.width);
    }

    // 2. Templates produce distinct macro silhouettes
    const islandField = generateTerrainField(
      createDefaultTerrainRecipe({ seed: 'shape-1', template: 'island' }),
    );
    const inlandField = generateTerrainField(
      createDefaultTerrainRecipe({ seed: 'shape-1', template: 'inland-sea' }),
    );
    const twinField = generateTerrainField(
      createDefaultTerrainRecipe({ seed: 'shape-1', template: 'twin-continents' }),
    );

    const waterRatioInRect = (
      field: typeof islandField,
      u0: number,
      u1: number,
      v0: number,
      v1: number,
    ): number => {
      let total = 0;
      let water = 0;
      for (let y = Math.floor(v0 * field.height); y < Math.ceil(v1 * field.height); y++) {
        for (let x = Math.floor(u0 * field.width); x < Math.ceil(u1 * field.width); x++) {
          total++;
          if (field.waterMask[y * field.width + x] === 1) water++;
        }
      }
      return water / Math.max(1, total);
    };

    // Island center is mostly land; outer edge is mostly water
    expect(waterRatioInRect(islandField, 0.35, 0.65, 0.35, 0.65)).toBeLessThan(0.35);
    expect(waterRatioInRect(islandField, 0.0, 0.12, 0.0, 1.0)).toBeGreaterThan(0.8);

    // Inland Sea center has substantially more water than Island center
    expect(waterRatioInRect(inlandField, 0.38, 0.62, 0.38, 0.62)).toBeGreaterThan(0.6);

    // Twin Continents central strait has more water than west/east lobes
    const westWater = waterRatioInRect(twinField, 0.08, 0.35, 0.25, 0.75);
    const centerWater = waterRatioInRect(twinField, 0.44, 0.56, 0.15, 0.85);
    const eastWater = waterRatioInRect(twinField, 0.65, 0.92, 0.25, 0.75);
    expect(centerWater).toBeGreaterThan(westWater);
    expect(centerWater).toBeGreaterThan(eastWater);

    // 3. Default mountain settings leave 60%+ open lowland/plains space on land
    const defaultField = generateTerrainField(
      createDefaultTerrainRecipe({ seed: 'open-plains-9', template: 'island' }),
    );
    let landCells = 0;
    let lowlandCells = 0;
    for (let i = 0; i < defaultField.elevation.length; i++) {
      if (defaultField.waterMask[i] === 1) continue;
      landCells++;
      const landRel =
        (defaultField.elevation[i]! - defaultField.seaLevelNorm) /
        Math.max(0.05, 1 - defaultField.seaLevelNorm);
      if (landRel <= 0.6) lowlandCells++;
    }
    expect(landCells).toBeGreaterThan(0);
    expect(lowlandCells / landCells).toBeGreaterThanOrEqual(0.6);
  });

  it('projects regionBounds deterministically (including recursive child-of-child crop & sculpt mask)', () => {
    const parentRecipe = createDefaultTerrainRecipe({
      seed: 'nested-region-83',
      template: 'continents',
      orientation: 'landscape',
    });
    const parentField = generateTerrainField(parentRecipe, null, { skipRivers: true });

    // Crop exact [0.25..0.75, 0.25..0.75] quadrant
    const childBounds = composeRegionBounds(parentRecipe.regionBounds, {
      x0: 0.25,
      y0: 0.25,
      x1: 0.75,
      y1: 0.75,
    });
    expect(childBounds).toEqual({ x0: 0.25, y0: 0.25, x1: 0.75, y1: 0.75 });

    const childRecipe = createDefaultTerrainRecipe({
      ...parentRecipe,
      regionBounds: childBounds,
      parentMapId: 'parent-1',
    });
    const childField = generateTerrainField(childRecipe, null, {
      targetWidth: 129,
      targetHeight: 81,
      skipRivers: true,
    });

    // Compare exact shared sample points: child center (0.5, 0.5) == parent center (0.5, 0.5)
    // Use parent grid dimensions (256x160 -> indices 0..255, 0..159) via a matching 256x160 sample
    const childAtParentStep = generateTerrainField(childRecipe, null, {
      targetWidth: 129,
      targetHeight: 81,
      skipRivers: true,
    });
    const parentOdd = generateTerrainField(parentRecipe, null, {
      targetWidth: 257,
      targetHeight: 161,
      skipRivers: true,
    });
    // At odd grid (257x161), u = x/256, v = y/160.
    // Child at (129x81): localU = cx/128 -> u = 0.25 + (cx/128)*0.5 = (64 + cx)/256!
    for (let cy = 0; cy < 81; cy += 10) {
      for (let cx = 0; cx < 129; cx += 16) {
        const px = 64 + cx;
        const py = 40 + cy;
        const cElev = childAtParentStep.elevation[cy * 129 + cx]!;
        const pElev = parentOdd.elevation[py * 257 + px]!;
        expect(cElev).toBeCloseTo(pElev, 6);
      }
    }
    expect(childField.width).toBe(129);
    expect(parentField.width).toBe(256);

    // Recursive child-of-child crop: [0.2..0.6] inside [0.25..0.75] -> [0.35..0.55]
    const grandChildBounds = composeRegionBounds(childBounds, {
      x0: 0.2,
      y0: 0.2,
      x1: 0.6,
      y1: 0.6,
    });
    expect(grandChildBounds.x0).toBeCloseTo(0.35, 6);
    expect(grandChildBounds.y0).toBeCloseTo(0.35, 6);
    expect(grandChildBounds.x1).toBeCloseTo(0.55, 6);
    expect(grandChildBounds.y1).toBeCloseTo(0.55, 6);

    // Sculpt mask projection into cropped child
    const orient = getOrientationMeta('landscape');
    const parentMask = createEmptySculptMask(orient.gridWidth, orient.gridHeight);
    applySculptBrush(parentMask, 0.5, 0.5, 'raise-peak', 0.08, 0.9, 'hard');
    const croppedMask = cropSculptMask(
      parentMask,
      childBounds,
      orient.gridWidth,
      orient.gridHeight,
    );
    const centerIdx = Math.floor(orient.gridHeight / 2) * orient.gridWidth + Math.floor(orient.gridWidth / 2);
    expect(croppedMask.elevation[centerIdx]!).toBeGreaterThan(0.5);
  });

  it('samples high-resolution fields cleanly with bilinear sculpt mask interpolation', () => {
    const orient = getOrientationMeta('landscape');
    const recipe = createDefaultTerrainRecipe({
      seed: 'hi-res-1024',
      template: 'island',
      orientation: 'landscape',
    });
    const mask = createEmptySculptMask(orient.gridWidth, orient.gridHeight);
    applySculptBrush(mask, 0.5, 0.5, 'raise-peak', 0.06, 0.8, 'soft');

    const hiField = generateTerrainField(recipe, mask, {
      targetWidth: orient.previewWidth,
      targetHeight: orient.previewHeight,
      skipRivers: true,
    });
    expect(hiField.width).toBe(1024);
    expect(hiField.height).toBe(640);
    for (let i = 0; i < hiField.elevation.length; i += 17) {
      const e = hiField.elevation[i]!;
      const m = hiField.moisture[i]!;
      expect(Number.isFinite(e)).toBe(true);
      expect(Number.isFinite(m)).toBe(true);
      expect(e).toBeGreaterThanOrEqual(0);
      expect(e).toBeLessThanOrEqual(1);
      expect(m).toBeGreaterThanOrEqual(0);
      expect(m).toBeLessThanOrEqual(1);
    }

    const baseHi = generateTerrainField(recipe, null, {
      targetWidth: 512,
      targetHeight: 320,
      skipRivers: true,
    });
    const sculptedHi = generateTerrainField(recipe, mask, {
      targetWidth: 512,
      targetHeight: 320,
      skipRivers: true,
    });
    const midIdx = 160 * 512 + 256;
    expect(sculptedHi.elevation[midIdx]!).toBeGreaterThan(baseHi.elevation[midIdx]!);
  });

  it('supports non-linear fine brush sizing (1-2 cells) and soft vs. hard edge falloff', () => {
    // Non-linear curve: lower half stays fine-grained
    expect(brushSliderToGridCells(0)).toBeCloseTo(1.2, 2);
    expect(brushSliderToGridCells(25)).toBeLessThan(4);
    expect(brushSliderToGridCells(100)).toBeCloseTo(36, 1);

    const orient = getOrientationMeta('landscape');
    const fineMask = createEmptySculptMask(orient.gridWidth, orient.gridHeight);
    const tinyRadiusNorm = brushCellsToRadiusNorm(1.2, orient.gridHeight);
    applySculptBrush(fineMask, 0.5, 0.5, 'raise-land', tinyRadiusNorm, 0.5, 'soft');

    let mutatedCells = 0;
    for (let i = 0; i < fineMask.elevation.length; i++) {
      if (fineMask.elevation[i]! > 0.001) mutatedCells++;
    }
    expect(mutatedCells).toBeGreaterThan(0);
    expect(mutatedCells).toBeLessThanOrEqual(9);

    // Soft vs Hard edge falloff comparison at outer ring (~60% of radius)
    const softMask = createEmptySculptMask(100, 100);
    const hardMask = createEmptySculptMask(100, 100);
    applySculptBrush(softMask, 0.5, 0.5, 'raise-land', 0.1, 0.5, 'soft');
    applySculptBrush(hardMask, 0.5, 0.5, 'raise-land', 0.1, 0.5, 'hard');
    // At 6 pixels off-center (out of 10px radius), hard plateau should be full strength > soft
    const outerIdx = 50 * 100 + 56;
    expect(hardMask.elevation[outerIdx]!).toBeGreaterThan(softMask.elevation[outerIdx]!);
  });

  it('loads legacy v0.8.0-v0.8.2 recipes without regionBounds and round-trips v0.8.3 nested recipes', async () => {
    // Legacy payload without regionBounds or parentMapId
    const legacyPayload = JSON.stringify({
      version: 1,
      seed: 'legacy-123',
      template: 'island',
      orientation: 'square',
      style: 'biome-atlas',
      sliders: { seaLevel: 50, roughness: 50, mountains: 45, moisture: 60, rivers: 40 },
      sculptMask: null,
    });
    memDb
      .prepare('INSERT INTO app_kv (key, value, updated_at) VALUES (?, ?, ?);')
      .run(terrainRecipeKvKey('legacy-map'), legacyPayload, Date.now());

    const loadedLegacy = await loadMapTerrainRecipe('legacy-map');
    expect(loadedLegacy).not.toBeNull();
    expect(loadedLegacy?.seed).toBe('legacy-123');
    expect(loadedLegacy?.regionBounds).toBeUndefined();
    expect(loadedLegacy?.parentMapId).toBeUndefined();
    expect(normalizeRegionBounds(loadedLegacy?.regionBounds)).toEqual({
      x0: 0,
      y0: 0,
      x1: 1,
      y1: 1,
    });

    // v0.8.3 nested recipe round-trip
    const nestedRecipe = createDefaultTerrainRecipe({
      seed: 'child-456',
      template: 'archipelago',
      regionBounds: { x0: 0.2, y0: 0.3, x1: 0.6, y1: 0.7 },
      parentMapId: 'parent-map-1',
    });
    await saveMapTerrainRecipe('child-map-1', nestedRecipe);
    const loadedNested = await loadMapTerrainRecipe('child-map-1');
    expect(loadedNested?.regionBounds).toEqual({ x0: 0.2, y0: 0.3, x1: 0.6, y1: 0.7 });
    expect(loadedNested?.parentMapId).toBe('parent-map-1');
  });

  it('guards composeRegionBounds and cropSculptMask against tiny, edge, NaN, and empty-mask inputs', () => {
    // Degenerate / tiny / inverted / NaN crop rectangles normalize safely without NaN
    const tiny = composeRegionBounds({ x0: 0.2, y0: 0.2, x1: 0.8, y1: 0.8 }, {
      x0: 0.5,
      y0: 0.5,
      x1: 0.501,
      y1: 0.501,
    });
    expect(Number.isFinite(tiny.x0)).toBe(true);
    expect(Number.isFinite(tiny.y0)).toBe(true);
    expect(tiny.x1 - tiny.x0).toBeGreaterThan(0.01);
    expect(tiny.y1 - tiny.y0).toBeGreaterThan(0.01);

    const nanRect = normalizeRegionBounds({ x0: Number.NaN, y0: -5, x1: 2, y1: Number.POSITIVE_INFINITY });
    expect(nanRect).toEqual({ x0: 0, y0: 0, x1: 1, y1: 1 });

    // Empty mask returns empty mask of target size
    const emptyMask = createEmptySculptMask(64, 40);
    const croppedEmpty = cropSculptMask(emptyMask, { x0: 0.1, y0: 0.1, x1: 0.9, y1: 0.9 }, 32, 20);
    expect(croppedEmpty.width).toBe(32);
    expect(croppedEmpty.height).toBe(20);
    expect(hasSculptMaskEdits(croppedEmpty)).toBe(false);

    // Null/tiny edge target dimensions never crash or emit NaN
    const croppedNull = cropSculptMask(null, { x0: 0.2, y0: 0.2, x1: 0.8, y1: 0.8 }, 0, -5);
    expect(croppedNull.width).toBe(1);
    expect(croppedNull.height).toBe(1);
    expect(Number.isFinite(croppedNull.elevation[0]!)).toBe(true);

    // Tiny edge rect on populated mask yields finite values
    const mask = createEmptySculptMask(64, 40);
    applySculptBrush(mask, 0.99, 0.99, 'raise-peak', 0.15, 0.8, 'hard');
    const edgeCrop = cropSculptMask(mask, { x0: 0.95, y0: 0.95, x1: 1, y1: 1 }, 16, 10);
    for (let i = 0; i < edgeCrop.elevation.length; i++) {
      expect(Number.isFinite(edgeCrop.elevation[i]!)).toBe(true);
      expect(Number.isFinite(edgeCrop.forest[i]!)).toBe(true);
    }

    // Small valid crop box (0.03 normalized width, e.g., ~12–20 km bay on an Island map)
    // produces a genuinely zoomed-in, different terrain field from the full parent map
    const islandRecipe = createDefaultTerrainRecipe({
      seed: 'island-bay-crop',
      template: 'island',
      orientation: 'landscape',
    });
    const fullField = generateTerrainField(islandRecipe, null, { skipRivers: true });
    const smallBounds = composeRegionBounds(islandRecipe.regionBounds, {
      x0: 0.42,
      y0: 0.42,
      x1: 0.45,
      y1: 0.45,
    });
    expect(smallBounds.x1 - smallBounds.x0).toBeCloseTo(0.03, 5);
    const zoomedField = generateTerrainField(
      { ...islandRecipe, regionBounds: smallBounds },
      null,
      { skipRivers: true },
    );
    let diffs = 0;
    for (let i = 0; i < fullField.elevation.length; i += 13) {
      if (Math.abs(fullField.elevation[i]! - zoomedField.elevation[i]!) > 0.01) diffs++;
    }
    expect(diffs).toBeGreaterThan(50);
  });

  it('produces zero rivers when rivers slider is 0 and prevents duplicate visited cells / self-curling loops', () => {
    const zeroRiversRecipe = createDefaultTerrainRecipe({
      seed: 'no-rivers-84',
      template: 'continents',
      sliders: { seaLevel: 48, roughness: 55, mountains: 65, moisture: 55, rivers: 0 },
    });
    expect(generateTerrainField(zeroRiversRecipe).rivers).toEqual([]);

    const seeds = ['river-a', 'river-b', 'river-c', 'river-d'];
    for (const seed of seeds) {
      const field = generateTerrainField(
        createDefaultTerrainRecipe({
          seed,
          template: 'continents',
          sliders: { seaLevel: 46, roughness: 55, mountains: 68, moisture: 55, rivers: 90 },
        }),
      );
      for (const river of field.rivers) {
        const seen = new Set<string>();
        for (const pt of river.points) {
          expect(Number.isFinite(pt.x)).toBe(true);
          expect(Number.isFinite(pt.y)).toBe(true);
          const key = `${pt.x.toFixed(5)},${pt.y.toFixed(5)}`;
          expect(seen.has(key)).toBe(false);
          seen.add(key);
        }
        // Check net displacement vs path length so no awkward tight curled loops slip through
        let pathLen = 0;
        for (let i = 1; i < river.points.length; i++) {
          pathLen += Math.hypot(
            river.points[i]!.x - river.points[i - 1]!.x,
            river.points[i]!.y - river.points[i - 1]!.y,
          );
        }
        const netDisp = Math.hypot(
          river.points[river.points.length - 1]!.x - river.points[0]!.x,
          river.points[river.points.length - 1]!.y - river.points[0]!.y,
        );
        expect(netDisp / Math.max(1e-6, pathLen)).toBeGreaterThan(0.22);
      }
    }
  });
});
