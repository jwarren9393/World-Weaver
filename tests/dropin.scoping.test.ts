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
      getKv: async () => null,
      setKv: async () => undefined,
    },
  };
});

import { createMap, createMapPin, listMapLayers } from '../src/modules/atlas/repository';
import {
  assembleDropInContext,
  canScopeSeePerspective,
  extractDeterministicKeywords,
  formatDropInContextForPrompt,
  isEraActiveAtDate,
  isEventVisibleAtDate,
  isOrderActiveAtDate,
  parseLibrarianQueries,
  runLibrarianRetrieval,
} from '../src/modules/dropin';
import { createEntity } from '../src/modules/entities';
import { createPerspective } from '../src/modules/knowledge';
import { createRelationship } from '../src/modules/relations';
import { createEra, createEvent, forkBranch } from '../src/modules/timeline';

const WORLD_ID = 'world-dropin-1';
const CANON_ID = 'branch-canon';

function seedWorldAndCanon() {
  const now = Date.now();
  memDb
    .prepare(
      `INSERT INTO worlds (id, name, tagline, genre_tone, world_spine, art_style_prompt, calendar_json, default_skin, created_at, updated_at)
       VALUES (?, 'Aethelgard', 'Sunken empires', 'Low-magic literary', 'A fractured coastal realm.', '', '{}', 'parchment', ?, ?)`,
    )
    .run(WORLD_ID, now, now);
  memDb
    .prepare(
      `INSERT INTO timeline_branches (id, world_id, name, parent_branch_id, fork_date_order, status, summary, created_at)
       VALUES (?, ?, 'Main Canon', NULL, 0, 'canon', '', ?)`,
    )
    .run(CANON_ID, WORLD_ID, now);
}

describe('dropin 4D scoping & slicer', () => {
  beforeEach(() => {
    memDb = new DatabaseSync(':memory:');
    memDb.exec('PRAGMA foreign_keys = ON;');
    applyMigrations({
      exec: (sql) => memDb.exec(sql),
      queryCurrentVersion: () => {
        const row = memDb
          .prepare('SELECT COALESCE(MAX(version), 0) AS v FROM schema_migrations')
          .get() as { v: number };
        return Number(row.v ?? 0);
      },
      recordVersion: (version, name, appliedAt) => {
        memDb
          .prepare('INSERT INTO schema_migrations (version, name, applied_at) VALUES (?, ?, ?)')
          .run(version, name, appliedAt);
      },
    });
    seedWorldAndCanon();
  });

  it('enforces temporal boundary helpers cleanly', () => {
    expect(isOrderActiveAtDate(100, 200, 150)).toBe(true);
    expect(isOrderActiveAtDate(100, 200, 99)).toBe(false);
    expect(isOrderActiveAtDate(100, 200, 201)).toBe(false);
    expect(isOrderActiveAtDate(100, 200, null)).toBe(true);

    expect(isEventVisibleAtDate(150, 150)).toBe(true);
    expect(isEventVisibleAtDate(151, 150)).toBe(false);

    expect(isEraActiveAtDate(100, 200, 100)).toBe(true);
    expect(isEraActiveAtDate(100, null, 999)).toBe(true);
    expect(isEraActiveAtDate(100, 200, 205)).toBe(false);
  });

  it('blocks unshared secrets and future perspectives while allowing cast/faction/region holders', () => {
    const rootMap = new Map<string, string>([
      ['char-1', 'char-1'],
      ['char-2', 'char-2'],
      ['fac-1', 'fac-1'],
      ['reg-1', 'reg-1'],
    ]);
    const access = {
      castEntityIds: new Set(['char-1']),
      castFactionIds: new Set(['fac-1']),
      castRegionIds: new Set(['reg-1']),
      allowObjectiveFacts: true,
    };

    // Objective secret is never leaked
    expect(
      canScopeSeePerspective(
        {
          perspectiveKind: 'objective',
          holderEntityId: null,
          validFromOrder: null,
          validToOrder: null,
          confidence: 'secret',
        },
        100,
        access,
        rootMap,
      ),
    ).toBe(false);

    // Objective fact is allowed
    expect(
      canScopeSeePerspective(
        {
          perspectiveKind: 'objective',
          holderEntityId: null,
          validFromOrder: null,
          validToOrder: null,
          confidence: 'fact',
        },
        100,
        access,
        rootMap,
      ),
    ).toBe(true);

    // Character secret held by cast member -> visible; held by outsider -> hidden
    expect(
      canScopeSeePerspective(
        {
          perspectiveKind: 'character',
          holderEntityId: 'char-1',
          validFromOrder: null,
          validToOrder: null,
          confidence: 'secret',
        },
        100,
        access,
        rootMap,
      ),
    ).toBe(true);
    expect(
      canScopeSeePerspective(
        {
          perspectiveKind: 'character',
          holderEntityId: 'char-2',
          validFromOrder: null,
          validToOrder: null,
          confidence: 'secret',
        },
        100,
        access,
        rootMap,
      ),
    ).toBe(false);

    // Faction & region secrets held by cast's faction / anchor region -> visible
    expect(
      canScopeSeePerspective(
        {
          perspectiveKind: 'faction',
          holderEntityId: 'fac-1',
          validFromOrder: 50,
          validToOrder: 150,
          confidence: 'secret',
        },
        100,
        access,
        rootMap,
      ),
    ).toBe(true);
    expect(
      canScopeSeePerspective(
        {
          perspectiveKind: 'region',
          holderEntityId: 'reg-1',
          validFromOrder: 120,
          validToOrder: null,
          confidence: 'rumor',
        },
        100,
        access,
        rootMap,
      ),
    ).toBe(false);
  });

  it('assembles 4D slice with branch isolation, date cutoffs, 1-hop neighborhood, and budget formatting', async () => {
    const aria = await createEntity({
      worldId: WORLD_ID,
      branchId: CANON_ID,
      entityType: 'character',
      name: 'Aria',
      summary: 'Archivist of [[Port Valen]].',
    });
    const outsider = await createEntity({
      worldId: WORLD_ID,
      branchId: CANON_ID,
      entityType: 'character',
      name: 'Vane',
      summary: 'Rival spy.',
    });
    const guild = await createEntity({
      worldId: WORLD_ID,
      branchId: CANON_ID,
      entityType: 'faction',
      name: 'Tide Guild',
      summary: 'Harbor merchants.',
    });
    const port = await createEntity({
      worldId: WORLD_ID,
      branchId: CANON_ID,
      entityType: 'location',
      name: 'Port Valen',
      summary: 'Mist-shrouded harbor.',
    });

    // Org relationship connects Aria to Tide Guild
    await createRelationship({
      worldId: WORLD_ID,
      branchId: CANON_ID,
      sourceEntityId: aria.id,
      targetEntityId: guild.id,
      category: 'org',
      label: 'member',
      validFromOrder: 50,
    });

    await createEra({
      worldId: WORLD_ID,
      branchId: CANON_ID,
      name: 'First Tide',
      startOrder: 1,
      endOrder: 200,
    });

    await createEvent({
      worldId: WORLD_ID,
      branchId: CANON_ID,
      title: 'Harbor Treaty',
      sortOrder: 100,
      summary: 'Peace signed at Port Valen.',
      participantEntityIds: [aria.id],
    });

    // Perspectives
    await createPerspective({
      worldId: WORLD_ID,
      branchId: CANON_ID,
      subjectEntityId: port.id,
      perspectiveKind: 'faction',
      holderEntityId: guild.id,
      confidence: 'secret',
      claimSummary: 'Guild controls the lower vaults.',
    });
    await createPerspective({
      worldId: WORLD_ID,
      branchId: CANON_ID,
      subjectEntityId: aria.id,
      perspectiveKind: 'character',
      holderEntityId: outsider.id,
      confidence: 'secret',
      claimSummary: 'Vane plans to frame Aria.',
    });

    // Map + Pin
    const map = await createMap({ worldId: WORLD_ID, title: 'Coast' });
    const layers = await listMapLayers(map.id);
    const pinLayer = layers.find((l) => l.kind === 'pins')!;
    const pin = await createMapPin({
      mapId: map.id,
      layerId: pinLayer.id,
      branchId: CANON_ID,
      entityId: port.id,
      xNorm: 0.5,
      yNorm: 0.5,
      label: 'Port Valen',
    });

    // Fork a branch at date 150 and add a post-fork canon event at 180 (should NOT appear in forked branch)
    const forked = await forkBranch({
      worldId: WORLD_ID,
      parentBranchId: CANON_ID,
      name: 'What If',
      forkDateOrder: 150,
    });
    await createEvent({
      worldId: WORLD_ID,
      branchId: CANON_ID,
      title: 'Canon Post-Fork Event',
      sortOrder: 180,
      summary: 'Happened in Main Canon after fork.',
    });
    await createEvent({
      worldId: WORLD_ID,
      branchId: forked.id,
      title: 'Future Cataclysm',
      sortOrder: 300,
      summary: 'Should not leak at date 150.',
      participantEntityIds: [aria.id],
    });

    const packet = await assembleDropInContext({
      worldId: WORLD_ID,
      branchId: forked.id,
      anchorMapId: map.id,
      anchorPinId: pin.id,
      anchorDateOrder: 150,
      castEntityIds: [aria.id],
      personaEntityId: null,
    });

    expect(packet.activeEra?.name).toBe('First Tide');
    expect(packet.recentEvents.map((e) => e.title)).toEqual(['Harbor Treaty']);
    expect(packet.excludedCounts.futureEvents).toBe(1);
    expect(packet.perspectives.map((p) => p.claimSummary)).toEqual([
      'Guild controls the lower vaults.',
    ]);
    expect(packet.excludedCounts.hiddenPerspectives).toBe(1);
    expect(packet.neighborhoodCards.some((c) => c.name === 'Tide Guild')).toBe(true);

    const formatted = formatDropInContextForPrompt(packet, { maxChars: 1200 });
    expect(formatted.length).toBeLessThanOrEqual(1200);
    expect(formatted).toContain('Harbor Treaty');
    expect(formatted).not.toContain('Future Cataclysm');
    expect(formatted).not.toContain('Vane plans to frame Aria');
  });

  it('parses librarian queries and falls back to deterministic FTS lookup', async () => {
    expect(parseLibrarianQueries('```json\n["Sunken Spire", "Ash Pact"]\n```')).toEqual([
      'Sunken Spire',
      'Ash Pact',
    ]);
    expect(extractDeterministicKeywords('Tell me about the Sunken Spire and Ironwood!', 3)).toEqual([
      'Tell',
      'Sunken',
      'Spire',
    ]);

    await createEntity({
      worldId: WORLD_ID,
      branchId: CANON_ID,
      entityType: 'location',
      name: 'Sunken Spire',
      summary: 'An ancient lighthouse beneath the waves.',
    });

    const hits = await runLibrarianRetrieval({
      worldId: WORLD_ID,
      branchId: CANON_ID,
      queryText: 'What lies beneath Sunken Spire?',
      alreadyIncludedRootIds: new Set(),
      useAi: false,
    });

    expect(hits).toHaveLength(1);
    expect(hits[0]?.name).toBe('Sunken Spire');
  });
});
