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
      getKv: async (key: string): Promise<string | null> => {
        const row = memDb
          .prepare('SELECT value FROM app_kv WHERE key = ? LIMIT 1')
          .get(key) as { value?: string } | undefined;
        return typeof row?.value === 'string' ? row.value : null;
      },
      setKv: async (key: string, value: string): Promise<void> => {
        memDb
          .prepare(
            `INSERT INTO app_kv (key, value, updated_at) VALUES (?, ?, ?)
             ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`,
          )
          .run(key, value, Date.now());
      },
    },
  };
});

import { assembleDropInContext } from '../src/modules/dropin';
import { createEntity, listEntities } from '../src/modules/entities';
import { listPerspectivesForEntity } from '../src/modules/knowledge';
import {
  addPlayMessageSwipe,
  appendPlayMessage,
  applyPlayProposals,
  buildPlayMessagesPayload,
  createPlaySession,
  deletePlaySession,
  forkPlaySessionAtMessage,
  getPlaySessionMeta,
  listPlayMessages,
  listPlaySessions,
  selectPlayMessageSwipe,
} from '../src/modules/play';
import { listRelationships } from '../src/modules/relations';
import type { ProposalItem } from '../src/shared';

const WORLD_ID = 'world-play-1';
const CANON_ID = 'branch-play-canon';

function seedWorld() {
  const now = Date.now();
  memDb
    .prepare(
      `INSERT INTO worlds (id, name, tagline, genre_tone, world_spine, art_style_prompt, calendar_json, default_skin, created_at, updated_at)
       VALUES (?, 'Solstice', '', 'Atmospheric', 'A city of clocks.', '', '{}', 'parchment', ?, ?)`,
    )
    .run(WORLD_ID, now, now);
  memDb
    .prepare(
      `INSERT INTO timeline_branches (id, world_id, name, parent_branch_id, fork_date_order, status, summary, created_at)
       VALUES (?, ?, 'Main Canon', NULL, 0, 'canon', '', ?)`,
    )
    .run(CANON_ID, WORLD_ID, now);
}

describe('play repository, prompt builder & proposal application', () => {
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
    seedWorld();
  });

  it('creates sessions, manages swipes, forks paths, and cleans up app_kv on delete', async () => {
    const session = await createPlaySession(
      {
        worldId: WORLD_ID,
        branchId: CANON_ID,
        title: 'Clocktower Meeting',
        anchorDateOrder: 50,
      },
      { sceneMood: 'tense', openingPremise: 'The chimes stop.' },
    );

    const m1 = await appendPlayMessage({
      sessionId: session.id,
      role: 'user',
      content: 'I push open the iron door.',
    });
    const m2 = await appendPlayMessage({
      sessionId: session.id,
      role: 'assistant',
      content: 'The gears groan overhead.',
    });
    await appendPlayMessage({
      sessionId: session.id,
      role: 'narrator',
      content: 'A shadow darts past.',
    });

    const swiped = await addPlayMessageSwipe(m2.id, 'Dust cascades from the rafters.');
    expect(swiped?.swipes).toHaveLength(2);
    expect(swiped?.activeSwipeIndex).toBe(1);

    const selected = await selectPlayMessageSwipe(m2.id, 0);
    expect(selected?.content).toBe('The gears groan overhead.');

    const clamped = await selectPlayMessageSwipe(m2.id, 99);
    expect(clamped?.activeSwipeIndex).toBe(1);

    // Fork at m2 (excludes m3)
    const forked = await forkPlaySessionAtMessage(session.id, m2.id, 'Alternate Door');
    const forkedMsgs = await listPlayMessages(forked.id);
    expect(forkedMsgs).toHaveLength(2);
    expect(forkedMsgs.map((m) => m.sortOrder)).toEqual([m1.sortOrder, m2.sortOrder]);

    const forkedMeta = await getPlaySessionMeta(forked.id);
    expect(forkedMeta.parentSessionId).toBe(session.id);
    expect(forkedMeta.forkedFromMessageId).toBe(m2.id);

    await deletePlaySession(session.id);
    const remaining = await listPlaySessions(WORLD_ID, CANON_ID);
    expect(remaining.map((s) => s.id)).toEqual([forked.id]);

    const deletedMetaRow = memDb
      .prepare('SELECT * FROM app_kv WHERE key = ?')
      .get(`play_session_meta:${session.id}`);
    expect(deletedMetaRow).toBeUndefined();
  });

  it('builds 4D-scoped chat payloads for Play', async () => {
    const aria = await createEntity({
      worldId: WORLD_ID,
      branchId: CANON_ID,
      entityType: 'character',
      name: 'Aria',
      summary: 'Clockmaker.',
    });

    const packet = await assembleDropInContext({
      worldId: WORLD_ID,
      branchId: CANON_ID,
      anchorMapId: null,
      anchorPinId: null,
      anchorDateOrder: 50,
      castEntityIds: [aria.id],
      personaEntityId: null,
    });

    const payload = buildPlayMessagesPayload({
      contextPacket: packet,
      livingMemory: null,
      messages: [],
      sceneMood: 'atmospheric',
      openingPremise: 'Rain taps the skylight.',
      responseMode: 'character',
      targetSpeakerName: 'Aria',
    });

    expect(payload[0]?.role).toBe('system');
    expect(payload[0]?.content).toContain('Solstice');
    expect(payload[0]?.content).toContain('Aria');
    expect(payload[0]?.content).toContain('Rain taps the skylight.');
    expect(payload[1]?.role).toBe('user');
  });

  it('applies accepted proposals to canon and leaves rejected proposals untouched', async () => {
    const aria = await createEntity({
      worldId: WORLD_ID,
      branchId: CANON_ID,
      entityType: 'character',
      name: 'Aria',
      summary: 'Clockmaker.',
    });
    const session = await createPlaySession({
      worldId: WORLD_ID,
      branchId: CANON_ID,
      title: 'Workshop',
    });

    const items: ProposalItem[] = [
      {
        id: 'prop-accept-entity',
        proposalKind: 'create_entity',
        title: 'Master Kael',
        summary: 'Create Master Kael',
        status: 'accepted',
        entityPayload: {
          name: 'Master Kael',
          entityType: 'character',
          status: 'draft',
          summary: 'Guildmaster of clocks.',
          body: '',
          fields: {},
          tags: [],
          aliases: [],
        },
      },
      {
        id: 'prop-reject-entity',
        proposalKind: 'create_entity',
        title: 'Rejected Ghost',
        summary: 'Should not exist',
        status: 'rejected',
        entityPayload: {
          name: 'Rejected Ghost',
          entityType: 'character',
          status: 'draft',
          summary: 'Never added.',
          body: '',
          fields: {},
          tags: [],
          aliases: [],
        },
      },
      {
        id: 'prop-accept-rel',
        proposalKind: 'create_relationship',
        title: 'Aria & Kael',
        summary: 'Rivalry',
        status: 'accepted',
        relationshipPayload: {
          sourceName: 'Aria',
          targetName: 'Master Kael',
          category: 'personal',
          label: 'apprentice-rival',
          sourceToTargetScore: -20,
          targetToSourceScore: 15,
          notes: 'Tense respect.',
        },
      },
      {
        id: 'prop-accept-persp',
        proposalKind: 'create_perspective',
        title: 'Aria Secret',
        summary: 'Aria suspects Kael',
        status: 'accepted',
        perspectivePayload: {
          subjectName: 'Master Kael',
          perspectiveKind: 'character',
          holderName: 'Aria',
          confidence: 'belief',
          claimSummary: 'Kael hid the mainspring.',
          claimBody: '',
        },
      },
    ];

    const res = await applyPlayProposals({
      worldId: WORLD_ID,
      branchId: CANON_ID,
      sessionId: session.id,
      items,
      existingEntities: [aria],
      existingRelationships: [],
    });

    expect(res).toEqual({
      appliedCount: 3,
      rejectedCount: 1,
      skippedCount: 0,
      unresolvedSummaries: [],
    });

    const entitiesAfter = await listEntities(WORLD_ID, CANON_ID);
    expect(entitiesAfter.map((e) => e.name)).toContain('Master Kael');
    expect(entitiesAfter.map((e) => e.name)).not.toContain('Rejected Ghost');

    const relsAfter = await listRelationships(WORLD_ID, CANON_ID);
    expect(relsAfter).toHaveLength(1);
    expect(relsAfter[0]?.label).toBe('apprentice-rival');

    const kael = entitiesAfter.find((e) => e.name === 'Master Kael')!;
    const perspsAfter = await listPerspectivesForEntity(WORLD_ID, CANON_ID, kael.id);
    expect(perspsAfter).toHaveLength(1);
    expect(perspsAfter[0]?.claimSummary).toBe('Kael hid the mainspring.');
  });
});
