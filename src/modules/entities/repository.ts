import { dbClient, type SqlRow } from '../../core/db';
import type {
  CreateEntityInput,
  EntityRecord,
  EntityStatus,
  EntityType,
  MediaAssetRecord,
  UpdateEntityInput,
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
  const clauses = ['world_id = ?', 'branch_id = ?', 'is_deleted = 0'];
  const bind: Array<string | number> = [worldId, branchId];

  if (filters?.entityType && filters.entityType !== 'all') {
    clauses.push('entity_type = ?');
    bind.push(filters.entityType);
  }
  if (filters?.status && filters.status !== 'all') {
    clauses.push('status = ?');
    bind.push(filters.status);
  }

  const rows = await dbClient.query(
    `SELECT * FROM entities WHERE ${clauses.join(' AND ')} ORDER BY updated_at DESC, name ASC`,
    bind,
  );
  return rows.map(mapEntityRow);
}

export async function getEntity(id: string): Promise<EntityRecord | null> {
  const rows = await dbClient.query('SELECT * FROM entities WHERE id = ? LIMIT 1', [id]);
  const first = rows[0];
  return first ? mapEntityRow(first) : null;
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
): Promise<EntityRecord | null> {
  const existing = await getEntity(id);
  if (!existing) return null;

  const updated: EntityRecord = {
    ...existing,
    entityType: patch.entityType ?? existing.entityType,
    name: patch.name !== undefined ? patch.name.trim() || existing.name : existing.name,
    aliases: patch.aliases ?? existing.aliases,
    status: patch.status ?? existing.status,
    summary: patch.summary !== undefined ? patch.summary.trim() : existing.summary,
    body: patch.body ?? existing.body,
    fields: patch.fields ?? existing.fields,
    avatarMediaId:
      patch.avatarMediaId !== undefined ? patch.avatarMediaId : existing.avatarMediaId,
    tags: patch.tags ?? existing.tags,
    isPlayerPersona:
      patch.isPlayerPersona !== undefined ? patch.isPlayerPersona : existing.isPlayerPersona,
    updatedAt: Date.now(),
  };

  await dbClient.exec(
    `UPDATE entities
     SET entity_type = ?, name = ?, aliases_json = ?, status = ?, summary = ?, body = ?, fields_json = ?, avatar_media_id = ?, tags_json = ?, is_player_persona = ?, updated_at = ?
     WHERE id = ?`,
    [
      updated.entityType,
      updated.name,
      JSON.stringify(updated.aliases),
      updated.status,
      updated.summary,
      updated.body,
      JSON.stringify(updated.fields),
      updated.avatarMediaId,
      JSON.stringify(updated.tags),
      updated.isPlayerPersona ? 1 : 0,
      updated.updatedAt,
      id,
    ],
  );

  return updated;
}

export async function softDeleteEntity(id: string): Promise<void> {
  await dbClient.exec('UPDATE entities SET is_deleted = 1, updated_at = ? WHERE id = ?', [
    Date.now(),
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
  const ftsQuery = buildFtsPrefixQuery(rawQuery);
  if (!ftsQuery) {
    return listEntities(worldId, branchId);
  }

  try {
    const rows = await dbClient.query(
      `SELECT e.*
       FROM entities_fts f
       JOIN entities e ON e.rowid = f.rowid
       WHERE entities_fts MATCH ?
         AND e.world_id = ?
         AND e.branch_id = ?
         AND e.is_deleted = 0
       ORDER BY rank
       LIMIT 40`,
      [ftsQuery, worldId, branchId],
    );
    return rows.map(mapEntityRow);
  } catch {
    const like = `%${rawQuery.trim()}%`;
    const rows = await dbClient.query(
      `SELECT * FROM entities
       WHERE world_id = ? AND branch_id = ? AND is_deleted = 0
         AND (name LIKE ? OR summary LIKE ? OR body LIKE ?)
       ORDER BY updated_at DESC
       LIMIT 40`,
      [worldId, branchId, like, like, like],
    );
    return rows.map(mapEntityRow);
  }
}

export async function listBacklinks(
  worldId: string,
  branchId: string,
  targetEntity: Pick<EntityRecord, 'id' | 'name' | 'aliases'>,
): Promise<EntityRecord[]> {
  const all = await listEntities(worldId, branchId);
  const needles = [targetEntity.name, ...targetEntity.aliases]
    .map((n) => n.trim().toLowerCase())
    .filter(Boolean);
  if (needles.length === 0) return [];

  return all.filter((other) => {
    if (other.id === targetEntity.id) return false;
    const hay = `${other.summary}\n${other.body}`.toLowerCase();
    return needles.some((needle) => hay.includes(`[[${needle}]]`) || hay.includes(`[[${needle}|`));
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
