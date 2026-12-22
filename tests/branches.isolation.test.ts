import { DatabaseSync } from 'node:sqlite';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  applyMigrations,
  buildBranchLineage,
  type BatchStatement,
  type BranchRowLike,
  type SqlRow,
  type SqlValue,
} from '../src/core/db';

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
  createMap,
  createMapPin,
  deleteMapPin,
  listMapLayers,
  listMapPins,
  searchAtlas,
  updateMapPin,
} from '../src/modules/atlas/repository';
import {
  createEntity,
  getEntity,
  listBacklinks,
  listEntities,
  searchEntitiesFts,
  softDeleteEntity,
  updateEntity,
} from '../src/modules/entities/repository';
import {
  createPerspective,
  listPerspectivesForEntity,
} from '../src/modules/knowledge/repository';
import {
  archiveBranch,
  computeBranchDiff,
  createEra,
  createEvent,
  deleteBranch,
  deleteEra,
  deleteEvent,
  forkBranch,
  listEras,
  listEvents,
  mergeBranch,
  updateEvent,
} from '../src/modules/timeline/repository';
import {
  createRelationship,
  deleteRelationship,
} from '../src/modules/relations/repository';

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

describe('Branch Isolation, Query Rule, and Merge', () => {
  beforeEach(() => {
    seedWorld();
  });

  it('builds multi-level lineage with min fork_date_order cutoffs and cycle guard', () => {
    const branches: BranchRowLike[] = [
      {
        id: 'canon',
        worldId: WORLD_ID,
        name: 'Main Canon',
        parentBranchId: null,
        forkDateOrder: 0,
        status: 'canon',
        summary: '',
        createdAt: 1,
      },
      {
        id: 'b1',
        worldId: WORLD_ID,
        name: 'B1',
        parentBranchId: 'canon',
        forkDateOrder: 200,
        status: 'active',
        summary: '',
        createdAt: 2,
      },
      {
        id: 'b2',
        worldId: WORLD_ID,
        name: 'B2',
        parentBranchId: 'b1',
        forkDateOrder: 120,
        status: 'active',
        summary: '',
        createdAt: 3,
      },
    ];

    const lineage = buildBranchLineage(branches, 'b2');
    expect(lineage.map((n) => n.id)).toEqual(['canon', 'b1', 'b2']);
    expect(lineage[0]?.effectiveCutoffOrder).toBe(120);
    expect(lineage[1]?.effectiveCutoffOrder).toBe(120);
    expect(lineage[2]?.effectiveCutoffOrder).toBeNull();

    // Cycle guard
    const cyclic: BranchRowLike[] = [
      { ...branches[0]!, parentBranchId: 'b1' },
      { ...branches[1]!, parentBranchId: 'canon' },
    ];
    expect(buildBranchLineage(cyclic, 'b1').length).toBeLessThanOrEqual(2);
  });

  it('isolates entity overrides, soft deletes, FTS5 search, and backlinks from Main Canon', async () => {
    const lyra = await createEntity({
      worldId: WORLD_ID,
      branchId: CANON_ID,
      entityType: 'character',
      name: 'Lyra Vance',
      summary: 'Royal cartographer of [[Silver Spire]].',
      body: 'She charted the obsidian coast.',
    });
    const spire = await createEntity({
      worldId: WORLD_ID,
      branchId: CANON_ID,
      entityType: 'location',
      name: 'Silver Spire',
      summary: 'Tower of stars.',
      body: 'Mentioned by [[Lyra Vance]].',
    });

    const whatIf = await forkBranch({
      worldId: WORLD_ID,
      parentBranchId: CANON_ID,
      name: 'Shattered Treaty',
      forkDateOrder: 100,
    });

    // Override Lyra inside whatIf
    const lyraOverride = await updateEntity(
      lyra.id,
      {
        summary: 'Exiled rebel cartographer.',
        body: 'She fled to [[Silver Spire]] across the crimson sea.',
      },
      whatIf.id,
    );
    expect(lyraOverride?.overridesEntityId).toBe(lyra.id);

    // Soft-delete Silver Spire in whatIf
    await softDeleteEntity(spire.id, whatIf.id);

    // Main Canon is untouched
    const canonEntities = await listEntities(WORLD_ID, CANON_ID);
    expect(canonEntities).toHaveLength(2);
    expect((await getEntity(lyra.id))?.body).toContain('obsidian');

    // Forked branch sees overridden Lyra and excludes deleted Silver Spire
    const branchEntities = await listEntities(WORLD_ID, whatIf.id);
    expect(branchEntities).toHaveLength(1);
    expect(branchEntities[0]?.id).toBe(lyraOverride?.id);

    // FTS5 in forked branch must NOT match old 'obsidian' text, MUST match 'crimson'
    const oldHits = await searchEntitiesFts(WORLD_ID, whatIf.id, 'obsidian');
    expect(oldHits).toHaveLength(0);
    const newHits = await searchEntitiesFts(WORLD_ID, whatIf.id, 'crimson');
    expect(newHits).toHaveLength(1);
    expect(newHits[0]?.id).toBe(lyraOverride?.id);

    // Backlinks exclude self even when override ID differs from canonical ID
    const backlinks = await listBacklinks(WORLD_ID, whatIf.id, lyraOverride!);
    expect(backlinks).toHaveLength(0);
  });

  it('enforces fork_date_order cutoff on events, eras, perspectives, and map pins', async () => {
    const hero = await createEntity({
      worldId: WORLD_ID,
      branchId: CANON_ID,
      entityType: 'character',
      name: 'Kaelen',
    });
    const map = await createMap({ worldId: WORLD_ID, title: 'Realm' });
    const layers = await listMapLayers(map.id);
    const pinLayer = layers.find((l) => l.kind === 'pins')!;

    await createEra({ worldId: WORLD_ID, branchId: CANON_ID, name: 'Early Era', startOrder: 10 });
    await createEra({ worldId: WORLD_ID, branchId: CANON_ID, name: 'Future Era', startOrder: 200 });

    await createEvent({
      worldId: WORLD_ID,
      branchId: CANON_ID,
      title: 'Treaty Signed',
      sortOrder: 50,
    });
    await createEvent({
      worldId: WORLD_ID,
      branchId: CANON_ID,
      title: 'Great War',
      sortOrder: 150,
    });

    const earlyPin = await createMapPin({
      mapId: map.id,
      layerId: pinLayer.id,
      branchId: CANON_ID,
      xNorm: 0.2,
      yNorm: 0.3,
      label: 'Old Fort',
      validFromOrder: 20,
    });
    await createMapPin({
      mapId: map.id,
      layerId: pinLayer.id,
      branchId: CANON_ID,
      xNorm: 0.7,
      yNorm: 0.8,
      label: 'Future Citadel',
      validFromOrder: 180,
    });

    await createPerspective({
      worldId: WORLD_ID,
      branchId: CANON_ID,
      subjectEntityId: hero.id,
      perspectiveKind: 'objective',
      claimSummary: 'Born in the northern reach.',
      confidence: 'fact',
    });

    const branch = await forkBranch({
      worldId: WORLD_ID,
      parentBranchId: CANON_ID,
      name: 'Fork at 100',
      forkDateOrder: 100,
    });

    expect((await listEras(WORLD_ID, branch.id)).map((e) => e.name)).toEqual(['Early Era']);
    expect((await listEvents(WORLD_ID, branch.id)).map((e) => e.title)).toEqual(['Treaty Signed']);
    expect((await listMapPins(map.id, branch.id)).map((p) => p.label)).toEqual(['Old Fort']);
    expect(await listPerspectivesForEntity(WORLD_ID, branch.id, hero.id)).toHaveLength(1);

    // Spatial CoW: editing and deleting pin in branch leaves Main Canon untouched
    const updatedPin = await updateMapPin(earlyPin.id, { label: 'Ruined Fort' }, branch.id);
    expect(updatedPin?.overridesPinId).toBe(earlyPin.id);
    expect((await searchAtlas(WORLD_ID, branch.id, 'Ruined')).map((h) => h.title)).toEqual([
      'Ruined Fort',
    ]);
    expect((await searchAtlas(WORLD_ID, CANON_ID, 'Old Fort')).map((h) => h.title)).toEqual([
      'Old Fort',
    ]);

    await deleteMapPin(updatedPin!.id, branch.id);
    expect(await listMapPins(map.id, branch.id)).toHaveLength(0);
    expect(await listMapPins(map.id, CANON_ID)).toHaveLength(2);
  });

  it('protects Main Canon from archive/delete/merge and cleans up discarded branches', async () => {
    await expect(archiveBranch(CANON_ID)).rejects.toThrow();
    await expect(deleteBranch(CANON_ID)).rejects.toThrow();
    await expect(mergeBranch(CANON_ID)).rejects.toThrow();

    const temp = await forkBranch({
      worldId: WORLD_ID,
      parentBranchId: CANON_ID,
      name: 'Discardable',
      forkDateOrder: 50,
    });
    await createEntity({
      worldId: WORLD_ID,
      branchId: temp.id,
      entityType: 'concept',
      name: 'Ephemeral Idea',
    });

    await deleteBranch(temp.id);
    expect(await listEntities(WORLD_ID, CANON_ID)).toHaveLength(0);
  });

  it('computes diff and atomically merges additions, overrides, participant remaps, and tombstones', async () => {
    const alice = await createEntity({
      worldId: WORLD_ID,
      branchId: CANON_ID,
      entityType: 'character',
      name: 'Alice',
      body: 'Canon Alice.',
    });
    const bob = await createEntity({
      worldId: WORLD_ID,
      branchId: CANON_ID,
      entityType: 'character',
      name: 'Bob',
    });

    const branch = await forkBranch({
      worldId: WORLD_ID,
      parentBranchId: CANON_ID,
      name: 'Merge Test',
      forkDateOrder: 100,
    });

    const aliceOverride = await updateEntity(
      alice.id,
      { name: 'Alice the Bold', body: 'Updated in branch.' },
      branch.id,
    );
    await softDeleteEntity(bob.id, branch.id);
    const carol = await createEntity({
      worldId: WORLD_ID,
      branchId: branch.id,
      entityType: 'character',
      name: 'Carol',
    });
    await createEvent({
      worldId: WORLD_ID,
      branchId: branch.id,
      title: 'Council',
      sortOrder: 110,
      participantEntityIds: [aliceOverride!.id, carol.id],
    });

    const diff = await computeBranchDiff(branch.id);
    expect(diff.counts).toEqual({ added: 2, modified: 1, deleted: 1, total: 4 });

    await mergeBranch(branch.id);

    const canonEntities = await listEntities(WORLD_ID, CANON_ID);
    expect(canonEntities.map((e) => e.name).sort()).toEqual(['Alice the Bold', 'Carol']);
    expect((await getEntity(alice.id))?.body).toBe('Updated in branch.');

    // FTS5 reflects merged Alice
    const ftsHits = await searchEntitiesFts(WORLD_ID, CANON_ID, 'Updated');
    expect(ftsHits.some((e) => e.id === alice.id)).toBe(true);

    // Event participant ID remapped from override ID to canonical Alice ID
    const canonEvents = await listEvents(WORLD_ID, CANON_ID);
    expect(canonEvents).toHaveLength(1);
    expect(canonEvents[0]?.participantEntityIds).toContain(alice.id);
    expect(canonEvents[0]?.participantEntityIds).toContain(carol.id);
  });

  it('remaps FKs and JSON participant arrays when merging tombstoned overrides (F-02)', async () => {
    const alice = await createEntity({
      worldId: WORLD_ID,
      branchId: CANON_ID,
      entityType: 'character',
      name: 'Alice',
    });
    const bob = await createEntity({
      worldId: WORLD_ID,
      branchId: CANON_ID,
      entityType: 'character',
      name: 'Bob',
    });
    const ev = await createEvent({
      worldId: WORLD_ID,
      branchId: CANON_ID,
      title: 'Summit',
      sortOrder: 50,
    });

    const branch = await forkBranch({
      worldId: WORLD_ID,
      parentBranchId: CANON_ID,
      name: 'Tombstone Merge',
      forkDateOrder: 100,
    });

    const aliceOv = await updateEntity(alice.id, { name: 'Alice Ov' }, branch.id);
    const evOv = await updateEvent(ev.id, { title: 'Summit Ov' }, branch.id);
    await createRelationship({
      worldId: WORLD_ID,
      branchId: branch.id,
      sourceEntityId: aliceOv!.id,
      targetEntityId: bob.id,
      category: 'personal',
      label: 'Allies',
    });
    await createPerspective({
      worldId: WORLD_ID,
      branchId: branch.id,
      subjectEntityId: aliceOv!.id,
      subjectEventId: evOv!.id,
      perspectiveKind: 'objective',
      claimSummary: 'Survived the summit.',
      confidence: 'rumor',
    });
    await createEvent({
      worldId: WORLD_ID,
      branchId: branch.id,
      title: 'Aftermath',
      sortOrder: 120,
      participantEntityIds: [aliceOv!.id],
    });

    // Soft-delete overridden rows inside branch before merge
    await softDeleteEntity(aliceOv!.id, branch.id);
    await deleteEvent(evOv!.id, branch.id);

    await mergeBranch(branch.id);

    // Relationship and perspective must survive (remapped to canonical IDs, NOT cascade-deleted)
    const rels = memDb
      .prepare('SELECT source_entity_id, target_entity_id FROM relationships WHERE world_id = ?')
      .all(WORLD_ID) as Array<{ source_entity_id: string; target_entity_id: string }>;
    expect(rels).toEqual([{ source_entity_id: alice.id, target_entity_id: bob.id }]);

    const persps = memDb
      .prepare('SELECT subject_entity_id, subject_event_id FROM entity_perspectives WHERE world_id = ?')
      .all(WORLD_ID) as Array<{ subject_entity_id: string; subject_event_id: string }>;
    expect(persps).toEqual([{ subject_entity_id: alice.id, subject_event_id: ev.id }]);

    const aftermath = memDb
      .prepare('SELECT participant_entity_ids_json FROM events WHERE title = ?')
      .get('Aftermath') as { participant_entity_ids_json: string } | undefined;
    expect(JSON.parse(aftermath!.participant_entity_ids_json)).toEqual([alice.id]);
  });

  it('soft-deletes root eras, events, and relationships without cascading cross-branch perspectives or detaching overrides (F-03)', async () => {
    const hero = await createEntity({
      worldId: WORLD_ID,
      branchId: CANON_ID,
      entityType: 'character',
      name: 'Hero',
    });
    const rival = await createEntity({
      worldId: WORLD_ID,
      branchId: CANON_ID,
      entityType: 'character',
      name: 'Rival',
    });
    const era = await createEra({
      worldId: WORLD_ID,
      branchId: CANON_ID,
      name: 'First Age',
      startOrder: 10,
    });
    const ev = await createEvent({
      worldId: WORLD_ID,
      branchId: CANON_ID,
      eraId: era.id,
      title: 'Coronation',
      sortOrder: 20,
    });
    const rel = await createRelationship({
      worldId: WORLD_ID,
      branchId: CANON_ID,
      sourceEntityId: hero.id,
      targetEntityId: rival.id,
      category: 'diplomacy',
      label: 'Truce',
    });

    const branch = await forkBranch({
      worldId: WORLD_ID,
      parentBranchId: CANON_ID,
      name: 'Preserve Roots',
      forkDateOrder: 100,
    });

    const evOv = await updateEvent(ev.id, { title: 'Coronation Alt' }, branch.id);
    await createPerspective({
      worldId: WORLD_ID,
      branchId: branch.id,
      subjectEntityId: hero.id,
      subjectEventId: ev.id,
      perspectiveKind: 'character',
      claimSummary: 'It was a trap.',
      confidence: 'rumor',
    });

    // Delete root rows on Main Canon
    await deleteEra(era.id, CANON_ID);
    await deleteEvent(ev.id, CANON_ID);
    await deleteRelationship(rel.id, CANON_ID);

    // Rows must be soft-deleted, NOT hard-deleted
    const eraRow = memDb.prepare('SELECT is_deleted FROM eras WHERE id = ?').get(era.id) as { is_deleted: number };
    const evRow = memDb.prepare('SELECT is_deleted FROM events WHERE id = ?').get(ev.id) as { is_deleted: number };
    const relRow = memDb.prepare('SELECT is_deleted FROM relationships WHERE id = ?').get(rel.id) as { is_deleted: number };
    expect(eraRow.is_deleted).toBe(1);
    expect(evRow.is_deleted).toBe(1);
    expect(relRow.is_deleted).toBe(1);

    // Perspective on branch survives and child override remains linked to root event
    const persps = memDb
      .prepare('SELECT subject_event_id FROM entity_perspectives WHERE branch_id = ?')
      .all(branch.id) as Array<{ subject_event_id: string }>;
    expect(persps).toEqual([{ subject_event_id: ev.id }]);

    const ovRow = memDb
      .prepare('SELECT overrides_event_id, era_id FROM events WHERE id = ?')
      .get(evOv!.id) as { overrides_event_id: string; era_id: string };
    expect(ovRow.overrides_event_id).toBe(ev.id);
    expect(ovRow.era_id).toBe(era.id);
  });
});
