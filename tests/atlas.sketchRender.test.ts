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
  buildBaseMapPrompt,
  buildMapImageGenerationRequest,
  buildSketchMapPrompt,
  computeExportDimensions,
  describeNormalizedPosition,
  filterVisibleSketchPins,
  filterVisibleSketchStrokes,
  MAP_SCALE_OPTIONS,
  MAP_STYLE_PRESETS,
  selectMapImageSizing,
  TEXT_FREE_MAP_INSTRUCTION,
  type MapStylePresetId,
} from '../src/modules/atlas/sketchRender';
import type { MapLayerRecord, MapPinRecord, MapStrokeRecord } from '../src/modules/atlas/types';

function makeFixtureData(): {
  layers: MapLayerRecord[];
  strokes: MapStrokeRecord[];
  pins: MapPinRecord[];
} {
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
    {
      id: 'stroke-ruler',
      mapId: 'map-1',
      layerId: 'layer-terrain',
      branchId: 'branch-canon',
      overridesStrokeId: null,
      isDeleted: false,
      tool: 'ruler',
      color: '#b45309',
      strokeWidth: 2,
      fillOpacity: 0,
      label: 'Distance check',
      points: [
        { x: 0.1, y: 0.1 },
        { x: 0.9, y: 0.1 },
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
    {
      id: 'pin-hidden',
      mapId: 'map-1',
      layerId: 'layer-hidden',
      branchId: 'branch-canon',
      overridesPinId: null,
      isDeleted: false,
      entityId: null,
      linkedChildMapId: null,
      label: 'Hidden Vault',
      icon: 'skull',
      xNorm: 0.4,
      yNorm: 0.4,
      validFromOrder: null,
      validToOrder: null,
    },
  ];

  return { layers, strokes, pins };
}

describe('Atlas Map Generation (From Scratch + Sketch-to-Map) & non-destructive saving', () => {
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

  it('exposes all 10 genre-diverse top-down map style presets', () => {
    const expectedIds: MapStylePresetId[] = [
      'world-default',
      'tolkien-parchment',
      'hand-drawn',
      'painted-fantasy',
      'bw-line-art',
      'medieval-political',
      'modern-roadmap',
      'realistic-terrain',
      'post-apocalyptic',
      'tactical-scifi',
    ];

    const ids = MAP_STYLE_PRESETS.map((p) => p.id);
    expect(ids).toEqual(expectedIds);

    for (const preset of MAP_STYLE_PRESETS) {
      expect(preset.label.trim().length).toBeGreaterThan(0);
      expect(preset.prompt.toLowerCase()).toContain('top-down');
      const prompt = buildBaseMapPrompt({
        mapTitle: 'Test Map',
        worldName: 'Test World',
        stylePresetId: preset.id,
        geographyPrompt: 'Twin bays with a wooded peninsula',
      });
      expect(prompt).toContain(preset.prompt);
    }
  });

  it('builds sketch prompts with textFree default ON (omits title) and toggleable OFF (includes title)', () => {
    const { layers, strokes, pins } = makeFixtureData();

    const defaultPrompt = buildSketchMapPrompt({
      mapTitle: 'Western Coast',
      worldName: 'Shattered Reach',
      worldArtStylePrompt: 'sepia ink & vellum',
      genreTone: 'Gaslamp noir',
      stylePresetId: 'tolkien-parchment',
      adherence: 'tight',
      layers,
      strokes,
      pins,
      includePinMarkers: true,
    });

    expect(defaultPrompt).not.toContain('titled "Western Coast"');
    expect(defaultPrompt).not.toContain('Western Coast');
    expect(defaultPrompt).not.toContain('Shattered Reach');
    expect(defaultPrompt).toContain(TEXT_FREE_MAP_INSTRUCTION);
    expect(defaultPrompt.toLowerCase()).toContain('flat orthographic nadir 2d cartography');
    expect(defaultPrompt).not.toContain('No text, no labels');
    expect(defaultPrompt).toContain('sepia ink & vellum');
    expect(defaultPrompt).toContain('Subtle circular guide dots');
    expect(defaultPrompt).toContain('"Ironspine Mountains" (polyline on Terrain (borders) layer, near top-left)');
    expect(defaultPrompt).toContain('Port Cinder (port marker, at bottom-right)');
    expect(defaultPrompt).not.toContain('Secret Tunnel');
    expect(defaultPrompt).not.toContain('Hidden Vault');
    expect(defaultPrompt).not.toContain('Distance check');
    expect(describeNormalizedPosition(0.5, 0.5)).toBe('center');
    expect(computeExportDimensions(1600, 1000, 1024)).toEqual({ width: 1024, height: 640 });

    const labeledPrompt = buildSketchMapPrompt({
      mapTitle: 'Western Coast',
      worldName: 'Shattered Reach',
      stylePresetId: 'bw-line-art',
      adherence: 'balanced',
      layers,
      strokes,
      pins,
      textFree: false,
    });

    expect(labeledPrompt).toContain('titled "Western Coast"');
    expect(labeledPrompt).toContain('for the world "Shattered Reach"');
    expect(labeledPrompt).not.toContain(TEXT_FREE_MAP_INSTRUCTION);
  });

  it('builds clean text-to-image base map prompts from scratch without leaking worldName when textFree is ON', () => {
    const prompt = buildBaseMapPrompt({
      mapTitle: 'Ember Archipelago',
      worldName: 'Paradise',
      worldArtStylePrompt: 'muted ink and watercolor',
      genreTone: 'Maritime mystery',
      stylePresetId: 'tolkien-parchment',
      scaleHint: 'region',
      geographyPrompt: 'Island archipelago with a central volcano and two sheltered coastal bays',
      customInstructions: 'Shallow turquoise reefs around the outer islands',
    });

    const regionScale = MAP_SCALE_OPTIONS.find((s) => s.id === 'region')!;
    expect(prompt).not.toContain('Ember Archipelago');
    expect(prompt).not.toContain('Paradise');
    expect(prompt).not.toContain('No 3D perspective tilt');
    expect(prompt).not.toContain('No text, no labels');
    expect(prompt.toLowerCase()).toContain('flat orthographic nadir 2d cartography');
    expect(prompt.toLowerCase()).toContain('fictional abstract landmass, empty ocean, flat overhead map');
    expect(prompt).toContain(regionScale.prompt);
    expect(prompt).toContain('Island archipelago with a central volcano and two sheltered coastal bays');
    expect(prompt).toContain('muted ink and watercolor');
    expect(prompt).toContain('Maritime mystery');
    expect(prompt).toContain('Shallow turquoise reefs around the outer islands');
    expect(prompt).toContain(TEXT_FREE_MAP_INSTRUCTION);

    const titledScratch = buildBaseMapPrompt({
      mapTitle: 'Ember Archipelago',
      worldName: 'Shattered Reach',
      stylePresetId: 'modern-roadmap',
      geographyPrompt: 'Harbor city grid with three bridges',
      textFree: false,
    });

    expect(titledScratch).toContain('titled "Ember Archipelago"');
    expect(titledScratch).toContain('for the world "Shattered Reach"');
    expect(titledScratch).not.toContain(TEXT_FREE_MAP_INSTRUCTION);
  });

  it('respects all-layers-hidden without leaking strokes or pins into flattened sketches', () => {
    const { layers, strokes, pins } = makeFixtureData();

    // Mixed visibility: only terrain layer visible, ruler excluded
    expect(filterVisibleSketchStrokes(layers, strokes).map((s) => s.id)).toEqual(['stroke-1']);
    expect(filterVisibleSketchPins(layers, pins).map((p) => p.id)).toEqual(['pin-1']);

    // All layers hidden: must draw ZERO strokes and ZERO pins (regression for size === 0 bug)
    const allHidden = layers.map((l) => ({ ...l, visibleDefault: false }));
    expect(filterVisibleSketchStrokes(allHidden, strokes)).toEqual([]);
    expect(filterVisibleSketchPins(allHidden, pins)).toEqual([]);

    // Empty layers array fallback: still excludes rulers
    expect(filterVisibleSketchStrokes([], strokes).map((s) => s.id)).toEqual([
      'stroke-1',
      'stroke-hidden',
    ]);
    expect(filterVisibleSketchPins([], pins).map((p) => p.id)).toEqual(['pin-1', 'pin-hidden']);
  });

  it('omits Img2Img parameters in From Scratch mode and includes them in Render Sketch mode', () => {
    const openRouterTextModel = {
      id: 'vendor/txt-only-map',
      name: 'Text Map Model',
      provider: 'openrouter' as const,
      isPaid: true,
      supportsImageToImage: false,
      supportedParameters: ['aspect_ratio', 'resolution'],
      aspectRatios: ['16:9', '1:1', '9:16'],
    };

    const scratchReq = buildMapImageGenerationRequest({
      mode: 'scratch',
      prompt: 'Clean top-down archipelago',
      modelId: openRouterTextModel.id,
      model: openRouterTextModel,
      targetWidth: 1600,
      targetHeight: 1000,
      sketchDataUrl: 'data:image/png;base64,AAA=',
      strength: 0.65,
    });

    expect(scratchReq.imageDataUrl).toBeUndefined();
    expect(scratchReq.strength).toBeUndefined();
    expect(scratchReq.supportsImageToImage).toBeUndefined();
    expect(scratchReq.inputModalities).toBeUndefined();
    expect(scratchReq.aspectRatio).toBe('16:9');
    expect(scratchReq.size).toBeUndefined();

    const nanoGptModel = {
      id: 'flux-img2img',
      name: 'Flux Img2Img',
      provider: 'nanogpt' as const,
      supportsImageToImage: true,
      resolutions: ['1024x1024', '1344x768', '768x1344'],
    };

    const sketchReq = buildMapImageGenerationRequest({
      mode: 'sketch',
      prompt: 'Illustrated coast',
      modelId: nanoGptModel.id,
      model: nanoGptModel,
      targetWidth: 1600,
      targetHeight: 1000,
      sketchDataUrl: 'data:image/png;base64,BBB=',
      strength: 0.45,
    });

    expect(sketchReq.imageDataUrl).toBe('data:image/png;base64,BBB=');
    expect(sketchReq.strength).toBe(0.45);
    expect(sketchReq.supportsImageToImage).toBe(true);
    expect(sketchReq.size).toBe('1344x768');

    expect(
      selectMapImageSizing(1200, 1600, {
        id: 'or-size',
        name: 'OR Size',
        provider: 'openrouter',
        supportedParameters: ['size'],
        sizes: ['1536x1024', '1024x1024', '1024x1536'],
      }),
    ).toEqual({ size: '1024x1536' });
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
