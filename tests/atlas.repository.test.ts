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
  searchAtlas,
  updateMap,
} from '../src/modules/atlas/repository';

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
});
