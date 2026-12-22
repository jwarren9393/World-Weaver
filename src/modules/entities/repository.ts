import {
  buildInPlaceholders,
  dbClient,
  getBranchLineage,
  resolveBranchedRows,
  type SqlRow,
} from '../../core/db';
import type {
  CreateEntityInput,
  EntityRecord,
  EntityStatus,
  EntityType,
  MediaAssetRecord,
  UpdateEntityInput,
} from './types';
import { extractWikiLinkTargets } from './wikilinks';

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

function parseFields(raw: unknown): Record<string, string> {
  if (typeof raw !== 'string' || !raw) return {};
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    const out: Record<string, string> = {};
    for (const [k, v] of Object.entries(parsed as Record<string, unknown>)) {
      if (typeof v === 'string') out[k] = v;
    }
    return out;
  } catch {
    return {};
  }
}

function mapEntityRow(row: SqlRow): EntityRecord {
  return {
    id: String(row['id'] ?? ''),
    worldId: String(row['world_id'] ?? ''),
    branchId: String(row['branch_id'] ?? ''),
    overridesEntityId:
      typeof row['overrides_entity_id'] === 'string' ? row['overrides_entity_id'] : null,
    isDeleted: Number(row['is_deleted'] ?? 0) === 1,
    entityType: (row['entity_type'] as EntityType) ?? 'stub',
    name: String(row['name'] ?? ''),
    aliases: parseStringArray(row['aliases_json']),
    status: (row['status'] as EntityStatus) ?? 'draft',
    summary: String(row['summary'] ?? ''),
    body: String(row['body'] ?? ''),
    fields: parseFields(row['fields_json']),
    avatarMediaId: typeof row['avatar_media_id'] === 'string' ? row['avatar_media_id'] : null,
    tags: parseStringArray(row['tags_json']),
    isPlayerPersona: Number(row['is_player_persona'] ?? 0) === 1,
    createdAt: Number(row['created_at'] ?? 0),
    updatedAt: Number(row['updated_at'] ?? 0),
  };
}

function mapMediaRow(row: SqlRow): MediaAssetRecord {
  return {
    id: String(row['id'] ?? ''),
    worldId: String(row['world_id'] ?? ''),
    kind: (row['kind'] as MediaAssetRecord['kind']) ?? 'art',
    mimeType: String(row['mime_type'] ?? 'image/png'),
    byteSize: Number(row['byte_size'] ?? 0),
    width: typeof row['width'] === 'number' ? row['width'] : null,
    height: typeof row['height'] === 'number' ? row['height'] : null,
    opfsPath: String(row['opfs_path'] ?? ''),
    thumbMediaId: typeof row['thumb_media_id'] === 'string' ? row['thumb_media_id'] : null,
    r2Synced: Number(row['r2_synced'] ?? 0) === 1,
    promptUsed: String(row['prompt_used'] ?? ''),
    createdAt: Number(row['created_at'] ?? 0),
  };
}

export async function listEntities(
  worldId: string,
  branchId: string,
  filters?: { entityType?: EntityType | 'all'; status?: EntityStatus | 'all' },
): Promise<EntityRecord[]> {
  const lineage = await getBranchLineage(worldId, branchId, (s, b) => dbClient.query(s, b));
  if (lineage.length === 0) return [];
  const branchIds = lineage.map((n) => n.id);
  const placeholders = buildInPlaceholders(branchIds.length);

  const rows = await dbClient.query(
    `SELECT * FROM entities WHERE world_id = ? AND branch_id IN (${placeholders})`,
    [worldId, ...branchIds],
  );
  const resolved = resolveBranchedRows(rows.map(mapEntityRow), lineage, {
    getId: (r) => r.id,
    getBranchId: (r) => r.branchId,
    getOverridesId: (r) => r.overridesEntityId,
    isDeleted: (r) => r.isDeleted,
  });

  return resolved
    .filter((ent) => {
      if (filters?.entityType && filters.entityType !== 'all' && ent.entityType !== filters.entityType) {
        return false;
      }
      if (filters?.status && filters.status !== 'all' && ent.status !== filters.status) {
        return false;
      }
      return true;
    })
    .sort((a, b) => b.updatedAt - a.updatedAt || a.name.localeCompare(b.name));
}

export async function getEntity(id: string, branchId?: string): Promise<EntityRecord | null> {
  const rows = await dbClient.query('SELECT * FROM entities WHERE id = ? LIMIT 1', [id]);
  const first = rows[0];
  if (!first) return null;
  const direct = mapEntityRow(first);
  if (!branchId) return direct;

  const resolved = await listEntities(direct.worldId, branchId);
  const rootId = direct.overridesEntityId ?? direct.id;
  return resolved.find((e) => e.id === id || (e.overridesEntityId ?? e.id) === rootId) ?? null;
}

export async function createEntity(input: CreateEntityInput): Promise<EntityRecord> {
  const now = Date.now();
  const record: EntityRecord = {
    id: crypto.randomUUID(),
    worldId: input.worldId,
    branchId: input.branchId,
    overridesEntityId: null,
    isDeleted: false,
    entityType: input.entityType,
    name: input.name.trim() || 'Untitled Entry',
    aliases: input.aliases ?? [],
    status: input.status ?? (input.entityType === 'stub' ? 'stub' : 'draft'),
    summary: (input.summary ?? '').trim(),
    body: input.body ?? '',
    fields: input.fields ?? {},
    avatarMediaId: input.avatarMediaId ?? null,
    tags: input.tags ?? [],
    isPlayerPersona: input.isPlayerPersona ?? input.entityType === 'persona',
    createdAt: now,
    updatedAt: now,
  };

  await dbClient.exec(
    `INSERT INTO entities
     (id, world_id, branch_id, overrides_entity_id, is_deleted, entity_type, name, aliases_json, status, summary, body, fields_json, avatar_media_id, tags_json, is_player_persona, created_at, updated_at)
     VALUES (?, ?, ?, NULL, 0, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      record.id,
      record.worldId,
      record.branchId,
      record.entityType,
      record.name,
      JSON.stringify(record.aliases),
      record.status,
      record.summary,
      record.body,
      JSON.stringify(record.fields),
      record.avatarMediaId,
      JSON.stringify(record.tags),
      record.isPlayerPersona ? 1 : 0,
      record.createdAt,
      record.updatedAt,
    ],
  );

  return record;
}

export async function createStubEntity(
  worldId: string,
  branchId: string,
  name: string,
): Promise<EntityRecord> {
  return createEntity({
    worldId,
    branchId,
    entityType: 'stub',
    status: 'stub',
    name,
    summary: 'Stub created from wikilink.',
  });
}

export async function updateEntity(
  id: string,
  patch: UpdateEntityInput,
  activeBranchId?: string,
): Promise<EntityRecord | null> {
  const existing = await getEntity(id);
  if (!existing) return null;

  const isCow = Boolean(activeBranchId && existing.branchId !== activeBranchId);
  const rootId = existing.overridesEntityId ?? existing.id;
  let existingOverride: EntityRecord | null = null;
  let nearestAncestor: EntityRecord | null = null;
  if (isCow && activeBranchId) {
    const lineage = await getBranchLineage(existing.worldId, activeBranchId, (sql, bind) =>
      dbClient.query(sql, bind),
    );
    const lineageIds = lineage.map((n) => n.id);
    if (lineageIds.length > 0) {
      const candidateRows = await dbClient.query(
        `SELECT * FROM entities
         WHERE branch_id IN (${buildInPlaceholders(lineageIds.length)})
           AND (id = ? OR overrides_entity_id = ?)`,
        [...lineageIds, rootId, rootId],
      );
      const candidates = candidateRows.map(mapEntityRow);
      existingOverride =
        candidates.find((c) => c.branchId === activeBranchId && c.overridesEntityId === rootId) ??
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
  const now = Date.now();
  const nextValues: EntityRecord = {
    ...base,
    entityType: patch.entityType ?? base.entityType,
    name: patch.name !== undefined ? patch.name.trim() || base.name : base.name,
    aliases: patch.aliases ?? base.aliases,
    status: patch.status ?? base.status,
    summary: patch.summary !== undefined ? patch.summary.trim() : base.summary,
    body: patch.body ?? base.body,
    fields: patch.fields ?? base.fields,
    avatarMediaId:
      patch.avatarMediaId !== undefined ? patch.avatarMediaId : base.avatarMediaId,
    tags: patch.tags ?? base.tags,
    isPlayerPersona:
      patch.isPlayerPersona !== undefined ? patch.isPlayerPersona : base.isPlayerPersona,
    isDeleted: false,
    updatedAt: now,
  };

  if (isCow && activeBranchId) {
    if (existingOverride) {
      const updatedOverride: EntityRecord = {
        ...nextValues,
        id: existingOverride.id,
        branchId: activeBranchId,
        overridesEntityId: rootId,
        createdAt: existingOverride.createdAt,
      };
      await dbClient.exec(
        `UPDATE entities
         SET is_deleted = 0, entity_type = ?, name = ?, aliases_json = ?, status = ?, summary = ?, body = ?, fields_json = ?, avatar_media_id = ?, tags_json = ?, is_player_persona = ?, updated_at = ?
         WHERE id = ?`,
        [
          updatedOverride.entityType,
          updatedOverride.name,
          JSON.stringify(updatedOverride.aliases),
          updatedOverride.status,
          updatedOverride.summary,
          updatedOverride.body,
          JSON.stringify(updatedOverride.fields),
          updatedOverride.avatarMediaId,
          JSON.stringify(updatedOverride.tags),
          updatedOverride.isPlayerPersona ? 1 : 0,
          updatedOverride.updatedAt,
          updatedOverride.id,
        ],
      );
      return updatedOverride;
    }

    const overrideRecord: EntityRecord = {
      ...nextValues,
      id: crypto.randomUUID(),
      branchId: activeBranchId,
      overridesEntityId: rootId,
      createdAt: now,
    };
    await dbClient.exec(
      `INSERT INTO entities
       (id, world_id, branch_id, overrides_entity_id, is_deleted, entity_type, name, aliases_json, status, summary, body, fields_json, avatar_media_id, tags_json, is_player_persona, created_at, updated_at)
       VALUES (?, ?, ?, ?, 0, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        overrideRecord.id,
        overrideRecord.worldId,
        overrideRecord.branchId,
        overrideRecord.overridesEntityId,
        overrideRecord.entityType,
        overrideRecord.name,
        JSON.stringify(overrideRecord.aliases),
        overrideRecord.status,
        overrideRecord.summary,
        overrideRecord.body,
        JSON.stringify(overrideRecord.fields),
        overrideRecord.avatarMediaId,
        JSON.stringify(overrideRecord.tags),
        overrideRecord.isPlayerPersona ? 1 : 0,
        overrideRecord.createdAt,
        overrideRecord.updatedAt,
      ],
    );
    return overrideRecord;
  }

  await dbClient.exec(
    `UPDATE entities
     SET entity_type = ?, name = ?, aliases_json = ?, status = ?, summary = ?, body = ?, fields_json = ?, avatar_media_id = ?, tags_json = ?, is_player_persona = ?, updated_at = ?
     WHERE id = ?`,
    [
      nextValues.entityType,
      nextValues.name,
      JSON.stringify(nextValues.aliases),
      nextValues.status,
      nextValues.summary,
      nextValues.body,
      JSON.stringify(nextValues.fields),
      nextValues.avatarMediaId,
      JSON.stringify(nextValues.tags),
      nextValues.isPlayerPersona ? 1 : 0,
      nextValues.updatedAt,
      id,
    ],
  );

  return nextValues;
}

export async function softDeleteEntity(id: string, activeBranchId?: string): Promise<void> {
  const existing = await getEntity(id);
  if (!existing) return;
  const now = Date.now();

  if (activeBranchId && existing.branchId !== activeBranchId) {
    const rootId = existing.overridesEntityId ?? existing.id;
    const overrideRows = await dbClient.query(
      'SELECT id FROM entities WHERE branch_id = ? AND overrides_entity_id = ? LIMIT 1',
      [activeBranchId, rootId],
    );
    const existingOverrideId =
      typeof overrideRows[0]?.['id'] === 'string' ? overrideRows[0]['id'] : null;

    if (existingOverrideId) {
      await dbClient.exec('UPDATE entities SET is_deleted = 1, updated_at = ? WHERE id = ?', [
        now,
        existingOverrideId,
      ]);
      return;
    }

    await dbClient.exec(
      `INSERT INTO entities
       (id, world_id, branch_id, overrides_entity_id, is_deleted, entity_type, name, aliases_json, status, summary, body, fields_json, avatar_media_id, tags_json, is_player_persona, created_at, updated_at)
       VALUES (?, ?, ?, ?, 1, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        crypto.randomUUID(),
        existing.worldId,
        activeBranchId,
        rootId,
        existing.entityType,
        existing.name,
        JSON.stringify(existing.aliases),
        existing.status,
        existing.summary,
        existing.body,
        JSON.stringify(existing.fields),
        existing.avatarMediaId,
        JSON.stringify(existing.tags),
        existing.isPlayerPersona ? 1 : 0,
        now,
        now,
      ],
    );
    return;
  }

  await dbClient.exec('UPDATE entities SET is_deleted = 1, updated_at = ? WHERE id = ?', [
    now,
    id,
  ]);
}

export function buildFtsPrefixQuery(rawQuery: string): string {
  const tokens = rawQuery
    .trim()
    .split(/\s+/)
    .map((t) => t.replace(/["*^():]/g, '').trim())
    .filter(Boolean);
  if (tokens.length === 0) return '';
  return tokens.map((t) => `"${t}"*`).join(' ');
}

export async function searchEntitiesFts(
  worldId: string,
  branchId: string,
  rawQuery: string,
): Promise<EntityRecord[]> {
  const resolved = await listEntities(worldId, branchId);
  if (!rawQuery.trim()) {
    return resolved;
  }
  const ftsQuery = buildFtsPrefixQuery(rawQuery);
  if (!ftsQuery) {
    return [];
  }

  const lineage = await getBranchLineage(worldId, branchId, (s, b) => dbClient.query(s, b));
  if (lineage.length === 0) return [];
  const branchIds = lineage.map((n) => n.id);
  const placeholders = buildInPlaceholders(branchIds.length);

  try {
    const rows = await dbClient.query(
      `SELECT e.id
       FROM entities_fts f
       JOIN entities e ON e.rowid = f.rowid
       WHERE entities_fts MATCH ?
         AND e.world_id = ?
         AND e.branch_id IN (${placeholders})
         AND e.is_deleted = 0
       ORDER BY rank`,
      [ftsQuery, worldId, ...branchIds],
    );
    const rankById = new Map<string, number>();
    rows.forEach((row, index) => {
      const id = String(row['id'] ?? '');
      if (id && !rankById.has(id)) rankById.set(id, index);
    });

    return resolved
      .filter((ent) => rankById.has(ent.id))
      .sort((a, b) => (rankById.get(a.id) ?? 0) - (rankById.get(b.id) ?? 0))
      .slice(0, 40);
  } catch {
    const needle = rawQuery.trim().toLowerCase();
    return resolved
      .filter((ent) => {
        return (
          ent.name.toLowerCase().includes(needle) ||
          ent.summary.toLowerCase().includes(needle) ||
          ent.body.toLowerCase().includes(needle) ||
          ent.aliases.some((a) => a.toLowerCase().includes(needle))
        );
      })
      .slice(0, 40);
  }
}

export async function listBacklinks(
  worldId: string,
  branchId: string,
  targetEntity: Pick<EntityRecord, 'id' | 'overridesEntityId' | 'name' | 'aliases'>,
): Promise<EntityRecord[]> {
  const all = await listEntities(worldId, branchId);
  const needles = [targetEntity.name, ...targetEntity.aliases]
    .map((n) => n.trim().toLowerCase())
    .filter(Boolean);
  if (needles.length === 0) return [];

  const needleSet = new Set(needles);
  const targetRootId = targetEntity.overridesEntityId ?? targetEntity.id;
  return all.filter((other) => {
    const otherRootId = other.overridesEntityId ?? other.id;
    if (other.id === targetEntity.id || otherRootId === targetRootId) return false;
    const textParts = [other.summary, other.body, ...Object.values(other.fields)];
    const targets = extractWikiLinkTargets(textParts.join('\n'));
    return targets.some((t) => needleSet.has(t.trim().toLowerCase()));
  });
}

export async function upsertMediaAssetRecord(input: {
  id: string;
  worldId: string;
  kind: MediaAssetRecord['kind'];
  mimeType: string;
  byteSize: number;
  width: number | null;
  height: number | null;
  opfsPath: string;
  thumbMediaId: string | null;
  promptUsed?: string;
}): Promise<MediaAssetRecord> {
  const now = Date.now();
  await dbClient.exec(
    `INSERT OR IGNORE INTO media_assets
     (id, world_id, kind, mime_type, byte_size, width, height, opfs_path, thumb_media_id, r2_synced, prompt_used, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?)`,
    [
      input.id,
      input.worldId,
      input.kind,
      input.mimeType,
      input.byteSize,
      input.width,
      input.height,
      input.opfsPath,
      input.thumbMediaId,
      input.promptUsed ?? '',
      now,
    ],
  );
  const rows = await dbClient.query('SELECT * FROM media_assets WHERE id = ? LIMIT 1', [input.id]);
  const first = rows[0];
  if (!first) {
    throw new Error('Failed to persist media asset record.');
  }
  return mapMediaRow(first);
}

export async function getMediaAsset(id: string): Promise<MediaAssetRecord | null> {
  const rows = await dbClient.query('SELECT * FROM media_assets WHERE id = ? LIMIT 1', [id]);
  return rows[0] ? mapMediaRow(rows[0]) : null;
}

export async function listMediaAssetsForWorld(worldId: string): Promise<MediaAssetRecord[]> {
  const rows = await dbClient.query(
    "SELECT * FROM media_assets WHERE world_id = ? AND kind != 'thumb' ORDER BY created_at DESC",
    [worldId],
  );
  return rows.map(mapMediaRow);
}

export async function deleteMediaAssetRecord(id: string): Promise<void> {
  await dbClient.exec('DELETE FROM media_assets WHERE id = ?', [id]);
}

export async function countMediaAssetReferences(id: string): Promise<{
  entityRefs: number;
  mapRefs: number;
  thumbRefs: number;
  total: number;
}> {
  const [entRows, mapRows, thumbRows] = await Promise.all([
    dbClient.query(
      'SELECT COUNT(*) AS cnt FROM entities WHERE avatar_media_id = ? AND is_deleted = 0',
      [id],
    ),
    dbClient.query('SELECT COUNT(*) AS cnt FROM maps WHERE base_media_id = ?', [id]),
    dbClient.query('SELECT COUNT(*) AS cnt FROM media_assets WHERE thumb_media_id = ?', [id]),
  ]);
  const entityRefs = Number(entRows[0]?.['cnt'] ?? 0);
  const mapRefs = Number(mapRows[0]?.['cnt'] ?? 0);
  const thumbRefs = Number(thumbRows[0]?.['cnt'] ?? 0);
  return {
    entityRefs,
    mapRefs,
    thumbRefs,
    total: entityRefs + mapRefs + thumbRefs,
  };
}

export async function countMediaAssetsByOpfsPath(opfsPath: string): Promise<number> {
  const rows = await dbClient.query('SELECT COUNT(*) AS cnt FROM media_assets WHERE opfs_path = ?', [
    opfsPath,
  ]);
  return Number(rows[0]?.['cnt'] ?? 0);
}

export async function recordCanonProposal(input: {
  worldId: string;
  branchId: string;
  proposalKind: string;
  targetRef: Record<string, unknown>;
  payload: Record<string, unknown>;
  summary: string;
  status: 'pending' | 'accepted' | 'edited' | 'rejected';
}): Promise<void> {
  const now = Date.now();
  await dbClient.exec(
    `INSERT INTO canon_proposals
     (id, world_id, branch_id, session_id, proposal_kind, target_ref_json, payload_json, summary, status, created_at, resolved_at)
     VALUES (?, ?, ?, NULL, ?, ?, ?, ?, ?, ?, ?)`,
    [
      crypto.randomUUID(),
      input.worldId,
      input.branchId,
      input.proposalKind,
      JSON.stringify(input.targetRef),
      JSON.stringify(input.payload),
      input.summary,
      input.status,
      now,
      input.status === 'pending' ? null : now,
    ],
  );
}
