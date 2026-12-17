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

import { createEntity } from '../src/modules/entities/repository';
import {
  clampRelationshipScore,
  computeCircularLayout,
  findRelationshipGaps,
  scoreToSentiment,
} from '../src/modules/relations/graph';
import {
  createRelationship,
  deleteRelationship,
  listRelationships,
  updateRelationship,
} from '../src/modules/relations/repository';
import { forkBranch } from '../src/modules/timeline/repository';

const WORLD_ID = 'world-1';
const CANON_ID = 'branch-canon';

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
      'INSERT INTO timeline_branches (id, world_id, name, parent_branch_id, fork_date_order, status, created_at) VALUES (?, ?, ?, NULL, 0, ?, ?);',
    )
    .run(CANON_ID, WORLD_ID, 'Main Canon', 'canon', now);
}

describe('Relations graph helpers & branch-isolated CRUD', () => {
  beforeEach(() => {
    seedWorld();
  });

  it('clamps scores, maps sentiment, computes circular layout, and spots gaps', () => {
    expect(clampRelationshipScore(140)).toBe(100);
    expect(clampRelationshipScore(-140)).toBe(-100);
    expect(clampRelationshipScore(42.6)).toBe(43);

    expect(scoreToSentiment(80).tone).toBe('success');
    expect(scoreToSentiment(-80).tone).toBe('danger');
    expect(scoreToSentiment(0).tone).toBe('neutral');

    const layout = computeCircularLayout(['a', 'b', 'c'], 400, 300);
    expect(layout.size).toBe(3);

    const gaps = findRelationshipGaps(
      [
        { id: 'f1', overridesEntityId: null, name: 'Iron Guild', entityType: 'faction', summary: '' },
        { id: 'f2', overridesEntityId: null, name: 'Sun Crown', entityType: 'faction', summary: '' },
        { id: 'c1', overridesEntityId: null, name: 'Lyra', entityType: 'character', summary: '' },
      ],
      [],
      5,
    );
    expect(gaps).toHaveLength(3);
    expect(gaps[0]?.priority).toBe(3);
  });

  it('supports asymmetric two-way scores, bloodlines, and branch CoW isolation', async () => {
    const guild = await createEntity({
      worldId: WORLD_ID,
      branchId: CANON_ID,
      entityType: 'faction',
      name: 'Iron Guild',
    });
    const crown = await createEntity({
      worldId: WORLD_ID,
      branchId: CANON_ID,
      entityType: 'faction',
      name: 'Sun Crown',
    });

    const rel = await createRelationship({
      worldId: WORLD_ID,
      branchId: CANON_ID,
      sourceEntityId: guild.id,
      targetEntityId: crown.id,
      category: 'diplomacy',
      label: 'Uneasy Truce',
      sourceToTargetScore: 45,
      targetToSourceScore: -60,
    });

    expect(rel.sourceToTargetScore).toBe(45);
    expect(rel.targetToSourceScore).toBe(-60);

    const whatIf = await forkBranch({
      worldId: WORLD_ID,
      parentBranchId: CANON_ID,
      name: 'Civil War',
      forkDateOrder: 100,
    });

    // Override in branch
    const branchRel = await updateRelationship(
      rel.id,
      { sourceToTargetScore: -90, label: 'Open War' },
      whatIf.id,
    );
    expect(branchRel?.overridesRelationshipId).toBe(rel.id);

    // Main Canon remains unchanged
    const canonList = await listRelationships(WORLD_ID, CANON_ID);
    expect(canonList).toHaveLength(1);
    expect(canonList[0]?.sourceToTargetScore).toBe(45);

    // Branch sees updated score
    const branchList = await listRelationships(WORLD_ID, whatIf.id);
    expect(branchList).toHaveLength(1);
    expect(branchList[0]?.sourceToTargetScore).toBe(-90);

    // Deleting in branch tombstones without touching Main Canon
    await deleteRelationship(branchRel!.id, whatIf.id);
    expect(await listRelationships(WORLD_ID, whatIf.id)).toHaveLength(0);
    expect(await listRelationships(WORLD_ID, CANON_ID)).toHaveLength(1);
  });
});
