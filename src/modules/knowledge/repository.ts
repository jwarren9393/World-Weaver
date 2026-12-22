import {
  buildInPlaceholders,
  dbClient,
  getBranchLineage,
  resolveBranchedRows,
  type SqlRow,
} from '../../core/db';
import type {
  ConfidenceLevel,
  CreatePerspectiveInput,
  EntityPerspectiveRecord,
  PerspectiveKind,
  UpdatePerspectiveInput,
} from './types';

function mapPerspectiveRow(row: SqlRow): EntityPerspectiveRecord {
  return {
    id: String(row['id'] ?? ''),
    worldId: String(row['world_id'] ?? ''),
    branchId: String(row['branch_id'] ?? ''),
    overridesPerspectiveId:
      typeof row['overrides_perspective_id'] === 'string'
        ? row['overrides_perspective_id']
        : null,
    isDeleted: Number(row['is_deleted'] ?? 0) === 1,
    subjectEntityId:
      typeof row['subject_entity_id'] === 'string' ? row['subject_entity_id'] : null,
    subjectEventId:
      typeof row['subject_event_id'] === 'string' ? row['subject_event_id'] : null,
    perspectiveKind: (row['perspective_kind'] as PerspectiveKind) ?? 'objective',
    holderEntityId:
      typeof row['holder_entity_id'] === 'string' ? row['holder_entity_id'] : null,
    validFromOrder:
      typeof row['valid_from_order'] === 'number' ? row['valid_from_order'] : null,
    validToOrder: typeof row['valid_to_order'] === 'number' ? row['valid_to_order'] : null,
    claimSummary: String(row['claim_summary'] ?? ''),
    claimBody: String(row['claim_body'] ?? ''),
    confidence: (row['confidence'] as ConfidenceLevel) ?? 'fact',
  };
}

const KIND_ORDER: Record<PerspectiveKind, number> = {
  objective: 0,
  faction: 1,
  region: 2,
  character: 3,
};

export async function listPerspectivesForEntity(
  worldId: string,
  branchId: string,
  subjectEntityId: string,
): Promise<EntityPerspectiveRecord[]> {
  const lineage = await getBranchLineage(worldId, branchId, (s, b) => dbClient.query(s, b));
  if (lineage.length === 0) return [];
  const branchIds = lineage.map((n) => n.id);
  const placeholders = buildInPlaceholders(branchIds.length);

  const rows = await dbClient.query(
    `SELECT * FROM entity_perspectives
     WHERE world_id = ?
       AND branch_id IN (${placeholders})
       AND (
         subject_entity_id = ?
         OR subject_entity_id = (SELECT overrides_entity_id FROM entities WHERE id = ? LIMIT 1)
         OR subject_entity_id IN (SELECT id FROM entities WHERE overrides_entity_id = ?)
       )`,
    [worldId, ...branchIds, subjectEntityId, subjectEntityId, subjectEntityId],
  );

  const resolved = resolveBranchedRows(rows.map(mapPerspectiveRow), lineage, {
    getId: (r) => r.id,
    getBranchId: (r) => r.branchId,
    getOverridesId: (r) => r.overridesPerspectiveId,
    isDeleted: (r) => r.isDeleted,
    getOrderValue: (r) => r.validFromOrder,
  });

  return resolved.sort((a, b) => KIND_ORDER[a.perspectiveKind] - KIND_ORDER[b.perspectiveKind]);
}

export async function listPerspectivesForEvent(
  worldId: string,
  branchId: string,
  subjectEventId: string,
): Promise<EntityPerspectiveRecord[]> {
  const lineage = await getBranchLineage(worldId, branchId, (s, b) => dbClient.query(s, b));
  if (lineage.length === 0) return [];
  const branchIds = lineage.map((n) => n.id);
  const placeholders = buildInPlaceholders(branchIds.length);

  const rows = await dbClient.query(
    `SELECT * FROM entity_perspectives
     WHERE world_id = ?
       AND branch_id IN (${placeholders})
       AND (
         subject_event_id = ?
         OR subject_event_id = (SELECT overrides_event_id FROM events WHERE id = ? LIMIT 1)
         OR subject_event_id IN (SELECT id FROM events WHERE overrides_event_id = ?)
       )`,
    [worldId, ...branchIds, subjectEventId, subjectEventId, subjectEventId],
  );

  const resolved = resolveBranchedRows(rows.map(mapPerspectiveRow), lineage, {
    getId: (r) => r.id,
    getBranchId: (r) => r.branchId,
    getOverridesId: (r) => r.overridesPerspectiveId,
    isDeleted: (r) => r.isDeleted,
    getOrderValue: (r) => r.validFromOrder,
  });

  return resolved.sort((a, b) => KIND_ORDER[a.perspectiveKind] - KIND_ORDER[b.perspectiveKind]);
}

export async function listPerspectivesForWorld(
  worldId: string,
  branchId: string,
): Promise<EntityPerspectiveRecord[]> {
  const lineage = await getBranchLineage(worldId, branchId, (s, b) => dbClient.query(s, b));
  if (lineage.length === 0) return [];
  const branchIds = lineage.map((n) => n.id);
  const placeholders = buildInPlaceholders(branchIds.length);

  const rows = await dbClient.query(
    `SELECT * FROM entity_perspectives
     WHERE world_id = ?
       AND branch_id IN (${placeholders})`,
    [worldId, ...branchIds],
  );

  const resolved = resolveBranchedRows(rows.map(mapPerspectiveRow), lineage, {
    getId: (r) => r.id,
    getBranchId: (r) => r.branchId,
    getOverridesId: (r) => r.overridesPerspectiveId,
    isDeleted: (r) => r.isDeleted,
    getOrderValue: (r) => r.validFromOrder,
  });

  return resolved.sort((a, b) => KIND_ORDER[a.perspectiveKind] - KIND_ORDER[b.perspectiveKind]);
}

export async function createPerspective(
  input: CreatePerspectiveInput,
): Promise<EntityPerspectiveRecord> {
  const record: EntityPerspectiveRecord = {
    id: crypto.randomUUID(),
    worldId: input.worldId,
    branchId: input.branchId,
    overridesPerspectiveId: null,
    isDeleted: false,
    subjectEntityId: input.subjectEntityId,
    subjectEventId: input.subjectEventId ?? null,
    perspectiveKind: input.perspectiveKind,
    holderEntityId:
      input.perspectiveKind === 'objective' ? null : (input.holderEntityId ?? null),
    validFromOrder: input.validFromOrder ?? null,
    validToOrder: input.validToOrder ?? null,
    claimSummary: input.claimSummary.trim(),
    claimBody: (input.claimBody ?? '').trim(),
    confidence: input.confidence,
  };

  await dbClient.exec(
    `INSERT INTO entity_perspectives
     (id, world_id, branch_id, overrides_perspective_id, is_deleted, subject_entity_id, subject_event_id, perspective_kind, holder_entity_id, valid_from_order, valid_to_order, claim_summary, claim_body, confidence)
     VALUES (?, ?, ?, NULL, 0, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      record.id,
      record.worldId,
      record.branchId,
      record.subjectEntityId,
      record.subjectEventId,
      record.perspectiveKind,
      record.holderEntityId,
      record.validFromOrder,
      record.validToOrder,
      record.claimSummary,
      record.claimBody,
      record.confidence,
    ],
  );

  return record;
}

export async function updatePerspective(
  id: string,
  patch: UpdatePerspectiveInput,
  activeBranchId?: string,
): Promise<void> {
  const rows = await dbClient.query('SELECT * FROM entity_perspectives WHERE id = ? LIMIT 1', [
    id,
  ]);
  const existingRow = rows[0];
  if (!existingRow) return;
  const existing = mapPerspectiveRow(existingRow);

  const isCow = Boolean(activeBranchId && existing.branchId !== activeBranchId);
  const rootId = existing.overridesPerspectiveId ?? existing.id;
  let existingOverride: EntityPerspectiveRecord | null = null;
  let nearestAncestor: EntityPerspectiveRecord | null = null;
  if (isCow && activeBranchId) {
    const lineage = await getBranchLineage(existing.worldId, activeBranchId, (sql, bind) =>
      dbClient.query(sql, bind),
    );
    const lineageIds = lineage.map((n) => n.id);
    if (lineageIds.length > 0) {
      const candidateRows = await dbClient.query(
        `SELECT * FROM entity_perspectives
         WHERE branch_id IN (${buildInPlaceholders(lineageIds.length)})
           AND (id = ? OR overrides_perspective_id = ?)`,
        [...lineageIds, rootId, rootId],
      );
      const candidates = candidateRows.map(mapPerspectiveRow);
      existingOverride =
        candidates.find(
          (c) => c.branchId === activeBranchId && c.overridesPerspectiveId === rootId,
        ) ?? null;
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
  const nextKind = patch.perspectiveKind ?? base.perspectiveKind;
  const nextHolder =
    nextKind === 'objective'
      ? null
      : patch.holderEntityId !== undefined
        ? patch.holderEntityId
        : base.holderEntityId;
  const nextSummary =
    patch.claimSummary !== undefined ? patch.claimSummary.trim() : base.claimSummary;
  const nextBody = patch.claimBody !== undefined ? patch.claimBody.trim() : base.claimBody;
  const nextConfidence = patch.confidence ?? base.confidence;

  if (isCow && activeBranchId) {
    if (existingOverride) {
      await dbClient.exec(
        `UPDATE entity_perspectives
         SET is_deleted = 0, perspective_kind = ?, holder_entity_id = ?, claim_summary = ?, claim_body = ?, confidence = ?
         WHERE id = ?`,
        [nextKind, nextHolder, nextSummary, nextBody, nextConfidence, existingOverride.id],
      );
      return;
    }

    await dbClient.exec(
      `INSERT INTO entity_perspectives
       (id, world_id, branch_id, overrides_perspective_id, is_deleted, subject_entity_id, subject_event_id, perspective_kind, holder_entity_id, valid_from_order, valid_to_order, claim_summary, claim_body, confidence)
       VALUES (?, ?, ?, ?, 0, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        crypto.randomUUID(),
        existing.worldId,
        activeBranchId,
        rootId,
        existing.subjectEntityId,
        existing.subjectEventId,
        nextKind,
        nextHolder,
        existing.validFromOrder,
        existing.validToOrder,
        nextSummary,
        nextBody,
        nextConfidence,
      ],
    );
    return;
  }

  await dbClient.exec(
    `UPDATE entity_perspectives
     SET perspective_kind = ?, holder_entity_id = ?, claim_summary = ?, claim_body = ?, confidence = ?
     WHERE id = ?`,
    [nextKind, nextHolder, nextSummary, nextBody, nextConfidence, id],
  );
}

export async function deletePerspective(id: string, activeBranchId?: string): Promise<void> {
  const rows = await dbClient.query('SELECT * FROM entity_perspectives WHERE id = ? LIMIT 1', [
    id,
  ]);
  const existingRow = rows[0];
  if (!existingRow) return;
  const existing = mapPerspectiveRow(existingRow);

  if (activeBranchId && existing.branchId !== activeBranchId) {
    const rootId = existing.overridesPerspectiveId ?? existing.id;
    const overrideRows = await dbClient.query(
      'SELECT id FROM entity_perspectives WHERE branch_id = ? AND overrides_perspective_id = ? LIMIT 1',
      [activeBranchId, rootId],
    );
    const existingOverrideId =
      typeof overrideRows[0]?.['id'] === 'string' ? overrideRows[0]['id'] : null;

    if (existingOverrideId) {
      await dbClient.exec('UPDATE entity_perspectives SET is_deleted = 1 WHERE id = ?', [
        existingOverrideId,
      ]);
      return;
    }

    await dbClient.exec(
      `INSERT INTO entity_perspectives
       (id, world_id, branch_id, overrides_perspective_id, is_deleted, subject_entity_id, subject_event_id, perspective_kind, holder_entity_id, valid_from_order, valid_to_order, claim_summary, claim_body, confidence)
       VALUES (?, ?, ?, ?, 1, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        crypto.randomUUID(),
        existing.worldId,
        activeBranchId,
        rootId,
        existing.subjectEntityId,
        existing.subjectEventId,
        existing.perspectiveKind,
        existing.holderEntityId,
        existing.validFromOrder,
        existing.validToOrder,
        existing.claimSummary,
        existing.claimBody,
        existing.confidence,
      ],
    );
    return;
  }

  await dbClient.exec('UPDATE entity_perspectives SET is_deleted = 1 WHERE id = ?', [id]);
}
