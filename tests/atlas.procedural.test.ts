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
  createDefaultTerrainRecipe,
  createEmptySculptMask,
  decodeSculptMask,
  deleteMapTerrainRecipe,
  encodeSculptMask,
  generateTerrainField,
  getOrientationMeta,
  hasSculptMaskEdits,
  loadMapTerrainRecipe,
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
});
