import {
  buildInPlaceholders,
  dbClient,
  getBranchLineage,
  resolveBranchedRows,
  type SqlRow,
} from '../../core/db';
import { clampRelationshipScore } from './graph';
import type {
  BloodlineFlag,
  CreateRelationshipInput,
  RelationshipCategory,
  RelationshipRecord,
  UpdateRelationshipInput,
} from './types';

function mapRelationshipRow(row: SqlRow): RelationshipRecord {
  const flagRaw = row['bloodline_flag'];
  const bloodlineFlag =
    flagRaw === 'bio' || flagRaw === 'half' || flagRaw === 'adopted' || flagRaw === 'spouse'
      ? (flagRaw as BloodlineFlag)
      : null;

  return {
    id: String(row['id'] ?? ''),
    worldId: String(row['world_id'] ?? ''),
    branchId: String(row['branch_id'] ?? ''),
    overridesRelationshipId:
      typeof row['overrides_relationship_id'] === 'string'
        ? row['overrides_relationship_id']
        : null,
    isDeleted: Number(row['is_deleted'] ?? 0) === 1,
    sourceEntityId: String(row['source_entity_id'] ?? ''),
    targetEntityId: String(row['target_entity_id'] ?? ''),
    category: (row['category'] as RelationshipCategory) ?? 'personal',
    label: String(row['label'] ?? ''),
    sourceToTargetScore: clampRelationshipScore(Number(row['source_to_target_score'] ?? 0)),
    targetToSourceScore: clampRelationshipScore(Number(row['target_to_source_score'] ?? 0)),
    bloodlineFlag,
    validFromOrder: typeof row['valid_from_order'] === 'number' ? row['valid_from_order'] : null,
    validToOrder: typeof row['valid_to_order'] === 'number' ? row['valid_to_order'] : null,
    notes: String(row['notes'] ?? ''),
  };
}

export async function listRelationships(
  worldId: string,
  branchId: string,
  filters?: { category?: RelationshipCategory | 'all'; entityId?: string },
): Promise<RelationshipRecord[]> {
  const lineage = await getBranchLineage(worldId, branchId, (s, b) => dbClient.query(s, b));
  if (lineage.length === 0) return [];
  const branchIds = lineage.map((n) => n.id);
  const placeholders = buildInPlaceholders(branchIds.length);

  const rows = await dbClient.query(
    `SELECT * FROM relationships
     WHERE world_id = ? AND branch_id IN (${placeholders})
     ORDER BY rowid ASC`,
    [worldId, ...branchIds],
  );

  const resolved = resolveBranchedRows(rows.map(mapRelationshipRow), lineage, {
    getId: (r) => r.id,
    getBranchId: (r) => r.branchId,
    getOverridesId: (r) => r.overridesRelationshipId,
    isDeleted: (r) => r.isDeleted,
    getOrderValue: (r) => r.validFromOrder,
  });

  return resolved.filter((rel) => {
    if (filters?.category && filters.category !== 'all' && rel.category !== filters.category) {
      return false;
    }
    if (
      filters?.entityId &&
      rel.sourceEntityId !== filters.entityId &&
      rel.targetEntityId !== filters.entityId
    ) {
      return false;
    }
    return true;
  });
}

export async function createRelationship(
  input: CreateRelationshipInput,
): Promise<RelationshipRecord> {
  const record: RelationshipRecord = {
    id: crypto.randomUUID(),
    worldId: input.worldId,
    branchId: input.branchId,
    overridesRelationshipId: null,
    isDeleted: false,
    sourceEntityId: input.sourceEntityId,
    targetEntityId: input.targetEntityId,
    category: input.category,
    label: (input.label ?? '').trim(),
    sourceToTargetScore: clampRelationshipScore(input.sourceToTargetScore ?? 0),
    targetToSourceScore: clampRelationshipScore(input.targetToSourceScore ?? 0),
    bloodlineFlag: input.category === 'family' ? (input.bloodlineFlag ?? null) : null,
    validFromOrder: input.validFromOrder ?? null,
    validToOrder: input.validToOrder ?? null,
    notes: (input.notes ?? '').trim(),
  };

  await dbClient.exec(
    `INSERT INTO relationships
     (id, world_id, branch_id, overrides_relationship_id, is_deleted, source_entity_id, target_entity_id, category, label, source_to_target_score, target_to_source_score, bloodline_flag, valid_from_order, valid_to_order, notes)
     VALUES (?, ?, ?, NULL, 0, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      record.id,
      record.worldId,
      record.branchId,
      record.sourceEntityId,
      record.targetEntityId,
      record.category,
      record.label,
      record.sourceToTargetScore,
      record.targetToSourceScore,
      record.bloodlineFlag,
      record.validFromOrder,
      record.validToOrder,
      record.notes,
    ],
  );

  return record;
}

export async function updateRelationship(
  id: string,
  patch: UpdateRelationshipInput,
  activeBranchId?: string,
): Promise<RelationshipRecord | null> {
  const rows = await dbClient.query('SELECT * FROM relationships WHERE id = ? LIMIT 1', [id]);
  const existing = rows[0] ? mapRelationshipRow(rows[0]) : null;
  if (!existing) return null;

  const isCow = Boolean(activeBranchId && existing.branchId !== activeBranchId);
  const rootId = existing.overridesRelationshipId ?? existing.id;
  let existingOverride: RelationshipRecord | null = null;
  let nearestAncestor: RelationshipRecord | null = null;
  if (isCow && activeBranchId) {
    const lineage = await getBranchLineage(existing.worldId, activeBranchId, (sql, bind) =>
      dbClient.query(sql, bind),
    );
    const lineageIds = lineage.map((n) => n.id);
    if (lineageIds.length > 0) {
      const candidateRows = await dbClient.query(
        `SELECT * FROM relationships
         WHERE branch_id IN (${buildInPlaceholders(lineageIds.length)})
           AND (id = ? OR overrides_relationship_id = ?)`,
        [...lineageIds, rootId, rootId],
      );
      const candidates = candidateRows.map(mapRelationshipRow);
      existingOverride =
        candidates.find(
          (c) => c.branchId === activeBranchId && c.overridesRelationshipId === rootId,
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
  const nextCategory = patch.category ?? base.category;
  const nextRecord: RelationshipRecord = {
    ...base,
    isDeleted: false,
    sourceEntityId: patch.sourceEntityId ?? base.sourceEntityId,
    targetEntityId: patch.targetEntityId ?? base.targetEntityId,
    category: nextCategory,
    label: patch.label !== undefined ? patch.label.trim() : base.label,
    sourceToTargetScore:
      patch.sourceToTargetScore !== undefined
        ? clampRelationshipScore(patch.sourceToTargetScore)
        : base.sourceToTargetScore,
    targetToSourceScore:
      patch.targetToSourceScore !== undefined
        ? clampRelationshipScore(patch.targetToSourceScore)
        : base.targetToSourceScore,
    bloodlineFlag:
      nextCategory === 'family'
        ? patch.bloodlineFlag !== undefined
          ? patch.bloodlineFlag
          : base.bloodlineFlag
        : null,
    validFromOrder:
      patch.validFromOrder !== undefined ? patch.validFromOrder : base.validFromOrder,
    validToOrder: patch.validToOrder !== undefined ? patch.validToOrder : base.validToOrder,
    notes: patch.notes !== undefined ? patch.notes.trim() : base.notes,
  };

  if (isCow && activeBranchId) {
    if (existingOverride) {
      await dbClient.exec(
        `UPDATE relationships
         SET is_deleted = 0, source_entity_id = ?, target_entity_id = ?, category = ?, label = ?, source_to_target_score = ?, target_to_source_score = ?, bloodline_flag = ?, valid_from_order = ?, valid_to_order = ?, notes = ?
         WHERE id = ?`,
        [
          nextRecord.sourceEntityId,
          nextRecord.targetEntityId,
          nextRecord.category,
          nextRecord.label,
          nextRecord.sourceToTargetScore,
          nextRecord.targetToSourceScore,
          nextRecord.bloodlineFlag,
          nextRecord.validFromOrder,
          nextRecord.validToOrder,
          nextRecord.notes,
          existingOverride.id,
        ],
      );
      return {
        ...nextRecord,
        id: existingOverride.id,
        branchId: activeBranchId,
        overridesRelationshipId: rootId,
      };
    }

    const overrideId = crypto.randomUUID();
    await dbClient.exec(
      `INSERT INTO relationships
       (id, world_id, branch_id, overrides_relationship_id, is_deleted, source_entity_id, target_entity_id, category, label, source_to_target_score, target_to_source_score, bloodline_flag, valid_from_order, valid_to_order, notes)
       VALUES (?, ?, ?, ?, 0, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        overrideId,
        existing.worldId,
        activeBranchId,
        rootId,
        nextRecord.sourceEntityId,
        nextRecord.targetEntityId,
        nextRecord.category,
        nextRecord.label,
        nextRecord.sourceToTargetScore,
        nextRecord.targetToSourceScore,
        nextRecord.bloodlineFlag,
        nextRecord.validFromOrder,
        nextRecord.validToOrder,
        nextRecord.notes,
      ],
    );
    return {
      ...nextRecord,
      id: overrideId,
      branchId: activeBranchId,
      overridesRelationshipId: rootId,
    };
  }

  await dbClient.exec(
    `UPDATE relationships
     SET source_entity_id = ?, target_entity_id = ?, category = ?, label = ?, source_to_target_score = ?, target_to_source_score = ?, bloodline_flag = ?, valid_from_order = ?, valid_to_order = ?, notes = ?
     WHERE id = ?`,
    [
      nextRecord.sourceEntityId,
      nextRecord.targetEntityId,
      nextRecord.category,
      nextRecord.label,
      nextRecord.sourceToTargetScore,
      nextRecord.targetToSourceScore,
      nextRecord.bloodlineFlag,
      nextRecord.validFromOrder,
      nextRecord.validToOrder,
      nextRecord.notes,
      id,
    ],
  );

  return nextRecord;
}

export async function deleteRelationship(id: string, activeBranchId?: string): Promise<void> {
  const rows = await dbClient.query('SELECT * FROM relationships WHERE id = ? LIMIT 1', [id]);
  const existing = rows[0] ? mapRelationshipRow(rows[0]) : null;
  if (!existing) return;

  if (activeBranchId && existing.branchId !== activeBranchId) {
    const rootId = existing.overridesRelationshipId ?? existing.id;
    const overrideRows = await dbClient.query(
      'SELECT id FROM relationships WHERE branch_id = ? AND overrides_relationship_id = ? LIMIT 1',
      [activeBranchId, rootId],
    );
    const existingOverrideId =
      typeof overrideRows[0]?.['id'] === 'string' ? overrideRows[0]['id'] : null;

    if (existingOverrideId) {
      await dbClient.exec('UPDATE relationships SET is_deleted = 1 WHERE id = ?', [
        existingOverrideId,
      ]);
      return;
    }

    await dbClient.exec(
      `INSERT INTO relationships
       (id, world_id, branch_id, overrides_relationship_id, is_deleted, source_entity_id, target_entity_id, category, label, source_to_target_score, target_to_source_score, bloodline_flag, valid_from_order, valid_to_order, notes)
       VALUES (?, ?, ?, ?, 1, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        crypto.randomUUID(),
        existing.worldId,
        activeBranchId,
        rootId,
        existing.sourceEntityId,
        existing.targetEntityId,
        existing.category,
        existing.label,
        existing.sourceToTargetScore,
        existing.targetToSourceScore,
        existing.bloodlineFlag,
        existing.validFromOrder,
        existing.validToOrder,
        existing.notes,
      ],
    );
    return;
  }

  if (existing.overridesRelationshipId !== null) {
    await dbClient.exec('UPDATE relationships SET is_deleted = 1 WHERE id = ?', [id]);
    return;
  }

  await dbClient.exec('UPDATE relationships SET is_deleted = 1 WHERE id = ?', [id]);
}
