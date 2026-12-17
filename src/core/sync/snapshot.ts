import { dbClient, SCHEMA_VERSION, type BatchStatement, type SqlRow, type SqlValue } from '../db';
import {
  LEDGER_FORMAT,
  LEDGER_VERSION,
  SyncError,
  type SyncDbAdapter,
  type SyncTableName,
  type WorldLedgerV1,
} from './types';

export const SYNC_TABLES: readonly SyncTableName[] = [
  'app_kv',
  'worlds',
  'timeline_branches',
  'media_assets',
  'entities',
  'eras',
  'maps',
  'map_layers',
  'map_pins',
  'map_strokes',
  'events',
  'entity_perspectives',
  'relationships',
  'play_sessions',
  'play_messages',
  'living_memory_states',
  'canon_proposals',
];

export const SYNC_TABLE_COLUMNS: Record<SyncTableName, readonly string[]> = {
  app_kv: ['key', 'value', 'updated_at'],
  worlds: [
    'id',
    'name',
    'tagline',
    'genre_tone',
    'world_spine',
    'art_style_prompt',
    'calendar_json',
    'default_skin',
    'created_at',
    'updated_at',
  ],
  timeline_branches: [
    'id',
    'world_id',
    'name',
    'parent_branch_id',
    'fork_date_order',
    'status',
    'summary',
    'created_at',
  ],
  media_assets: [
    'id',
    'world_id',
    'kind',
    'mime_type',
    'byte_size',
    'width',
    'height',
    'opfs_path',
    'thumb_media_id',
    'r2_synced',
    'prompt_used',
    'created_at',
  ],
  entities: [
    'id',
    'world_id',
    'branch_id',
    'overrides_entity_id',
    'is_deleted',
    'entity_type',
    'name',
    'aliases_json',
    'status',
    'summary',
    'body',
    'fields_json',
    'avatar_media_id',
    'tags_json',
    'is_player_persona',
    'created_at',
    'updated_at',
  ],
  eras: [
    'id',
    'world_id',
    'branch_id',
    'name',
    'start_order',
    'end_order',
    'color',
    'summary',
    'overrides_era_id',
    'is_deleted',
  ],
  maps: [
    'id',
    'world_id',
    'parent_map_id',
    'title',
    'base_media_id',
    'width',
    'height',
    'scale_units',
    'scale_value',
  ],
  map_layers: ['id', 'map_id', 'name', 'kind', 'visible_default', 'era_filter_id'],
  map_pins: [
    'id',
    'map_id',
    'layer_id',
    'branch_id',
    'entity_id',
    'linked_child_map_id',
    'x_norm',
    'y_norm',
    'icon',
    'label',
    'valid_from_order',
    'valid_to_order',
    'overrides_pin_id',
    'is_deleted',
  ],
  map_strokes: [
    'id',
    'map_id',
    'layer_id',
    'branch_id',
    'tool',
    'color',
    'stroke_width',
    'fill_opacity',
    'points_json',
    'label',
    'valid_from_order',
    'valid_to_order',
    'overrides_stroke_id',
    'is_deleted',
  ],
  events: [
    'id',
    'world_id',
    'branch_id',
    'era_id',
    'track',
    'title',
    'date_label',
    'sort_order',
    'end_sort_order',
    'map_id',
    'x_norm',
    'y_norm',
    'summary',
    'body',
    'participant_entity_ids_json',
    'overrides_event_id',
    'is_deleted',
  ],
  entity_perspectives: [
    'id',
    'world_id',
    'branch_id',
    'subject_entity_id',
    'subject_event_id',
    'perspective_kind',
    'holder_entity_id',
    'valid_from_order',
    'valid_to_order',
    'claim_summary',
    'claim_body',
    'confidence',
    'overrides_perspective_id',
    'is_deleted',
  ],
  relationships: [
    'id',
    'world_id',
    'branch_id',
    'source_entity_id',
    'target_entity_id',
    'category',
    'label',
    'source_to_target_score',
    'target_to_source_score',
    'bloodline_flag',
    'valid_from_order',
    'valid_to_order',
    'notes',
    'overrides_relationship_id',
    'is_deleted',
  ],
  play_sessions: [
    'id',
    'world_id',
    'branch_id',
    'title',
    'anchor_map_id',
    'anchor_pin_id',
    'anchor_date_order',
    'cast_entity_ids_json',
    'persona_entity_id',
    'created_at',
    'updated_at',
  ],
  play_messages: [
    'id',
    'session_id',
    'role',
    'speaker_entity_id',
    'content',
    'swipes_json',
    'active_swipe_index',
    'sort_order',
    'created_at',
  ],
  living_memory_states: [
    'id',
    'session_id',
    'covered_through_message_id',
    'state_json',
    'updated_at',
  ],
  canon_proposals: [
    'id',
    'world_id',
    'branch_id',
    'session_id',
    'proposal_kind',
    'target_ref_json',
    'payload_json',
    'summary',
    'status',
    'created_at',
    'resolved_at',
  ],
};

const SELF_FK_COLUMNS: Partial<Record<SyncTableName, string>> = {
  timeline_branches: 'parent_branch_id',
  media_assets: 'thumb_media_id',
  entities: 'overrides_entity_id',
  eras: 'overrides_era_id',
  maps: 'parent_map_id',
  map_pins: 'overrides_pin_id',
  map_strokes: 'overrides_stroke_id',
  events: 'overrides_event_id',
  relationships: 'overrides_relationship_id',
  entity_perspectives: 'overrides_perspective_id',
};

export function isExcludedKvKey(key: string): boolean {
  const lower = key.toLowerCase();
  if (lower.startsWith('ww_secret_')) return true;
  if (
    lower.includes('api_key') ||
    lower.includes('apikey') ||
    lower.includes('sync_token') ||
    lower.includes('passphrase') ||
    lower.includes('ui_scale') ||
    lower.includes('reading_font') ||
    lower.includes('font_size') ||
    lower.includes('theme_settings')
  ) {
    return true;
  }
  return false;
}

export function orderRowsForSelfFk(rows: SqlRow[], fkCol: string): SqlRow[] {
  if (rows.length <= 1) return rows;
  const byId = new Map<string, SqlRow>();
  for (const row of rows) {
    const id = row['id'];
    if (typeof id === 'string') {
      byId.set(id, row);
    }
  }

  const visited = new Set<string>();
  const visiting = new Set<string>();
  const ordered: SqlRow[] = [];

  const visit = (row: SqlRow) => {
    const id = row['id'];
    if (typeof id !== 'string') {
      ordered.push(row);
      return;
    }
    if (visited.has(id) || visiting.has(id)) return;
    visiting.add(id);
    const parentId = row[fkCol];
    if (typeof parentId === 'string' && parentId !== id) {
      const parent = byId.get(parentId);
      if (parent) {
        visit(parent);
      }
    }
    visiting.delete(id);
    visited.add(id);
    ordered.push(row);
  };

  for (const row of rows) {
    visit(row);
  }
  return ordered;
}

export async function exportWorldLedger(db: SyncDbAdapter = dbClient): Promise<WorldLedgerV1> {
  const tables = {} as Record<SyncTableName, SqlRow[]>;

  for (const table of SYNC_TABLES) {
    const cols = SYNC_TABLE_COLUMNS[table];
    const orderBy = table === 'app_kv' ? 'key' : 'id';
    const rows = await db.query<SqlRow>(
      `SELECT ${cols.join(', ')} FROM ${table} ORDER BY ${orderBy} ASC;`,
    );
    if (table === 'app_kv') {
      tables[table] = rows.filter((row) => {
        const key = row['key'];
        return typeof key === 'string' && !isExcludedKvKey(key);
      });
    } else {
      tables[table] = rows;
    }
  }

  return {
    format: LEDGER_FORMAT,
    version: LEDGER_VERSION,
    schemaVersion: SCHEMA_VERSION,
    exportedAt: Date.now(),
    tables,
  };
}

export function validateWorldLedger(raw: unknown): WorldLedgerV1 {
  if (!raw || typeof raw !== 'object') {
    throw new SyncError('INVALID_SNAPSHOT', 'The cloud snapshot is not a valid object.');
  }
  const obj = raw as Record<string, unknown>;
  if (obj['format'] !== LEDGER_FORMAT || obj['version'] !== LEDGER_VERSION) {
    throw new SyncError(
      'INVALID_SNAPSHOT',
      'This file is not a supported World Weaver v1 cloud snapshot.',
    );
  }

  const schemaVersion = obj['schemaVersion'];
  if (typeof schemaVersion !== 'number' || !Number.isInteger(schemaVersion) || schemaVersion < 1) {
    throw new SyncError('INVALID_SNAPSHOT', 'The snapshot has an invalid schema version.');
  }
  if (schemaVersion > SCHEMA_VERSION) {
    throw new SyncError(
      'SCHEMA_MISMATCH',
      `This cloud snapshot was created by a newer version of World Weaver (schema v${schemaVersion}). Update the app before pulling.`,
    );
  }

  const tablesObj = obj['tables'];
  if (!tablesObj || typeof tablesObj !== 'object') {
    throw new SyncError('INVALID_SNAPSHOT', 'The snapshot is missing its table data.');
  }
  const tablesRecord = tablesObj as Record<string, unknown>;
  const normalizedTables = {} as Record<SyncTableName, SqlRow[]>;

  for (const table of SYNC_TABLES) {
    const rows = tablesRecord[table];
    if (!Array.isArray(rows)) {
      throw new SyncError('INVALID_SNAPSHOT', `The snapshot is missing table "${table}".`);
    }
    const cleanRows: SqlRow[] = [];
    for (const row of rows) {
      if (!row || typeof row !== 'object' || Array.isArray(row)) {
        throw new SyncError('INVALID_SNAPSHOT', `Invalid row entry in table "${table}".`);
      }
      cleanRows.push(row as SqlRow);
    }
    normalizedTables[table] = cleanRows;
  }

  return {
    format: LEDGER_FORMAT,
    version: LEDGER_VERSION,
    schemaVersion,
    exportedAt:
      typeof obj['exportedAt'] === 'number' && Number.isFinite(obj['exportedAt'])
        ? obj['exportedAt']
        : Date.now(),
    tables: normalizedTables,
  };
}

export async function restoreWorldLedger(
  rawLedger: WorldLedgerV1,
  db: SyncDbAdapter = dbClient,
): Promise<void> {
  const ledger = validateWorldLedger(rawLedger);
  const existingKvRows = await db.query('SELECT key, value, updated_at FROM app_kv;');
  const preservedKvRows = existingKvRows.filter((row) => {
    const key = row['key'];
    return typeof key === 'string' && isExcludedKvKey(key);
  });

  const statements: BatchStatement[] = [{ sql: 'PRAGMA defer_foreign_keys = ON;' }];

  for (const table of [...SYNC_TABLES].reverse()) {
    statements.push({ sql: `DELETE FROM ${table};` });
  }

  for (const kv of preservedKvRows) {
    statements.push({
      sql: 'INSERT INTO app_kv (key, value, updated_at) VALUES (?, ?, ?);',
      bind: [kv['key'] ?? '', kv['value'] ?? '', kv['updated_at'] ?? Date.now()],
    });
  }

  for (const table of SYNC_TABLES) {
    const cols = SYNC_TABLE_COLUMNS[table];
    let rows = ledger.tables[table];
    if (table === 'app_kv') {
      rows = rows.filter((row) => {
        const key = row['key'];
        return typeof key === 'string' && !isExcludedKvKey(key);
      });
    }
    const selfFk = SELF_FK_COLUMNS[table];
    if (selfFk) {
      rows = orderRowsForSelfFk(rows, selfFk);
    }

    if (rows.length === 0) continue;

    for (const row of rows) {
      const presentCols: string[] = [];
      const bind: SqlValue[] = [];
      for (const col of cols) {
        const val = row[col];
        if (val !== undefined) {
          presentCols.push(col);
          bind.push(val);
        }
      }
      if (presentCols.length === 0) continue;
      const placeholders = presentCols.map(() => '?').join(', ');
      statements.push({
        sql: `INSERT INTO ${table} (${presentCols.join(', ')}) VALUES (${placeholders});`,
        bind,
      });
    }
  }

  statements.push({ sql: "INSERT INTO entities_fts(entities_fts) VALUES('rebuild');" });
  await db.batch(statements);
}
