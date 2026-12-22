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
  appendCappedVectorUndoEntry,
  createEmptyOverlayMeta,
  getStrokeMeta,
  isOverlayRowOwnedByBranch,
  setStrokeMeta,
  VECTOR_HISTORY_LIMIT,
} from '../src/modules/atlas';
import { createMap } from '../src/modules/atlas/repository';
import { formatMapScale } from '../src/modules/atlas/mapHub';
import { getDefaultScaleForTemplate } from '../src/modules/atlas/proceduralTerrain';

describe('Atlas Batch 2 regressions (F-06, F-11, F-17)', () => {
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
    const now = Date.now();
    memDb
      .prepare('INSERT INTO worlds (id, name, created_at, updated_at) VALUES (?, ?, ?, ?);')
      .run('world-1', 'Aethelgard', now, now);
  });

  it('F-06: caps vector entries in unified undo history at VECTOR_HISTORY_LIMIT while preserving pins/strokes', () => {
    type Entry = { kind: 'pin' | 'stroke' | 'vector'; id: string };
    let history: Entry[] = [
      { kind: 'pin', id: 'pin-1' },
      { kind: 'stroke', id: 'stroke-1' },
    ];

    for (let i = 1; i <= VECTOR_HISTORY_LIMIT + 5; i++) {
      history = appendCappedVectorUndoEntry(history, { kind: 'vector', id: `vec-${i}` });
    }

    const vectorEntries = history.filter((e) => e.kind === 'vector');
    expect(vectorEntries).toHaveLength(VECTOR_HISTORY_LIMIT);
    expect(vectorEntries[0]?.id).toBe('vec-6');
    expect(vectorEntries[vectorEntries.length - 1]?.id).toBe(`vec-${VECTOR_HISTORY_LIMIT + 5}`);

    // Non-vector entries remain intact in order
    expect(history[0]).toEqual({ kind: 'pin', id: 'pin-1' });
    expect(history[1]).toEqual({ kind: 'stroke', id: 'stroke-1' });
  });

  it('F-11: defaults new maps and scale formatting to mi and provides mi template scales', async () => {
    const created = await createMap({
      worldId: 'world-1',
      title: 'Default Scale Map',
    });
    expect(created.scaleUnits).toBe('mi');
    expect(formatMapScale(100, '')).toBe('100 mi');

    const continentsScale = getDefaultScaleForTemplate('continents');
    expect(continentsScale.scaleUnits).toBe('mi');
    expect(continentsScale.scaleValue).toBeGreaterThan(0);
  });

  it('F-17: inherits parent stroke metadata on CoW setStrokeMeta and protects ancestor overlayMeta on delete', () => {
    let meta = createEmptyOverlayMeta();
    meta = setStrokeMeta(meta, 'stroke-main', {
      kind: 'stamp',
      stampKind: 'castle',
      stampSize: 'm',
      zoomTier: 'region',
    });

    // Editing a branch override stroke must inherit kind/stampKind/zoomTier from overridesStrokeId
    meta = setStrokeMeta(meta, 'stroke-branch-override', { stampSize: 'l' }, 'stroke-main');

    expect(getStrokeMeta(meta, 'stroke-branch-override', 'stroke-main')).toEqual({
      kind: 'stamp',
      stampKind: 'castle',
      stampSize: 'l',
      zoomTier: 'region',
    });
    // Original Main Canon metadata remains untouched
    expect(getStrokeMeta(meta, 'stroke-main')).toEqual({
      kind: 'stamp',
      stampKind: 'castle',
      stampSize: 'm',
      zoomTier: 'region',
    });

    // Branch ownership check protects ancestor metadata when tombstoning on a forked branch
    expect(isOverlayRowOwnedByBranch({ branchId: 'branch-main' }, 'branch-fork')).toBe(false);
    expect(isOverlayRowOwnedByBranch({ branchId: 'branch-fork' }, 'branch-fork')).toBe(true);
    expect(isOverlayRowOwnedByBranch(undefined, 'branch-fork')).toBe(false);
  });
});
