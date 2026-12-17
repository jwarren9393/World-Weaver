export const SCHEMA_VERSION = 2;

export const MIGRATION_V1_SQL = `
PRAGMA foreign_keys = ON;

-- 1. Schema migration ledger
CREATE TABLE IF NOT EXISTS schema_migrations (
  version INTEGER PRIMARY KEY,
  name TEXT NOT NULL,
  applied_at INTEGER NOT NULL
);

-- 2. Device/local preferences (never secrets)
CREATE TABLE IF NOT EXISTS app_kv (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL,
  updated_at INTEGER NOT NULL
);

-- 3. Worlds
CREATE TABLE IF NOT EXISTS worlds (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  tagline TEXT NOT NULL DEFAULT '',
  genre_tone TEXT NOT NULL DEFAULT '',
  world_spine TEXT NOT NULL DEFAULT '',
  art_style_prompt TEXT NOT NULL DEFAULT '',
  calendar_json TEXT NOT NULL DEFAULT '{}',
  default_skin TEXT NOT NULL DEFAULT 'parchment',
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

-- 4. Timeline Branches
CREATE TABLE IF NOT EXISTS timeline_branches (
  id TEXT PRIMARY KEY,
  world_id TEXT NOT NULL REFERENCES worlds(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  parent_branch_id TEXT REFERENCES timeline_branches(id) ON DELETE SET NULL,
  fork_date_order INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'canon' CHECK (status IN ('canon', 'active', 'merged', 'archived')),
  summary TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL
);

-- 5. Content-Addressed Media Assets (OPFS + Lane 2 R2)
CREATE TABLE IF NOT EXISTS media_assets (
  id TEXT PRIMARY KEY,
  world_id TEXT NOT NULL REFERENCES worlds(id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK (kind IN ('map', 'portrait', 'art', 'thumb', 'attachment')),
  mime_type TEXT NOT NULL,
  byte_size INTEGER NOT NULL,
  width INTEGER,
  height INTEGER,
  opfs_path TEXT NOT NULL,
  thumb_media_id TEXT REFERENCES media_assets(id) ON DELETE SET NULL,
  r2_synced INTEGER NOT NULL DEFAULT 0 CHECK (r2_synced IN (0, 1)),
  prompt_used TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL
);

-- 6. Unified Entities (Characters, Personas, Locations, Factions, Items, Species, Religions, Concepts, Stubs)
CREATE TABLE IF NOT EXISTS entities (
  id TEXT PRIMARY KEY,
  world_id TEXT NOT NULL REFERENCES worlds(id) ON DELETE CASCADE,
  branch_id TEXT NOT NULL REFERENCES timeline_branches(id) ON DELETE CASCADE,
  overrides_entity_id TEXT REFERENCES entities(id) ON DELETE SET NULL,
  is_deleted INTEGER NOT NULL DEFAULT 0 CHECK (is_deleted IN (0, 1)),
  entity_type TEXT NOT NULL CHECK (
    entity_type IN ('character', 'persona', 'location', 'faction', 'item', 'species', 'religion', 'concept', 'stub')
  ),
  name TEXT NOT NULL,
  aliases_json TEXT NOT NULL DEFAULT '[]',
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('stub', 'spark', 'draft', 'canon', 'retired')),
  summary TEXT NOT NULL DEFAULT '',
  body TEXT NOT NULL DEFAULT '',
  fields_json TEXT NOT NULL DEFAULT '{}',
  avatar_media_id TEXT REFERENCES media_assets(id) ON DELETE SET NULL,
  tags_json TEXT NOT NULL DEFAULT '[]',
  is_player_persona INTEGER NOT NULL DEFAULT 0 CHECK (is_player_persona IN (0, 1)),
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

-- 7. Full-Text Search over Entities (FTS5)
CREATE VIRTUAL TABLE IF NOT EXISTS entities_fts USING fts5(
  name,
  aliases_json,
  summary,
  body,
  content='entities',
  content_rowid='rowid'
);

CREATE TRIGGER IF NOT EXISTS entities_fts_ai AFTER INSERT ON entities BEGIN
  INSERT INTO entities_fts(rowid, name, aliases_json, summary, body)
  VALUES (new.rowid, new.name, new.aliases_json, new.summary, new.body);
END;

CREATE TRIGGER IF NOT EXISTS entities_fts_ad AFTER DELETE ON entities BEGIN
  INSERT INTO entities_fts(entities_fts, rowid, name, aliases_json, summary, body)
  VALUES ('delete', old.rowid, old.name, old.aliases_json, old.summary, old.body);
END;

CREATE TRIGGER IF NOT EXISTS entities_fts_au AFTER UPDATE ON entities BEGIN
  INSERT INTO entities_fts(entities_fts, rowid, name, aliases_json, summary, body)
  VALUES ('delete', old.rowid, old.name, old.aliases_json, old.summary, old.body);
  INSERT INTO entities_fts(rowid, name, aliases_json, summary, body)
  VALUES (new.rowid, new.name, new.aliases_json, new.summary, new.body);
END;

-- 8. Eras
CREATE TABLE IF NOT EXISTS eras (
  id TEXT PRIMARY KEY,
  world_id TEXT NOT NULL REFERENCES worlds(id) ON DELETE CASCADE,
  branch_id TEXT NOT NULL REFERENCES timeline_branches(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  start_order INTEGER NOT NULL,
  end_order INTEGER,
  color TEXT NOT NULL DEFAULT '#8c6239',
  summary TEXT NOT NULL DEFAULT ''
);

-- 9. Maps
CREATE TABLE IF NOT EXISTS maps (
  id TEXT PRIMARY KEY,
  world_id TEXT NOT NULL REFERENCES worlds(id) ON DELETE CASCADE,
  parent_map_id TEXT REFERENCES maps(id) ON DELETE SET NULL,
  title TEXT NOT NULL,
  base_media_id TEXT REFERENCES media_assets(id) ON DELETE SET NULL,
  width INTEGER NOT NULL DEFAULT 0,
  height INTEGER NOT NULL DEFAULT 0,
  scale_units TEXT NOT NULL DEFAULT 'km',
  scale_value REAL NOT NULL DEFAULT 1.0
);

-- 10. Map Layers
CREATE TABLE IF NOT EXISTS map_layers (
  id TEXT PRIMARY KEY,
  map_id TEXT NOT NULL REFERENCES maps(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('pins', 'borders', 'routes', 'annotations')),
  visible_default INTEGER NOT NULL DEFAULT 1 CHECK (visible_default IN (0, 1)),
  era_filter_id TEXT REFERENCES eras(id) ON DELETE SET NULL
);

-- 11. Map Pins
CREATE TABLE IF NOT EXISTS map_pins (
  id TEXT PRIMARY KEY,
  map_id TEXT NOT NULL REFERENCES maps(id) ON DELETE CASCADE,
  layer_id TEXT NOT NULL REFERENCES map_layers(id) ON DELETE CASCADE,
  branch_id TEXT NOT NULL REFERENCES timeline_branches(id) ON DELETE CASCADE,
  entity_id TEXT REFERENCES entities(id) ON DELETE SET NULL,
  linked_child_map_id TEXT REFERENCES maps(id) ON DELETE SET NULL,
  x_norm REAL NOT NULL CHECK (x_norm >= 0.0 AND x_norm <= 1.0),
  y_norm REAL NOT NULL CHECK (y_norm >= 0.0 AND y_norm <= 1.0),
  icon TEXT NOT NULL DEFAULT 'pin',
  label TEXT NOT NULL DEFAULT '',
  valid_from_order INTEGER,
  valid_to_order INTEGER
);

-- 12. Map Strokes (Stylus / Pointer Events)
CREATE TABLE IF NOT EXISTS map_strokes (
  id TEXT PRIMARY KEY,
  map_id TEXT NOT NULL REFERENCES maps(id) ON DELETE CASCADE,
  layer_id TEXT NOT NULL REFERENCES map_layers(id) ON DELETE CASCADE,
  branch_id TEXT NOT NULL REFERENCES timeline_branches(id) ON DELETE CASCADE,
  tool TEXT NOT NULL CHECK (tool IN ('freehand', 'polyline', 'polygon', 'ruler')),
  color TEXT NOT NULL DEFAULT '#8c6239',
  stroke_width REAL NOT NULL DEFAULT 2.0,
  fill_opacity REAL NOT NULL DEFAULT 0.0,
  points_json TEXT NOT NULL DEFAULT '[]',
  label TEXT NOT NULL DEFAULT '',
  valid_from_order INTEGER,
  valid_to_order INTEGER
);

-- 13. Events (Chronicle)
CREATE TABLE IF NOT EXISTS events (
  id TEXT PRIMARY KEY,
  world_id TEXT NOT NULL REFERENCES worlds(id) ON DELETE CASCADE,
  branch_id TEXT NOT NULL REFERENCES timeline_branches(id) ON DELETE CASCADE,
  era_id TEXT REFERENCES eras(id) ON DELETE SET NULL,
  track TEXT NOT NULL DEFAULT 'main',
  title TEXT NOT NULL,
  date_label TEXT NOT NULL DEFAULT '',
  sort_order INTEGER NOT NULL,
  end_sort_order INTEGER,
  map_id TEXT REFERENCES maps(id) ON DELETE SET NULL,
  x_norm REAL,
  y_norm REAL,
  summary TEXT NOT NULL DEFAULT '',
  body TEXT NOT NULL DEFAULT '',
  participant_entity_ids_json TEXT NOT NULL DEFAULT '[]'
);

-- 14. Competing Truth & Perspectives (4D Knowledge)
CREATE TABLE IF NOT EXISTS entity_perspectives (
  id TEXT PRIMARY KEY,
  world_id TEXT NOT NULL REFERENCES worlds(id) ON DELETE CASCADE,
  branch_id TEXT NOT NULL REFERENCES timeline_branches(id) ON DELETE CASCADE,
  subject_entity_id TEXT REFERENCES entities(id) ON DELETE CASCADE,
  subject_event_id TEXT REFERENCES events(id) ON DELETE CASCADE,
  perspective_kind TEXT NOT NULL CHECK (perspective_kind IN ('objective', 'faction', 'region', 'character')),
  holder_entity_id TEXT REFERENCES entities(id) ON DELETE CASCADE,
  valid_from_order INTEGER,
  valid_to_order INTEGER,
  claim_summary TEXT NOT NULL DEFAULT '',
  claim_body TEXT NOT NULL DEFAULT '',
  confidence TEXT NOT NULL DEFAULT 'fact' CHECK (confidence IN ('fact', 'belief', 'rumor', 'propaganda', 'secret')),
  CHECK (subject_entity_id IS NOT NULL OR subject_event_id IS NOT NULL)
);

-- 15. Asymmetric Relationships & Family Trees
CREATE TABLE IF NOT EXISTS relationships (
  id TEXT PRIMARY KEY,
  world_id TEXT NOT NULL REFERENCES worlds(id) ON DELETE CASCADE,
  branch_id TEXT NOT NULL REFERENCES timeline_branches(id) ON DELETE CASCADE,
  source_entity_id TEXT NOT NULL REFERENCES entities(id) ON DELETE CASCADE,
  target_entity_id TEXT NOT NULL REFERENCES entities(id) ON DELETE CASCADE,
  category TEXT NOT NULL CHECK (category IN ('diplomacy', 'family', 'org', 'personal')),
  label TEXT NOT NULL DEFAULT '',
  source_to_target_score INTEGER NOT NULL DEFAULT 0 CHECK (source_to_target_score >= -100 AND source_to_target_score <= 100),
  target_to_source_score INTEGER NOT NULL DEFAULT 0 CHECK (target_to_source_score >= -100 AND target_to_source_score <= 100),
  bloodline_flag TEXT CHECK (bloodline_flag IS NULL OR bloodline_flag IN ('bio', 'half', 'adopted', 'spouse')),
  valid_from_order INTEGER,
  valid_to_order INTEGER,
  notes TEXT NOT NULL DEFAULT ''
);

-- 16. Play Sessions (Micro Live Play)
CREATE TABLE IF NOT EXISTS play_sessions (
  id TEXT PRIMARY KEY,
  world_id TEXT NOT NULL REFERENCES worlds(id) ON DELETE CASCADE,
  branch_id TEXT NOT NULL REFERENCES timeline_branches(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  anchor_map_id TEXT REFERENCES maps(id) ON DELETE SET NULL,
  anchor_pin_id TEXT REFERENCES map_pins(id) ON DELETE SET NULL,
  anchor_date_order INTEGER,
  cast_entity_ids_json TEXT NOT NULL DEFAULT '[]',
  persona_entity_id TEXT REFERENCES entities(id) ON DELETE SET NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

-- 17. Play Messages
CREATE TABLE IF NOT EXISTS play_messages (
  id TEXT PRIMARY KEY,
  session_id TEXT NOT NULL REFERENCES play_sessions(id) ON DELETE CASCADE,
  role TEXT NOT NULL CHECK (role IN ('system', 'user', 'assistant', 'narrator', 'director')),
  speaker_entity_id TEXT REFERENCES entities(id) ON DELETE SET NULL,
  content TEXT NOT NULL DEFAULT '',
  swipes_json TEXT NOT NULL DEFAULT '[]',
  active_swipe_index INTEGER NOT NULL DEFAULT 0,
  sort_order INTEGER NOT NULL,
  created_at INTEGER NOT NULL
);

-- 18. Living Memory v2 State per Play Session
CREATE TABLE IF NOT EXISTS living_memory_states (
  id TEXT PRIMARY KEY,
  session_id TEXT NOT NULL UNIQUE REFERENCES play_sessions(id) ON DELETE CASCADE,
  covered_through_message_id TEXT REFERENCES play_messages(id) ON DELETE SET NULL,
  state_json TEXT NOT NULL DEFAULT '{}',
  updated_at INTEGER NOT NULL
);

-- 19. Reviewable Canon Proposals
CREATE TABLE IF NOT EXISTS canon_proposals (
  id TEXT PRIMARY KEY,
  world_id TEXT NOT NULL REFERENCES worlds(id) ON DELETE CASCADE,
  branch_id TEXT NOT NULL REFERENCES timeline_branches(id) ON DELETE CASCADE,
  session_id TEXT REFERENCES play_sessions(id) ON DELETE SET NULL,
  proposal_kind TEXT NOT NULL,
  target_ref_json TEXT NOT NULL DEFAULT '{}',
  payload_json TEXT NOT NULL DEFAULT '{}',
  summary TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'accepted', 'edited', 'rejected')),
  created_at INTEGER NOT NULL,
  resolved_at INTEGER
);

-- Indexes for fast 4D queries
CREATE INDEX IF NOT EXISTS idx_branches_world ON timeline_branches(world_id);
CREATE INDEX IF NOT EXISTS idx_media_world ON media_assets(world_id);
CREATE INDEX IF NOT EXISTS idx_entities_world_branch_type ON entities(world_id, branch_id, entity_type);
CREATE INDEX IF NOT EXISTS idx_entities_overrides ON entities(overrides_entity_id);
CREATE INDEX IF NOT EXISTS idx_eras_world_branch ON eras(world_id, branch_id, start_order);
CREATE INDEX IF NOT EXISTS idx_maps_world_parent ON maps(world_id, parent_map_id);
CREATE INDEX IF NOT EXISTS idx_map_layers_map ON map_layers(map_id);
CREATE INDEX IF NOT EXISTS idx_map_pins_map_branch ON map_pins(map_id, branch_id);
CREATE INDEX IF NOT EXISTS idx_map_strokes_map_branch ON map_strokes(map_id, branch_id);
CREATE INDEX IF NOT EXISTS idx_events_world_branch_order ON events(world_id, branch_id, sort_order);
CREATE INDEX IF NOT EXISTS idx_perspectives_subject ON entity_perspectives(world_id, branch_id, subject_entity_id);
CREATE INDEX IF NOT EXISTS idx_relationships_source ON relationships(world_id, branch_id, source_entity_id);
CREATE INDEX IF NOT EXISTS idx_relationships_target ON relationships(world_id, branch_id, target_entity_id);
CREATE INDEX IF NOT EXISTS idx_play_sessions_world_branch ON play_sessions(world_id, branch_id);
CREATE INDEX IF NOT EXISTS idx_play_messages_session_order ON play_messages(session_id, sort_order);
CREATE INDEX IF NOT EXISTS idx_canon_proposals_world_status ON canon_proposals(world_id, status);
`;

export const MIGRATION_V2_SQL = `
ALTER TABLE map_pins ADD COLUMN overrides_pin_id TEXT REFERENCES map_pins(id) ON DELETE SET NULL;
ALTER TABLE map_pins ADD COLUMN is_deleted INTEGER NOT NULL DEFAULT 0 CHECK (is_deleted IN (0, 1));
CREATE INDEX IF NOT EXISTS idx_map_pins_overrides ON map_pins(overrides_pin_id);

ALTER TABLE map_strokes ADD COLUMN overrides_stroke_id TEXT REFERENCES map_strokes(id) ON DELETE SET NULL;
ALTER TABLE map_strokes ADD COLUMN is_deleted INTEGER NOT NULL DEFAULT 0 CHECK (is_deleted IN (0, 1));
CREATE INDEX IF NOT EXISTS idx_map_strokes_overrides ON map_strokes(overrides_stroke_id);

ALTER TABLE eras ADD COLUMN overrides_era_id TEXT REFERENCES eras(id) ON DELETE SET NULL;
ALTER TABLE eras ADD COLUMN is_deleted INTEGER NOT NULL DEFAULT 0 CHECK (is_deleted IN (0, 1));
CREATE INDEX IF NOT EXISTS idx_eras_overrides ON eras(overrides_era_id);

ALTER TABLE events ADD COLUMN overrides_event_id TEXT REFERENCES events(id) ON DELETE SET NULL;
ALTER TABLE events ADD COLUMN is_deleted INTEGER NOT NULL DEFAULT 0 CHECK (is_deleted IN (0, 1));
CREATE INDEX IF NOT EXISTS idx_events_overrides ON events(overrides_event_id);

ALTER TABLE relationships ADD COLUMN overrides_relationship_id TEXT REFERENCES relationships(id) ON DELETE SET NULL;
ALTER TABLE relationships ADD COLUMN is_deleted INTEGER NOT NULL DEFAULT 0 CHECK (is_deleted IN (0, 1));
CREATE INDEX IF NOT EXISTS idx_relationships_overrides ON relationships(overrides_relationship_id);

ALTER TABLE entity_perspectives ADD COLUMN overrides_perspective_id TEXT REFERENCES entity_perspectives(id) ON DELETE SET NULL;
ALTER TABLE entity_perspectives ADD COLUMN is_deleted INTEGER NOT NULL DEFAULT 0 CHECK (is_deleted IN (0, 1));
CREATE INDEX IF NOT EXISTS idx_perspectives_overrides ON entity_perspectives(overrides_perspective_id);
`;
