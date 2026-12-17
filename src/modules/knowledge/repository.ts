import { dbClient, type SqlRow } from '../../core/db';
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

export async function listPerspectivesForEntity(
  worldId: string,
  branchId: string,
  subjectEntityId: string,
): Promise<EntityPerspectiveRecord[]> {
  const rows = await dbClient.query(
    `SELECT * FROM entity_perspectives
     WHERE world_id = ? AND branch_id = ? AND subject_entity_id = ?
     ORDER BY CASE perspective_kind
       WHEN 'objective' THEN 0
       WHEN 'faction' THEN 1
       WHEN 'region' THEN 2
       ELSE 3
     END, rowid ASC`,
    [worldId, branchId, subjectEntityId],
  );
  return rows.map(mapPerspectiveRow);
}

export async function createPerspective(
  input: CreatePerspectiveInput,
): Promise<EntityPerspectiveRecord> {
  const record: EntityPerspectiveRecord = {
    id: crypto.randomUUID(),
    worldId: input.worldId,
    branchId: input.branchId,
    subjectEntityId: input.subjectEntityId,
    subjectEventId: null,
    perspectiveKind: input.perspectiveKind,
    holderEntityId:
      input.perspectiveKind === 'objective' ? null : (input.holderEntityId ?? null),
    validFromOrder: null,
    validToOrder: null,
    claimSummary: input.claimSummary.trim(),
    claimBody: (input.claimBody ?? '').trim(),
    confidence: input.confidence,
  };

  await dbClient.exec(
    `INSERT INTO entity_perspectives
     (id, world_id, branch_id, subject_entity_id, subject_event_id, perspective_kind, holder_entity_id, valid_from_order, valid_to_order, claim_summary, claim_body, confidence)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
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
): Promise<void> {
  const rows = await dbClient.query('SELECT * FROM entity_perspectives WHERE id = ? LIMIT 1', [
    id,
  ]);
  const existingRow = rows[0];
  if (!existingRow) return;
  const existing = mapPerspectiveRow(existingRow);

  const nextKind = patch.perspectiveKind ?? existing.perspectiveKind;
  const nextHolder =
    nextKind === 'objective'
      ? null
      : patch.holderEntityId !== undefined
        ? patch.holderEntityId
        : existing.holderEntityId;

  await dbClient.exec(
    `UPDATE entity_perspectives
     SET perspective_kind = ?, holder_entity_id = ?, claim_summary = ?, claim_body = ?, confidence = ?
     WHERE id = ?`,
    [
      nextKind,
      nextHolder,
      patch.claimSummary !== undefined ? patch.claimSummary.trim() : existing.claimSummary,
      patch.claimBody !== undefined ? patch.claimBody.trim() : existing.claimBody,
      patch.confidence ?? existing.confidence,
      id,
    ],
  );
}

export async function deletePerspective(id: string): Promise<void> {
  await dbClient.exec('DELETE FROM entity_perspectives WHERE id = ?', [id]);
}
