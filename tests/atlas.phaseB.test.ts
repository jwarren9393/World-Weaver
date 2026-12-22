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
  createEmptyOverlayMeta,
  deleteMapOverlayMeta,
  formatEntitySummary,
  getPinMeta,
  getStrokeMeta,
  isZoomTierVisible,
  loadMapOverlayMeta,
  overlayMetaKvKey,
  parseOverlayMeta,
  removePinMeta,
  removeStrokeMeta,
  saveMapOverlayMeta,
  setPinMeta,
  setStrokeMeta,
  ZOOM_TIER_THRESHOLDS,
} from '../src/modules/atlas/atlasMetadata';
import { defaultLayerKindForTool } from '../src/modules/atlas/geometry';
import {
  createMap,
  createMapStroke,
  deleteMap,
  listMapLayers,
  listMapStrokes,
} from '../src/modules/atlas/repository';
import {
  getLabelPresetDef,
  getStampDef,
  LABEL_PRESETS,
  LABEL_SIZE_PX,
  STAMP_DEFS,
  STAMP_KINDS,
  STAMP_SIZE_PX,
} from '../src/modules/atlas/stamps';

describe('Atlas Phase B — Zoom Tiers, Overlay Metadata, Stamps, Labels & Region Cards', () => {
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
    memDb
      .prepare(
        `INSERT INTO timeline_branches (id, world_id, name, status, created_at)
         VALUES (?, ?, 'Main Canon', 'canon', ?)`,
      )
      .run('branch-main', 'world-1', now);
  });

  it('evaluates fitScale-relative zoom tier visibility thresholds accurately and respects the showAll override', () => {
    // Always & world are visible even when deeply zoomed out
    expect(isZoomTierVisible(undefined, 0.25, false)).toBe(true);
    expect(isZoomTierVisible('always', 0.25, false)).toBe(true);
    expect(isZoomTierVisible('world', 0.35, false)).toBe(true);

    // Region appears at or above threshold (1.25x fitScale)
    expect(isZoomTierVisible('region', ZOOM_TIER_THRESHOLDS.region - 0.05, false)).toBe(false);
    expect(isZoomTierVisible('region', ZOOM_TIER_THRESHOLDS.region, false)).toBe(true);
    expect(isZoomTierVisible('region', 1.6, false)).toBe(true);

    // Local appears at or above threshold (2.2x fitScale)
    expect(isZoomTierVisible('local', 1.0, false)).toBe(false);
    expect(isZoomTierVisible('local', ZOOM_TIER_THRESHOLDS.local - 0.05, false)).toBe(false);
    expect(isZoomTierVisible('local', ZOOM_TIER_THRESHOLDS.local, false)).toBe(true);
    expect(isZoomTierVisible('local', 3.0, false)).toBe(true);

    // Respects non-1 fitScale (e.g. large 2048x1280 map fitted at 0.45x)
    expect(isZoomTierVisible('region', 0.45 * 1.2, false, 0.45)).toBe(false);
    expect(isZoomTierVisible('region', 0.45 * 1.25, false, 0.45)).toBe(true);
    expect(isZoomTierVisible('local', 0.45 * 2.1, false, 0.45)).toBe(false);
    expect(isZoomTierVisible('local', 0.45 * 2.2, false, 0.45)).toBe(true);

    // All Zoom Tiers override shows everything at any zoom level
    expect(isZoomTierVisible('region', 0.25, true)).toBe(true);
    expect(isZoomTierVisible('local', 0.25, true)).toBe(true);
  });

  it('preserves explicit always zoomTier on CoW overrides so inherited parent tier is overridden (F-34)', () => {
    let meta = createEmptyOverlayMeta();
    meta = setPinMeta(meta, 'pin-parent', { zoomTier: 'local' });
    meta = setPinMeta(meta, 'pin-child', { zoomTier: 'always' }, true);
    expect(meta.pins['pin-child']).toEqual({ zoomTier: 'always' });

    meta = setStrokeMeta(meta, 'stroke-parent', { zoomTier: 'region' });
    meta = setStrokeMeta(meta, 'stroke-child', { zoomTier: 'always' }, 'stroke-parent');
    expect(meta.strokes['stroke-child']).toEqual({ zoomTier: 'always' });
  });

  it('persists, reloads, deletes, and cleans up overlay metadata via app_kv without secret prefixes', async () => {
    const map = await createMap({ worldId: 'world-1', title: 'Shattered Coast' });
    const key = overlayMetaKvKey(map.id);

    expect(key).toBe(`map_overlay_meta:${map.id}`);
    expect(key.startsWith('ww_secret_')).toBe(false);

    let meta = createEmptyOverlayMeta();
    meta = setPinMeta(meta, 'pin-1', { zoomTier: 'local' });
    meta = setPinMeta(meta, 'pin-2', { zoomTier: 'always' }); // redundant default omitted
    meta = setStrokeMeta(meta, 'stroke-region', {
      entityId: 'ent-kingdom',
      zoomTier: 'world',
    });
    meta = setStrokeMeta(meta, 'stroke-stamp', {
      kind: 'stamp',
      stampKind: 'volcano',
      stampSize: 'l',
      zoomTier: 'region',
    });
    meta = setStrokeMeta(meta, 'stroke-label', {
      kind: 'label',
      labelPreset: 'ocean',
      labelSize: 'm',
      labelRotation: -20,
      zoomTier: 'world',
    });

    await saveMapOverlayMeta(map.id, meta);

    const loaded = await loadMapOverlayMeta(map.id);
    expect(loaded.version).toBe(1);
    expect(getPinMeta(loaded, 'pin-1')?.zoomTier).toBe('local');
    expect(getPinMeta(loaded, 'pin-2')).toBeUndefined();
    expect(getStrokeMeta(loaded, 'stroke-region')).toEqual({
      entityId: 'ent-kingdom',
      zoomTier: 'world',
    });
    expect(getStrokeMeta(loaded, 'stroke-stamp')).toEqual({
      kind: 'stamp',
      stampKind: 'volcano',
      stampSize: 'l',
      zoomTier: 'region',
    });
    expect(getStrokeMeta(loaded, 'stroke-label')).toEqual({
      kind: 'label',
      labelPreset: 'ocean',
      labelSize: 'm',
      labelRotation: -20,
      zoomTier: 'world',
    });

    // Verify CoW fallback resolves parent stroke/pin metadata when child branch overrides
    expect(getPinMeta(loaded, 'pin-1-override', 'pin-1')?.zoomTier).toBe('local');
    expect(getStrokeMeta(loaded, 'stroke-region-override', 'stroke-region')?.entityId).toBe(
      'ent-kingdom',
    );

    // Verify immutable remove helpers
    const pruned = removeStrokeMeta(removePinMeta(loaded, 'pin-1'), 'stroke-stamp');
    expect(getPinMeta(pruned, 'pin-1')).toBeUndefined();
    expect(getStrokeMeta(pruned, 'stroke-stamp')).toBeUndefined();

    // Deleting the map automatically removes its overlay metadata row
    await deleteMap(map.id);
    const afterDelete = memDb.prepare('SELECT value FROM app_kv WHERE key = ?').get(key);
    expect(afterDelete).toBeUndefined();

    // Explicit delete helper works cleanly on missing keys
    await expect(deleteMapOverlayMeta(map.id)).resolves.toBeUndefined();
  });

  it('sanitizes invalid overlay metadata JSON safely', () => {
    expect(parseOverlayMeta('')).toEqual({ version: 1, pins: {}, strokes: {} });
    expect(parseOverlayMeta('{bad json')).toEqual({ version: 1, pins: {}, strokes: {} });
    const sanitized = parseOverlayMeta({
      version: 1,
      pins: { p1: { zoomTier: 'invalid-tier' }, p2: { zoomTier: 'region' } },
      strokes: {
        s1: { kind: 'stamp', stampKind: 'mountain', stampSize: 'xl', labelRotation: 999 },
      },
    });
    expect(sanitized.pins['p1']).toBeUndefined();
    expect(sanitized.pins['p2']?.zoomTier).toBe('region');
    expect(sanitized.strokes['s1']).toEqual({
      kind: 'stamp',
      stampKind: 'mountain',
      labelRotation: 90,
    });
  });

  it('validates all 18 cartography stamps (fantasy and modern), 3 label typography presets, and tool layers', () => {
    const expectedStamps = [
      'mountain',
      'peaks',
      'volcano',
      'forest-pine',
      'forest-deciduous',
      'city-walled',
      'town',
      'castle',
      'ruins',
      'port',
      'compass-rose',
      'danger',
      'building',
      'transit',
      'airport',
      'park',
      'industrial',
      'hospital',
    ];
    expect(STAMP_DEFS).toHaveLength(18);
    expect(STAMP_KINDS).toEqual(expectedStamps);
    for (const kind of STAMP_KINDS) {
      const def = getStampDef(kind);
      expect(def.id).toBe(kind);
      expect(def.label.length).toBeGreaterThan(0);
    }
    expect(STAMP_SIZE_PX.s).toBeLessThan(STAMP_SIZE_PX.m);
    expect(STAMP_SIZE_PX.m).toBeLessThan(STAMP_SIZE_PX.l);

    expect(LABEL_PRESETS).toHaveLength(3);
    expect(getLabelPresetDef('ocean').italic).toBe(true);
    expect(getLabelPresetDef('region').uppercase).toBe(true);
    expect(getLabelPresetDef('settlement').defaultZoomTier).toBe('local');
    expect(LABEL_SIZE_PX.s).toBeLessThan(LABEL_SIZE_PX.m);
    expect(LABEL_SIZE_PX.m).toBeLessThan(LABEL_SIZE_PX.l);

    expect(defaultLayerKindForTool('stamp')).toBe('annotations');
    expect(defaultLayerKindForTool('label')).toBe('annotations');
  });

  it('links a Region polygon to a Wiki entity without altering stroke geometry and summarizes cleanly', async () => {
    const map = await createMap({ worldId: 'world-1', title: 'Northern Reach' });
    const layers = await listMapLayers(map.id);
    const bordersLayer = layers.find((l) => l.kind === 'borders')!;
    const pts = [
      { x: 0.1, y: 0.2 },
      { x: 0.4, y: 0.2 },
      { x: 0.3, y: 0.5 },
    ];
    const stroke = await createMapStroke({
      mapId: map.id,
      layerId: bordersLayer.id,
      branchId: 'branch-main',
      tool: 'polygon',
      color: '#2b5b84',
      strokeWidth: 3,
      fillOpacity: 0.25,
      points: pts,
      label: 'Frostmarch',
    });

    const meta = setStrokeMeta(createEmptyOverlayMeta(), stroke.id, {
      entityId: 'ent-frostmarch',
      zoomTier: 'world',
    });
    await saveMapOverlayMeta(map.id, meta);

    const strokes = await listMapStrokes(map.id, 'branch-main');
    expect(strokes).toHaveLength(1);
    expect(strokes[0]?.points).toEqual(pts);
    expect(strokes[0]?.label).toBe('Frostmarch');

    const loadedMeta = await loadMapOverlayMeta(map.id);
    expect(getStrokeMeta(loadedMeta, stroke.id)?.entityId).toBe('ent-frostmarch');

    // Summary helper prefers explicit summary, otherwise extracts first 2 sentences of body
    expect(
      formatEntitySummary({
        summary: 'A frozen borderland ruled by jarls.',
        body: 'Ignored body sentence one. Ignored two. Ignored three.',
      }),
    ).toBe('A frozen borderland ruled by jarls.');
    expect(
      formatEntitySummary({
        summary: '',
        body: 'First sentence. Second sentence! Third sentence should not appear.',
      }),
    ).toBe('First sentence. Second sentence!');
  });
});
