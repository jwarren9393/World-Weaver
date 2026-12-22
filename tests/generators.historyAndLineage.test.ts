import { DatabaseSync } from 'node:sqlite';
import { describe, expect, it } from 'vitest';
import { resolveBranchedRows, type BranchLineageNode } from '../src/core/db';
import {
  generateLineageTree,
  isActorAliveAt,
  parseEntityLifespan,
  simulateHistory,
  type SimActorSnapshot,
  type SimRelationshipSnapshot,
} from '../src/modules/generators';

const SAMPLE_ACTORS: SimActorSnapshot[] = [
  {
    id: 'ent-1',
    name: 'Alden Vance',
    entityType: 'character',
    status: 'canon',
    summary: 'Warden of the eastern bridge.',
    fields: { birth_order: '10', is_deceased: 'false' },
  },
  {
    id: 'ent-2',
    name: 'Maren Solis',
    entityType: 'character',
    status: 'canon',
    summary: 'Envoy of the harbor guild.',
    fields: { birth_order: '15', is_deceased: 'false' },
  },
  {
    id: 'ent-3',
    name: 'The Iron Charter',
    entityType: 'faction',
    status: 'canon',
    summary: 'Maritime merchant compact.',
    fields: {},
  },
  {
    id: 'ent-dead',
    name: 'King Cedric Old',
    entityType: 'character',
    status: 'canon',
    summary: 'Deceased monarch.',
    fields: { birth_order: '-40', death_order: '40', is_deceased: 'true' },
  },
  {
    id: 'ent-retired',
    name: 'Retired Admiral',
    entityType: 'character',
    status: 'retired',
    summary: 'No longer active.',
    fields: { birth_order: '-10' },
  },
  {
    id: 'ent-loc',
    name: 'Ashford Crossing',
    entityType: 'location',
    status: 'canon',
    summary: 'Strategic river town.',
    fields: {},
  },
];

const SAMPLE_RELS: SimRelationshipSnapshot[] = [
  {
    id: 'rel-1',
    sourceEntityId: 'ent-1',
    targetEntityId: 'ent-2',
    category: 'personal',
    label: 'Old Rivals',
    sourceToTargetScore: -15,
    targetToSourceScore: 10,
  },
  {
    id: 'rel-2',
    sourceEntityId: 'ent-2',
    targetEntityId: 'ent-3',
    category: 'org',
    label: 'Envoy',
    sourceToTargetScore: 55,
    targetToSourceScore: 45,
  },
];

describe('historySim — causal history simulator', () => {
  it('is strictly deterministic for identical seed and snapshot', () => {
    const first = simulateHistory({
      entities: SAMPLE_ACTORS,
      events: [{ id: 'ev-0', title: 'Founding', sortOrder: 50 }],
      relationships: SAMPLE_RELS,
      packId: 'fantasy',
      stepYears: 50,
      intensity: 'standard',
      seed: 'chronicle-seed-99',
    });

    const second = simulateHistory({
      entities: SAMPLE_ACTORS,
      events: [{ id: 'ev-0', title: 'Founding', sortOrder: 50 }],
      relationships: SAMPLE_RELS,
      packId: 'fantasy',
      stepYears: 50,
      intensity: 'standard',
      seed: 'chronicle-seed-99',
    });

    expect(first.eventsCount).toBeGreaterThan(0);
    expect(first.proposals.map((p) => p.title)).toEqual(second.proposals.map((p) => p.title));
    expect(
      first.proposals
        .filter((p) => p.eventPayload)
        .map((p) => p.eventPayload?.sortOrder),
    ).toEqual(
      second.proposals
        .filter((p) => p.eventPayload)
        .map((p) => p.eventPayload?.sortOrder),
    );
  });

  it('respects mortality invariants: dead or retired characters never act after death_order', () => {
    expect(isActorAliveAt(SAMPLE_ACTORS[3]!, 50)).toBe(false);
    expect(isActorAliveAt(SAMPLE_ACTORS[4]!, 50)).toBe(false);
    expect(isActorAliveAt(SAMPLE_ACTORS[0]!, 50)).toBe(true);
    expect(parseEntityLifespan(SAMPLE_ACTORS[3]!.fields).isDeceased).toBe(true);

    const res = simulateHistory({
      entities: SAMPLE_ACTORS,
      events: [{ id: 'ev-0', title: 'Founding', sortOrder: 50 }],
      relationships: SAMPLE_RELS,
      packId: 'fantasy',
      stepYears: 100,
      intensity: 'volatile',
      seed: 'mortality-check-7',
    });

    const eventProposals = res.proposals.filter((p) => p.proposalKind === 'create_event');
    expect(eventProposals.length).toBeGreaterThan(0);

    for (const ev of eventProposals) {
      const participants = ev.eventPayload?.participantNames ?? [];
      expect(participants).not.toContain('King Cedric Old');
      expect(participants).not.toContain('Retired Admiral');
    }

    // Any mortality edit generated during the run records death_order & is_deceased = 'true'
    for (const edit of res.proposals.filter((p) => p.proposalKind === 'edit_entity')) {
      expect(edit.entityPayload?.fields['is_deceased']).toBe('true');
      expect(Number(edit.entityPayload?.fields['death_order'])).toBeGreaterThanOrEqual(50);
    }
  });

  it('preserves causal ordering across consecutive event proposals and clamps relationship scores', () => {
    const res = simulateHistory({
      entities: SAMPLE_ACTORS,
      events: [{ id: 'ev-0', title: 'Base', sortOrder: 100 }],
      relationships: SAMPLE_RELS,
      packId: 'modern',
      stepYears: 80,
      intensity: 'volatile',
      seed: 'causal-order-123',
      includeCompetingTruths: true,
    });

    const evOrders = res.proposals
      .filter((p) => p.proposalKind === 'create_event')
      .map((p) => p.eventPayload!.sortOrder);

    for (let i = 1; i < evOrders.length; i++) {
      expect(evOrders[i]!).toBeGreaterThanOrEqual(evOrders[i - 1]!);
    }

    const relProposals = res.proposals.filter(
      (p) => p.proposalKind === 'create_relationship' || p.proposalKind === 'update_relationship',
    );
    for (const rel of relProposals) {
      const rp = rel.relationshipPayload!;
      expect(rp.sourceToTargetScore).toBeGreaterThanOrEqual(-100);
      expect(rp.sourceToTargetScore).toBeLessThanOrEqual(100);
      expect(rp.targetToSourceScore).toBeGreaterThanOrEqual(-100);
      expect(rp.targetToSourceScore).toBeLessThanOrEqual(100);
    }

    expect(res.perspectivesCount).toBeGreaterThan(0);
  });

  it('seeds a starter cast when a brand-new world is empty and toggle is enabled', () => {
    const res = simulateHistory({
      entities: [],
      events: [],
      relationships: [],
      packId: 'modern',
      startOrder: 0,
      stepYears: 50,
      intensity: 'standard',
      seed: 'starter-modern-1',
      seedStarterCastIfEmpty: true,
    });

    expect(res.entityCreatesCount).toBeGreaterThanOrEqual(5);
    expect(res.eventsCount).toBeGreaterThan(0);
    expect(res.relationshipUpdatesCount).toBeGreaterThan(0);
  });
});

describe('lineageGen — bloodline & org hierarchy generator', () => {
  const VALID_FLAGS = new Set(['bio', 'half', 'adopted', 'spouse']);

  it('is deterministic and enforces strict birth_order & bloodline_flag invariants', () => {
    const runA = generateLineageTree({
      mode: 'family',
      generations: 4,
      size: 10,
      dramaLevel: 'cutthroat',
      packId: 'fantasy',
      baseYear: 100,
      seed: 'house-test-42',
    });

    const runB = generateLineageTree({
      mode: 'family',
      generations: 4,
      size: 10,
      dramaLevel: 'cutthroat',
      packId: 'fantasy',
      baseYear: 100,
      seed: 'house-test-42',
    });

    expect(runA.proposals.map((p) => p.title)).toEqual(runB.proposals.map((p) => p.title));

    const birthByName = new Map<string, number>();
    for (const p of runA.proposals) {
      if (p.proposalKind === 'create_entity' && p.entityPayload) {
        const b = Number(p.entityPayload.fields['birth_order']);
        expect(Number.isFinite(b)).toBe(true);
        birthByName.set(p.entityPayload.name, b);
      }
    }

    for (const p of runA.proposals) {
      if (p.proposalKind !== 'create_relationship' || !p.relationshipPayload) continue;
      const rp = p.relationshipPayload;
      expect(rp.category).toBe('family');
      expect(VALID_FLAGS.has(rp.bloodlineFlag ?? '')).toBe(true);
      expect(rp.sourceToTargetScore).toBeGreaterThanOrEqual(-100);
      expect(rp.sourceToTargetScore).toBeLessThanOrEqual(100);
      expect(rp.targetToSourceScore).toBeGreaterThanOrEqual(-100);
      expect(rp.targetToSourceScore).toBeLessThanOrEqual(100);

      if (rp.label !== 'Spouse' && rp.label !== 'Sibling') {
        const parentBirth = birthByName.get(rp.sourceName);
        const childBirth = birthByName.get(rp.targetName);
        expect(parentBirth).toBeDefined();
        expect(childBirth).toBeDefined();
        expect(childBirth!).toBeGreaterThan(parentBirth!);
      }
    }
  });

  it('builds a setting-matched org hierarchy wired to an anchor faction', () => {
    const res = generateLineageTree({
      mode: 'org',
      generations: 3,
      size: 7,
      dramaLevel: 'realistic',
      packId: 'modern',
      anchorEntity: {
        id: 'fac-1',
        name: 'Helios Directorate',
        entityType: 'faction',
      },
      seed: 'org-modern-88',
    });

    expect(res.houseOrOrgName).toBe('Helios Directorate');
    const orgLinks = res.proposals.filter(
      (p) => p.proposalKind === 'create_relationship' && p.relationshipPayload?.category === 'org',
    );
    expect(orgLinks.length).toBeGreaterThanOrEqual(7);
    for (const link of orgLinks) {
      expect(link.relationshipPayload!.sourceToTargetScore).toBeGreaterThanOrEqual(-100);
      expect(link.relationshipPayload!.sourceToTargetScore).toBeLessThanOrEqual(100);
    }
  });
});

describe('branch isolation with node:sqlite', () => {
  it('never reads tombstoned rows on a forked branch and never mutates Main Canon', () => {
    const db = new DatabaseSync(':memory:');
    db.exec(`
      CREATE TABLE entities (
        id TEXT PRIMARY KEY,
        world_id TEXT NOT NULL,
        branch_id TEXT NOT NULL,
        overrides_entity_id TEXT,
        is_deleted INTEGER NOT NULL DEFAULT 0,
        entity_type TEXT NOT NULL,
        name TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'draft',
        fields_json TEXT NOT NULL DEFAULT '{}'
      );
      INSERT INTO entities VALUES
        ('e1', 'w1', 'main', NULL, 0, 'character', 'Alive Hero', 'canon', '{"birth_order":"10"}'),
        ('e2', 'w1', 'main', NULL, 0, 'character', 'Deleted In Fork', 'canon', '{"birth_order":"12"}'),
        ('e2-del', 'w1', 'fork', 'e2', 1, 'character', 'Deleted In Fork', 'canon', '{"birth_order":"12"}'),
        ('e3', 'w1', 'fork', NULL, 0, 'character', 'Fork Exclusive', 'draft', '{"birth_order":"20"}');
    `);

    const rows = db
      .prepare('SELECT * FROM entities WHERE world_id = ?')
      .all('w1') as Array<Record<string, unknown>>;

    const lineage: BranchLineageNode[] = [
      {
        id: 'main',
        worldId: 'w1',
        parentBranchId: null,
        name: 'Main Canon',
        forkDateOrder: 0,
        status: 'canon',
        summary: '',
        createdAt: 0,
        effectiveCutoffOrder: 50,
      },
      {
        id: 'fork',
        worldId: 'w1',
        parentBranchId: 'main',
        name: 'Alternate Fork',
        forkDateOrder: 50,
        status: 'active',
        summary: '',
        createdAt: 1,
        effectiveCutoffOrder: null,
      },
    ];

    const resolvedFork = resolveBranchedRows(rows, lineage, {
      getId: (r) => String(r['id']),
      getBranchId: (r) => String(r['branch_id']),
      getOverridesId: (r) =>
        typeof r['overrides_entity_id'] === 'string' ? r['overrides_entity_id'] : null,
      isDeleted: (r) => Number(r['is_deleted']) === 1,
    });

    const forkActors: SimActorSnapshot[] = resolvedFork.map((r) => ({
      id: String(r['id']),
      overridesEntityId:
        typeof r['overrides_entity_id'] === 'string' ? r['overrides_entity_id'] : null,
      name: String(r['name']),
      entityType: String(r['entity_type']),
      status: String(r['status']),
      fields: JSON.parse(String(r['fields_json'])) as Record<string, string>,
    }));

    expect(forkActors.map((a) => a.name)).toContain('Alive Hero');
    expect(forkActors.map((a) => a.name)).toContain('Fork Exclusive');
    expect(forkActors.map((a) => a.name)).not.toContain('Deleted In Fork');

    const sim = simulateHistory({
      entities: forkActors,
      packId: 'neutral',
      startOrder: 50,
      stepYears: 40,
      intensity: 'standard',
      seed: 'fork-isolation-1',
    });

    for (const p of sim.proposals) {
      if (p.eventPayload) {
        expect(p.eventPayload.participantNames).not.toContain('Deleted In Fork');
      }
    }

    // Confirm Main Canon row count is completely untouched
    const mainRows = db
      .prepare('SELECT COUNT(*) as cnt FROM entities WHERE branch_id = ?')
      .get('main') as { cnt: number };
    expect(mainRows.cnt).toBe(2);

    db.close();
  });
});
