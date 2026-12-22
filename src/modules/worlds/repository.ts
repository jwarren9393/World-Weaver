import { dbClient, type BatchStatement, type SqlRow } from '../../core/db';
import { mediaStore } from '../../core/media';
import {
  normalizeSettingPackId,
  settingPackKvKey,
  type SettingPackId,
} from './settingPacks';
import {
  DEFAULT_CALENDAR_CONFIG,
  type BranchStatus,
  type CalendarConfig,
  type CreateWorldInput,
  type TimelineBranchRecord,
  type UpdateWorldInput,
  type WorldRecord,
} from './types';

const ACTIVE_WORLD_KV_KEY = 'active_world_id';

export function parseCalendarConfig(raw: string | null | undefined): CalendarConfig {
  if (!raw) return { ...DEFAULT_CALENDAR_CONFIG, months: [...DEFAULT_CALENDAR_CONFIG.months] };
  try {
    const parsed = JSON.parse(raw) as Partial<CalendarConfig>;
    const epochLabel =
      typeof parsed.epochLabel === 'string' && parsed.epochLabel.trim()
        ? parsed.epochLabel.trim()
        : DEFAULT_CALENDAR_CONFIG.epochLabel;
    const daysPerWeek =
      typeof parsed.daysPerWeek === 'number' && Number.isFinite(parsed.daysPerWeek) && parsed.daysPerWeek > 0
        ? Math.round(parsed.daysPerWeek)
        : DEFAULT_CALENDAR_CONFIG.daysPerWeek;
    const months = Array.isArray(parsed.months) && parsed.months.length > 0
      ? parsed.months
          .filter((m): m is { name: string; days: number } =>
            Boolean(m && typeof m.name === 'string' && m.name.trim() && typeof m.days === 'number' && m.days > 0),
          )
          .map((m) => ({ name: m.name.trim(), days: Math.round(m.days) }))
      : [...DEFAULT_CALENDAR_CONFIG.months];
    return {
      epochLabel,
      daysPerWeek,
      months: months.length > 0 ? months : [...DEFAULT_CALENDAR_CONFIG.months],
    };
  } catch {
    return { ...DEFAULT_CALENDAR_CONFIG, months: [...DEFAULT_CALENDAR_CONFIG.months] };
  }
}

function mapWorldRow(row: SqlRow): WorldRecord {
  return {
    id: String(row['id'] ?? ''),
    name: String(row['name'] ?? ''),
    tagline: String(row['tagline'] ?? ''),
    genreTone: String(row['genre_tone'] ?? ''),
    worldSpine: String(row['world_spine'] ?? ''),
    artStylePrompt: String(row['art_style_prompt'] ?? ''),
    calendar: parseCalendarConfig(typeof row['calendar_json'] === 'string' ? row['calendar_json'] : '{}'),
    defaultSkin: String(row['default_skin'] ?? 'parchment'),
    createdAt: Number(row['created_at'] ?? 0),
    updatedAt: Number(row['updated_at'] ?? 0),
  };
}

function mapBranchRow(row: SqlRow): TimelineBranchRecord {
  return {
    id: String(row['id'] ?? ''),
    worldId: String(row['world_id'] ?? ''),
    name: String(row['name'] ?? ''),
    parentBranchId: typeof row['parent_branch_id'] === 'string' ? row['parent_branch_id'] : null,
    forkDateOrder: Number(row['fork_date_order'] ?? 0),
    status: (row['status'] as BranchStatus) ?? 'canon',
    summary: String(row['summary'] ?? ''),
    createdAt: Number(row['created_at'] ?? 0),
  };
}

export async function listWorlds(): Promise<WorldRecord[]> {
  const rows = await dbClient.query(
    'SELECT * FROM worlds ORDER BY updated_at DESC, created_at DESC',
  );
  return rows.map(mapWorldRow);
}

export async function getWorld(worldId: string): Promise<WorldRecord | null> {
  const rows = await dbClient.query('SELECT * FROM worlds WHERE id = ? LIMIT 1', [worldId]);
  const first = rows[0];
  return first ? mapWorldRow(first) : null;
}

export async function createWorld(input: CreateWorldInput): Promise<{
  world: WorldRecord;
  mainBranch: TimelineBranchRecord;
}> {
  const now = Date.now();
  const worldId = crypto.randomUUID();
  const branchId = crypto.randomUUID();
  const calendar = input.calendar ?? DEFAULT_CALENDAR_CONFIG;

  const world: WorldRecord = {
    id: worldId,
    name: input.name.trim() || 'Untitled World',
    tagline: (input.tagline ?? '').trim(),
    genreTone: (input.genreTone ?? '').trim(),
    worldSpine: (input.worldSpine ?? '').trim(),
    artStylePrompt: (input.artStylePrompt ?? '').trim(),
    calendar,
    defaultSkin: input.defaultSkin ?? 'parchment',
    createdAt: now,
    updatedAt: now,
  };

  const mainBranch: TimelineBranchRecord = {
    id: branchId,
    worldId,
    name: 'Main Canon',
    parentBranchId: null,
    forkDateOrder: 0,
    status: 'canon',
    summary: 'Primary canonical timeline.',
    createdAt: now,
  };

  await dbClient.batch([
    {
      sql: `INSERT INTO worlds (id, name, tagline, genre_tone, world_spine, art_style_prompt, calendar_json, default_skin, created_at, updated_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      bind: [
        world.id,
        world.name,
        world.tagline,
        world.genreTone,
        world.worldSpine,
        world.artStylePrompt,
        JSON.stringify(world.calendar),
        world.defaultSkin,
        world.createdAt,
        world.updatedAt,
      ],
    },
    {
      sql: `INSERT INTO timeline_branches (id, world_id, name, parent_branch_id, fork_date_order, status, summary, created_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      bind: [
        mainBranch.id,
        mainBranch.worldId,
        mainBranch.name,
        mainBranch.parentBranchId,
        mainBranch.forkDateOrder,
        mainBranch.status,
        mainBranch.summary,
        mainBranch.createdAt,
      ],
    },
  ]);

  await setActiveWorldId(world.id);
  if (input.settingPack !== undefined) {
    await setWorldSettingPack(world.id, input.settingPack);
  }
  return { world, mainBranch };
}

export async function updateWorld(worldId: string, patch: UpdateWorldInput): Promise<WorldRecord | null> {
  const existing = await getWorld(worldId);
  if (!existing) return null;

  const updated: WorldRecord = {
    ...existing,
    name: patch.name !== undefined ? patch.name.trim() || existing.name : existing.name,
    tagline: patch.tagline !== undefined ? patch.tagline.trim() : existing.tagline,
    genreTone: patch.genreTone !== undefined ? patch.genreTone.trim() : existing.genreTone,
    worldSpine: patch.worldSpine !== undefined ? patch.worldSpine.trim() : existing.worldSpine,
    artStylePrompt: patch.artStylePrompt !== undefined ? patch.artStylePrompt.trim() : existing.artStylePrompt,
    calendar: patch.calendar ?? existing.calendar,
    defaultSkin: patch.defaultSkin ?? existing.defaultSkin,
    updatedAt: Date.now(),
  };

  await dbClient.exec(
    `UPDATE worlds
     SET name = ?, tagline = ?, genre_tone = ?, world_spine = ?, art_style_prompt = ?, calendar_json = ?, default_skin = ?, updated_at = ?
     WHERE id = ?`,
    [
      updated.name,
      updated.tagline,
      updated.genreTone,
      updated.worldSpine,
      updated.artStylePrompt,
      JSON.stringify(updated.calendar),
      updated.defaultSkin,
      updated.updatedAt,
      worldId,
    ],
  );

  if (patch.settingPack !== undefined) {
    await setWorldSettingPack(worldId, patch.settingPack);
  }

  return updated;
}

export async function deleteWorld(worldId: string): Promise<void> {
  // Reassign any media_assets owned by this world that are still referenced by another world
  const sharedRefs = await dbClient.query(
    `SELECT DISTINCT m.id AS media_id, m.thumb_media_id AS thumb_id,
       COALESCE(
         (SELECT e.world_id FROM entities e WHERE e.avatar_media_id = m.id AND e.world_id != ? LIMIT 1),
         (SELECT mp.world_id FROM maps mp WHERE mp.base_media_id = m.id AND mp.world_id != ? LIMIT 1),
         (SELECT m2.world_id FROM media_assets m2 WHERE m2.thumb_media_id = m.id AND m2.world_id != ? LIMIT 1)
       ) AS target_world_id
     FROM media_assets m
     WHERE m.world_id = ?`,
    [worldId, worldId, worldId, worldId],
  );

  const statements: BatchStatement[] = [];
  const preservedIds = new Set<string>();
  for (const row of sharedRefs) {
    const mediaId = typeof row['media_id'] === 'string' ? row['media_id'] : '';
    const targetWorldId =
      typeof row['target_world_id'] === 'string' ? row['target_world_id'] : '';
    const thumbId = typeof row['thumb_id'] === 'string' ? row['thumb_id'] : '';
    if (!mediaId || !targetWorldId) continue;
    preservedIds.add(mediaId);
    statements.push({
      sql: 'UPDATE media_assets SET world_id = ? WHERE id = ?',
      bind: [targetWorldId, mediaId],
    });
    if (thumbId) {
      preservedIds.add(thumbId);
      statements.push({
        sql: 'UPDATE media_assets SET world_id = ? WHERE id = ?',
        bind: [targetWorldId, thumbId],
      });
    }
  }

  const ownedMediaRows = await dbClient.query(
    'SELECT id, opfs_path FROM media_assets WHERE world_id = ?',
    [worldId],
  );
  const candidateOpfsPaths = Array.from(
    new Set(
      ownedMediaRows
        .filter((r) => typeof r['id'] === 'string' && !preservedIds.has(r['id']))
        .map((r) => (typeof r['opfs_path'] === 'string' ? r['opfs_path'] : ''))
        .filter(Boolean),
    ),
  );

  // Clean up all app_kv keys owned by this world or its child maps/entities/sessions
  const childMaps = await dbClient.query('SELECT id FROM maps WHERE world_id = ?', [worldId]);
  const childEntities = await dbClient.query('SELECT id FROM entities WHERE world_id = ?', [worldId]);
  const childSessions = await dbClient.query('SELECT id FROM play_sessions WHERE world_id = ?', [
    worldId,
  ]);

  const kvKeysToDelete: string[] = [
    settingPackKvKey(worldId),
    `active_branch_id:${worldId}`,
    `oracle_bag_state:${worldId}`,
  ];
  for (const row of childMaps) {
    const id = typeof row['id'] === 'string' ? row['id'] : '';
    if (!id) continue;
    kvKeysToDelete.push(
      `map_terrain_recipe:${id}`,
      `map_overlay_meta:${id}`,
      `map_vector_data:${id}`,
    );
  }
  for (const row of childEntities) {
    const id = typeof row['id'] === 'string' ? row['id'] : '';
    if (!id) continue;
    kvKeysToDelete.push(`custom_name_profile:${id}`);
  }
  for (const row of childSessions) {
    const id = typeof row['id'] === 'string' ? row['id'] : '';
    if (!id) continue;
    kvKeysToDelete.push(`play_session_meta:${id}`);
  }

  for (const key of kvKeysToDelete) {
    statements.push({ sql: 'DELETE FROM app_kv WHERE key = ?', bind: [key] });
  }
  statements.push({ sql: 'DELETE FROM app_kv WHERE key LIKE ?', bind: [`sim_state:${worldId}:%`] });
  statements.push({ sql: 'DELETE FROM worlds WHERE id = ?', bind: [worldId] });
  await dbClient.batch(statements);

  for (const opfsPath of candidateOpfsPaths) {
    try {
      const remaining = await dbClient.query(
        'SELECT COUNT(*) AS cnt FROM media_assets WHERE opfs_path = ?',
        [opfsPath],
      );
      if (Number(remaining[0]?.['cnt'] ?? 0) === 0) {
        await mediaStore.delete(opfsPath);
      }
    } catch {
      // ignore OPFS cleanup errors during world deletion
    }
  }
}

export async function listBranches(worldId: string): Promise<TimelineBranchRecord[]> {
  const rows = await dbClient.query(
    'SELECT * FROM timeline_branches WHERE world_id = ? ORDER BY created_at ASC',
    [worldId],
  );
  return rows.map(mapBranchRow);
}

export async function getMainCanonBranch(worldId: string): Promise<TimelineBranchRecord | null> {
  const rows = await dbClient.query(
    "SELECT * FROM timeline_branches WHERE world_id = ? AND status = 'canon' ORDER BY created_at ASC LIMIT 1",
    [worldId],
  );
  const first = rows[0];
  if (first) return mapBranchRow(first);

  const fallback = await dbClient.query(
    'SELECT * FROM timeline_branches WHERE world_id = ? ORDER BY created_at ASC LIMIT 1',
    [worldId],
  );
  return fallback[0] ? mapBranchRow(fallback[0]) : null;
}

export async function getActiveWorldId(): Promise<string | null> {
  return dbClient.getKv(ACTIVE_WORLD_KV_KEY);
}

export async function setActiveWorldId(worldId: string): Promise<void> {
  await dbClient.setKv(ACTIVE_WORLD_KV_KEY, worldId);
}

export async function getActiveBranchId(worldId: string): Promise<string | null> {
  return dbClient.getKv(`active_branch_id:${worldId}`);
}

export async function setActiveBranchId(worldId: string, branchId: string): Promise<void> {
  await dbClient.setKv(`active_branch_id:${worldId}`, branchId);
}

export async function getWorldSettingPack(worldId: string): Promise<SettingPackId> {
  const raw = await dbClient.getKv(settingPackKvKey(worldId));
  return normalizeSettingPackId(raw);
}

export async function setWorldSettingPack(
  worldId: string,
  settingPack: SettingPackId,
): Promise<void> {
  await dbClient.setKv(settingPackKvKey(worldId), normalizeSettingPackId(settingPack));
}
