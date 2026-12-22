import {
  buildInPlaceholders,
  dbClient,
  getBranchLineage,
  resolveBranchedRows,
  type BatchStatement,
  type SqlRow,
} from '../../core/db';
import type { TimelineBranchRecord } from '../worlds';
import type {
  BranchDiffItem,
  BranchDiffSummary,
  CreateEraInput,
  CreateEventInput,
  EraRecord,
  EventRecord,
  ForkBranchInput,
  UpdateEraInput,
  UpdateEventInput,
} from './types';

function parseStringArray(raw: unknown): string[] {
  if (typeof raw !== 'string' || !raw) return [];
  try {
    const parsed = JSON.parse(raw) as unknown;
    return Array.isArray(parsed)
      ? parsed.filter((x): x is string => typeof x === 'string')
      : [];
  } catch {
    return [];
  }
}

function mapEraRow(row: SqlRow): EraRecord {
  return {
    id: String(row['id'] ?? ''),
    worldId: String(row['world_id'] ?? ''),
    branchId: String(row['branch_id'] ?? ''),
    overridesEraId: typeof row['overrides_era_id'] === 'string' ? row['overrides_era_id'] : null,
    isDeleted: Number(row['is_deleted'] ?? 0) === 1,
    name: String(row['name'] ?? ''),
    startOrder: Number(row['start_order'] ?? 0),
    endOrder: typeof row['end_order'] === 'number' ? row['end_order'] : null,
    color: String(row['color'] ?? '#8c6239'),
    summary: String(row['summary'] ?? ''),
  };
}

function mapEventRow(row: SqlRow): EventRecord {
  return {
    id: String(row['id'] ?? ''),
    worldId: String(row['world_id'] ?? ''),
    branchId: String(row['branch_id'] ?? ''),
    overridesEventId:
      typeof row['overrides_event_id'] === 'string' ? row['overrides_event_id'] : null,
    isDeleted: Number(row['is_deleted'] ?? 0) === 1,
    eraId: typeof row['era_id'] === 'string' ? row['era_id'] : null,
    track: String(row['track'] ?? 'main'),
    title: String(row['title'] ?? ''),
    dateLabel: String(row['date_label'] ?? ''),
    sortOrder: Number(row['sort_order'] ?? 0),
    endSortOrder: typeof row['end_sort_order'] === 'number' ? row['end_sort_order'] : null,
    mapId: typeof row['map_id'] === 'string' ? row['map_id'] : null,
    xNorm: typeof row['x_norm'] === 'number' ? row['x_norm'] : null,
    yNorm: typeof row['y_norm'] === 'number' ? row['y_norm'] : null,
    summary: String(row['summary'] ?? ''),
    body: String(row['body'] ?? ''),
    participantEntityIds: parseStringArray(row['participant_entity_ids_json']),
  };
}

function mapBranchRow(row: SqlRow): TimelineBranchRecord {
  return {
    id: String(row['id'] ?? ''),
    worldId: String(row['world_id'] ?? ''),
    name: String(row['name'] ?? ''),
    parentBranchId: typeof row['parent_branch_id'] === 'string' ? row['parent_branch_id'] : null,
    forkDateOrder: Number(row['fork_date_order'] ?? 0),
    status: (row['status'] as TimelineBranchRecord['status']) ?? 'active',
    summary: String(row['summary'] ?? ''),
    createdAt: Number(row['created_at'] ?? 0),
  };
}

// --- Eras ---

export async function listEras(worldId: string, branchId: string): Promise<EraRecord[]> {
  const lineage = await getBranchLineage(worldId, branchId, (s, b) => dbClient.query(s, b));
  if (lineage.length === 0) return [];
  const branchIds = lineage.map((n) => n.id);
  const placeholders = buildInPlaceholders(branchIds.length);

  const rows = await dbClient.query(
    `SELECT * FROM eras WHERE world_id = ? AND branch_id IN (${placeholders}) ORDER BY start_order ASC`,
    [worldId, ...branchIds],
  );
  const resolved = resolveBranchedRows(rows.map(mapEraRow), lineage, {
    getId: (r) => r.id,
    getBranchId: (r) => r.branchId,
    getOverridesId: (r) => r.overridesEraId,
    isDeleted: (r) => r.isDeleted,
    getOrderValue: (r) => r.startOrder,
  });

  return resolved.sort((a, b) => a.startOrder - b.startOrder || a.name.localeCompare(b.name));
}

export async function createEra(input: CreateEraInput): Promise<EraRecord> {
  const record: EraRecord = {
    id: crypto.randomUUID(),
    worldId: input.worldId,
    branchId: input.branchId,
    overridesEraId: null,
    isDeleted: false,
    name: input.name.trim() || 'Untitled Era',
    startOrder: Math.round(input.startOrder),
    endOrder: input.endOrder !== undefined && input.endOrder !== null ? Math.round(input.endOrder) : null,
    color: input.color?.trim() || '#8c6239',
    summary: (input.summary ?? '').trim(),
  };

  await dbClient.exec(
    `INSERT INTO eras
     (id, world_id, branch_id, overrides_era_id, is_deleted, name, start_order, end_order, color, summary)
     VALUES (?, ?, ?, NULL, 0, ?, ?, ?, ?, ?)`,
    [
      record.id,
      record.worldId,
      record.branchId,
      record.name,
      record.startOrder,
      record.endOrder,
      record.color,
      record.summary,
    ],
  );

  return record;
}

export async function updateEra(
  id: string,
  patch: UpdateEraInput,
  activeBranchId?: string,
): Promise<EraRecord | null> {
  const rows = await dbClient.query('SELECT * FROM eras WHERE id = ? LIMIT 1', [id]);
  const existing = rows[0] ? mapEraRow(rows[0]) : null;
  if (!existing) return null;

  const isCow = Boolean(activeBranchId && existing.branchId !== activeBranchId);
  const rootId = existing.overridesEraId ?? existing.id;
  let existingOverride: EraRecord | null = null;
  let nearestAncestor: EraRecord | null = null;
  if (isCow && activeBranchId) {
    const lineage = await getBranchLineage(existing.worldId, activeBranchId, (sql, bind) =>
      dbClient.query(sql, bind),
    );
    const lineageIds = lineage.map((n) => n.id);
    if (lineageIds.length > 0) {
      const candidateRows = await dbClient.query(
        `SELECT * FROM eras
         WHERE branch_id IN (${buildInPlaceholders(lineageIds.length)})
           AND (id = ? OR overrides_era_id = ?)`,
        [...lineageIds, rootId, rootId],
      );
      const candidates = candidateRows.map(mapEraRow);
      existingOverride =
        candidates.find((c) => c.branchId === activeBranchId && c.overridesEraId === rootId) ??
        null;
      for (let i = lineage.length - 1; i >= 0; i -= 1) {
        const nodeId = lineage[i]?.id;
        if (!nodeId || nodeId === activeBranchId) continue;
        const hit = candidates.find((c) => c.branchId === nodeId);
        if (hit) {
          nearestAncestor = hit;
          break;
        }
      }
    }
  }

  const base = existingOverride ?? nearestAncestor ?? existing;
  const nextName = patch.name !== undefined ? patch.name.trim() || base.name : base.name;
  const nextStart =
    patch.startOrder !== undefined ? Math.round(patch.startOrder) : base.startOrder;
  const nextEnd =
    patch.endOrder !== undefined
      ? patch.endOrder !== null
        ? Math.round(patch.endOrder)
        : null
      : base.endOrder;
  const nextColor = patch.color !== undefined ? patch.color.trim() || base.color : base.color;
  const nextSummary = patch.summary !== undefined ? patch.summary.trim() : base.summary;

  if (isCow && activeBranchId) {
    if (existingOverride) {
      await dbClient.exec(
        `UPDATE eras
         SET is_deleted = 0, name = ?, start_order = ?, end_order = ?, color = ?, summary = ?
         WHERE id = ?`,
        [nextName, nextStart, nextEnd, nextColor, nextSummary, existingOverride.id],
      );
      return {
        ...existingOverride,
        isDeleted: false,
        name: nextName,
        startOrder: nextStart,
        endOrder: nextEnd,
        color: nextColor,
        summary: nextSummary,
      };
    }

    const overrideId = crypto.randomUUID();
    await dbClient.exec(
      `INSERT INTO eras
       (id, world_id, branch_id, overrides_era_id, is_deleted, name, start_order, end_order, color, summary)
       VALUES (?, ?, ?, ?, 0, ?, ?, ?, ?, ?)`,
      [
        overrideId,
        existing.worldId,
        activeBranchId,
        rootId,
        nextName,
        nextStart,
        nextEnd,
        nextColor,
        nextSummary,
      ],
    );
    return {
      id: overrideId,
      worldId: existing.worldId,
      branchId: activeBranchId,
      overridesEraId: rootId,
      isDeleted: false,
      name: nextName,
      startOrder: nextStart,
      endOrder: nextEnd,
      color: nextColor,
      summary: nextSummary,
    };
  }

  await dbClient.exec(
    `UPDATE eras SET name = ?, start_order = ?, end_order = ?, color = ?, summary = ? WHERE id = ?`,
    [nextName, nextStart, nextEnd, nextColor, nextSummary, id],
  );

  return {
    ...existing,
    name: nextName,
    startOrder: nextStart,
    endOrder: nextEnd,
    color: nextColor,
    summary: nextSummary,
  };
}

export async function deleteEra(id: string, activeBranchId?: string): Promise<void> {
  const rows = await dbClient.query('SELECT * FROM eras WHERE id = ? LIMIT 1', [id]);
  const existing = rows[0] ? mapEraRow(rows[0]) : null;
  if (!existing) return;

  if (activeBranchId && existing.branchId !== activeBranchId) {
    const rootId = existing.overridesEraId ?? existing.id;
    const overrideRows = await dbClient.query(
      'SELECT id FROM eras WHERE branch_id = ? AND overrides_era_id = ? LIMIT 1',
      [activeBranchId, rootId],
    );
    const existingOverrideId =
      typeof overrideRows[0]?.['id'] === 'string' ? overrideRows[0]['id'] : null;

    if (existingOverrideId) {
      await dbClient.exec('UPDATE eras SET is_deleted = 1 WHERE id = ?', [existingOverrideId]);
      return;
    }

    await dbClient.exec(
      `INSERT INTO eras
       (id, world_id, branch_id, overrides_era_id, is_deleted, name, start_order, end_order, color, summary)
       VALUES (?, ?, ?, ?, 1, ?, ?, ?, ?, ?)`,
      [
        crypto.randomUUID(),
        existing.worldId,
        activeBranchId,
        rootId,
        existing.name,
        existing.startOrder,
        existing.endOrder,
        existing.color,
        existing.summary,
      ],
    );
    return;
  }

  if (existing.overridesEraId !== null) {
    await dbClient.exec('UPDATE eras SET is_deleted = 1 WHERE id = ?', [id]);
    return;
  }

  await dbClient.exec('UPDATE eras SET is_deleted = 1 WHERE id = ?', [id]);
}

// --- Events ---

export async function listEvents(
  worldId: string,
  branchId: string,
  filters?: { eraId?: string | 'all'; track?: string | 'all' },
): Promise<EventRecord[]> {
  const lineage = await getBranchLineage(worldId, branchId, (s, b) => dbClient.query(s, b));
  if (lineage.length === 0) return [];
  const branchIds = lineage.map((n) => n.id);
  const placeholders = buildInPlaceholders(branchIds.length);

  const rows = await dbClient.query(
    `SELECT * FROM events WHERE world_id = ? AND branch_id IN (${placeholders}) ORDER BY sort_order ASC`,
    [worldId, ...branchIds],
  );

  const resolved = resolveBranchedRows(rows.map(mapEventRow), lineage, {
    getId: (r) => r.id,
    getBranchId: (r) => r.branchId,
    getOverridesId: (r) => r.overridesEventId,
    isDeleted: (r) => r.isDeleted,
    getOrderValue: (r) => r.sortOrder,
  });

  let canonicalFilterEraId: string | null = null;
  if (filters?.eraId && filters.eraId !== 'all') {
    const eraRows = await dbClient.query(
      'SELECT id, overrides_era_id FROM eras WHERE id = ? LIMIT 1',
      [filters.eraId],
    );
    const eraRow = eraRows[0];
    canonicalFilterEraId =
      eraRow && typeof eraRow['overrides_era_id'] === 'string'
        ? eraRow['overrides_era_id']
        : filters.eraId;
  }

  return resolved
    .filter((ev) => {
      if (canonicalFilterEraId && ev.eraId !== canonicalFilterEraId && ev.eraId !== filters?.eraId) {
        return false;
      }
      if (filters?.track && filters.track !== 'all' && ev.track !== filters.track) return false;
      return true;
    })
    .sort((a, b) => a.sortOrder - b.sortOrder || a.title.localeCompare(b.title));
}

export async function createEvent(input: CreateEventInput): Promise<EventRecord> {
  const record: EventRecord = {
    id: crypto.randomUUID(),
    worldId: input.worldId,
    branchId: input.branchId,
    overridesEventId: null,
    isDeleted: false,
    eraId: input.eraId ?? null,
    track: input.track?.trim() || 'main',
    title: input.title.trim() || 'Untitled Event',
    dateLabel: (input.dateLabel ?? '').trim(),
    sortOrder: Math.round(input.sortOrder),
    endSortOrder:
      input.endSortOrder !== undefined && input.endSortOrder !== null
        ? Math.round(input.endSortOrder)
        : null,
    mapId: input.mapId ?? null,
    xNorm: input.xNorm ?? null,
    yNorm: input.yNorm ?? null,
    summary: (input.summary ?? '').trim(),
    body: input.body ?? '',
    participantEntityIds: input.participantEntityIds ?? [],
  };

  await dbClient.exec(
    `INSERT INTO events
     (id, world_id, branch_id, overrides_event_id, is_deleted, era_id, track, title, date_label, sort_order, end_sort_order, map_id, x_norm, y_norm, summary, body, participant_entity_ids_json)
     VALUES (?, ?, ?, NULL, 0, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      record.id,
      record.worldId,
      record.branchId,
      record.eraId,
      record.track,
      record.title,
      record.dateLabel,
      record.sortOrder,
      record.endSortOrder,
      record.mapId,
      record.xNorm,
      record.yNorm,
      record.summary,
      record.body,
      JSON.stringify(record.participantEntityIds),
    ],
  );

  return record;
}

export async function updateEvent(
  id: string,
  patch: UpdateEventInput,
  activeBranchId?: string,
): Promise<EventRecord | null> {
  const rows = await dbClient.query('SELECT * FROM events WHERE id = ? LIMIT 1', [id]);
  const existing = rows[0] ? mapEventRow(rows[0]) : null;
  if (!existing) return null;

  const isCow = Boolean(activeBranchId && existing.branchId !== activeBranchId);
  const rootId = existing.overridesEventId ?? existing.id;
  let existingOverride: EventRecord | null = null;
  let nearestAncestor: EventRecord | null = null;
  if (isCow && activeBranchId) {
    const lineage = await getBranchLineage(existing.worldId, activeBranchId, (sql, bind) =>
      dbClient.query(sql, bind),
    );
    const lineageIds = lineage.map((n) => n.id);
    if (lineageIds.length > 0) {
      const candidateRows = await dbClient.query(
        `SELECT * FROM events
         WHERE branch_id IN (${buildInPlaceholders(lineageIds.length)})
           AND (id = ? OR overrides_event_id = ?)`,
        [...lineageIds, rootId, rootId],
      );
      const candidates = candidateRows.map(mapEventRow);
      existingOverride =
        candidates.find((c) => c.branchId === activeBranchId && c.overridesEventId === rootId) ??
        null;
      for (let i = lineage.length - 1; i >= 0; i -= 1) {
        const nodeId = lineage[i]?.id;
        if (!nodeId || nodeId === activeBranchId) continue;
        const hit = candidates.find((c) => c.branchId === nodeId);
        if (hit) {
          nearestAncestor = hit;
          break;
        }
      }
    }
  }

  const base = existingOverride ?? nearestAncestor ?? existing;
  const nextRecord: EventRecord = {
    ...base,
    isDeleted: false,
    eraId: patch.eraId !== undefined ? patch.eraId : base.eraId,
    track: patch.track !== undefined ? patch.track.trim() || base.track : base.track,
    title: patch.title !== undefined ? patch.title.trim() || base.title : base.title,
    dateLabel: patch.dateLabel !== undefined ? patch.dateLabel.trim() : base.dateLabel,
    sortOrder: patch.sortOrder !== undefined ? Math.round(patch.sortOrder) : base.sortOrder,
    endSortOrder:
      patch.endSortOrder !== undefined
        ? patch.endSortOrder !== null
          ? Math.round(patch.endSortOrder)
          : null
        : base.endSortOrder,
    mapId: patch.mapId !== undefined ? patch.mapId : base.mapId,
    xNorm: patch.xNorm !== undefined ? patch.xNorm : base.xNorm,
    yNorm: patch.yNorm !== undefined ? patch.yNorm : base.yNorm,
    summary: patch.summary !== undefined ? patch.summary.trim() : base.summary,
    body: patch.body !== undefined ? patch.body : base.body,
    participantEntityIds: patch.participantEntityIds ?? base.participantEntityIds,
  };

  if (isCow && activeBranchId) {
    if (existingOverride) {
      await dbClient.exec(
        `UPDATE events
         SET is_deleted = 0, era_id = ?, track = ?, title = ?, date_label = ?, sort_order = ?, end_sort_order = ?, map_id = ?, x_norm = ?, y_norm = ?, summary = ?, body = ?, participant_entity_ids_json = ?
         WHERE id = ?`,
        [
          nextRecord.eraId,
          nextRecord.track,
          nextRecord.title,
          nextRecord.dateLabel,
          nextRecord.sortOrder,
          nextRecord.endSortOrder,
          nextRecord.mapId,
          nextRecord.xNorm,
          nextRecord.yNorm,
          nextRecord.summary,
          nextRecord.body,
          JSON.stringify(nextRecord.participantEntityIds),
          existingOverride.id,
        ],
      );
      return {
        ...nextRecord,
        id: existingOverride.id,
        branchId: activeBranchId,
        overridesEventId: rootId,
      };
    }

    const overrideId = crypto.randomUUID();
    await dbClient.exec(
      `INSERT INTO events
       (id, world_id, branch_id, overrides_event_id, is_deleted, era_id, track, title, date_label, sort_order, end_sort_order, map_id, x_norm, y_norm, summary, body, participant_entity_ids_json)
       VALUES (?, ?, ?, ?, 0, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        overrideId,
        existing.worldId,
        activeBranchId,
        rootId,
        nextRecord.eraId,
        nextRecord.track,
        nextRecord.title,
        nextRecord.dateLabel,
        nextRecord.sortOrder,
        nextRecord.endSortOrder,
        nextRecord.mapId,
        nextRecord.xNorm,
        nextRecord.yNorm,
        nextRecord.summary,
        nextRecord.body,
        JSON.stringify(nextRecord.participantEntityIds),
      ],
    );
    return {
      ...nextRecord,
      id: overrideId,
      branchId: activeBranchId,
      overridesEventId: rootId,
    };
  }

  await dbClient.exec(
    `UPDATE events
     SET era_id = ?, track = ?, title = ?, date_label = ?, sort_order = ?, end_sort_order = ?, map_id = ?, x_norm = ?, y_norm = ?, summary = ?, body = ?, participant_entity_ids_json = ?
     WHERE id = ?`,
    [
      nextRecord.eraId,
      nextRecord.track,
      nextRecord.title,
      nextRecord.dateLabel,
      nextRecord.sortOrder,
      nextRecord.endSortOrder,
      nextRecord.mapId,
      nextRecord.xNorm,
      nextRecord.yNorm,
      nextRecord.summary,
      nextRecord.body,
      JSON.stringify(nextRecord.participantEntityIds),
      id,
    ],
  );

  return nextRecord;
}

export async function deleteEvent(id: string, activeBranchId?: string): Promise<void> {
  const rows = await dbClient.query('SELECT * FROM events WHERE id = ? LIMIT 1', [id]);
  const existing = rows[0] ? mapEventRow(rows[0]) : null;
  if (!existing) return;

  if (activeBranchId && existing.branchId !== activeBranchId) {
    const rootId = existing.overridesEventId ?? existing.id;
    const overrideRows = await dbClient.query(
      'SELECT id FROM events WHERE branch_id = ? AND overrides_event_id = ? LIMIT 1',
      [activeBranchId, rootId],
    );
    const existingOverrideId =
      typeof overrideRows[0]?.['id'] === 'string' ? overrideRows[0]['id'] : null;

    if (existingOverrideId) {
      await dbClient.exec('UPDATE events SET is_deleted = 1 WHERE id = ?', [existingOverrideId]);
      return;
    }

    await dbClient.exec(
      `INSERT INTO events
       (id, world_id, branch_id, overrides_event_id, is_deleted, era_id, track, title, date_label, sort_order, end_sort_order, map_id, x_norm, y_norm, summary, body, participant_entity_ids_json)
       VALUES (?, ?, ?, ?, 1, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        crypto.randomUUID(),
        existing.worldId,
        activeBranchId,
        rootId,
        existing.eraId,
        existing.track,
        existing.title,
        existing.dateLabel,
        existing.sortOrder,
        existing.endSortOrder,
        existing.mapId,
        existing.xNorm,
        existing.yNorm,
        existing.summary,
        existing.body,
        JSON.stringify(existing.participantEntityIds),
      ],
    );
    return;
  }

  if (existing.overridesEventId !== null) {
    await dbClient.exec('UPDATE events SET is_deleted = 1 WHERE id = ?', [id]);
    return;
  }

  await dbClient.exec('UPDATE events SET is_deleted = 1 WHERE id = ?', [id]);
}

export function listEventTracks(events: readonly EventRecord[]): string[] {
  const seen = new Set<string>(['main']);
  for (const ev of events) {
    if (ev.track.trim()) seen.add(ev.track.trim());
  }
  return Array.from(seen);
}

// --- Branches: Fork, Archive, Restore, Discard, Diff & Merge ---

async function getBranch(branchId: string): Promise<TimelineBranchRecord | null> {
  const rows = await dbClient.query('SELECT * FROM timeline_branches WHERE id = ? LIMIT 1', [
    branchId,
  ]);
  return rows[0] ? mapBranchRow(rows[0]) : null;
}

export async function forkBranch(input: ForkBranchInput): Promise<TimelineBranchRecord> {
  const parent = await getBranch(input.parentBranchId);
  if (!parent || parent.worldId !== input.worldId) {
    throw new Error('Parent timeline branch not found.');
  }
  if (parent.status !== 'canon' && parent.status !== 'active') {
    throw new Error('Cannot fork from an archived or merged timeline branch.');
  }

  const record: TimelineBranchRecord = {
    id: crypto.randomUUID(),
    worldId: input.worldId,
    name: input.name.trim() || 'What-If Timeline',
    parentBranchId: input.parentBranchId,
    forkDateOrder: Math.round(input.forkDateOrder),
    status: 'active',
    summary: (input.summary ?? '').trim(),
    createdAt: Date.now(),
  };

  await dbClient.exec(
    `INSERT INTO timeline_branches
     (id, world_id, name, parent_branch_id, fork_date_order, status, summary, created_at)
     VALUES (?, ?, ?, ?, ?, 'active', ?, ?)`,
    [
      record.id,
      record.worldId,
      record.name,
      record.parentBranchId,
      record.forkDateOrder,
      record.summary,
      record.createdAt,
    ],
  );

  return record;
}

export async function archiveBranch(branchId: string): Promise<void> {
  const branch = await getBranch(branchId);
  if (!branch) return;
  if (branch.status === 'canon') {
    throw new Error('Main Canon cannot be archived.');
  }
  await dbClient.exec("UPDATE timeline_branches SET status = 'archived' WHERE id = ?", [branchId]);
}

export async function restoreBranch(branchId: string): Promise<void> {
  const branch = await getBranch(branchId);
  if (!branch) return;
  if (branch.status === 'archived') {
    await dbClient.exec("UPDATE timeline_branches SET status = 'active' WHERE id = ?", [branchId]);
  }
}

export async function deleteBranch(branchId: string): Promise<void> {
  const branch = await getBranch(branchId);
  if (!branch) return;
  if (branch.status === 'canon') {
    throw new Error('Main Canon cannot be deleted.');
  }
  const childRows = await dbClient.query(
    'SELECT id, fork_date_order FROM timeline_branches WHERE parent_branch_id = ?',
    [branchId],
  );
  const statements: BatchStatement[] = [];
  for (const child of childRows) {
    const childId = typeof child['id'] === 'string' ? child['id'] : '';
    if (!childId) continue;
    const childForkOrder = Number(child['fork_date_order'] ?? 0);
    const nextForkOrder = Math.min(childForkOrder, branch.forkDateOrder);
    statements.push({
      sql: 'UPDATE timeline_branches SET parent_branch_id = ?, fork_date_order = ? WHERE id = ?',
      bind: [branch.parentBranchId, nextForkOrder, childId],
    });
  }
  // Clean up app_kv keys for branch-only play sessions and entities before cascading delete
  const branchSessions = await dbClient.query(
    'SELECT id FROM play_sessions WHERE branch_id = ?',
    [branchId],
  );
  const branchEntities = await dbClient.query(
    'SELECT id FROM entities WHERE branch_id = ?',
    [branchId],
  );
  for (const row of branchSessions) {
    const id = typeof row['id'] === 'string' ? row['id'] : '';
    if (id) {
      statements.push({
        sql: 'DELETE FROM app_kv WHERE key = ?',
        bind: [`play_session_meta:${id}`],
      });
    }
  }
  for (const row of branchEntities) {
    const id = typeof row['id'] === 'string' ? row['id'] : '';
    if (id) {
      statements.push({
        sql: 'DELETE FROM app_kv WHERE key = ?',
        bind: [`custom_name_profile:${id}`],
      });
    }
  }
  statements.push({ sql: 'DELETE FROM timeline_branches WHERE id = ?', bind: [branchId] });
  await dbClient.batch(statements);
}

async function resolveMergeTargetId(sourceBranch: TimelineBranchRecord): Promise<string> {
  const visited = new Set<string>([sourceBranch.id]);
  let cursorId = sourceBranch.parentBranchId;
  while (cursorId && !visited.has(cursorId)) {
    visited.add(cursorId);
    const parent = await getBranch(cursorId);
    if (!parent) break;
    if (parent.status === 'canon' || parent.status === 'active') {
      return parent.id;
    }
    cursorId = parent.parentBranchId;
  }
  const canonRows = await dbClient.query(
    "SELECT id FROM timeline_branches WHERE world_id = ? AND status = 'canon' ORDER BY created_at ASC LIMIT 1",
    [sourceBranch.worldId],
  );
  const canonId = typeof canonRows[0]?.['id'] === 'string' ? canonRows[0]['id'] : null;
  if (!canonId) {
    throw new Error('Target Main Canon branch not found.');
  }
  return canonId;
}

export async function computeBranchDiff(sourceBranchId: string): Promise<BranchDiffSummary> {
  const source = await getBranch(sourceBranchId);
  if (!source) {
    throw new Error('Timeline branch not found.');
  }
  const targetBranchId = await resolveMergeTargetId(source);

  const [entityRows, eraRows, eventRows, pinRows, strokeRows, relRows, perspRows] =
    await Promise.all([
      dbClient.query(
        'SELECT id, name, overrides_entity_id, is_deleted FROM entities WHERE branch_id = ?',
        [sourceBranchId],
      ),
      dbClient.query(
        'SELECT id, name, overrides_era_id, is_deleted FROM eras WHERE branch_id = ?',
        [sourceBranchId],
      ),
      dbClient.query(
        'SELECT id, title, overrides_event_id, is_deleted FROM events WHERE branch_id = ?',
        [sourceBranchId],
      ),
      dbClient.query(
        'SELECT id, label, overrides_pin_id, is_deleted FROM map_pins WHERE branch_id = ?',
        [sourceBranchId],
      ),
      dbClient.query(
        'SELECT id, label, tool, overrides_stroke_id, is_deleted FROM map_strokes WHERE branch_id = ?',
        [sourceBranchId],
      ),
      dbClient.query(
        'SELECT id, category, label, overrides_relationship_id, is_deleted FROM relationships WHERE branch_id = ?',
        [sourceBranchId],
      ),
      dbClient.query(
        'SELECT id, claim_summary, overrides_perspective_id, is_deleted FROM entity_perspectives WHERE branch_id = ?',
        [sourceBranchId],
      ),
    ]);

  const items: BranchDiffItem[] = [];
  const pushRow = (
    row: SqlRow,
    domain: BranchDiffItem['domain'],
    overrideCol: string,
    label: string,
  ) => {
    const id = String(row['id'] ?? '');
    const targetId = typeof row[overrideCol] === 'string' ? row[overrideCol] : null;
    const isDel = Number(row['is_deleted'] ?? 0) === 1;
    if (isDel && !targetId) return; // deleted branch-only draft cancels out
    const kind: BranchDiffItem['kind'] = isDel
      ? 'deleted'
      : targetId
        ? 'modified'
        : 'added';
    items.push({ id, domain, kind, label, targetId });
  };

  for (const r of entityRows) {
    pushRow(r, 'entity', 'overrides_entity_id', String(r['name'] ?? 'Wiki Entry'));
  }
  for (const r of eraRows) {
    pushRow(r, 'era', 'overrides_era_id', String(r['name'] ?? 'Era'));
  }
  for (const r of eventRows) {
    pushRow(r, 'event', 'overrides_event_id', String(r['title'] ?? 'Event'));
  }
  for (const r of pinRows) {
    pushRow(r, 'pin', 'overrides_pin_id', String(r['label'] ?? '') || 'Map Pin');
  }
  for (const r of strokeRows) {
    const lbl = String(r['label'] ?? '').trim() || `${String(r['tool'] ?? 'stroke')} stroke`;
    pushRow(r, 'stroke', 'overrides_stroke_id', lbl);
  }
  for (const r of relRows) {
    const lbl =
      String(r['label'] ?? '').trim() || `${String(r['category'] ?? 'link')} relationship`;
    pushRow(r, 'relationship', 'overrides_relationship_id', lbl);
  }
  for (const r of perspRows) {
    pushRow(
      r,
      'perspective',
      'overrides_perspective_id',
      String(r['claim_summary'] ?? 'Perspective'),
    );
  }

  let added = 0;
  let modified = 0;
  let deleted = 0;
  for (const item of items) {
    if (item.kind === 'added') added += 1;
    else if (item.kind === 'modified') modified += 1;
    else deleted += 1;
  }

  return {
    sourceBranchId,
    targetBranchId,
    items,
    counts: { added, modified, deleted, total: items.length },
  };
}

export async function mergeBranch(sourceBranchId: string): Promise<BranchDiffSummary> {
  const source = await getBranch(sourceBranchId);
  if (!source) {
    throw new Error('Timeline branch not found.');
  }
  if (source.status === 'canon') {
    throw new Error('Main Canon cannot be merged into itself.');
  }
  if (source.status !== 'active') {
    throw new Error('Only active branches can be merged.');
  }

  const diff = await computeBranchDiff(sourceBranchId);
  const targetBranchId = diff.targetBranchId;
  const now = Date.now();

  const [
    entityRows,
    eraRows,
    eventRows,
    pinRows,
    strokeRows,
    relRows,
    perspRows,
    worldEvents,
    worldPlaySessions,
    targetEntityRows,
    targetEraRows,
    targetEventRows,
    targetPinRows,
    targetStrokeRows,
    targetRelRows,
    targetPerspRows,
  ] = await Promise.all([
    dbClient.query('SELECT * FROM entities WHERE branch_id = ?', [sourceBranchId]),
    dbClient.query('SELECT * FROM eras WHERE branch_id = ?', [sourceBranchId]),
    dbClient.query('SELECT * FROM events WHERE branch_id = ?', [sourceBranchId]),
    dbClient.query('SELECT * FROM map_pins WHERE branch_id = ?', [sourceBranchId]),
    dbClient.query('SELECT * FROM map_strokes WHERE branch_id = ?', [sourceBranchId]),
    dbClient.query('SELECT * FROM relationships WHERE branch_id = ?', [sourceBranchId]),
    dbClient.query('SELECT * FROM entity_perspectives WHERE branch_id = ?', [sourceBranchId]),
    dbClient.query('SELECT id, participant_entity_ids_json FROM events WHERE world_id = ?', [
      source.worldId,
    ]),
    dbClient.query('SELECT id, cast_entity_ids_json FROM play_sessions WHERE world_id = ?', [
      source.worldId,
    ]),
    dbClient.query('SELECT id, overrides_entity_id FROM entities WHERE branch_id = ?', [
      targetBranchId,
    ]),
    dbClient.query('SELECT id, overrides_era_id FROM eras WHERE branch_id = ?', [targetBranchId]),
    dbClient.query('SELECT id, overrides_event_id FROM events WHERE branch_id = ?', [
      targetBranchId,
    ]),
    dbClient.query('SELECT id, overrides_pin_id FROM map_pins WHERE branch_id = ?', [
      targetBranchId,
    ]),
    dbClient.query('SELECT id, overrides_stroke_id FROM map_strokes WHERE branch_id = ?', [
      targetBranchId,
    ]),
    dbClient.query('SELECT id, overrides_relationship_id FROM relationships WHERE branch_id = ?', [
      targetBranchId,
    ]),
    dbClient.query(
      'SELECT id, overrides_perspective_id FROM entity_perspectives WHERE branch_id = ?',
      [targetBranchId],
    ),
  ]);

  const buildTargetIndex = (rows: Record<string, unknown>[], overrideCol: string) => {
    const owned = new Set<string>();
    const overrideByRoot = new Map<string, string>();
    for (const r of rows) {
      const rid = typeof r['id'] === 'string' ? r['id'] : '';
      if (!rid) continue;
      owned.add(rid);
      const ov = typeof r[overrideCol] === 'string' ? r[overrideCol] : null;
      if (ov) {
        overrideByRoot.set(ov, rid);
      }
    }
    return { owned, overrideByRoot };
  };

  const resolveTargetAction = (
    targetId: string,
    index: { owned: Set<string>; overrideByRoot: Map<string, string> },
  ): { mode: 'update'; effectiveTargetId: string } | { mode: 'rehome' } => {
    if (index.owned.has(targetId)) {
      return { mode: 'update', effectiveTargetId: targetId };
    }
    const existingTargetOverride = index.overrideByRoot.get(targetId);
    if (existingTargetOverride) {
      return { mode: 'update', effectiveTargetId: existingTargetOverride };
    }
    return { mode: 'rehome' };
  };

  const targetEntityIndex = buildTargetIndex(targetEntityRows, 'overrides_entity_id');
  const targetEraIndex = buildTargetIndex(targetEraRows, 'overrides_era_id');
  const targetEventIndex = buildTargetIndex(targetEventRows, 'overrides_event_id');
  const targetPinIndex = buildTargetIndex(targetPinRows, 'overrides_pin_id');
  const targetStrokeIndex = buildTargetIndex(targetStrokeRows, 'overrides_stroke_id');
  const targetRelIndex = buildTargetIndex(targetRelRows, 'overrides_relationship_id');
  const targetPerspIndex = buildTargetIndex(targetPerspRows, 'overrides_perspective_id');

  const entityIdMap = new Map<string, string>();
  const eraIdMap = new Map<string, string>();
  const eventIdMap = new Map<string, string>();
  const remapId = (map: ReadonlyMap<string, string>, val: unknown): string | null => {
    if (typeof val !== 'string' || !val) return null;
    return map.get(val) ?? val;
  };
  const remapParticipants = (raw: unknown): string => {
    const list = parseStringArray(raw);
    const seen = new Set<string>();
    const out: string[] = [];
    for (const pid of list) {
      const nextId = entityIdMap.get(pid) ?? pid;
      if (!seen.has(nextId)) {
        seen.add(nextId);
        out.push(nextId);
      }
    }
    return JSON.stringify(out);
  };
  const statements: BatchStatement[] = [];

  // 1. Entities
  for (const row of entityRows) {
    const id = String(row['id'] ?? '');
    const targetId =
      typeof row['overrides_entity_id'] === 'string' ? row['overrides_entity_id'] : null;
    const isDeleted = Number(row['is_deleted'] ?? 0) === 1;

    if (!targetId && !isDeleted) {
      statements.push({
        sql: 'UPDATE entities SET branch_id = ?, updated_at = ? WHERE id = ?',
        bind: [targetBranchId, now, id],
      });
    } else if (targetId) {
      const action = resolveTargetAction(targetId, targetEntityIndex);
      if (action.mode === 'rehome') {
        statements.push({
          sql: 'UPDATE entities SET branch_id = ?, updated_at = ? WHERE id = ?',
          bind: [targetBranchId, now, id],
        });
      } else if (!isDeleted) {
        const effectiveTargetId = action.effectiveTargetId;
        entityIdMap.set(id, effectiveTargetId);
        statements.push({
          sql: `UPDATE entities
                SET is_deleted = 0, entity_type = ?, name = ?, aliases_json = ?, status = ?, summary = ?, body = ?, fields_json = ?, avatar_media_id = ?, tags_json = ?, is_player_persona = ?, updated_at = ?
                WHERE id = ?`,
          bind: [
            row['entity_type'] ?? 'stub',
            row['name'] ?? '',
            row['aliases_json'] ?? '[]',
            row['status'] ?? 'draft',
            row['summary'] ?? '',
            row['body'] ?? '',
            row['fields_json'] ?? '{}',
            row['avatar_media_id'] ?? null,
            row['tags_json'] ?? '[]',
            Number(row['is_player_persona'] ?? 0),
            now,
            effectiveTargetId,
          ],
        });
        statements.push(
          {
            sql: 'UPDATE relationships SET source_entity_id = ? WHERE source_entity_id = ?',
            bind: [effectiveTargetId, id],
          },
          {
            sql: 'UPDATE relationships SET target_entity_id = ? WHERE target_entity_id = ?',
            bind: [effectiveTargetId, id],
          },
          {
            sql: 'UPDATE entity_perspectives SET subject_entity_id = ? WHERE subject_entity_id = ?',
            bind: [effectiveTargetId, id],
          },
          {
            sql: 'UPDATE entity_perspectives SET holder_entity_id = ? WHERE holder_entity_id = ?',
            bind: [effectiveTargetId, id],
          },
          {
            sql: 'UPDATE map_pins SET entity_id = ? WHERE entity_id = ?',
            bind: [effectiveTargetId, id],
          },
          {
            sql: 'UPDATE play_sessions SET persona_entity_id = ? WHERE persona_entity_id = ?',
            bind: [effectiveTargetId, id],
          },
          {
            sql: 'UPDATE play_messages SET speaker_entity_id = ? WHERE speaker_entity_id = ?',
            bind: [effectiveTargetId, id],
          },
          {
            sql: 'UPDATE entities SET overrides_entity_id = ? WHERE overrides_entity_id = ?',
            bind: [effectiveTargetId, id],
          },
          {
            sql: 'DELETE FROM entities WHERE id = ?',
            bind: [id],
          },
        );
      } else {
        const effectiveTargetId = action.effectiveTargetId;
        entityIdMap.set(id, effectiveTargetId);
        statements.push(
          {
            sql: 'UPDATE entities SET is_deleted = 1, updated_at = ? WHERE id = ?',
            bind: [now, effectiveTargetId],
          },
          {
            sql: 'UPDATE relationships SET source_entity_id = ? WHERE source_entity_id = ?',
            bind: [effectiveTargetId, id],
          },
          {
            sql: 'UPDATE relationships SET target_entity_id = ? WHERE target_entity_id = ?',
            bind: [effectiveTargetId, id],
          },
          {
            sql: 'UPDATE entity_perspectives SET subject_entity_id = ? WHERE subject_entity_id = ?',
            bind: [effectiveTargetId, id],
          },
          {
            sql: 'UPDATE entity_perspectives SET holder_entity_id = ? WHERE holder_entity_id = ?',
            bind: [effectiveTargetId, id],
          },
          {
            sql: 'UPDATE map_pins SET entity_id = ? WHERE entity_id = ?',
            bind: [effectiveTargetId, id],
          },
          {
            sql: 'UPDATE play_sessions SET persona_entity_id = ? WHERE persona_entity_id = ?',
            bind: [effectiveTargetId, id],
          },
          {
            sql: 'UPDATE play_messages SET speaker_entity_id = ? WHERE speaker_entity_id = ?',
            bind: [effectiveTargetId, id],
          },
          {
            sql: 'UPDATE entities SET overrides_entity_id = ? WHERE overrides_entity_id = ?',
            bind: [effectiveTargetId, id],
          },
          {
            sql: 'DELETE FROM entities WHERE id = ?',
            bind: [id],
          },
        );
      }
    } else {
      statements.push({
        sql: 'DELETE FROM entities WHERE id = ?',
        bind: [id],
      });
    }
  }

  // Remap any event participant arrays and play session casts referencing merged entity override IDs
  if (entityIdMap.size > 0) {
    for (const ev of worldEvents) {
      const evId = String(ev['id'] ?? '');
      const participants = parseStringArray(ev['participant_entity_ids_json']);
      let changed = false;
      const remapped: string[] = [];
      const seen = new Set<string>();
      for (const pid of participants) {
        const nextId = entityIdMap.get(pid) ?? pid;
        if (nextId !== pid) changed = true;
        if (!seen.has(nextId)) {
          seen.add(nextId);
          remapped.push(nextId);
        }
      }
      if (changed) {
        statements.push({
          sql: 'UPDATE events SET participant_entity_ids_json = ? WHERE id = ?',
          bind: [JSON.stringify(remapped), evId],
        });
      }
    }
    for (const ps of worldPlaySessions) {
      const psId = String(ps['id'] ?? '');
      const cast = parseStringArray(ps['cast_entity_ids_json']);
      let changed = false;
      const remapped: string[] = [];
      const seen = new Set<string>();
      for (const cid of cast) {
        const nextId = entityIdMap.get(cid) ?? cid;
        if (nextId !== cid) changed = true;
        if (!seen.has(nextId)) {
          seen.add(nextId);
          remapped.push(nextId);
        }
      }
      if (changed) {
        statements.push({
          sql: 'UPDATE play_sessions SET cast_entity_ids_json = ? WHERE id = ?',
          bind: [JSON.stringify(remapped), psId],
        });
      }
    }
  }

  // 2. Eras
  for (const row of eraRows) {
    const id = String(row['id'] ?? '');
    const targetId = typeof row['overrides_era_id'] === 'string' ? row['overrides_era_id'] : null;
    const isDeleted = Number(row['is_deleted'] ?? 0) === 1;

    if (!targetId && !isDeleted) {
      statements.push({
        sql: 'UPDATE eras SET branch_id = ? WHERE id = ?',
        bind: [targetBranchId, id],
      });
    } else if (targetId) {
      const action = resolveTargetAction(targetId, targetEraIndex);
      if (action.mode === 'rehome') {
        statements.push({
          sql: 'UPDATE eras SET branch_id = ? WHERE id = ?',
          bind: [targetBranchId, id],
        });
      } else if (!isDeleted) {
        const effectiveTargetId = action.effectiveTargetId;
        eraIdMap.set(id, effectiveTargetId);
        statements.push(
          {
            sql: 'UPDATE eras SET is_deleted = 0, name = ?, start_order = ?, end_order = ?, color = ?, summary = ? WHERE id = ?',
            bind: [
              row['name'] ?? '',
              Number(row['start_order'] ?? 0),
              row['end_order'] ?? null,
              row['color'] ?? '#8c6239',
              row['summary'] ?? '',
              effectiveTargetId,
            ],
          },
          { sql: 'UPDATE events SET era_id = ? WHERE era_id = ?', bind: [effectiveTargetId, id] },
          {
            sql: 'UPDATE map_layers SET era_filter_id = ? WHERE era_filter_id = ?',
            bind: [effectiveTargetId, id],
          },
          {
            sql: 'UPDATE eras SET overrides_era_id = ? WHERE overrides_era_id = ?',
            bind: [effectiveTargetId, id],
          },
          { sql: 'DELETE FROM eras WHERE id = ?', bind: [id] },
        );
      } else {
        const effectiveTargetId = action.effectiveTargetId;
        eraIdMap.set(id, effectiveTargetId);
        statements.push(
          { sql: 'UPDATE eras SET is_deleted = 1 WHERE id = ?', bind: [effectiveTargetId] },
          { sql: 'UPDATE events SET era_id = ? WHERE era_id = ?', bind: [effectiveTargetId, id] },
          {
            sql: 'UPDATE map_layers SET era_filter_id = ? WHERE era_filter_id = ?',
            bind: [effectiveTargetId, id],
          },
          {
            sql: 'UPDATE eras SET overrides_era_id = ? WHERE overrides_era_id = ?',
            bind: [effectiveTargetId, id],
          },
          { sql: 'DELETE FROM eras WHERE id = ?', bind: [id] },
        );
      }
    } else {
      statements.push({ sql: 'DELETE FROM eras WHERE id = ?', bind: [id] });
    }
  }

  // 3. Events
  for (const row of eventRows) {
    const id = String(row['id'] ?? '');
    const targetId =
      typeof row['overrides_event_id'] === 'string' ? row['overrides_event_id'] : null;
    const isDeleted = Number(row['is_deleted'] ?? 0) === 1;

    if (!targetId && !isDeleted) {
      statements.push({
        sql: 'UPDATE events SET branch_id = ? WHERE id = ?',
        bind: [targetBranchId, id],
      });
    } else if (targetId) {
      const action = resolveTargetAction(targetId, targetEventIndex);
      if (action.mode === 'rehome') {
        statements.push({
          sql: 'UPDATE events SET branch_id = ? WHERE id = ?',
          bind: [targetBranchId, id],
        });
      } else if (!isDeleted) {
        const effectiveTargetId = action.effectiveTargetId;
        eventIdMap.set(id, effectiveTargetId);
        statements.push(
          {
            sql: `UPDATE events
                  SET is_deleted = 0, era_id = ?, track = ?, title = ?, date_label = ?, sort_order = ?, end_sort_order = ?, map_id = ?, x_norm = ?, y_norm = ?, summary = ?, body = ?, participant_entity_ids_json = ?
                  WHERE id = ?`,
            bind: [
              remapId(eraIdMap, row['era_id']),
              row['track'] ?? 'main',
              row['title'] ?? '',
              row['date_label'] ?? '',
              Number(row['sort_order'] ?? 0),
              row['end_sort_order'] ?? null,
              row['map_id'] ?? null,
              row['x_norm'] ?? null,
              row['y_norm'] ?? null,
              row['summary'] ?? '',
              row['body'] ?? '',
              remapParticipants(row['participant_entity_ids_json']),
              effectiveTargetId,
            ],
          },
          {
            sql: 'UPDATE entity_perspectives SET subject_event_id = ? WHERE subject_event_id = ?',
            bind: [effectiveTargetId, id],
          },
          {
            sql: 'UPDATE events SET overrides_event_id = ? WHERE overrides_event_id = ?',
            bind: [effectiveTargetId, id],
          },
          { sql: 'DELETE FROM events WHERE id = ?', bind: [id] },
        );
      } else {
        const effectiveTargetId = action.effectiveTargetId;
        eventIdMap.set(id, effectiveTargetId);
        statements.push(
          { sql: 'UPDATE events SET is_deleted = 1 WHERE id = ?', bind: [effectiveTargetId] },
          {
            sql: 'UPDATE entity_perspectives SET subject_event_id = ? WHERE subject_event_id = ?',
            bind: [effectiveTargetId, id],
          },
          {
            sql: 'UPDATE events SET overrides_event_id = ? WHERE overrides_event_id = ?',
            bind: [effectiveTargetId, id],
          },
          { sql: 'DELETE FROM events WHERE id = ?', bind: [id] },
        );
      }
    } else {
      statements.push({ sql: 'DELETE FROM events WHERE id = ?', bind: [id] });
    }
  }

  // 4. Map Pins
  for (const row of pinRows) {
    const id = String(row['id'] ?? '');
    const targetId = typeof row['overrides_pin_id'] === 'string' ? row['overrides_pin_id'] : null;
    const isDeleted = Number(row['is_deleted'] ?? 0) === 1;

    if (!targetId && !isDeleted) {
      statements.push({
        sql: 'UPDATE map_pins SET branch_id = ? WHERE id = ?',
        bind: [targetBranchId, id],
      });
    } else if (targetId) {
      const action = resolveTargetAction(targetId, targetPinIndex);
      if (action.mode === 'rehome') {
        statements.push({
          sql: 'UPDATE map_pins SET branch_id = ? WHERE id = ?',
          bind: [targetBranchId, id],
        });
      } else if (!isDeleted) {
        const effectiveTargetId = action.effectiveTargetId;
        statements.push(
          {
            sql: `UPDATE map_pins
                  SET is_deleted = 0, layer_id = ?, entity_id = ?, linked_child_map_id = ?, x_norm = ?, y_norm = ?, icon = ?, label = ?, valid_from_order = ?, valid_to_order = ?
                  WHERE id = ?`,
            bind: [
              row['layer_id'] ?? '',
              remapId(entityIdMap, row['entity_id']),
              row['linked_child_map_id'] ?? null,
              Number(row['x_norm'] ?? 0.5),
              Number(row['y_norm'] ?? 0.5),
              row['icon'] ?? 'pin',
              row['label'] ?? '',
              row['valid_from_order'] ?? null,
              row['valid_to_order'] ?? null,
              effectiveTargetId,
            ],
          },
          {
            sql: 'UPDATE play_sessions SET anchor_pin_id = ? WHERE anchor_pin_id = ?',
            bind: [effectiveTargetId, id],
          },
          {
            sql: 'UPDATE map_pins SET overrides_pin_id = ? WHERE overrides_pin_id = ?',
            bind: [effectiveTargetId, id],
          },
          { sql: 'DELETE FROM map_pins WHERE id = ?', bind: [id] },
        );
      } else {
        const effectiveTargetId = action.effectiveTargetId;
        statements.push(
          { sql: 'UPDATE map_pins SET is_deleted = 1 WHERE id = ?', bind: [effectiveTargetId] },
          {
            sql: 'UPDATE play_sessions SET anchor_pin_id = ? WHERE anchor_pin_id = ?',
            bind: [effectiveTargetId, id],
          },
          {
            sql: 'UPDATE map_pins SET overrides_pin_id = ? WHERE overrides_pin_id = ?',
            bind: [effectiveTargetId, id],
          },
          { sql: 'DELETE FROM map_pins WHERE id = ?', bind: [id] },
        );
      }
    } else {
      statements.push({ sql: 'DELETE FROM map_pins WHERE id = ?', bind: [id] });
    }
  }

  // 5. Map Strokes
  for (const row of strokeRows) {
    const id = String(row['id'] ?? '');
    const targetId =
      typeof row['overrides_stroke_id'] === 'string' ? row['overrides_stroke_id'] : null;
    const isDeleted = Number(row['is_deleted'] ?? 0) === 1;

    if (!targetId && !isDeleted) {
      statements.push({
        sql: 'UPDATE map_strokes SET branch_id = ? WHERE id = ?',
        bind: [targetBranchId, id],
      });
    } else if (targetId) {
      const action = resolveTargetAction(targetId, targetStrokeIndex);
      if (action.mode === 'rehome') {
        statements.push({
          sql: 'UPDATE map_strokes SET branch_id = ? WHERE id = ?',
          bind: [targetBranchId, id],
        });
      } else if (!isDeleted) {
        const effectiveTargetId = action.effectiveTargetId;
        statements.push(
          {
            sql: `UPDATE map_strokes
                  SET is_deleted = 0, layer_id = ?, tool = ?, color = ?, stroke_width = ?, fill_opacity = ?, points_json = ?, label = ?, valid_from_order = ?, valid_to_order = ?
                  WHERE id = ?`,
            bind: [
              row['layer_id'] ?? '',
              row['tool'] ?? 'freehand',
              row['color'] ?? '#8c6239',
              Number(row['stroke_width'] ?? 2),
              Number(row['fill_opacity'] ?? 0),
              row['points_json'] ?? '[]',
              row['label'] ?? '',
              row['valid_from_order'] ?? null,
              row['valid_to_order'] ?? null,
              effectiveTargetId,
            ],
          },
          {
            sql: 'UPDATE map_strokes SET overrides_stroke_id = ? WHERE overrides_stroke_id = ?',
            bind: [effectiveTargetId, id],
          },
          { sql: 'DELETE FROM map_strokes WHERE id = ?', bind: [id] },
        );
      } else {
        const effectiveTargetId = action.effectiveTargetId;
        statements.push(
          { sql: 'UPDATE map_strokes SET is_deleted = 1 WHERE id = ?', bind: [effectiveTargetId] },
          {
            sql: 'UPDATE map_strokes SET overrides_stroke_id = ? WHERE overrides_stroke_id = ?',
            bind: [effectiveTargetId, id],
          },
          { sql: 'DELETE FROM map_strokes WHERE id = ?', bind: [id] },
        );
      }
    } else {
      statements.push({ sql: 'DELETE FROM map_strokes WHERE id = ?', bind: [id] });
    }
  }

  // 6. Relationships
  for (const row of relRows) {
    const id = String(row['id'] ?? '');
    const targetId =
      typeof row['overrides_relationship_id'] === 'string'
        ? row['overrides_relationship_id']
        : null;
    const isDeleted = Number(row['is_deleted'] ?? 0) === 1;

    if (!targetId && !isDeleted) {
      statements.push({
        sql: 'UPDATE relationships SET branch_id = ? WHERE id = ?',
        bind: [targetBranchId, id],
      });
    } else if (targetId) {
      const action = resolveTargetAction(targetId, targetRelIndex);
      if (action.mode === 'rehome') {
        statements.push({
          sql: 'UPDATE relationships SET branch_id = ? WHERE id = ?',
          bind: [targetBranchId, id],
        });
      } else if (!isDeleted) {
        const effectiveTargetId = action.effectiveTargetId;
        statements.push(
          {
            sql: `UPDATE relationships
                  SET is_deleted = 0, source_entity_id = ?, target_entity_id = ?, category = ?, label = ?, source_to_target_score = ?, target_to_source_score = ?, bloodline_flag = ?, valid_from_order = ?, valid_to_order = ?, notes = ?
                  WHERE id = ?`,
            bind: [
              remapId(entityIdMap, row['source_entity_id']) ?? '',
              remapId(entityIdMap, row['target_entity_id']) ?? '',
              row['category'] ?? 'personal',
              row['label'] ?? '',
              Number(row['source_to_target_score'] ?? 0),
              Number(row['target_to_source_score'] ?? 0),
              row['bloodline_flag'] ?? null,
              row['valid_from_order'] ?? null,
              row['valid_to_order'] ?? null,
              row['notes'] ?? '',
              effectiveTargetId,
            ],
          },
          {
            sql: 'UPDATE relationships SET overrides_relationship_id = ? WHERE overrides_relationship_id = ?',
            bind: [effectiveTargetId, id],
          },
          { sql: 'DELETE FROM relationships WHERE id = ?', bind: [id] },
        );
      } else {
        const effectiveTargetId = action.effectiveTargetId;
        statements.push(
          {
            sql: 'UPDATE relationships SET is_deleted = 1 WHERE id = ?',
            bind: [effectiveTargetId],
          },
          {
            sql: 'UPDATE relationships SET overrides_relationship_id = ? WHERE overrides_relationship_id = ?',
            bind: [effectiveTargetId, id],
          },
          { sql: 'DELETE FROM relationships WHERE id = ?', bind: [id] },
        );
      }
    } else {
      statements.push({ sql: 'DELETE FROM relationships WHERE id = ?', bind: [id] });
    }
  }

  // 7. Entity Perspectives
  for (const row of perspRows) {
    const id = String(row['id'] ?? '');
    const targetId =
      typeof row['overrides_perspective_id'] === 'string'
        ? row['overrides_perspective_id']
        : null;
    const isDeleted = Number(row['is_deleted'] ?? 0) === 1;

    if (!targetId && !isDeleted) {
      statements.push({
        sql: 'UPDATE entity_perspectives SET branch_id = ? WHERE id = ?',
        bind: [targetBranchId, id],
      });
    } else if (targetId) {
      const action = resolveTargetAction(targetId, targetPerspIndex);
      if (action.mode === 'rehome') {
        statements.push({
          sql: 'UPDATE entity_perspectives SET branch_id = ? WHERE id = ?',
          bind: [targetBranchId, id],
        });
      } else if (!isDeleted) {
        const effectiveTargetId = action.effectiveTargetId;
        statements.push(
          {
            sql: `UPDATE entity_perspectives
                  SET is_deleted = 0, subject_entity_id = ?, subject_event_id = ?, perspective_kind = ?, holder_entity_id = ?, valid_from_order = ?, valid_to_order = ?, claim_summary = ?, claim_body = ?, confidence = ?
                  WHERE id = ?`,
            bind: [
              remapId(entityIdMap, row['subject_entity_id']),
              remapId(eventIdMap, row['subject_event_id']),
              row['perspective_kind'] ?? 'objective',
              remapId(entityIdMap, row['holder_entity_id']),
              row['valid_from_order'] ?? null,
              row['valid_to_order'] ?? null,
              row['claim_summary'] ?? '',
              row['claim_body'] ?? '',
              row['confidence'] ?? 'fact',
              effectiveTargetId,
            ],
          },
          {
            sql: 'UPDATE entity_perspectives SET overrides_perspective_id = ? WHERE overrides_perspective_id = ?',
            bind: [effectiveTargetId, id],
          },
          { sql: 'DELETE FROM entity_perspectives WHERE id = ?', bind: [id] },
        );
      } else {
        const effectiveTargetId = action.effectiveTargetId;
        statements.push(
          {
            sql: 'UPDATE entity_perspectives SET is_deleted = 1 WHERE id = ?',
            bind: [effectiveTargetId],
          },
          {
            sql: 'UPDATE entity_perspectives SET overrides_perspective_id = ? WHERE overrides_perspective_id = ?',
            bind: [effectiveTargetId, id],
          },
          { sql: 'DELETE FROM entity_perspectives WHERE id = ?', bind: [id] },
        );
      }
    } else {
      statements.push({ sql: 'DELETE FROM entity_perspectives WHERE id = ?', bind: [id] });
    }
  }

  // 8. Rehome play_sessions & canon_proposals, reparent child branches, and mark source merged (F-27)
  statements.push(
    {
      sql: 'UPDATE play_sessions SET branch_id = ? WHERE branch_id = ?',
      bind: [targetBranchId, sourceBranchId],
    },
    {
      sql: 'UPDATE canon_proposals SET branch_id = ? WHERE branch_id = ?',
      bind: [targetBranchId, sourceBranchId],
    },
    {
      sql: 'UPDATE timeline_branches SET parent_branch_id = ? WHERE parent_branch_id = ?',
      bind: [targetBranchId, sourceBranchId],
    },
    {
      sql: "UPDATE timeline_branches SET status = 'merged' WHERE id = ?",
      bind: [sourceBranchId],
    },
  );

  await dbClient.batch(statements);
  return diff;
}
