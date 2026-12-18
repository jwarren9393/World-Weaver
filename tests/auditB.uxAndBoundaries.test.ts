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
  clampNorm,
  computeFitViewport,
  computePathDistance,
  isRangeVisibleAtDate,
  isRangeVisibleInEra,
  simplifyStrokePoints,
  zoomViewportAroundPoint,
} from '../src/modules/atlas/geometry';
import {
  createMap,
  createMapPin,
  createMapStroke,
  listMapLayers,
  listMapPins,
  listMapStrokes,
  updateMapPin,
} from '../src/modules/atlas/repository';
import { assembleDropInContext } from '../src/modules/dropin';
import { createEntity, listEntities, updateEntity } from '../src/modules/entities/repository';
import { createPerspective } from '../src/modules/knowledge/repository';
import { computeCircularLayout, findRelationshipGaps } from '../src/modules/relations/graph';
import type { RelationEntitySummary, RelationshipRecord } from '../src/modules/relations/types';
import { createEra, createEvent, forkBranch, listEvents } from '../src/modules/timeline/repository';

async function seedWorldAndCanon(worldId = 'w1', branchId = 'b-canon'): Promise<void> {
  const now = Date.now();
  memDb
    .prepare(
      `INSERT INTO worlds (id, name, tagline, genre_tone, world_spine, art_style_prompt, calendar_json, default_skin, created_at, updated_at)
       VALUES (?, ?, '', '', '', '', '{}', 'parchment', ?, ?);`,
    )
    .run(worldId, 'Test World', now, now);
  memDb
    .prepare(
      `INSERT INTO timeline_branches (id, world_id, name, parent_branch_id, fork_date_order, status, summary, created_at)
       VALUES (?, ?, 'Main Canon', NULL, 0, 'canon', '', ?);`,
    )
    .run(branchId, worldId, now);
}

describe('Audit B: date-range boundaries, stylus normalization, graph perf & branch isolation', () => {
  beforeEach(() => {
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
  });

  it('evaluates date-range and era-overlap boundary queries inclusively', () => {
    // Exact inclusive endpoints
    expect(isRangeVisibleAtDate(100, 200, 100)).toBe(true);
    expect(isRangeVisibleAtDate(100, 200, 200)).toBe(true);
    expect(isRangeVisibleAtDate(100, 200, 99)).toBe(false);
    expect(isRangeVisibleAtDate(100, 200, 201)).toBe(false);

    // Open-ended bounds
    expect(isRangeVisibleAtDate(null, 200, -9999)).toBe(true);
    expect(isRangeVisibleAtDate(null, 200, 200)).toBe(true);
    expect(isRangeVisibleAtDate(null, 200, 201)).toBe(false);
    expect(isRangeVisibleAtDate(100, null, 100)).toBe(true);
    expect(isRangeVisibleAtDate(100, null, 99)).toBe(false);
    expect(isRangeVisibleAtDate(null, null, null)).toBe(true);

    // Era boundary overlap
    const era = { id: 'e1', name: 'Age', startOrder: 100, endOrder: 200, color: '#000' };
    expect(isRangeVisibleInEra(200, 300, era)).toBe(true);
    expect(isRangeVisibleInEra(50, 100, era)).toBe(true);
    expect(isRangeVisibleInEra(201, 300, era)).toBe(false);
    expect(isRangeVisibleInEra(50, 99, era)).toBe(false);
    expect(isRangeVisibleInEra(50, 99, null)).toBe(true);
  });

  it('normalizes stylus strokes and computes aspect-ratio-accurate distances across extreme map sizes', () => {
    // Ultra-wide 4:1 map (3200 x 800, scaleValue = 400 miles across width)
    const widePts = [
      { x: 0, y: 0.5 },
      { x: 1, y: 0.5 },
    ];
    expect(computePathDistance(widePts, 3200, 800, 400)).toBeCloseTo(400, 5);

    // Vertical span on ultra-wide 4:1 map should be 1/4 of horizontal scale (100 miles)
    const verticalOnWide = [
      { x: 0.5, y: 0 },
      { x: 0.5, y: 1 },
    ];
    expect(computePathDistance(verticalOnWide, 3200, 800, 400)).toBeCloseTo(100, 5);

    // Tall portrait 1:3 map (800 x 2400, scaleValue = 100 leagues across width)
    // Vertical span of 1.0 normalized unit = 3 * 100 = 300 leagues
    const verticalOnTall = [
      { x: 0.5, y: 0 },
      { x: 0.5, y: 1 },
    ];
    expect(computePathDistance(verticalOnTall, 800, 2400, 100)).toBeCloseTo(300, 5);

    // Clamp & simplify out-of-bounds stylus jitter while keeping endpoints
    const raw = [
      { x: clampNorm(-0.2), y: clampNorm(0.1), p: 0.4 },
      { x: 0.5, y: 0.1001, p: 0.5 },
      { x: clampNorm(1.3), y: clampNorm(0.1), p: 0.6 },
    ];
    const simplified = simplifyStrokePoints(raw, 0.0012);
    expect(simplified.length).toBe(2);
    expect(simplified[0]?.x).toBe(0);
    expect(simplified[1]?.x).toBe(1);

    // Viewport fit & zoom clamping on small phone containers
    const fit = computeFitViewport(360, 500, 3200, 800, 20);
    expect(fit.scale).toBeGreaterThan(0.05);
    expect(Number.isFinite(fit.x)).toBe(true);
    expect(Number.isFinite(fit.y)).toBe(true);

    const zoomedOut = zoomViewportAroundPoint(fit, 0.01, 180, 250);
    expect(zoomedOut.scale).toBeGreaterThanOrEqual(0.15);
    const zoomedIn = zoomViewportAroundPoint(fit, 1000, 180, 250);
    expect(zoomedIn.scale).toBeLessThanOrEqual(8);
  });

  it('computes large diplomacy layouts and gap-spotter pairs quickly without NaN', () => {
    const nodeCount = 150;
    const nodeIds = Array.from({ length: nodeCount }, (_, i) => `ent-${i}`);
    const t0 = performance.now();
    const positions = computeCircularLayout(nodeIds, 640, 400, 64);
    const layoutMs = performance.now() - t0;

    expect(positions.size).toBe(nodeCount);
    for (const pos of positions.values()) {
      expect(Number.isFinite(pos.x)).toBe(true);
      expect(Number.isFinite(pos.y)).toBe(true);
    }
    expect(layoutMs).toBeLessThan(100);

    const entities: RelationEntitySummary[] = Array.from({ length: 100 }, (_, i) => ({
      id: `ent-${i}`,
      overridesEntityId: null,
      entityType: i % 2 === 0 ? 'character' : 'faction',
      name: `Entity ${i}`,
      summary: 'Summary',
    }));
    const rels: RelationshipRecord[] = [];
    const t1 = performance.now();
    const gaps = findRelationshipGaps(entities, rels, 10);
    const gapMs = performance.now() - t1;

    expect(gaps.length).toBe(10);
    expect(gapMs).toBeLessThan(100);
  });

  it('keeps forked branch edits isolated from Main Canon and respects Drop-In date boundaries', async () => {
    await seedWorldAndCanon();
    const map = await createMap({
      worldId: 'w1',
      title: 'World Map',
      width: 2000,
      height: 1000,
    });
    const layers = await listMapLayers(map.id);
    const pinLayer = layers.find((l) => l.kind === 'pins')!;
    const routeLayer = layers.find((l) => l.kind === 'routes')!;

    const canonChar = await createEntity({
      worldId: 'w1',
      branchId: 'b-canon',
      entityType: 'character',
      name: 'Lyra',
      summary: 'Canon scholar',
      status: 'canon',
    });

    const canonPin = await createMapPin({
      mapId: map.id,
      layerId: pinLayer.id,
      branchId: 'b-canon',
      entityId: canonChar.id,
      xNorm: 0.5,
      yNorm: 0.5,
      label: 'Citadel',
      validFromOrder: 10,
      validToOrder: 50,
    });

    await createEra({
      worldId: 'w1',
      branchId: 'b-canon',
      name: 'First Age',
      startOrder: 0,
      endOrder: 100,
      color: '#8c6239',
    });
    await createEvent({
      worldId: 'w1',
      branchId: 'b-canon',
      title: 'Founding',
      dateLabel: 'Year 10',
      sortOrder: 10,
      track: 'main',
    });
    await createPerspective({
      worldId: 'w1',
      branchId: 'b-canon',
      subjectEntityId: canonChar.id,
      perspectiveKind: 'objective',
      confidence: 'fact',
      claimSummary: 'Born at Year 10',
      validFromOrder: 10,
      validToOrder: 50,
    });

    const altBranch = await forkBranch({
      worldId: 'w1',
      parentBranchId: 'b-canon',
      name: 'Alt Timeline',
      forkDateOrder: 100,
    });

    // Mutate entity, pin, stroke, and event inside Alt Timeline
    await updateEntity(canonChar.id, { summary: 'Alt renegade' }, altBranch.id);
    await updateMapPin(canonPin.id, { label: 'Ruined Citadel' }, altBranch.id);
    await createMapStroke({
      mapId: map.id,
      layerId: routeLayer.id,
      branchId: altBranch.id,
      tool: 'ruler',
      color: '#a83232',
      strokeWidth: 3,
      fillOpacity: 0,
      points: [
        { x: 0.1, y: 0.1 },
        { x: 0.9, y: 0.1 },
      ],
    });
    await createEvent({
      worldId: 'w1',
      branchId: altBranch.id,
      title: 'Alt Rebellion',
      dateLabel: 'Year 40',
      sortOrder: 40,
      track: 'main',
    });

    // Main Canon must remain untouched
    const canonEntities = await listEntities('w1', 'b-canon');
    expect(canonEntities[0]?.summary).toBe('Canon scholar');
    const canonPins = await listMapPins(map.id, 'b-canon');
    expect(canonPins[0]?.label).toBe('Citadel');
    const canonStrokes = await listMapStrokes(map.id, 'b-canon');
    expect(canonStrokes.length).toBe(0);
    const canonEvents = await listEvents('w1', 'b-canon');
    expect(canonEvents.map((e) => e.title)).toEqual(['Founding']);

    // Alt branch sees its own edits
    const altPins = await listMapPins(map.id, altBranch.id);
    expect(altPins[0]?.label).toBe('Ruined Citadel');
    const altStrokes = await listMapStrokes(map.id, altBranch.id);
    expect(altStrokes.length).toBe(1);

    // Drop-In date boundary check on Main Canon: Year 50 is inclusive, Year 51 excludes perspective
    const at50 = await assembleDropInContext({
      worldId: 'w1',
      branchId: 'b-canon',
      anchorMapId: map.id,
      anchorPinId: canonPin.id,
      anchorDateOrder: 50,
      castEntityIds: [canonChar.id],
      personaEntityId: null,
    });
    expect(at50.perspectives.length).toBe(1);

    const at51 = await assembleDropInContext({
      worldId: 'w1',
      branchId: 'b-canon',
      anchorMapId: map.id,
      anchorPinId: canonPin.id,
      anchorDateOrder: 51,
      castEntityIds: [canonChar.id],
      personaEntityId: null,
    });
    expect(at51.perspectives.length).toBe(0);
  });
});
