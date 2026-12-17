import { dbClient, type BatchStatement, type SqlRow } from '../../core/db';
import {
  DEFAULT_PLAY_SESSION_META,
  SCENE_MOODS,
  type CreatePlayMessageInput,
  type CreatePlaySessionInput,
  type PlayMessageRecord,
  type PlayMessageRole,
  type PlaySessionMeta,
  type PlaySessionRecord,
  type SceneMood,
  type UpdatePlaySessionInput,
} from './types';

function safeJsonArray(raw: unknown): string[] {
  if (typeof raw !== 'string' || !raw.trim()) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed)
      ? parsed.filter((x): x is string => typeof x === 'string')
      : [];
  } catch {
    return [];
  }
}

function mapSessionRow(row: SqlRow): PlaySessionRecord {
  return {
    id: String(row['id'] ?? ''),
    worldId: String(row['world_id'] ?? ''),
    branchId: String(row['branch_id'] ?? ''),
    title: String(row['title'] ?? ''),
    anchorMapId: typeof row['anchor_map_id'] === 'string' ? row['anchor_map_id'] : null,
    anchorPinId: typeof row['anchor_pin_id'] === 'string' ? row['anchor_pin_id'] : null,
    anchorDateOrder:
      typeof row['anchor_date_order'] === 'number' ? row['anchor_date_order'] : null,
    castEntityIds: safeJsonArray(row['cast_entity_ids_json']),
    personaEntityId:
      typeof row['persona_entity_id'] === 'string' ? row['persona_entity_id'] : null,
    createdAt: Number(row['created_at'] ?? 0),
    updatedAt: Number(row['updated_at'] ?? 0),
  };
}

function mapMessageRow(row: SqlRow): PlayMessageRecord {
  const content = String(row['content'] ?? '');
  const rawSwipes = safeJsonArray(row['swipes_json']);
  const swipes = rawSwipes.length > 0 ? rawSwipes : [content];
  const rawIndex = Number(row['active_swipe_index'] ?? 0);
  const activeSwipeIndex = Math.max(0, Math.min(swipes.length - 1, rawIndex));

  return {
    id: String(row['id'] ?? ''),
    sessionId: String(row['session_id'] ?? ''),
    role: (row['role'] as PlayMessageRole) ?? 'assistant',
    speakerEntityId:
      typeof row['speaker_entity_id'] === 'string' ? row['speaker_entity_id'] : null,
    content: swipes[activeSwipeIndex] ?? content,
    swipes,
    activeSwipeIndex,
    sortOrder: Number(row['sort_order'] ?? 0),
    createdAt: Number(row['created_at'] ?? 0),
  };
}

function metaKvKey(sessionId: string): string {
  return `play_session_meta:${sessionId}`;
}

export async function getPlaySessionMeta(sessionId: string): Promise<PlaySessionMeta> {
  const raw = await dbClient.getKv(metaKvKey(sessionId));
  if (!raw) return { ...DEFAULT_PLAY_SESSION_META };
  try {
    const parsed = JSON.parse(raw) as Partial<PlaySessionMeta>;
    const sceneMood = SCENE_MOODS.includes(parsed.sceneMood as SceneMood)
      ? (parsed.sceneMood as SceneMood)
      : DEFAULT_PLAY_SESSION_META.sceneMood;
    return {
      sceneMood,
      openingPremise:
        typeof parsed.openingPremise === 'string' ? parsed.openingPremise : '',
      autoFold: typeof parsed.autoFold === 'boolean' ? parsed.autoFold : true,
      librarianEnabled:
        typeof parsed.librarianEnabled === 'boolean' ? parsed.librarianEnabled : true,
      parentSessionId:
        typeof parsed.parentSessionId === 'string' ? parsed.parentSessionId : null,
      forkedFromMessageId:
        typeof parsed.forkedFromMessageId === 'string' ? parsed.forkedFromMessageId : null,
    };
  } catch {
    return { ...DEFAULT_PLAY_SESSION_META };
  }
}

export async function savePlaySessionMeta(
  sessionId: string,
  patch: Partial<PlaySessionMeta>,
): Promise<PlaySessionMeta> {
  const current = await getPlaySessionMeta(sessionId);
  const next: PlaySessionMeta = { ...current, ...patch };
  await dbClient.setKv(metaKvKey(sessionId), JSON.stringify(next));
  return next;
}

export async function listPlaySessions(
  worldId: string,
  branchId?: string,
): Promise<PlaySessionRecord[]> {
  if (branchId) {
    const rows = await dbClient.query(
      `SELECT * FROM play_sessions
       WHERE world_id = ? AND branch_id = ?
       ORDER BY updated_at DESC`,
      [worldId, branchId],
    );
    return rows.map(mapSessionRow);
  }
  const rows = await dbClient.query(
    `SELECT * FROM play_sessions WHERE world_id = ? ORDER BY updated_at DESC`,
    [worldId],
  );
  return rows.map(mapSessionRow);
}

export async function getPlaySession(id: string): Promise<PlaySessionRecord | null> {
  const rows = await dbClient.query('SELECT * FROM play_sessions WHERE id = ? LIMIT 1', [id]);
  return rows[0] ? mapSessionRow(rows[0]) : null;
}

export async function createPlaySession(
  input: CreatePlaySessionInput,
  meta?: Partial<PlaySessionMeta>,
): Promise<PlaySessionRecord> {
  const now = Date.now();
  const record: PlaySessionRecord = {
    id: crypto.randomUUID(),
    worldId: input.worldId,
    branchId: input.branchId,
    title: input.title.trim() || 'Untitled Scene',
    anchorMapId: input.anchorMapId ?? null,
    anchorPinId: input.anchorPinId ?? null,
    anchorDateOrder: input.anchorDateOrder ?? null,
    castEntityIds: input.castEntityIds ?? [],
    personaEntityId: input.personaEntityId ?? null,
    createdAt: now,
    updatedAt: now,
  };

  await dbClient.exec(
    `INSERT INTO play_sessions
     (id, world_id, branch_id, title, anchor_map_id, anchor_pin_id, anchor_date_order, cast_entity_ids_json, persona_entity_id, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      record.id,
      record.worldId,
      record.branchId,
      record.title,
      record.anchorMapId,
      record.anchorPinId,
      record.anchorDateOrder,
      JSON.stringify(record.castEntityIds),
      record.personaEntityId,
      record.createdAt,
      record.updatedAt,
    ],
  );

  if (meta) {
    await savePlaySessionMeta(record.id, meta);
  }

  return record;
}

export async function updatePlaySession(
  id: string,
  patch: UpdatePlaySessionInput,
): Promise<PlaySessionRecord | null> {
  const existing = await getPlaySession(id);
  if (!existing) return null;

  const updated: PlaySessionRecord = {
    ...existing,
    title: patch.title !== undefined ? patch.title.trim() || existing.title : existing.title,
    anchorMapId: patch.anchorMapId !== undefined ? patch.anchorMapId : existing.anchorMapId,
    anchorPinId: patch.anchorPinId !== undefined ? patch.anchorPinId : existing.anchorPinId,
    anchorDateOrder:
      patch.anchorDateOrder !== undefined ? patch.anchorDateOrder : existing.anchorDateOrder,
    castEntityIds:
      patch.castEntityIds !== undefined ? patch.castEntityIds : existing.castEntityIds,
    personaEntityId:
      patch.personaEntityId !== undefined ? patch.personaEntityId : existing.personaEntityId,
    updatedAt: Date.now(),
  };

  await dbClient.exec(
    `UPDATE play_sessions
     SET title = ?, anchor_map_id = ?, anchor_pin_id = ?, anchor_date_order = ?, cast_entity_ids_json = ?, persona_entity_id = ?, updated_at = ?
     WHERE id = ?`,
    [
      updated.title,
      updated.anchorMapId,
      updated.anchorPinId,
      updated.anchorDateOrder,
      JSON.stringify(updated.castEntityIds),
      updated.personaEntityId,
      updated.updatedAt,
      id,
    ],
  );

  return updated;
}

export async function deletePlaySession(id: string): Promise<void> {
  await dbClient.batch([
    { sql: 'DELETE FROM play_sessions WHERE id = ?', bind: [id] },
    { sql: 'DELETE FROM app_kv WHERE key = ?', bind: [metaKvKey(id)] },
  ]);
}

export async function listPlayMessages(sessionId: string): Promise<PlayMessageRecord[]> {
  const rows = await dbClient.query(
    `SELECT * FROM play_messages WHERE session_id = ? ORDER BY sort_order ASC, created_at ASC`,
    [sessionId],
  );
  return rows.map(mapMessageRow);
}

export async function appendPlayMessage(
  input: CreatePlayMessageInput,
): Promise<PlayMessageRecord> {
  const now = Date.now();
  let sortOrder = input.sortOrder;

  if (sortOrder === undefined) {
    const maxRows = await dbClient.query(
      'SELECT COALESCE(MAX(sort_order), 0) AS max_order FROM play_messages WHERE session_id = ?',
      [input.sessionId],
    );
    sortOrder = Number(maxRows[0]?.['max_order'] ?? 0) + 1;
  }

  const record: PlayMessageRecord = {
    id: crypto.randomUUID(),
    sessionId: input.sessionId,
    role: input.role,
    speakerEntityId: input.speakerEntityId ?? null,
    content: input.content,
    swipes: [input.content],
    activeSwipeIndex: 0,
    sortOrder,
    createdAt: now,
  };

  await dbClient.batch([
    {
      sql: `INSERT INTO play_messages
            (id, session_id, role, speaker_entity_id, content, swipes_json, active_swipe_index, sort_order, created_at)
            VALUES (?, ?, ?, ?, ?, ?, 0, ?, ?)`,
      bind: [
        record.id,
        record.sessionId,
        record.role,
        record.speakerEntityId,
        record.content,
        JSON.stringify(record.swipes),
        record.sortOrder,
        record.createdAt,
      ],
    },
    {
      sql: 'UPDATE play_sessions SET updated_at = ? WHERE id = ?',
      bind: [now, input.sessionId],
    },
  ]);

  return record;
}

export async function updatePlayMessageContent(
  messageId: string,
  content: string,
): Promise<PlayMessageRecord | null> {
  const rows = await dbClient.query('SELECT * FROM play_messages WHERE id = ? LIMIT 1', [
    messageId,
  ]);
  if (!rows[0]) return null;
  const existing = mapMessageRow(rows[0]);
  const nextSwipes = [...existing.swipes];
  nextSwipes[existing.activeSwipeIndex] = content;

  await dbClient.exec(
    `UPDATE play_messages SET content = ?, swipes_json = ? WHERE id = ?`,
    [content, JSON.stringify(nextSwipes), messageId],
  );

  return {
    ...existing,
    content,
    swipes: nextSwipes,
  };
}

export async function addPlayMessageSwipe(
  messageId: string,
  newContent: string,
): Promise<PlayMessageRecord | null> {
  const rows = await dbClient.query('SELECT * FROM play_messages WHERE id = ? LIMIT 1', [
    messageId,
  ]);
  if (!rows[0]) return null;
  const existing = mapMessageRow(rows[0]);
  const nextSwipes = [...existing.swipes, newContent];
  const nextIndex = nextSwipes.length - 1;

  await dbClient.exec(
    `UPDATE play_messages SET content = ?, swipes_json = ?, active_swipe_index = ? WHERE id = ?`,
    [newContent, JSON.stringify(nextSwipes), nextIndex, messageId],
  );

  return {
    ...existing,
    content: newContent,
    swipes: nextSwipes,
    activeSwipeIndex: nextIndex,
  };
}

export async function selectPlayMessageSwipe(
  messageId: string,
  index: number,
): Promise<PlayMessageRecord | null> {
  const rows = await dbClient.query('SELECT * FROM play_messages WHERE id = ? LIMIT 1', [
    messageId,
  ]);
  if (!rows[0]) return null;
  const existing = mapMessageRow(rows[0]);
  const clamped = Math.max(0, Math.min(existing.swipes.length - 1, index));
  const content = existing.swipes[clamped] ?? existing.content;

  await dbClient.exec(
    `UPDATE play_messages SET content = ?, active_swipe_index = ? WHERE id = ?`,
    [content, clamped, messageId],
  );

  return {
    ...existing,
    content,
    activeSwipeIndex: clamped,
  };
}

export async function deletePlayMessage(messageId: string): Promise<void> {
  await dbClient.exec('DELETE FROM play_messages WHERE id = ?', [messageId]);
}

export async function deletePlayMessagesAfter(
  sessionId: string,
  sortOrder: number,
): Promise<void> {
  await dbClient.exec(
    'DELETE FROM play_messages WHERE session_id = ? AND sort_order > ?',
    [sessionId, sortOrder],
  );
}

export async function forkPlaySessionAtMessage(
  sessionId: string,
  throughMessageId: string,
  newTitle?: string,
): Promise<PlaySessionRecord> {
  const source = await getPlaySession(sessionId);
  if (!source) {
    throw new Error('Play session not found.');
  }

  const messages = await listPlayMessages(sessionId);
  const target = messages.find((m) => m.id === throughMessageId);
  if (!target) {
    throw new Error('Target message not found in session.');
  }

  const sourceMeta = await getPlaySessionMeta(sessionId);
  const now = Date.now();
  const forkedId = crypto.randomUUID();
  const title = newTitle?.trim() || `${source.title} (Path)`;
  const keptMessages = messages.filter((m) => m.sortOrder <= target.sortOrder);

  const forkedMeta: PlaySessionMeta = {
    ...sourceMeta,
    parentSessionId: source.id,
    forkedFromMessageId: target.id,
  };

  const statements: BatchStatement[] = [
    {
      sql: `INSERT INTO play_sessions
            (id, world_id, branch_id, title, anchor_map_id, anchor_pin_id, anchor_date_order, cast_entity_ids_json, persona_entity_id, created_at, updated_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      bind: [
        forkedId,
        source.worldId,
        source.branchId,
        title,
        source.anchorMapId,
        source.anchorPinId,
        source.anchorDateOrder,
        JSON.stringify(source.castEntityIds),
        source.personaEntityId,
        now,
        now,
      ],
    },
    {
      sql: `INSERT OR REPLACE INTO app_kv (key, value, updated_at) VALUES (?, ?, ?)`,
      bind: [metaKvKey(forkedId), JSON.stringify(forkedMeta), now],
    },
  ];

  for (const msg of keptMessages) {
    statements.push({
      sql: `INSERT INTO play_messages
            (id, session_id, role, speaker_entity_id, content, swipes_json, active_swipe_index, sort_order, created_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      bind: [
        crypto.randomUUID(),
        forkedId,
        msg.role,
        msg.speakerEntityId,
        msg.content,
        JSON.stringify(msg.swipes),
        msg.activeSwipeIndex,
        msg.sortOrder,
        msg.createdAt,
      ],
    });
  }

  await dbClient.batch(statements);

  return {
    ...source,
    id: forkedId,
    title,
    createdAt: now,
    updatedAt: now,
  };
}
