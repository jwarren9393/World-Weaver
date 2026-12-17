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
  createCanonProposal,
  createEmptyLivingMemory,
  formatLivingMemoryForPrompt,
  getLivingMemoryState,
  listCanonProposals,
  parseExtractedProposals,
  parseLivingMemoryResponse,
  saveLivingMemoryState,
  selectMessagesToFold,
  updateCanonProposalStatus,
  type FoldableMessage,
} from '../src/modules/memory';

const WORLD_ID = 'world-mem-1';
const BRANCH_ID = 'branch-mem-1';
const SESSION_ID = 'session-mem-1';

function seedSession() {
  const now = Date.now();
  memDb
    .prepare(
      `INSERT INTO worlds (id, name, tagline, genre_tone, world_spine, art_style_prompt, calendar_json, default_skin, created_at, updated_at)
       VALUES (?, 'Eldoria', '', '', '', '', '{}', 'parchment', ?, ?)`,
    )
    .run(WORLD_ID, now, now);
  memDb
    .prepare(
      `INSERT INTO timeline_branches (id, world_id, name, parent_branch_id, fork_date_order, status, summary, created_at)
       VALUES (?, ?, 'Main Canon', NULL, 0, 'canon', '', ?)`,
    )
    .run(BRANCH_ID, WORLD_ID, now);
  memDb
    .prepare(
      `INSERT INTO play_sessions (id, world_id, branch_id, title, anchor_map_id, anchor_pin_id, anchor_date_order, cast_entity_ids_json, persona_entity_id, created_at, updated_at)
       VALUES (?, ?, ?, 'Harbor Watch', NULL, NULL, 100, '[]', NULL, ?, ?)`,
    )
    .run(SESSION_ID, WORLD_ID, BRANCH_ID, now, now);
}

describe('memory v2 & canon proposals', () => {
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
    seedSession();
  });

  it('selects older uncovered messages while keeping recent raw window', () => {
    const msgs: FoldableMessage[] = Array.from({ length: 15 }, (_, idx) => ({
      id: `m-${idx + 1}`,
      role: idx % 2 === 0 ? 'user' : 'assistant',
      content: `Beat ${idx + 1}`,
      sortOrder: idx + 1,
    }));

    // 15 uncovered, keep 8 => 7 foldable (>= 6 threshold)
    const batch1 = selectMessagesToFold(msgs, null, 8, 6);
    expect(batch1.map((m) => m.id)).toEqual(['m-1', 'm-2', 'm-3', 'm-4', 'm-5', 'm-6', 'm-7']);

    // Covered through m-7 => 8 uncovered, keep 8 => 0 foldable
    const batch2 = selectMessagesToFold(msgs, 'm-7', 8, 6);
    expect(batch2).toHaveLength(0);
  });

  it('parses fenced Living Memory JSON, enforces caps, and formats for prompt', () => {
    const fallback = createEmptyLivingMemory(BRANCH_ID, 100);
    const raw = `\`\`\`json
{
  "now": "Standing on the storm pier.",
  "canon": ["The lighthouse bell rang thrice.", "Captain Mara gave Aria a brass key."],
  "episodes": [{ "title": "Pier Arrival", "summary": "Met Mara in the rain." }],
  "openThreads": ["Unlock the cistern gate"],
  "characterNotes": { "Mara": "Guarded but willing to bargain." }
}
\`\`\``;

    const parsed = parseLivingMemoryResponse(raw, fallback, [1, 7]);
    expect(parsed.version).toBe(2);
    expect(parsed.scope).toEqual({ branchId: BRANCH_ID, anchorDateOrder: 100 });
    expect(parsed.now).toBe('Standing on the storm pier.');
    expect(parsed.canon).toHaveLength(2);
    expect(parsed.episodes[0]?.messageRange).toEqual([1, 7]);

    const promptBlock = formatLivingMemoryForPrompt(parsed);
    expect(promptBlock).toContain('Now: Standing on the storm pier.');
    expect(promptBlock).toContain('Pier Arrival: Met Mara in the rain.');
    expect(promptBlock).toContain('Mara: Guarded but willing to bargain.');

    // Malformed falls back cleanly
    expect(parseLivingMemoryResponse('not json at all', fallback, [1, 2])).toEqual(fallback);
  });

  it('upserts living_memory_states per session', async () => {
    const state1 = createEmptyLivingMemory(BRANCH_ID, 100);
    state1.now = 'First beat';
    await saveLivingMemoryState({
      sessionId: SESSION_ID,
      coveredThroughMessageId: null,
      state: state1,
    });

    const state2 = { ...state1, now: 'Updated beat' };
    await saveLivingMemoryState({
      sessionId: SESSION_ID,
      coveredThroughMessageId: null,
      state: state2,
    });

    const loaded = await getLivingMemoryState(SESSION_ID);
    expect(loaded?.state.now).toBe('Updated beat');
  });

  it('parses extracted proposals and persists canon_proposals lifecycle', async () => {
    const raw = JSON.stringify([
      {
        proposalKind: 'create_entity',
        title: 'Captain Mara',
        summary: 'Add harbor smuggler Captain Mara',
        payload: {
          name: 'Captain Mara',
          entityType: 'character',
          summary: 'Smuggler of the lower piers.',
          body: 'Carries a brass cistern key.',
          tags: ['harbor'],
          aliases: [],
          fields: {},
        },
      },
      {
        proposalKind: 'create_perspective',
        title: 'Mara Secret',
        summary: 'Mara knows about the flooded vault',
        payload: {
          subjectName: 'Port Valen',
          perspectiveKind: 'character',
          holderName: 'Captain Mara',
          confidence: 'secret',
          claimSummary: 'The lower cistern leads beneath the customs house.',
          claimBody: '',
        },
      },
    ]);

    const items = parseExtractedProposals(raw);
    expect(items).toHaveLength(2);
    expect(items[0]?.entityPayload?.name).toBe('Captain Mara');
    expect(items[1]?.perspectivePayload?.confidence).toBe('secret');

    const created = await createCanonProposal({
      id: items[0]!.id,
      worldId: WORLD_ID,
      branchId: BRANCH_ID,
      sessionId: SESSION_ID,
      proposalKind: items[0]!.proposalKind,
      targetRef: {},
      payload: items[0]!.entityPayload as unknown as Record<string, unknown>,
      summary: items[0]!.summary,
    });
    expect(created.status).toBe('pending');

    await updateCanonProposalStatus(created.id, 'accepted');
    const accepted = await listCanonProposals(WORLD_ID, {
      sessionId: SESSION_ID,
      status: 'accepted',
    });
    expect(accepted).toHaveLength(1);
    expect(accepted[0]?.resolvedAt).not.toBeNull();
  });
});
