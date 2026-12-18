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

import { upsertMediaAssetRecord } from '../src/modules/entities';
import {
  createMap,
  listMapLayers,
  listMaps,
  updateMap,
} from '../src/modules/atlas/repository';
import {
  buildSketchMapPrompt,
  computeExportDimensions,
  describeNormalizedPosition,
} from '../src/modules/atlas/sketchRender';
import type { MapLayerRecord, MapPinRecord, MapStrokeRecord } from '../src/modules/atlas/types';

describe('Atlas Sketch-to-Map helpers & non-destructive saving', () => {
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
      .run('world-1', 'Shattered Reach', now, now);
    memDb
      .prepare(
        `INSERT INTO timeline_branches (id, world_id, name, parent_branch_id, fork_date_order, status, summary, created_at)
         VALUES (?, ?, 'Main Canon', NULL, 0, 'canon', '', ?)`,
      )
      .run('branch-canon', 'world-1', now);
  });

  it('builds a structured cartography prompt from visible strokes, layers, and pins', () => {
    const layers: MapLayerRecord[] = [
      {
        id: 'layer-terrain',
        mapId: 'map-1',
        name: 'Terrain',
        kind: 'borders',
        visibleDefault: true,
        eraFilterId: null,
      },
      {
        id: 'layer-hidden',
        mapId: 'map-1',
        name: 'GM Secrets',
        kind: 'annotations',
        visibleDefault: false,
        eraFilterId: null,
      },
    ];

    const strokes: MapStrokeRecord[] = [
      {
        id: 'stroke-1',
        mapId: 'map-1',
        layerId: 'layer-terrain',
        branchId: 'branch-canon',
        overridesStrokeId: null,
        isDeleted: false,
        tool: 'polyline',
        color: '#2d3748',
        strokeWidth: 4,
        fillOpacity: 0,
        label: 'Ironspine Mountains',
        points: [
          { x: 0.15, y: 0.2 },
          { x: 0.25, y: 0.25 },
        ],
        validFromOrder: null,
        validToOrder: null,
      },
      {
        id: 'stroke-hidden',
        mapId: 'map-1',
        layerId: 'layer-hidden',
        branchId: 'branch-canon',
        overridesStrokeId: null,
        isDeleted: false,
        tool: 'freehand',
        color: '#000',
        strokeWidth: 2,
        fillOpacity: 0,
        label: 'Secret Tunnel',
        points: [
          { x: 0.5, y: 0.5 },
          { x: 0.6, y: 0.6 },
        ],
        validFromOrder: null,
        validToOrder: null,
      },
    ];

    const pins: MapPinRecord[] = [
      {
        id: 'pin-1',
        mapId: 'map-1',
        layerId: 'layer-terrain',
        branchId: 'branch-canon',
        overridesPinId: null,
        isDeleted: false,
        entityId: null,
        linkedChildMapId: null,
        label: 'Port Cinder',
        icon: 'port',
        xNorm: 0.85,
        yNorm: 0.8,
        validFromOrder: null,
        validToOrder: null,
      },
    ];

    const prompt = buildSketchMapPrompt({
      mapTitle: 'Western Coast',
      worldName: 'Shattered Reach',
      worldArtStylePrompt: 'sepia ink & vellum',
      genreTone: 'Gaslamp noir',
      stylePresetId: 'tolkien-parchment',
      adherence: 'tight',
      layers,
      strokes,
      pins,
    });

    expect(prompt).toContain('Western Coast');
    expect(prompt).toContain('sepia ink & vellum');
    expect(prompt).toContain('"Ironspine Mountains" (polyline on Terrain (borders) layer, near top-left)');
    expect(prompt).toContain('Port Cinder (port marker, at bottom-right)');
    expect(prompt).not.toContain('Secret Tunnel');
    expect(describeNormalizedPosition(0.5, 0.5)).toBe('center');
    expect(computeExportDimensions(1600, 1000, 1024)).toEqual({ width: 1024, height: 640 });
  });

  it('saves rendered maps non-destructively without overwriting the original sketch or its media asset', async () => {
    await upsertMediaAssetRecord({
      id: 'media-sketch',
      worldId: 'world-1',
      kind: 'map',
      mimeType: 'image/png',
      byteSize: 1200,
      opfsPath: '/media/sketch.png',
      thumbMediaId: null,
      width: 1600,
      height: 1000,
    });
    await upsertMediaAssetRecord({
      id: 'media-rendered',
      worldId: 'world-1',
      kind: 'map',
      mimeType: 'image/png',
      byteSize: 2400,
      opfsPath: '/media/rendered.png',
      thumbMediaId: null,
      width: 1024,
      height: 640,
      promptUsed: '2D antique parchment cartography',
    });

    const sketchMap = await createMap({
      worldId: 'world-1',
      title: 'Rough Continent',
      baseMediaId: 'media-sketch',
      width: 1600,
      height: 1000,
    });

    // Option A: Create as New Map
    const renderedMap = await createMap({
      worldId: 'world-1',
      title: `${sketchMap.title} — Rendered`,
      parentMapId: sketchMap.parentMapId,
      baseMediaId: 'media-rendered',
      width: 1024,
      height: 640,
    });

    const allMaps = await listMaps('world-1');
    expect(allMaps).toHaveLength(2);
    expect(allMaps.find((m) => m.id === sketchMap.id)?.baseMediaId).toBe('media-sketch');
    expect(allMaps.find((m) => m.id === renderedMap.id)?.baseMediaId).toBe('media-rendered');

    // Option B: Apply as Base Image still preserves original sketch asset in media_assets
    const updated = await updateMap(sketchMap.id, { baseMediaId: 'media-rendered' });
    expect(updated?.baseMediaId).toBe('media-rendered');
    const layers = await listMapLayers(sketchMap.id);
    expect(layers.length).toBeGreaterThan(0);

    const assets = memDb.prepare(`SELECT id FROM media_assets WHERE world_id = 'world-1'`).all();
    expect(assets).toHaveLength(2);
  });
});
