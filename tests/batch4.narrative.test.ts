import { DatabaseSync } from 'node:sqlite';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { MIGRATION_V1_SQL, MIGRATION_V2_SQL } from '../src/core/db/schema';
import type { BatchStatement, SqlRow, SqlValue } from '../src/core/db/types';

let sqlite: DatabaseSync;

const mockDbClient = vi.hoisted(() => ({
  query: async (sql: string, bind?: SqlValue[]): Promise<SqlRow[]> => {
    const stmt = sqlite.prepare(sql);
    return (bind ? stmt.all(...bind) : stmt.all()) as SqlRow[];
  },
  exec: async (sql: string, bind?: SqlValue[]): Promise<void> => {
    const stmt = sqlite.prepare(sql);
    if (bind) stmt.run(...bind);
    else stmt.run();
  },
  batch: async (statements: BatchStatement[]): Promise<void> => {
    sqlite.exec('BEGIN IMMEDIATE');
    try {
      for (const s of statements) {
        const stmt = sqlite.prepare(s.sql);
        if (s.bind) stmt.run(...s.bind);
        else stmt.run();
      }
      sqlite.exec('COMMIT');
    } catch (err) {
      sqlite.exec('ROLLBACK');
      throw err;
    }
  },
  getKv: async (key: string): Promise<string | null> => {
    const row = sqlite.prepare('SELECT value FROM app_kv WHERE key = ?').get(key) as
      | { value?: string }
      | undefined;
    return typeof row?.value === 'string' ? row.value : null;
  },
  setKv: async (key: string, value: string): Promise<void> => {
    sqlite
      .prepare(
        'INSERT INTO app_kv (key, value, updated_at) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at',
      )
      .run(key, value, Date.now());
  },
  deleteKv: async (key: string): Promise<void> => {
    sqlite.prepare('DELETE FROM app_kv WHERE key = ?').run(key);
  },
}));

vi.mock('../src/core/db', async () => {
  const actual = await vi.importActual<typeof import('../src/core/db')>('../src/core/db');
  return {
    ...actual,
    dbClient: mockDbClient,
  };
});

import { assembleDropInContext, parseLibrarianQueries } from '../src/modules/dropin';
import { createEntity, listEntities, updateEntity } from '../src/modules/entities';
import { isActorAliveAt, simulateHistory, type SimActorSnapshot } from '../src/modules/generators';
import { createPerspective } from '../src/modules/knowledge';
import { createCanonProposal, listCanonProposals } from '../src/modules/memory';
import { applyPlayProposals } from '../src/modules/play/applyProposals';
import { createPlaySession, listPlaySessions } from '../src/modules/play/repository';
import { createRelationship, listRelationships } from '../src/modules/relations';
import { forkBranch, mergeBranch } from '../src/modules/timeline';
import { createWorld, listBranches } from '../src/modules/worlds';

beforeEach(() => {
  sqlite = new DatabaseSync(':memory:');
  sqlite.exec('PRAGMA foreign_keys = ON;');
  sqlite.exec(MIGRATION_V1_SQL);
  sqlite.exec(MIGRATION_V2_SQL);
});

describe('Batch 4 regression tests (F-27, F-29, F-41)', () => {
  it('F-27: grandchild CoW updateEntity inherits parent branch edits instead of reverting to Main Canon', async () => {
    const { world, mainBranch: canon } = await createWorld({ name: 'CoW World' });

    const root = await createEntity({
      worldId: world.id,
      branchId: canon.id,
      entityType: 'character',
      name: 'Lyra',
      summary: 'Canon summary',
      body: 'Canon body',
    });

    const branchB = await forkBranch({
      worldId: world.id,
      parentBranchId: canon!.id,
      name: 'Branch B',
      forkDateOrder: 100,
    });
    await updateEntity(root.id, { summary: 'Branch B summary' }, branchB.id);

    const branchC = await forkBranch({
      worldId: world.id,
      parentBranchId: branchB.id,
      name: 'Branch C',
      forkDateOrder: 200,
    });

    // Updating root ID on grandchild C should inherit Branch B's summary
    await updateEntity(root.id, { body: 'Branch C body' }, branchC.id);

    const entitiesC = await listEntities(world.id, branchC.id);
    const lyraC = entitiesC.find((e) => (e.overridesEntityId ?? e.id) === root.id);
    expect(lyraC?.summary).toBe('Branch B summary');
    expect(lyraC?.body).toBe('Branch C body');
  });

  it('F-27: mergeBranch rehomes play_sessions/canon_proposals and reparents child branches', async () => {
    const { world, mainBranch: canon } = await createWorld({ name: 'Merge Rehome World' });

    const branchB = await forkBranch({
      worldId: world.id,
      parentBranchId: canon.id,
      name: 'Branch B',
      forkDateOrder: 100,
    });
    const branchC = await forkBranch({
      worldId: world.id,
      parentBranchId: branchB.id,
      name: 'Branch C',
      forkDateOrder: 200,
    });

    const session = await createPlaySession({
      worldId: world.id,
      branchId: branchB.id,
      title: 'B Session',
      anchorMapId: null,
      anchorPinId: null,
      anchorDateOrder: 150,
      castEntityIds: [],
      personaEntityId: null,
    });
    await createCanonProposal({
      worldId: world.id,
      branchId: branchB.id,
      sessionId: session.id,
      proposalKind: 'create_entity',
      targetRef: {},
      payload: { name: 'Pending NPC' },
      summary: 'Test proposal',
      status: 'pending',
    });

    await mergeBranch(branchB.id);

    const canonSessions = await listPlaySessions(world.id, canon!.id);
    expect(canonSessions.some((s) => s.id === session.id)).toBe(true);

    const canonProposals = await listCanonProposals(world.id, { branchId: canon!.id });
    expect(canonProposals).toHaveLength(1);

    const branchesAfter = await listBranches(world.id);
    const childAfter = branchesAfter.find((b) => b.id === branchC.id);
    expect(childAfter?.parentBranchId).toBe(canon!.id);
  });

  it('F-29: hostile org relationship does NOT grant faction secret access in Drop-In slicer', async () => {
    const { world, mainBranch: canon } = await createWorld({ name: 'Secrets World' });

    const spy = await createEntity({
      worldId: world.id,
      branchId: canon.id,
      entityType: 'character',
      name: 'Ousted Agent',
    });
    const faction = await createEntity({
      worldId: world.id,
      branchId: canon!.id,
      entityType: 'faction',
      name: 'Iron Synod',
    });

    // Hostile org relationship (negative standing)
    await createRelationship({
      worldId: world.id,
      branchId: canon!.id,
      sourceEntityId: spy.id,
      targetEntityId: faction.id,
      category: 'org',
      label: 'Ousted Rival',
      sourceToTargetScore: -50,
      targetToSourceScore: -60,
    });

    await createPerspective({
      worldId: world.id,
      branchId: canon!.id,
      subjectEntityId: faction.id,
      perspectiveKind: 'faction',
      holderEntityId: faction.id,
      claimSummary: 'Secret vault code is 9999.',
      confidence: 'secret',
    });

    const packet = await assembleDropInContext({
      worldId: world.id,
      branchId: canon!.id,
      anchorMapId: null,
      anchorPinId: null,
      anchorDateOrder: 100,
      personaEntityId: spy.id,
      castEntityIds: [],
    });

    expect(packet.perspectives.some((p) => p.claimSummary.includes('9999'))).toBe(false);
    expect(packet.excludedCounts.hiddenPerspectives).toBeGreaterThanOrEqual(1);
  });

  it('F-29: applyPlayProposals is idempotent, forwards relationship fields, and reports unresolved targets', async () => {
    const { world, mainBranch: canon } = await createWorld({ name: 'Idempotent World' });

    const a = await createEntity({
      worldId: world.id,
      branchId: canon.id,
      entityType: 'character',
      name: 'Alice',
    });
    const b = await createEntity({
      worldId: world.id,
      branchId: canon!.id,
      entityType: 'character',
      name: 'Bob',
    });
    const session = await createPlaySession({
      worldId: world.id,
      branchId: canon!.id,
      title: 'Test Scene',
      anchorMapId: null,
      anchorPinId: null,
      anchorDateOrder: 50,
      castEntityIds: [a.id, b.id],
      personaEntityId: null,
    });

    const items = [
      {
        id: 'prop-rel-1',
        proposalKind: 'create_relationship' as const,
        title: 'Alice -> Bob',
        summary: 'Siblings',
        status: 'accepted' as const,
        relationshipPayload: {
          sourceName: 'Alice',
          targetName: 'Bob',
          category: 'family' as const,
          label: 'Sister',
          sourceToTargetScore: 70,
          targetToSourceScore: 70,
          bloodlineFlag: 'bio' as const,
          validFromOrder: 10,
          validToOrder: 200,
          notes: '',
        },
      },
      {
        id: 'prop-missing-1',
        proposalKind: 'edit_entity' as const,
        title: 'Ghost',
        summary: 'Edit missing entity',
        status: 'accepted' as const,
        entityPayload: {
          name: 'Nonexistent Person',
          entityType: 'character',
          status: 'draft',
          summary: 'Missing',
          body: '',
          fields: {},
          tags: [],
          aliases: [],
        },
      },
    ];

    const first = await applyPlayProposals({
      worldId: world.id,
      branchId: canon!.id,
      sessionId: session.id,
      items,
      existingEntities: [a, b],
      existingRelationships: [],
    });
    expect(first.appliedCount).toBe(1);
    expect(first.skippedCount).toBe(0);
    expect(first.unresolvedSummaries).toHaveLength(1);

    const rels = await listRelationships(world.id, canon!.id);
    expect(rels).toHaveLength(1);
    expect(rels[0]?.bloodlineFlag).toBe('bio');
    expect(rels[0]?.validFromOrder).toBe(10);
    expect(rels[0]?.validToOrder).toBe(200);

    // Second apply with same proposal ID must skip already-resolved proposal
    const second = await applyPlayProposals({
      worldId: world.id,
      branchId: canon!.id,
      sessionId: session.id,
      items,
      existingEntities: [a, b],
      existingRelationships: rels,
    });
    expect(second.appliedCount).toBe(0);
    expect(second.skippedCount).toBe(1);
    expect(await listRelationships(world.id, canon!.id)).toHaveLength(1);
  });

  it('F-41: enforces birthOrder in isActorAliveAt, multi-death mortality, and explicit AI [] librarian response', () => {
    expect(
      isActorAliveAt(
        {
          id: 'future-kid',
          name: 'Future Kid',
          entityType: 'character',
          status: 'canon',
          fields: { birth_order: '200' },
        },
        50,
      ),
    ).toBe(false);

    const elders: SimActorSnapshot[] = [
      { id: 'e1', name: 'Elder One', entityType: 'character', status: 'canon', fields: { birth_order: '0' } },
      { id: 'e2', name: 'Elder Two', entityType: 'character', status: 'canon', fields: { birth_order: '0' } },
      { id: 'e3', name: 'Elder Three', entityType: 'character', status: 'canon', fields: { birth_order: '0' } },
      { id: 'f1', name: 'Council', entityType: 'faction', status: 'canon', fields: {} },
    ];
    const sim = simulateHistory({
      entities: elders,
      events: [{ id: 'ev-0', title: 'Base', sortOrder: 100 }],
      relationships: [],
      packId: 'neutral',
      stepYears: 40,
      intensity: 'calm',
      seed: 'mortality-check',
      includeCompetingTruths: false,
    });
    const deaths = sim.proposals.filter(
      (p) => p.proposalKind === 'edit_entity' && p.entityPayload?.fields['is_deceased'] === 'true',
    );
    expect(deaths.length).toBe(3);

    expect(parseLibrarianQueries('[]')).toEqual([]);
    expect(parseLibrarianQueries('not json at all')).toBeNull();
  });
});
