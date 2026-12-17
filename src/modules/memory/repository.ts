import { dbClient, type SqlRow } from '../../core/db';
import type { ProposalKind, ProposalStatus } from '../../shared';
import type { CanonProposalRecord, LivingMemoryRecord, LivingMemoryState } from './types';

function safeJsonParse<T>(raw: unknown, fallback: T): T {
  if (typeof raw !== 'string' || !raw.trim()) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function mapLivingMemoryRow(row: SqlRow): LivingMemoryRecord {
  const parsed = safeJsonParse<Partial<LivingMemoryState>>(row['state_json'], {});
  const state: LivingMemoryState = {
    version: 2,
    scope: {
      branchId: typeof parsed.scope?.branchId === 'string' ? parsed.scope.branchId : '',
      anchorDateOrder:
        typeof parsed.scope?.anchorDateOrder === 'number' ? parsed.scope.anchorDateOrder : null,
    },
    ...(typeof parsed.coveredThroughSortOrder === 'number'
      ? { coveredThroughSortOrder: parsed.coveredThroughSortOrder }
      : {}),
    now: typeof parsed.now === 'string' ? parsed.now : '',
    canon: Array.isArray(parsed.canon)
      ? parsed.canon.filter((x): x is string => typeof x === 'string')
      : [],
    episodes: Array.isArray(parsed.episodes) ? parsed.episodes : [],
    openThreads: Array.isArray(parsed.openThreads)
      ? parsed.openThreads.filter((x): x is string => typeof x === 'string')
      : [],
    characterNotes:
      parsed.characterNotes && typeof parsed.characterNotes === 'object'
        ? (parsed.characterNotes as Record<string, string>)
        : {},
  };

  return {
    id: String(row['id'] ?? ''),
    sessionId: String(row['session_id'] ?? ''),
    coveredThroughMessageId:
      typeof row['covered_through_message_id'] === 'string'
        ? row['covered_through_message_id']
        : null,
    state,
    updatedAt: Number(row['updated_at'] ?? 0),
  };
}

function mapCanonProposalRow(row: SqlRow): CanonProposalRecord {
  return {
    id: String(row['id'] ?? ''),
    worldId: String(row['world_id'] ?? ''),
    branchId: String(row['branch_id'] ?? ''),
    sessionId: typeof row['session_id'] === 'string' ? row['session_id'] : null,
    proposalKind: String(row['proposal_kind'] ?? 'create_entity'),
    targetRef: safeJsonParse<Record<string, unknown>>(row['target_ref_json'], {}),
    payload: safeJsonParse<Record<string, unknown>>(row['payload_json'], {}),
    summary: String(row['summary'] ?? ''),
    status: (row['status'] as ProposalStatus) ?? 'pending',
    createdAt: Number(row['created_at'] ?? 0),
    resolvedAt: typeof row['resolved_at'] === 'number' ? row['resolved_at'] : null,
  };
}

export async function getLivingMemoryState(
  sessionId: string,
): Promise<LivingMemoryRecord | null> {
  const rows = await dbClient.query(
    'SELECT * FROM living_memory_states WHERE session_id = ? LIMIT 1',
    [sessionId],
  );
  return rows[0] ? mapLivingMemoryRow(rows[0]) : null;
}

export async function saveLivingMemoryState(input: {
  sessionId: string;
  coveredThroughMessageId: string | null;
  state: LivingMemoryState;
}): Promise<LivingMemoryRecord> {
  const now = Date.now();
  const id = crypto.randomUUID();
  const stateJson = JSON.stringify(input.state);

  await dbClient.exec(
    `INSERT INTO living_memory_states
     (id, session_id, covered_through_message_id, state_json, updated_at)
     VALUES (?, ?, ?, ?, ?)
     ON CONFLICT(session_id) DO UPDATE SET
       covered_through_message_id = excluded.covered_through_message_id,
       state_json = excluded.state_json,
       updated_at = excluded.updated_at`,
    [id, input.sessionId, input.coveredThroughMessageId, stateJson, now],
  );

  const saved = await getLivingMemoryState(input.sessionId);
  if (!saved) {
    throw new Error('Failed to save living memory state.');
  }
  return saved;
}

export async function deleteLivingMemoryState(sessionId: string): Promise<void> {
  await dbClient.exec('DELETE FROM living_memory_states WHERE session_id = ?', [sessionId]);
}

export async function createCanonProposal(input: {
  id?: string;
  worldId: string;
  branchId: string;
  sessionId?: string | null;
  proposalKind: ProposalKind | string;
  targetRef: Record<string, unknown>;
  payload: Record<string, unknown>;
  summary: string;
  status?: ProposalStatus;
}): Promise<CanonProposalRecord> {
  const now = Date.now();
  const id = input.id ?? crypto.randomUUID();
  const status: ProposalStatus = input.status ?? 'pending';
  const resolvedAt = status === 'pending' ? null : now;

  await dbClient.exec(
    `INSERT INTO canon_proposals
     (id, world_id, branch_id, session_id, proposal_kind, target_ref_json, payload_json, summary, status, created_at, resolved_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      id,
      input.worldId,
      input.branchId,
      input.sessionId ?? null,
      input.proposalKind,
      JSON.stringify(input.targetRef),
      JSON.stringify(input.payload),
      input.summary,
      status,
      now,
      resolvedAt,
    ],
  );

  return {
    id,
    worldId: input.worldId,
    branchId: input.branchId,
    sessionId: input.sessionId ?? null,
    proposalKind: input.proposalKind,
    targetRef: input.targetRef,
    payload: input.payload,
    summary: input.summary,
    status,
    createdAt: now,
    resolvedAt,
  };
}

export async function listCanonProposals(
  worldId: string,
  options?: {
    sessionId?: string;
    branchId?: string;
    status?: ProposalStatus;
  },
): Promise<CanonProposalRecord[]> {
  const clauses = ['world_id = ?'];
  const bind: Array<string> = [worldId];

  if (options?.sessionId) {
    clauses.push('session_id = ?');
    bind.push(options.sessionId);
  }
  if (options?.branchId) {
    clauses.push('branch_id = ?');
    bind.push(options.branchId);
  }
  if (options?.status) {
    clauses.push('status = ?');
    bind.push(options.status);
  }

  const rows = await dbClient.query(
    `SELECT * FROM canon_proposals WHERE ${clauses.join(' AND ')} ORDER BY created_at DESC`,
    bind,
  );
  return rows.map(mapCanonProposalRow);
}

export async function updateCanonProposalStatus(
  id: string,
  status: ProposalStatus,
  payloadOverride?: Record<string, unknown>,
): Promise<void> {
  const resolvedAt = status === 'pending' ? null : Date.now();
  if (payloadOverride) {
    await dbClient.exec(
      `UPDATE canon_proposals SET status = ?, payload_json = ?, resolved_at = ? WHERE id = ?`,
      [status, JSON.stringify(payloadOverride), resolvedAt, id],
    );
    return;
  }
  await dbClient.exec(
    `UPDATE canon_proposals SET status = ?, resolved_at = ? WHERE id = ?`,
    [status, resolvedAt, id],
  );
}
