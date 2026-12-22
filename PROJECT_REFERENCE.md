# World Weaver — Technical Reference

> **Audience:** External AI Checkpoint Agent & Coding Agents. This is the canonical technical encyclopedia for **World Weaver** — an offline-first, AI-assisted **Living World Engine** PWA unifying 4D Atlas/Chronicle worldbuilding with Anima-style narrative roleplay and Living Memory.
>
> Day-to-day agent rules: [`AGENTS.md`](AGENTS.md) · Human overview: [`README.md`](README.md) · Active status: [`docs/CURRENT_STATUS.md`](docs/CURRENT_STATUS.md) · Roadmap: [`docs/ROADMAP.md`](docs/ROADMAP.md)

**Last updated:** 2026-12-21 · **Version:** 0.10.5 · **Active Phase:** Batch 6A Complete (Dead Code Cleanup, `React.lazy()` Route Code-Splitting, `APP_VERSION` sync, & Full Living-Doc Sweep; `City Grid` dead highway code & orphaned `scifi.json` removed; zero SQLite schema v3 migration) · **Tests:** 221 passing (44 Vitest files) · **Build:** `tsc --noEmit && vite build` passing (main `index.js` `648.98 kB` / `203.65 kB` gzip, 39 PWA precached entries)

---

## 1. Locked Product & Architecture Decisions

| Decision | Specification |
| :--- | :--- |
| **Core Model** | 4D connected graph anchored by **Branch + Time + Space + Perspective**. |
| **Legacy Data** | **Clean slate.** No migration of Anima chats/workshops. SillyTavern/Anima Character & Persona cards supported via JSON + PNG import/export (Phase 1). |
| **v1 Scope** | Narrative & lore only (no RPG stats/dice/inventory/economy; no long-form book/manuscript editor). |
| **Mode Isolation** | 5 uncluttered modes: `Atlas`, `Chronicle`, `Wiki`, `Play`, `Settings`, plus Slide-Over `Notebook` (`Ctrl/Cmd + /`), Universal Search (`Ctrl/Cmd + K`), and an OS/browser Fullscreen toggle (`Maximize2`/`Minimize2`) in the top bar; `Atlas` locks the shell to `h-dvh overflow-hidden` so the floating dock stays pinned inside the viewport. |
| **AI Policy** | User-initiated only (except Living Memory v2 silent fold loop in Play Mode, Phase 4). All AI canon mutations require review via `ProposalSheet`. |
| **AI Backend** | **Text / Chat (Round 1):** Multi-provider OpenAI-compatible routing (`nanogpt` default, `openrouter`, `openai`, `gemini`, `custom`). **Images (Round 2):** Decoupled `imageProvider` (`nanogpt` default, `openrouter` Unified Image API, `none`). OpenAI/Gemini native image adapters remain pluggable via `ImageProviderAdapter`. |
| **Cloud Sync** | Manual Pull/Push only via **Two-Lane Cloudflare R2** (Phase 5). |
| **Platform** | Pure offline-first PWA; modular monolith ("Sealed Rooms") so a future Tauri v2 wrapper remains possible without rewrites. |

---

## 2. Technology Stack & Exact Package Versions

| Layer | Package / Choice | Version |
| :--- | :--- | :--- |
| **UI** | `react`, `react-dom` | `^19.3.1` |
| **Routing** | `react-router-dom` | `^7.18.8` |
| **Icons** | `lucide-react` | `latest` |
| **Language** | `typescript` (`strict`, `noUncheckedIndexedAccess`, `verbatimModuleSyntax`) | `latest` |
| **Bundler** | `vite`, `@vitejs/plugin-react` | `^8.4.4`, `^6.3.1` |
| **Styling** | `tailwindcss`, `@tailwindcss/vite` | `^4.3.5` |
| **PWA** | `vite-plugin-pwa` (`registerType: 'prompt'`, Workbox) | `^2.0.0` |
| **Database** | `@sqlite.org/sqlite-wasm` (`opfs-sahpool` VFS + FTS5) | `^3.55.0-build1` |
| **Backups** | `fflate` (pure-JS ZIP archive for `.ww-backup`) | `^0.8.4` |
| **Tests** | `vitest` (Node environment + `node:sqlite` for schema tests) | `^5.1.2` |

---

## 3. Security & Secrets Invariants

| Rule | Implementation |
| :--- | :--- |
| **AI Provider API Keys** | Stored **only** in `localStorage` under `ww_secret_*` (`PROVIDER_API_KEY_STORAGE_KEYS` in `src/core/ai/settings.ts`): `ww_secret_nanogpt_api_key`, `ww_secret_openrouter_api_key`, `ww_secret_openai_api_key`, `ww_secret_gemini_api_key`, `ww_secret_custom_api_key`. Never written to SQLite. |
| **Sync Credentials (Phase 5)** | `ww_secret_sync_token` and `ww_secret_sync_passphrase` live **only** in `localStorage` (`src/core/sync/settings.ts`), never in SQLite. |
| **Non-Secret Device `localStorage` Keys** | `ww_theme_settings` (`src/core/theme/storage.ts`), `ww_nanogpt_settings` (`src/core/ai/settings.ts`), `ww_sync_settings` (`src/core/sync/settings.ts`), `ww_notebook_draft_fallback` (`src/shared/NotebookDrawer.tsx`). None are exported in backups or synced. |
| **Backups & Sync** | Never export or sync `localStorage` secrets, UI scale, or reading font size. |
| **Git** | `.gitignore` excludes `node_modules/`, `dist/`, `.wrangler/`, `.env`, `.env.*`, `*.local`, `data-seeds/` (raw SSA/Census/corpora dumps). |

---

## 4. Repository Layout ("Sealed Rooms")

Cross-module imports MUST go through each folder's `index.ts` barrel only.

```text
/
├── AGENTS.md                        # Coding-agent rules & commands
├── README.md                        # Human-facing overview & getting started
├── PROJECT_REFERENCE.md             # This technical encyclopedia
├── docs/
│   ├── CURRENT_STATUS.md            # Active phase & next-phase kickoff
│   ├── ROADMAP.md                   # Phased checklist (Phases 0–6 + Audits A–C)
│   ├── USER_GUIDE.md                # Plain-English Complete User Guide & Tutorial (canonical)
│   └── USER_GUIDE.pdf               # Printable PDF User Guide (generated via npm run docs:pdf)
├── scripts/
│   ├── build-seed-packs.mjs         # Builds compact offline SSA/Census/corpora JSON packs from gitignored data-seeds/
│   └── build-user-guide-pdf.mjs     # Generates docs/USER_GUIDE.pdf from docs/USER_GUIDE.md
├── data-seeds/                      # (gitignored) Raw SSA, 2010 Census & CC0 dariusk/corpora source dumps
├── public/icons/                    # icon.svg, icon-192.png, icon-512.png
├── src/
│   ├── index.css                    # Tailwind v4 + CSS variable defaults + slim scrollbars
│   ├── main.tsx                     # Pre-render theme apply + ReactDOM root
│   ├── app/
│   │   ├── App.tsx                  # ThemeProvider + DbProvider + BrowserRouter
│   │   ├── AppShell.tsx             # 5-mode nav (desktop rail / mobile bar), banners, Notebook trigger
│   │   ├── DbContext.tsx            # React context wrapping dbClient
│   │   └── SettingsPage.tsx         # Appearance, AI Providers & Models, Cloud Sync (Two-Lane R2), Storage & Database Safety
│   ├── core/
│   │   ├── db/                      # SQLite WASM worker, v1/v2 schema, migrations, branches, tabLock, storage
│   │   ├── media/                   # OPFS content-addressed store, SHA-256, WebP thumbnails
│   │   ├── ai/                      # Multi-provider text & image routing (NanoGPT, OpenRouter, OpenAI, Gemini, Custom), SSE parser, device-local settings
│   │   ├── theme/                   # 5 literary skins (Light/Dark), scale/font persistence
│   │   ├── cards/                   # SillyTavern/Anima JSON & PNG tEXt ('chara') import/export
│   │   ├── sync/                    # Two-Lane R2 SyncClient, ledger snapshot, AES-256-GCM crypto, settings
│   │   └── backup/                  # Portable .ww-backup ZIP archive (manifest + ledger + OPFS media + SHA-256 checks)
│   ├── modules/                     # Sealed-room domain modules (barrels ready)
│   │   ├── worlds/                  # World CRUD, WorldContext, WorldModal, Main Canon branch auto-creation
│   │   ├── entities/                # WikiPage (inline Name Roller, linked-culture lookup & Roll Offline Spark), templates, wikilinks, FTS5 SearchModal, ArtGeneratorModal, ArtHistoryModal
│   │   ├── generators/              # Sealed-room offline procedural kit: prng.ts, markov.ts, nameProfiles.ts (13 focused profiles incl. vintage-en), customCultureStore.ts, NameStylePanel.tsx, names.ts, sparks.ts, shuffleBag.ts, oracleDecks.ts, competingTruth.ts, tensions.ts, historySim.ts, lineageGen.ts, corporaPacks.ts, geoPacks.ts, data/*.json (10 built SSA/Census/corpora/geo packs = 184.4 KB + fantasy/modern profiles)
│   │   ├── wands/                   # Universal AI Wand (Create / Edit / Base On)
│   │   ├── knowledge/               # Competing Truth & Perspectives (objective/faction/region/character)
│   │   ├── atlas/                   # AllMapsView hub, mapHub.ts, Interactive vector atlas (vectorData.ts, VectorOverlayLayer.tsx, VectorNodePopover.tsx), Offline Procedural Map Studio (Terrain & City Grid only), zoom-tiered pins/labels, Wiki-linked Region Cards, 18 vector stamps, quick layer peeling, MapModal, PinPopover, RegionCardPopover, RenderSketchModal
│   │   ├── timeline/                # ChroniclePage, Eras, Events, SimulateHistoryModal, BranchManagerModal (Fork/Diff/Merge/Archive)
│   │   ├── relations/               # DiplomacyWeb, FamilyTreeView, EntityRelationsPanel, GenerateLineageModal, Gap-Spotter
│   │   ├── dropin/                  # 4D Drop-In Slicer, context scaling, 1-hop Zoom Lens, Librarian retrieval
│   │   ├── play/                    # PlayPage, DropInModal, streaming, swipes, Rewrite, Paths, Proposal applier
│   │   └── memory/                  # Living Memory v2 (Now/Canon/Episodes) + canon_proposals lifecycle
│   └── shared/                      # Button, Card, Badge, NotebookDrawer (Scratchpad + Spark Oracle + Name Roller), ProposalSheet
├── worker/                          # Cloudflare R2 Two-Lane Sync Worker (world-weaver-sync)
└── tests/                           # Vitest suites (44 files, 221 tests)
```

---

## 5. Persistence & Browser Safety (`src/core/db/`)

### 5.1 SQLite WASM + OPFS Worker (`src/core/db/worker.ts`)
- Runs `@sqlite.org/sqlite-wasm` inside a dedicated ES module Web Worker (`worker: { format: 'es' }` in `vite.config.ts`; `@sqlite.org/sqlite-wasm` excluded from `optimizeDeps`).
- Uses **`opfs-sahpool`** (`sqlite3.installOpfsSAHPoolVfs`) with:
  - `name: 'world-weaver-sahpool'`
  - `directory: '/world-weaver-db'`
  - **`clearOnInit: false`** (NEVER wipe on startup)
  - **`preserveOnInitFailure: true`** (NEVER delete pool storage on init failure)
  - `initialCapacity: 6`
- Opens `/world-weaver.sqlite3` via `new poolUtil.OpfsSAHPoolDb(...)`, enables `PRAGMA foreign_keys = ON;`, and runs transactional `applyMigrations()`.
- Why `opfs-sahpool`: avoids requiring COOP/COEP headers (`SharedArrayBuffer`), keeping cross-origin NanoGPT image previews unblocked.
- **No silent `:memory:` fallback:** If OPFS is unavailable or open fails, `DbClient` enters `'error'` state and displays a calm recovery banner without deleting data.

### 5.2 Multi-Tab Lock & Persistence (`tabLock.ts`, `storage.ts`)
- `acquireTabLock()` uses `navigator.locks.request('world-weaver-opfs-db', { mode: 'exclusive', ifAvailable: true })`.
- If a second tab opens while locked, `DbClient` enters `'locked-other-tab'` and listens on `BroadcastChannel('world-weaver-tab-lock')` for `{ type: 'lock-released' }` to auto-retry when the first tab closes.
- `requestPersistentStorage()` calls `navigator.storage.persisted()` then `navigator.storage.persist()` on boot.

### 5.3 Public API (`src/core/db/index.ts`)
- `dbClient` (`DbClient`): `init()`, `retry()`, `requestPersistence()`, `query<T>(sql, bind?)`, `exec(sql, bind?)`, `batch(statements)`, `getKv(key)`, `setKv(key, value)`, `getState()`, `subscribe(listener)`, `close()`.
- `applyMigrations(runner)`, `MIGRATIONS`, `SCHEMA_VERSION` (`2`), `MIGRATION_V1_SQL`, `MIGRATION_V2_SQL`.
- `buildBranchLineage()`, `getBranchLineage()`, `getBranchLineageByBranchId()`, `resolveBranchedRows()`, `resolveRootId()`, `buildInPlaceholders()` (`src/core/db/branches.ts`).

---

## 6. Relational SQLite Schema (`SCHEMA_VERSION = 2`)

- **v1:** 19 tables (`schema_migrations`, `app_kv`, `worlds`, `timeline_branches`, `media_assets`, `entities`, `entities_fts` + triggers, `eras`, `maps`, `map_layers`, `map_pins`, `map_strokes`, `events`, `entity_perspectives`, `relationships`, `play_sessions`, `play_messages`, `living_memory_states`, `canon_proposals`).
- **v2 (`MIGRATION_V2_SQL`):** Adds copy-on-write override and soft-delete columns + indexes (`overrides_pin_id`, `overrides_stroke_id`, `overrides_era_id`, `overrides_event_id`, `overrides_relationship_id`, `overrides_perspective_id`, and `is_deleted INTEGER NOT NULL DEFAULT 0 CHECK (is_deleted IN (0, 1))`) to `map_pins`, `map_strokes`, `eras`, `events`, `relationships`, and `entity_perspectives` (`entities` already has `overrides_entity_id` and `is_deleted`).

All 19 tables in `src/core/db/schema.ts`:

1. **`schema_migrations`**: `version INTEGER PRIMARY KEY`, `name TEXT NOT NULL`, `applied_at INTEGER NOT NULL`.
2. **`app_kv`**: `key TEXT PRIMARY KEY`, `value TEXT NOT NULL`, `updated_at INTEGER NOT NULL` (stores non-secret preferences like `notebook_draft`).
3. **`worlds`**: `id`, `name`, `tagline`, `genre_tone`, `world_spine`, `art_style_prompt`, `calendar_json`, `default_skin`, `created_at`, `updated_at`.
4. **`timeline_branches`**: `id`, `world_id` (FK `worlds`), `name`, `parent_branch_id` (nullable self-FK), `fork_date_order`, `status` (`'canon' | 'active' | 'merged' | 'archived'`), `summary`, `created_at`.
5. **`media_assets`**: `id` (SHA-256), `world_id` (FK `worlds`), `kind` (`'map' | 'portrait' | 'art' | 'thumb' | 'attachment'`), `mime_type`, `byte_size`, `width`, `height`, `opfs_path`, `thumb_media_id` (self-FK), `r2_synced` (`0 | 1`), `prompt_used`, `created_at`.
6. **`entities`**: `id`, `world_id` (FK), `branch_id` (FK), `overrides_entity_id` (nullable self-FK for branch soft-overrides), `is_deleted` (`0 | 1`), `entity_type` (`'character' | 'persona' | 'location' | 'faction' | 'item' | 'species' | 'religion' | 'concept' | 'stub'`), `name`, `aliases_json`, `status` (`'stub' | 'spark' | 'draft' | 'canon' | 'retired'`), `summary`, `body`, `fields_json`, `avatar_media_id` (FK `media_assets`), `tags_json`, `is_player_persona` (`0 | 1`), `created_at`, `updated_at`.
7. **`entities_fts`**: `VIRTUAL TABLE entities_fts USING fts5(name, aliases_json, summary, body, content='entities', content_rowid='rowid')` + `AFTER INSERT`, `AFTER DELETE`, `AFTER UPDATE` triggers (`entities_fts_ai`, `entities_fts_ad`, `entities_fts_au`).
8. **`eras`**: `id`, `world_id` (FK), `branch_id` (FK), `name`, `start_order`, `end_order`, `color`, `summary`.
9. **`maps`**: `id`, `world_id` (FK), `parent_map_id` (nullable self-FK), `title`, `base_media_id` (FK `media_assets`), `width`, `height`, `scale_units`, `scale_value`.
10. **`map_layers`**: `id`, `map_id` (FK `maps`), `name`, `kind` (`'pins' | 'borders' | 'routes' | 'annotations'`), `visible_default` (`0 | 1`), `era_filter_id` (FK `eras`).
11. **`map_pins`**: `id`, `map_id` (FK), `layer_id` (FK), `branch_id` (FK), `entity_id` (FK `entities`), `linked_child_map_id` (FK `maps`), `x_norm` (`0..1`), `y_norm` (`0..1`), `icon`, `label`, `valid_from_order`, `valid_to_order`.
12. **`map_strokes`**: `id`, `map_id` (FK), `layer_id` (FK), `branch_id` (FK), `tool` (`'freehand' | 'polyline' | 'polygon' | 'ruler'`), `color`, `stroke_width`, `fill_opacity`, `points_json`, `label`, `valid_from_order`, `valid_to_order`.
13. **`events`**: `id`, `world_id` (FK), `branch_id` (FK), `era_id` (FK), `track`, `title`, `date_label`, `sort_order`, `end_sort_order`, `map_id` (FK), `x_norm`, `y_norm`, `summary`, `body`, `participant_entity_ids_json`.
14. **`entity_perspectives`**: `id`, `world_id` (FK), `branch_id` (FK), `subject_entity_id` (FK `entities`), `subject_event_id` (FK `events`), `perspective_kind` (`'objective' | 'faction' | 'region' | 'character'`), `holder_entity_id` (FK `entities`), `valid_from_order`, `valid_to_order`, `claim_summary`, `claim_body`, `confidence` (`'fact' | 'belief' | 'rumor' | 'propaganda' | 'secret'`), `CHECK (subject_entity_id IS NOT NULL OR subject_event_id IS NOT NULL)`.
15. **`relationships`**: `id`, `world_id` (FK), `branch_id` (FK), `source_entity_id` (FK), `target_entity_id` (FK), `category` (`'diplomacy' | 'family' | 'org' | 'personal'`), `label`, `source_to_target_score` (`-100..100`), `target_to_source_score` (`-100..100`), `bloodline_flag` (`'bio' | 'half' | 'adopted' | 'spouse' | NULL`), `valid_from_order`, `valid_to_order`, `notes`.
16. **`play_sessions`**: `id`, `world_id` (FK), `branch_id` (FK), `title`, `anchor_map_id` (FK), `anchor_pin_id` (FK), `anchor_date_order`, `cast_entity_ids_json`, `persona_entity_id` (FK), `created_at`, `updated_at`.
17. **`play_messages`**: `id`, `session_id` (FK `play_sessions`), `role` (`'system' | 'user' | 'assistant' | 'narrator' | 'director'`), `speaker_entity_id` (FK `entities`), `content`, `swipes_json`, `active_swipe_index`, `sort_order`, `created_at`.
18. **`living_memory_states`**: `id`, `session_id` (UNIQUE FK `play_sessions`), `covered_through_message_id` (FK `play_messages`), `state_json`, `updated_at`.
19. **`canon_proposals`**: `id`, `world_id` (FK), `branch_id` (FK), `session_id` (FK), `proposal_kind`, `target_ref_json`, `payload_json`, `summary`, `status` (`'pending' | 'accepted' | 'edited' | 'rejected'`), `created_at`, `resolved_at`.

---

## 7. OPFS Content-Addressed Media Store (`src/core/media/`)
- Root directory: OPFS `/media/`.
- Originals stored at `/media/<sha256>.<ext>` (deduplicated by SHA-256).
- Raster images (non-SVG) automatically generate a WebP thumbnail (`maxDimension = 384`, `quality = 0.8`) at `/media/<sha256>_thumb.webp` via `createImageBitmap` + `OffscreenCanvas` (with `<canvas>` fallback).
- Public API (`OpfsMediaStore` / `mediaStore`): `put(blob, options)`, `putAtPath(opfsPath, data)`, `get(opfsPath)`, `getObjectUrl(opfsPath)`, `exists(opfsPath)`, `delete(opfsPath)`, `list()`.

---

## 8. Literary Theme Engine (`src/core/theme/`)
- 5 skins × 2 modes (`light`, `dark`): `parchment` (default), `ink`, `slate`, `crimson`, `forest`.
- CSS custom properties: `--ww-bg`, `--ww-surface`, `--ww-surface-elevated`, `--ww-text`, `--ww-text-muted`, `--ww-accent`, `--ww-accent-contrast`, `--ww-border`, `--ww-danger`, `--ww-success`, `--ww-warning`, `--ww-ui-scale` (`0.85..1.20`), `--ww-reading-size` (`14..22px`).
- Persisted in `localStorage` (`ww_theme_settings`) and applied pre-render in `src/main.tsx`.

---

## 9. Multi-Provider AI Client (`src/core/ai/`)
- **Text Provider Presets (`TEXT_PROVIDER_PRESETS` / `TextProviderId`):**
  - `'nanogpt'` (default): reuses `getChatBaseUrl(settings)` (`payg`: `${origin}/api/v1`, `subscription`: `${origin}/api/subscription/v1`; origin `https://nano-gpt.com` or `/nano-gpt` proxy).
  - `'openrouter'`: `https://openrouter.ai/api/v1` (sends `HTTP-Referer: window.location.origin` and `X-Title: 'World Weaver'` when `typeof window !== 'undefined'`).
  - `'openai'`: `https://api.openai.com/v1`.
  - `'gemini'`: `https://generativelanguage.googleapis.com/v1beta/openai`.
  - `'custom'`: normalized `customBaseUrl` via `normalizeCustomBaseUrl()` (strips trailing slashes & `/chat/completions`; permits `https://` or `http://localhost` / `http://127.0.0.1`). Localhost endpoints allow keyless requests (`isLocalCustomEndpoint`).
- **Device-Local Secrets (`settings.ts`):**
  - `PROVIDER_API_KEY_STORAGE_KEYS`: `ww_secret_nanogpt_api_key`, `ww_secret_openrouter_api_key`, `ww_secret_openai_api_key`, `ww_secret_gemini_api_key`, `ww_secret_custom_api_key`.
  - Helpers: `getProviderApiKey()`, `setProviderApiKey()`, `clearProviderApiKey()`, `getActiveTextApiKey()`, `hasActiveTextAiConfig()`, `getImageProviderApiKey()`, `getActiveImageApiKey()`, `hasActiveImageAiConfig()`, plus backwards-compatible `getNanoGptApiKey()`, `setNanoGptApiKey()`, `clearNanoGptApiKey()`.
  - `sanitizeNanoGptSettings()` defaults missing `textProvider` and `imageProvider` to `'nanogpt'` for backwards compatibility.
- **Image Provider Presets (`IMAGE_PROVIDER_PRESETS` / `ImageProviderId` / `ImageProviderAdapter`):**
  - Completely decoupled from `textProvider` (`'nanogpt' | 'openrouter' | 'none'`). Never leaks one provider's key to another.
  - `'nanogpt'` (default): `GET ${origin}/api/models/image?detailed=true`, `POST ${origin}/api/generate-image` (`subscriptionOnly` filter, `imageDataUrl` + `strength` Img2Img, `b64_json` / URL).
  - `'openrouter'` (`src/core/ai/openrouterImages.ts`): OpenRouter Unified Image API (`https://openrouter.ai/api/v1`).
    - Discovery: `GET /images/models` (Bearer key + browser `HTTP-Referer` & `X-Title: 'World Weaver'`). Parses `supported_parameters` (object map or array), `input_modalities`, `input_references` (sets `supportsImageToImage` only when both `input_references` and `image` modality are supported), `resolutions`/`aspect_ratio`/`size`, and `pricing` (`isPaid: true`, `subscriptionIncluded: false` — no free-tier image models).
    - Generation: `POST /images` with `input_references: [dataUrl]` (only when `data:image/...;base64,` and supported by the model). **Sizing quirk guard:** never combines explicit `size` with `resolution`/`aspect_ratio`. Decodes `data[0].b64_json` (+ `media_type`) to `Blob` for OPFS storage; formats HTTP `402`/`403` into clear credit-balance errors.
  - `'none'`: cleanly disables catalog loading (`[]`) and image generation.
  - Native OpenAI (`/v1/images/generations` vs `/v1/images/edits` with current GPT Image models) or native Gemini image adapters are intentionally **not** routed through `/v1beta/openai` or legacy model IDs; the `ImageProviderAdapter` interface keeps them modular for future drop-in.
- **Client Routing (`NanoGptClient` / `nanoGptClient`):**
  - **Text/Chat (active `textProvider` + its own key; never leaks NanoGPT key to other providers):**
    - `listModels()` → `GET ${textBaseUrl}/models?detailed=true` (NanoGPT) or `GET ${textBaseUrl}/models` (other providers).
    - `streamCompletion(request, callbacks)` + `cancelActiveStream()` → `POST ${textBaseUrl}/chat/completions` SSE via `parseSseStream` (aborts throw `NanoGptCancelledError`).
    - `complete(request)` → `POST ${textBaseUrl}/chat/completions` non-streaming.
    - Wraps browser network `TypeError` into plain-English `NanoGptError` mentioning CORS/key/Base URL.
  - **Images (active `imageProvider` + its own key):**
    - `listImageModels({ subscriptionOnly? })` → routes to NanoGPT, OpenRouter, or returns `[]` (`none`). Caches OpenRouter model metadata for payload gating.
    - `generateImage(request)` → routes to NanoGPT, OpenRouter (`src/core/ai/openrouterImages.ts`), or throws disabled error (`none`).
  - **NanoGPT-Only Usage Check:**
    - `fetchCreditUsage()` → `POST ${origin}/api/check-balance` (+ `GET ${origin}/api/subscription/v1/usage` in subscription mode).
- **Consumer Checks:** `PlayPage.tsx` and `src/modules/dropin/librarian.ts` use `hasActiveTextAiConfig()`; `ArtGeneratorModal.tsx` and `RenderSketchModal.tsx` check `imageProvider` and `hasActiveImageAiConfig()` (strictly gating Sketch-to-Map models without `supportsImageToImage` on OpenRouter and handling `imageProvider === 'none'`).

---

## 9B. Phase 1 Modules & Contracts

### 9B.1 Worlds (`src/modules/worlds/`)
- `createWorld(input)` atomically inserts a row into `worlds` and a `Main Canon` row into `timeline_branches` (`status = 'canon'`, `fork_date_order = 0`), and persists `active_world_id` in `app_kv`.
- `WorldProvider` / `useWorld()` subscribes to `dbClient` readiness and provides `worlds`, `activeWorld`, `activeBranch`, `selectWorld`, `createWorld`, `updateWorld`, `deleteWorld`.
- `CalendarConfig` (`calendar_json`): `{ epochLabel, daysPerWeek, months: [{ name, days }] }` parsed safely via `parseCalendarConfig()`.

### 9B.2 Wiki & Entities (`src/modules/entities/`)
- Supports all 9 `entity_type` values (`character`, `persona`, `location`, `faction`, `item`, `species`, `religion`, `concept`, `stub`) and 5 status stages (`stub → spark → draft → canon → retired`).
- `ENTITY_FIELD_TEMPLATES` defines type-specific fields, marking visual fields (`visual: true`) for `assembleEntityImagePrompt(world.artStylePrompt, entity)`.
- `parseWikiLinks()` parses `[[Target]]` and `[[Target|Display]]`; `WikiTextRenderer` renders hover tooltips for existing entities and 1-click stub creation for missing targets.
- `searchEntitiesFts()` queries `entities_fts MATCH ?` with `buildFtsPrefixQuery()` and falls back to `LIKE` if needed. Global `Ctrl/Cmd + K` opens `SearchModal` from `AppShell`.
- `ArtGeneratorModal` enforces `subscriptionOnly` filtering, prompts for confirmation when `model.isPaid === true`, stores original + WebP thumbnail in OPFS (`mediaStore.put`) and `media_assets`, and optionally sets `avatar_media_id`. `ArtHistoryModal` lists world artwork for portrait selection or deletion.
- `NotebookDrawer` (`Ctrl/Cmd + /`) supports `Promote to Wiki`, creating a `concept` entry with `status = 'spark'` in the active world/branch.

### 9B.3 Competing Truth & Perspectives (`src/modules/knowledge/`)
- `PerspectivesPanel` manages `entity_perspectives` rows (`objective`, `faction`, `region`, `character`) with `confidence` (`fact`, `belief`, `rumor`, `propaganda`, `secret`) and optional `holder_entity_id`.

### 9B.4 Universal AI Wand & Proposal Sheet (`src/modules/wands/`, `src/shared/ProposalSheet.tsx`)
- `WandModal` supports `create`, `edit`, and `base_on` modes, streaming structured JSON from `nanoGptClient.streamCompletion()` and parsing via `parseWandResponseToProposals()`.
- All AI proposals route through `ProposalSheet` (Accept / Edit / Reject per item) before `createEntity` / `updateEntity` and `recordCanonProposal()` commit to SQLite.

### 9B.5 SillyTavern / Anima Cards (`src/core/cards/`)
- Pure `Uint8Array` PNG `tEXt` chunk reader/writer (`pngChunks.ts` with IEEE 802.3 CRC32) extracts/embeds base64 UTF-8 JSON under keyword `chara`.
- `parseCardJson()` normalizes `chara_card_v2` and legacy v1 JSON; `importCardFile()` handles `.json` and `.png` (preserving portrait PNG blob); `exportEntityAsCardJson()` and `exportEntityAsCardPng()` export `chara_card_v2` cards.

---

## 9C. Phase 2 — The Atlas (`src/modules/atlas/`)
- **Maps & Hierarchy (`repository.ts`, `MapModal.tsx`):** `createMap()` atomically inserts a `maps` row and 4 default `map_layers` (`Pins`, `Borders`, `Routes`, `Annotations`). Supports offline **Procedural Terrain** generation, image upload via `mediaStore.put({ kind: 'map' })`, Map Library reuse (`listMediaAssetsForWorld` filtered to `kind === 'map'`), blank canvas presets, or direct **AI Map** jump into From-Scratch base map creation. `wouldCreateMapCycle()` prevents parent-map cycles; `buildMapBreadcrumbs()` renders root-to-current navigation. `deleteMap()` atomically removes the `maps` row plus any `map_terrain_recipe:<mapId>` and `map_overlay_meta:<mapId>` entries in `app_kv`.
- **Offline Procedural Map Studio (`proceduralNoise.ts`, `proceduralTerrain.ts`, `proceduralCity.ts`, `TerrainStudioModal.tsx`, `AtlasPage.tsx` — v0.10.4):**
  - **Generator Mode Switcher:** Top-level **`Terrain` | `City Grid`** switcher (header on desktop, sidebar on mobile/tablet). Auto-selects initial mode from `SettingPack.defaultMapGenerator` (`modern` → `'city'`, `fantasy`/`neutral` → `'terrain'`). Reopening a saved procedural map restores its exact `generatorKind` and recipe. Sculpt Brushes, Crop Region, and Draft/Crisp controls hide outside `Terrain` mode.
  - **Discriminated Recipe Format (`app_kv` `map_terrain_recipe:<mapId>`):** Zero SQLite schema v3 migration. `ProceduralMapRecipe = TerrainRecipe | CityRecipe` with `generatorKind?: 'terrain' | 'city'`. Legacy v0.8.x recipes omitting `generatorKind` default cleanly to `'terrain'`; legacy `'sector'` recipes return `null` cleanly from `parseProceduralMapRecipe()`. Helpers: `saveProceduralMapRecipe()`, `loadProceduralMapRecipe()`, `parseProceduralMapRecipe()`, `getRecipeGeneratorKind()`. Backwards-compatible `loadMapTerrainRecipe()` returns `TerrainRecipe | null` (returning `null` for non-terrain maps).
  - **City Grid Generator (`proceduralCity.ts`, `cityVectorGen.ts`):** Pure TypeScript + native `<canvas>` (zero deps, zero baked text). 4 templates (`coastal-city`, `river-city`, `grid-metro`, `island-city`), 4 sliders (`density`, `gridRegularity`, `waterfront`, `greenSpace` — highways removed in v0.10.3; stray diagonal boulevard removed in post-v0.10.5 polish), 3 styles (`clean-roadmap`, `dark-metro`, `blueprint-urban`), parks, building-block footprints, unified water mask, dry-block convex-hull district clustering (`buildConvexHull` + `simplifyAndPadHull`), continuous stitched arterials & streets (balanced `3.6` road/bridge weights, crisp street `<textPath>` labels), and automatic water-crossing bridge detection. Bakes to `2048×1280` / `2048×2048` / `1536×2048` PNG in OPFS.
- **Interactive Vector Atlas, All Maps Hub & History Stack (`AllMapsView.tsx`, `mapHub.ts`, `vectorData.ts`, `VectorOverlayLayer.tsx`, `VectorNodePopover.tsx`, `AtlasPage.tsx` — v0.10.2–v0.10.5):**
  - **All Maps Default Hub:** Opening `/atlas` without `?map=<id>` lands on the responsive **All Maps** card grid (`All`, `Terrain`, `City`, `Uploaded`), while `?map=<id>` and `?map=<id>&pin=<id>` deep links open directly into the map canvas. Cards show thumbnails, badges, scale, quick counts (pins, vector places, child maps), `Child of <Parent>`, and **Open / Studio / Settings / Delete** actions.
  - **Unified Visual Regions & Place vs. Pin Clarity:** Every `MapVectorData.regions` polygon renders visibly by default beneath pins/markers/labels with translucent tint, deterministic `REGION_COLOR_PALETTE` fallback, interior click hit-testing (`pointInVectorPolygon()` / `findVectorRegionAtPoint()`), corner-handle **Edit Shape**, and Wiki linking. Vector **Places** (`node`) live inside the editable road/region network; Wiki-linked nodes show a crisp outer `var(--ww-success)` ring + badge dot and keep a single clean marker on **Promote to Wiki** (no duplicate `Pin` created). Regular **Pins** remain custom overlays and nested child-map links.
  - **Relative Zoom LOD & Default Miles Scale:** `VECTOR_LOD_THRESHOLDS` (`mid: 1.25`, `high: 2.2`) evaluate `scale / fitScale` via `computeRelativeZoom()` so fit-to-screen (`1.0x`) always shows Tier 1 + core `City Grid` arterials & bridges; Mid zoom shows Tier 2; Close zoom shows Tier 3 local streets. Newly created maps default `scaleUnits` to `'mi'` (existing saved maps untouched).
  - **Selection, Keyboard Delete & 20-Step Undo/Redo:** `SelectedVectorTarget` supports `'node' | 'region' | 'feature'` (clickable vector roads with accent highlight + contextual **Road** pill). Pure immutable helpers in `vectorData.ts` (`VECTOR_HISTORY_LIMIT = 20`, `createVectorHistoryState`, `pushVectorHistory`, `stepVectorUndo`, `stepVectorRedo`) power **Undo** (`Ctrl/Cmd + Z`), **Redo** (`Ctrl/Cmd + Shift + Z` / `Ctrl/Cmd + Y`), **Undo toast**, and **`Delete` / `Backspace`** removal (ignored inside inputs/textareas/selects/contentEditable). `Escape` cancels active placement/connect modes or clears Browse selection.
  - **Dual-resolution rendering & offscreen crisp buffer:** Live slider drags and sculpt strokes run at 60 FPS on the lightweight internal grid (`256×160` Landscape, `224×224` Square, `192×256` Portrait); ~300ms after drag/stroke settles, a crisp preview pass renders to an offscreen buffer (`crispBufferCanvasRef`) and blits atomically in a single frame (`1024×640` / `896×896` / `768×1024`) to avoid pop-in/blanking. A `renderKey` guard skips re-rendering on UI-only changes (tab switch, crop toggle, pan, zoom, hover), and a **Draft / Crisp** toggle lets lower-powered devices stay on fast preview. Saving/applying bakes a true per-pixel high-resolution PNG (`2048×1280` Landscape, `2048×2048` Square, `1536×2048` Portrait) with bilinear sculpt-mask interpolation (`sampleSculptMaskBilinear()`), resolution-scaled hillshading/coastal ripples, and precomputed river paths into OPFS + `media_assets` (`kind: 'map'`).
  - **High-frequency coastline detail & `regionBounds`:** `createSimplexNoise2D()` adds `coastDetail()` (2-octave high-frequency FBM along `seaLevelNorm`) for crisp coves and barrier islets. `generateTerrainField()` accepts `regionBounds?: TerrainRegionBounds` (default `{ x0: 0, y0: 0, x1: 1, y1: 1 }`) so any cropped sub-region evaluates deterministic world-space coordinates.
  - **7 landmass templates (`TERRAIN_TEMPLATES`):** `island`, `volcano-island`, `continents`, `archipelago`, `peninsula`, `inland-sea`, and `twin-continents`.
  - **5 core sliders (`0..100`):** `seaLevel`, `roughness`, `mountains` (shaped as narrow spines leaving 60%+ open plains at default settings), `moisture`, and `rivers` (downhill non-increasing actual-elevation tracing with forward momentum tie-breaking, coastal BFS bias, `visited` set, straightness/length stub rejection, Chaikin smoothing, quadratic Bézier tapering, muted slate-blue `#5b7688` ink on `parchment-ink`, `skipRivers` deferral during mid-drag sculpting, and zero rivers when slider is `0`).
  - **5 built-in offline cartography styles (`TERRAIN_STYLES`):** `parchment-ink`, `biome-atlas`, `bw-line-art`, `topographic`, and `tactical-blueprint`.
  - **Guided Sculpt, Cursor Zoom & Touch Parity:** 4 radial brushes (`raise-land`, `carve-water`, `raise-peak`, `paint-forest`) plus a dedicated **Hand / Pan** tool, non-linear quadratic brush sizing (`brushSliderToGridCells`: `1.2..36` grid cells), **Soft / Hard** edge toggle (`SculptBrushEdge`), 20-step Undo (`Ctrl/Cmd + Z`), Clear, cursor-anchored non-passive wheel zoom (keeping the map-space point under the pointer pinned), right-click/middle-click/Space+left-click pan (`onContextMenu` prevented + `wasPanning` guard), **Pen only** mode, 140ms two-finger pinch-zoom/pan accidental-dab cancel, and touch-safe brush ring hiding.
  - **Scale bar & "Crop & Generate Child Map":** Dynamic cartographic scale bar (`formatNiceScaleDistance()`) in the bottom-left viewport; **Crop Region** tool drags an aspect-locked rectangle and calls `composeRegionBounds()` + safe-bounded `cropSculptMask()` inside `try/catch/finally`, saves an in-memory parent draft snapshot (`Restore Parent`), exits crop mode cleanly on confirm/`Cancel`/`Escape`/tab switch, and opens a nested child Terrain Studio session (supporting recursive child-of-child crops) with `regionBounds` & `parentMapId` saved in `app_kv` (`map_terrain_recipe:<mapId>`, backwards compatible with v0.8.0–v0.8.2 recipes) and linked via `maps.parent_map_id` on save.
- **Pan/Zoom & Stylus Drawing (`AtlasCanvas.tsx`, `geometry.ts`):** Imperative `translate3d`/`scale` + `--map-scale` CSS var updates avoid React re-renders during pan/pinch-zoom and preserve zoom/pan across tool tabs. Committed strokes render in a memoized SVG layer (`strokePointsToSvgPath`); active strokes draw onto an overlaid `<canvas>` (capped at 2048px) via `requestAnimationFrame` and simplify via Ramer-Douglas-Peucker (`simplifyStrokePoints`). Supports `freehand`, `polyline`, `polygon` (**Corners** or **Freeform** mode, draggable corner handles mid-draft and in `select` mode, tap-first-dot or right-click to finish), `ruler` (aspect-ratio-correct `computePathDistance`), `eraser` (tap/swipe to delete non-polygon strokes), **Clear** canvas with confirmation, `Pen only` touch-to-pan mode, right-click-and-hold pan (desktop), brief tap-and-hold pan (touch), pinch-zoom stray-point revert, and context-aware `Ctrl/Cmd + Z` / toolbar undo.
- **Layers, Era Filters & Pins (`PinPopover.tsx`, `AtlasPage.tsx`):** Per-layer visibility toggles, per-layer era filters (`isLayerVisible`), global era overlap filtering (`isRangeVisibleInEra`), and clickable pins linking to Wiki entities (`/wiki?entity=<id>`) or nested child maps.
- **Phase B — Azgaar-Style Atlas Polish (`atlasMetadata.ts`, `stamps.tsx`, `RegionCardPopover.tsx`, `AtlasCanvas.tsx`, `AtlasPage.tsx` — v0.8.1):**
  - **Zero-migration overlay metadata (`app_kv` `map_overlay_meta:<mapId>`):** Stores lightweight per-pin (`zoomTier`) and per-stroke (`zoomTier`, `entityId`, `kind: 'stamp' | 'label'`, `stampKind`, `stampSize`, `labelPreset`, `labelSize`, `labelRotation`) metadata in `app_kv` (no `ww_secret_` prefix, automatically backed up/synced, cleaned up on `deleteMap()`, with `overridesPinId`/`overridesStrokeId` fallback for forked branches). Neutral `ZOOM_TIER_LABELS`: `Always`, `Overview`, `Mid Zoom`, `Close Zoom`.
  - **Zoom-Tiered Visibility (`always` | `world` | `region` | `local`):** Thresholds driven by `fitScale`-relative zoom ratio (`scale / fitScale`: `region` >= `1.25×`, `local` >= `2.2×`; `always`/`world` visible at all zooms). Toggleable between **Auto** (default) and **All Tiers** inside the **Layers** popover.
  - **Pin Hover Tooltips & Wiki-Linked Region Cards:** Hovering a pin on desktop shows a floating tooltip with label, icon/type, status badge, and 2-sentence Index Card summary (`formatEntitySummary()`). Drawn **Region** (`polygon`) strokes can link to any Wiki entity (`entityId`), opening `RegionCardPopover` in Browse mode with the entity's Index Card summary, **Open in Wiki**, **Drop In**, label editor, Wiki link selector, Zoom Tier, and Delete.
  - **Cartography Stamps (`stamps.tsx`):** 18 flat single-color vector SVG stamps (12 fantasy/terrain: `mountain`, `peaks`, `volcano`, `forest-pine`, `forest-deciduous`, `city-walled`, `town`, `castle`, `ruins`, `port`, `compass-rose`, `danger`; 6 modern/urban: `building`, `transit`, `airport`, `park`, `industrial`, `hospital`) stored as single-point `map_strokes` on the `Annotations` layer with Size (`S/M/L`), Color (7 cartography colors), Zoom Tier, Browse drag/edit, Eraser, Undo, optional category filter chips (`All`, `Fantasy`, `Modern`), and Setting Pack priority sorting.
  - **Map Labels (`stamps.tsx`):** Cartographic typography tool on the `Annotations` layer with 3 presets (**Ocean / Sea** italic wide-tracked, **Region / Empire** uppercase wide-tracked serif, **Settlement / Landmark** crisp serif — dynamically renamed via the active world's `SettingPack.labelPresetNames`), Size (`S/M/L`), Color, Tilt/Rotation (`-45°..45°`), Zoom Tier, halo stroke for terrain legibility, Browse drag/edit, Eraser, and Undo support.
- **Setting Packs (`src/modules/worlds/settingPacks.ts`, `WorldContext.tsx`, `WorldModal.tsx` — v0.10.4):**
  - **Zero-migration persistence (`app_kv` `world_setting_pack:<worldId>`):** Stores `'neutral' | 'fantasy' | 'modern'` (default `'neutral'`; legacy `'scifi'` degrades safely to `'neutral'`) in `app_kv` with no `ww_secret_` prefix so it syncs and backs up cleanly via Lane 1 and `.ww-backup`. Cleaned up on `deleteWorld()`.
  - **Additive-only genre defaults (`SETTING_PACKS`, `getSettingPack()`):** Each pack sets `recommendedSkin` (`slate`/`parchment`/`ink`), `defaultMapGenerator` (`'terrain' | 'city'`), `defaultTerrainStyle`, `defaultAiMapPresetId`, `labelPresetNames` (`water`, `region`, `place`), `priorityStampIds`, and `examples` (used across `WorldModal`, `WikiPage`, `EraModal`, and `DropInModal`). Exposed as `activeSettingPack` from `useWorld()`. Never hides stamps or presets from other genres.
  - **Header Vector Quick Bar & `Layers` Popover:** The strip below the Atlas header displays **`Vector`** and **`Add Place`** (when `vectorData` exists). Per-layer visibility toggles (`Pins`, `Borders`, `Routes`, `Annotations`, + custom layers), **Auto / All Tiers**, **Era Filter**, **Map Settings**, and **Clear All Drawings** live inside the **Layers** popover.
- **Universal Search (`SearchModal.tsx`, `AppShell.tsx`):** `searchAtlas()` queries matching maps and pins in the active world/branch and navigates to `/atlas?map=<id>` or `/atlas?map=<id>&pin=<id>`.
- **AI Map Generation — From Scratch & Sketch-to-Map (`sketchRender.ts`, `RenderSketchModal.tsx`, `MapModal.tsx`, `AtlasPage.tsx`):**
  - **Dual modes & procedural polish:** Switch cleanly between **From Scratch (Text-to-Image)** and **Render Sketch (Img2Img)**. Any saved procedural map automatically works as a crisp, flat base image for **Render Sketch (Img2Img)** polish; the Atlas header **AI Render** button auto-opens Sketch mode when a base image or non-ruler strokes exist, or Scratch mode on blank maps.
  - **9 genre-diverse top-down style presets (`MAP_STYLE_PRESETS`):** `world-default`, `tolkien-parchment` (emphasizing *fictional abstract landmass, empty ocean, flat overhead map* in From-Scratch mode), `hand-drawn`, `painted-fantasy`, `bw-line-art`, `medieval-political`, `modern-roadmap`, `realistic-terrain`, and `post-apocalyptic`.
  - **Text-Free / No Labels (default ON) & Prompt Cleanup (v0.8.0):** When `textFree` is `true`, BOTH `mapTitle` and `worldName` are omitted from `buildSketchMapPrompt()` and `buildBaseMapPrompt()` (preventing typography-heavy models from baking world-name banners onto maps), and long negative-noun lists are replaced with positive flat orthographic framing (`TEXT_FREE_MAP_INSTRUCTION`).
  - **Fullscreen Pan/Zoom Preview Lightbox:** Clicking the generated preview image in `RenderSketchModal` opens a full-viewport (`z-[60]`) pan/zoom lightbox to inspect map details up close before clicking **Create as New Map** or **Apply as Base Image**.
  - **From-Scratch prompt & full catalog access (`buildBaseMapPrompt`, `buildMapImageGenerationRequest`, `selectMapImageSizing`):** Supports `geographyPrompt`, `scaleHint` (`world`, `continent`, `region`, `city`, `site`), orientation/aspect sizing matched to the target map dimensions, skips `flattenMapSketchToDataUrl()`, omits `imageDataUrl`/`strength`/Img2Img parameters, and removes the `Img2Img` catalog gate so users can use any text-to-image model on NanoGPT or OpenRouter (retaining NanoGPT `subscriptionOnly`, `imageProvider === 'none'`, and paid-model confirmation).
  - **Sketch-to-Map fixes & pin guide dots:** Extracted `filterVisibleSketchStrokes()` and `filterVisibleSketchPins()` to fix the all-layers-hidden bug (when every layer has `visibleDefault === false` and `layers.length > 0`, zero strokes/pins are drawn). Optional `includePinMarkers` renders subtle unlabeled dot/ring guides at visible pin coordinates for tighter alignment. Results save non-destructively into OPFS + `media_assets` (`kind: 'map'`) via **Create as New Map** or **Apply as Base Image**.

---

## 9D. Phase 3 — The Chronicle, Branching & Relations
- **Branch Query Rule & Copy-on-Write (`src/core/db/branches.ts`):** `buildBranchLineage()` walks `parent_branch_id` with a cycle guard and computes each ancestor's `effectiveCutoffOrder = min(fork_date_order)`. `resolveBranchedRows()` merges ancestor rows up to `effectiveCutoffOrder` with child overrides and tombstones (`is_deleted = 1`). All edits/deletes of ancestor rows inside an active branch use Copy-on-Write overrides/tombstones (`entities`, `eras`, `events`, `map_pins`, `map_strokes`, `relationships`, `entity_perspectives`), leaving `Main Canon` untouched until explicit merge.
- **Global Branch State (`src/modules/worlds/`, `src/app/AppShell.tsx`):** `WorldContext` exposes `branches`, `activeBranch`, `selectBranch()`, and `refreshBranches()`, persisting `active_branch_id:<worldId>` in `app_kv`. `AppShell` displays a branch switcher and an alternate-timeline notice banner when viewing non-canon branches.
- **Branch-Aware Modules:** `entities` (`listEntities`, `getEntity`, `searchEntitiesFts`, `listBacklinks`), `wands` (`branchName`/`branchSummary` context), `knowledge` (`PerspectivesPanel`), and `atlas` (`listMapPins`, `listMapStrokes`, `listErasForAtlas`, `searchAtlas`, `PinPopover` `validFromOrder`/`validToOrder` + `Chronicle` link, and `AtlasPage` `?date=`/`?era=` filtering) all enforce the Branch Query Rule.
- **Timeline & Merge (`src/modules/timeline/`):** `ChroniclePage` provides `Timeline` and `Relations` tabs, Era/Track lanes, and a Date Scrubber (`/atlas?date=<n>`). `BranchManagerModal` supports `forkBranch()`, `computeBranchDiff()`, atomic `mergeBranch()` (via `dbClient.batch` remapping FKs and `participant_entity_ids_json`, updating FTS5 via triggers, and marking the branch `merged`), `archiveBranch()`, `restoreBranch()`, and `deleteBranch()` with `Main Canon` protected.
- **Two-Way Relationships (`src/modules/relations/`):** `DiplomacyWeb` (interactive SVG node-link graph), `FamilyTreeView` (`bio`, `half`, `adopted`, `spouse` bloodlines), `EntityRelationsPanel` (embedded in `WikiPage`), and Gap-Spotter with user-initiated AI *"Collide these"* drafting into `RelationshipModal` (`-100..+100` asymmetric scores).

## 9E. Phase 4 — Drop-In Slicer, Live Play & Living Memory v2
- **4D Drop-In Slicer & Context Scaling (`src/modules/dropin/`):** `assembleDropInContext()` slices `worlds`, `timeline_branches`, `entities`, `eras`, `events`, `relationships`, `entity_perspectives` (`listPerspectivesForWorld()`), and `maps`/`map_pins` by **Branch + Era/Date + Space + Perspective**. `canScopeSeePerspective()` enforces temporal validity (`validFromOrder`..`validToOrder`) and blocks unshared secrets (including `objective` secrets), allowing `character`, `faction` (derived from active `org` relationships), and `region` (derived from cast locations + anchor pin) holders. Context scaling combines `world_spine`, `toIndexCard()` summaries, 1-hop `neighborhoodCards` Zoom Lens, `formatDropInContextForPrompt()` (budget-capped), and `runLibrarianRetrieval()` (two-step AI or deterministic FTS5 fallback). `PinPopover` includes a `Drop In` button navigating to `/play?map=&pin=&date=`.
- **Living Memory v2 & Canon Proposals (`src/modules/memory/`):** `saveLivingMemoryState()` upserts `living_memory_states` (`version: 2`, `scope: { branchId, anchorDateOrder }`, `now`, `canon`, `episodes`, `openThreads`, `characterNotes`). `selectMessagesToFold()` keeps the newest 8 raw messages and folds older batches via `foldLivingMemory()`. `extractCanonProposalsFromSession()` and `parseExtractedProposals()` emit reviewable `ProposalItem[]` persisted in `canon_proposals`.
- **Live Play Mode (`src/modules/play/`, `src/shared/ProposalSheet.tsx`):** `PlayPage` and `DropInModal` manage `play_sessions`, `play_messages`, and `app_kv` session metadata (`play_session_meta:<sessionId>`). Supports solo/group cast, Narrator/Director modes, Scene Moods, NanoGPT SSE streaming + cancel, Swipes (`addPlayMessageSwipe`, `selectPlayMessageSwipe`), inline Rewrite, Edit, and branching story paths (`forkPlaySessionAtMessage`). `applyPlayProposals()` routes accepted/edited proposals from `ProposalSheet` (`create_entity`, `edit_entity`, `create_event`, `create_relationship`, `update_relationship`, `create_perspective`) into branch-isolated repositories while leaving rejected items untouched.

---

## 10. Planned Signature Systems (Phases 1–5 Contracts)
- **Branch Query Rule (Phase 3 — Implemented):** Queries against a branch read ancestor rows up to `fork_date_order`, plus the branch's own overrides (`overrides_*_id`) and additions, respecting `is_deleted`. `Main Canon` is never mutated until explicit merge.
- **AI Context Scaling (Phase 4 — Implemented):** (1) Always-on `world_spine` + (2) 2-sentence `Index Card` summaries + (3) Graph Neighborhood `Zoom Lens` + (4) Two-Step `"Librarian"` retrieval filtered strictly by **Branch + Era + Perspective**.
- **Two-Lane Cloudflare R2 Sync (Phase 5 — Implemented in `src/core/sync/` & `worker/`):**
  - **Worker (`worker/sync-worker.js`, `worker/wrangler.toml`, `worker/deploy-sync.mjs`):** Constant-time Bearer auth (`SYNC_TOKEN`), CORS via gitignored `worker/allowed-origins.local`, Lane 1 (`GET /ping`, `GET /sync`, `PUT /sync` with `If-Match`/`If-None-Match: *` ETag preconditions), and Lane 2 (`GET /media`, `HEAD/GET/PUT /media/<sha256>.<ext>`).
  - **Lane 1 (`world_ledger_v1.json`):** `exportWorldLedger()` & atomic `restoreWorldLedger()` (`PRAGMA defer_foreign_keys = ON`, topological self-FK ordering, all 17 synced tables including v2 branch overrides/tombstones, `entities_fts` rebuild). Optional AES-256-GCM passphrase encryption (`PBKDF2-SHA256`, 250,000 iterations).
  - **Lane 2 (`media/<sha256>.<ext>`):** `SyncClient.push()` uploads only blobs missing from `GET /media`; `SyncClient.pull()` downloads only blobs missing locally, verifies SHA-256, restores to exact `opfs_path` (including `_thumb.webp`) via `mediaStore.putAtPath()`, and marks `r2_synced = 1`.
  - **Excluded from sync:** `localStorage` secrets (`ww_secret_*`), AI provider API keys, sync token/passphrase, and UI/reading font sizes (`isExcludedKvKey`).
- **Portable Local Backup (`.ww-backup`, `src/core/backup/`, `SettingsPage.tsx`):**
  - Pure-JS ZIP archive via `fflate@^0.8.4` containing `manifest.json` (`format: 'ww_backup_v1'`, `createdAt`, `appVersion`, `schemaVersion`, counts), `ledger.json` (exact `exportWorldLedger()` output covering all 17 synced tables + v2 overrides/tombstones, with `entities_fts` rebuilt on restore), and `media/<filename>` raw OPFS blobs (including `_thumb.webp`, stored at compression level `0`).
  - `exportBackupArchive()` downloads `world-weaver-YYYY-MM-DD.ww-backup`; `inspectBackupArchive()` validates ZIP integrity, manifest format, schema version, `ledger.json`, and rejects path-traversal entries (`..`, leading `/`, `\`, null bytes) before touching local data; `restoreBackupArchive()` verifies SHA-256 against `media_assets.id` before writing OPFS files and calling `restoreWorldLedger()` atomically (`PRAGMA defer_foreign_keys = ON`).
  - Strictly excludes `localStorage` secrets (`ww_secret_*`), AI provider API keys, sync token/passphrase, and per-device UI/reading font sizes (and preserves any excluded `app_kv` keys on restore).

---

## 11. Testing & Verification

```powershell
npm test          # Vitest: 44 files, 221 tests
npm run build     # tsc --noEmit && vite build (+ Workbox SW, route code-splitting)
```

| Suite | Coverage |
| :--- | :--- |
| `tests/db.schema.test.ts` | 19-table v1 schema, idempotent migrations, FK & CHECK enforcement, `entities_fts` triggers (`node:sqlite`) |
| `tests/db.tabLock.test.ts` | Exclusive Web Lock acquisition, second-tab rejection, `BroadcastChannel` release notification |
| `tests/db.storage.test.ts` | `navigator.storage.persist()` states & unsupported fallback |
| `tests/media.store.test.ts` | SHA-256 hashing, deduplication, original + `_thumb.webp` storage, `get`/`exists`/`delete`/`list` |
| `tests/ai.sse.test.ts` | Chunk-split SSE reassembly, `[DONE]`, `AbortSignal` → `NanoGptCancelledError` |
| `tests/ai.client.test.ts` | Base URLs, `localStorage` key isolation, model/image catalogs, usage check, SSE streaming |
| `tests/ai.providers.test.ts` | Per-provider `ww_secret_*` key storage & NanoGPT compatibility, `getTextBaseUrl()` & custom URL normalization, `hasActiveTextAiConfig()`, text routing vs. NanoGPT-only image routing, and CORS/auth/URL error messages |
| `tests/ai.imageProviders.test.ts` | Decoupled `imageProvider` (`nanogpt`, `openrouter`, `none`), key-leak prevention, OpenRouter model parsing (`supported_parameters`, `input_references`, `input_modalities`, pricing), conflicting `size` vs. `resolution`/`aspect_ratio` guard, `b64_json` → `Blob`, and HTTP `402`/`403` credit-balance errors |
| `tests/theme.test.ts` | All 5 skins × 2 modes, Parchment default, scale clamping & storage |
| `tests/cards.test.ts` | `chara_card_v2` & legacy v1 JSON parsing, persona detection, PNG `tEXt` `chara` UTF-8 round-trip |
| `tests/entities.wikilinks.test.ts` | `[[wikilink]]` parsing, FTS5 prefix query sanitization, world art style + visual field prompt assembly |
| `tests/wands.test.ts` | Universal AI Wand prompt construction & fenced JSON → `ProposalItem[]` parsing |
| `tests/worlds.calendar.test.ts` | Custom calendar JSON parsing & malformed fallback |
| `tests/worlds.settingPacks.test.ts` | Setting Packs (`neutral`, `fantasy`, `modern`, legacy `'scifi'` fallback) defaults, `app_kv` `world_setting_pack:<worldId>` round-trip & cleanup, and 18-stamp priority ordering |
| `tests/ai.imageModels.test.ts` | NanoGPT `subscription: { included }` + `cost` map + `supportsImageToImage` normalization and `generateImage` img2img payload |
| `tests/atlas.geometry.test.ts` | Stroke point serialization/simplification, SVG paths, aspect-ratio ruler distance, breadcrumbs/cycle guard, era/layer visibility, viewport zoom |
| `tests/atlas.repository.test.ts` | Atomic map + 4 default layers creation, nested child maps, pin/stroke CRUD, deletion cascades, and `searchAtlas` (`node:sqlite`) |
| `tests/atlas.procedural.test.ts` | Procedural Terrain Studio determinism, all 7 landmass templates & 5 offline styles, curved downhill anti-curl rivers (`rivers: 0` empty) & `skipRivers`, `regionBounds`/`cropSculptMask` safety (tiny, edge, NaN, empty mask), recursive sub-region projection, high-res sampling + bilinear sculpt mask interpolation, quadratic brush sizing + soft/hard falloff, and `app_kv` `map_terrain_recipe:<mapId>` legacy/v0.8.3 round-trip (`node:sqlite`) |
| `tests/atlas.generators.test.ts` | City Grid determinism/divergence, bounded finite geometry, all 4 templates × 3 styles, zero highways + legacy `highways` compat, bridge generation on river/island cities, discriminated `app_kv` recipe round-trips (`terrain`/`city` + legacy `'sector'` returning `null`), and Setting Pack `defaultMapGenerator` mappings |
| `tests/atlas.vector.test.ts` | Interactive Vector Atlas (17 tests): deterministic Terrain/City vector generation, land placement, unique names, relative-zoom LOD tiers (`fitScale` baseline), default `'mi'` scale units, `app_kv` persistence, `deleteMap()` media cleanup, ID/coord road cleanup, zero modern city leakage, continuous stitched roads, unified region CRUD & polygon hit-testing, Wiki-linked nodes with zero duplicate pins, 20-step Undo/Redo round-trips (redo clear on new edit + cap), and All Maps hub / `?map=<id>` deep-link resolution (`node:sqlite`) |
| `tests/atlas.sketchRender.test.ts` | 9 map style presets, `textFree` default ON omitting both `mapTitle` & `worldName` + positive flat-cartography framing, `tolkien-parchment` fictional-landmass hint, `buildBaseMapPrompt`, `filterVisibleSketchStrokes`/`Pins` all-layers-hidden regression, `buildMapImageGenerationRequest`, `selectMapImageSizing`, and non-destructive map/media saving (`node:sqlite`) |
| `tests/atlas.phaseB.test.ts` | Zoom tier visibility thresholds & override, `app_kv` `map_overlay_meta:<mapId>` save/load/delete/cleanup & CoW fallback, invalid JSON sanitization, all 18 stamp definitions & 3 label typography presets, Region-to-Wiki linking & `formatEntitySummary()` (`node:sqlite`) |
| `tests/branches.isolation.test.ts` | Multi-level branch lineage cutoffs, entity/FTS5/backlink/spatial/era/event/perspective CoW isolation, `Main Canon` protection, branch discard, diff, and atomic merge (`node:sqlite`) |
| `tests/relations.test.ts` | Score clamping, sentiment mapping, circular layout, Gap-Spotter, asymmetric two-way relationships, and branch CoW isolation (`node:sqlite`) |
| `tests/generators.offline.test.ts` | Offline Procedural Worldbuilding Kit: 3 Setting Packs × 4 Name categories (distinct, zero leaks, deterministic seeds, entityType mapping), Tracery-style Spark Oracle grammar & modifiers (`.a`, `.capitalize`, `.s`) across 3 packs × 4 hooks, and Gap-Spotter Roll Tension valid categories, interpolated notes, faction diplomacy promotion, and clamped asymmetric `-100..+100` scores |
| `tests/generators.markov.test.ts` | Order-2 Markov & Phonetic Conlang Name Engine: determinism across seeds, all 13 built-in linguistic profiles × 4 categories (zero leaks/`NaN`/`undefined`), tiny-corpus order-1 fallback, `app_kv` mock round-trip (`custom_name_profile:*`, no `ww_secret_`), linked-culture resolution, and phonotactic rejection of `aaa`/`xxxx` runs & `minLen`/`maxLen` clamping |
| `tests/generators.oracleAndTruth.test.ts` | Context-Aware Shuffle-Bag Spark Oracle & Competing Truth: deck exhaustion/reshuffle/persistence/reset (`oracle_bag_state:<worldId>`), standalone & canon-bound `[[Entity Name]]` sparks, sparse-world fallback, branch isolation, `Action/Theme` & `Descriptor/Focus` oracle pairs, and entity/event Competing Truth `ProposalItem[]` generation |
| `tests/generators.historyAndLineage.test.ts` | Causal History Simulator & Stateful Bloodline / Org Tree Generator: deterministic seeded simulation, mortality (`birth_order`/`death_order`/`is_deceased`) & causal ordering invariants, clamped asymmetric score shifts, starter cast seeding, bloodline temporal sanity & `bloodlineFlag` constraints, org hierarchy tiers, and `node:sqlite` branch isolation |
| `tests/generators.seedPacks.test.ts` | Offline SSA, 2010 Census, CC0 `dariusk/corpora`, GeoNames, street & USGS GNIS seed packs: clean lazy-load of `ssa-vintage-en.json`, `ssa-modern-en.json`, `census-surnames.json`, all 4 `corpora-*.json` packs (`corpora-names`, `corpora-world`, `corpora-items`, `corpora-oracle`), and 3 geo packs (`places-cities`, `streets-en`, `terrain-features`), alpha-only Title Case & `McDonald` casing, zero blanks/duplicates/`#` leaks, `vintage-en` profile registration (13 total profiles), and deterministic enriched profile/spark/oracle output |
| `tests/dropin.scoping.test.ts` | Temporal boundaries, strict secret/perspective gating, branch cutoff + 1-hop neighborhood slicing, prompt budget, and Librarian FTS fallback (`node:sqlite`) |
| `tests/memory.service.test.ts` | Living Memory sliding-window folding, JSON parsing/caps, `living_memory_states` upsert, and `canon_proposals` lifecycle (`node:sqlite`) |
| `tests/play.repository.test.ts` | Play session CRUD + `app_kv` cleanup, swipes, `forkPlaySessionAtMessage`, 4D prompt building, and `applyPlayProposals` (`node:sqlite`) |
| `tests/sync.crypto.test.ts` | AES-256-GCM ledger encryption/decryption, `PASSPHRASE_REQUIRED`/`DECRYPT_FAILED`, tamper detection, and 200 KB payload round-trip |
| `tests/sync.snapshot.test.ts` | Multi-branch ledger export/restore, v2 CoW overrides/tombstones, `entities_fts` rebuild, `app_kv` secret/UI exclusion, and atomic FK rollback (`node:sqlite`) |
| `tests/sync.client.test.ts` | Two-device Push/Pull integration against `worker/sync-worker.js`, Lane 2 media/thumb sync, ETag `412` conflict + `force`, encrypted pull safety, and Worker auth/validation (`node:sqlite`) |
| `tests/backup.archive.test.ts` | `.ww-backup` ZIP export/inspect/restore round-trip with multi-branch overrides/tombstones, `entities_fts` rebuild, binary media + `_thumb.webp`, secret/UI exclusion, malformed/path-traversal rejection, and SHA-256 tamper detection (`node:sqlite`) |
| `tests/auditA.invariants.test.ts` | Audit A regression suite: grandchild branch merge isolation, `deleteBranch` re-parenting, `deleteMapLayer` branch guard, CoW partial-patch preservation, backlinks/FTS, Wand/Play omitted-field preservation, Living Memory parse/delete guards, Drop-In Slicer tombstone/override scoping, fail-closed `acquireTabLock`, OPFS path/abort guards, `deleteWorld` media cleanup, v1 snapshot restore, and Worker SHA-256 check |
| `tests/auditB.uxAndBoundaries.test.ts` | Audit B regression suite: inclusive date-range/era boundary queries, extreme aspect-ratio stylus normalization & distance accuracy, 150-node graph layout & gap-spotter perf, and forked branch isolation |
| `tests/auditC.endToEnd.test.ts` | Audit C end-to-end 4D lifecycle (`createWorld` → map/pin/stroke → `forkBranch` → `assembleDropInContext` → `Play` + `Living Memory` + `applyPlayProposals` → encrypted `SyncClient` push/pull + FTS5) & secret/UI preference exclusion from SQLite/sync |

---

## 12. Known Limits & Deviations from Blueprint (Phase 0 & Audit A)
- **Schema addition:** Added `overrides_entity_id` and `is_deleted` to `entities` in v1 so Phase 3 branch soft-overrides do not collide on `PRIMARY KEY (id)`.
- **SQLite VFS choice:** Locked `opfs-sahpool` (`clearOnInit: false`, `preserveOnInitFailure: true`) instead of `SharedArrayBuffer`-based OPFS so COOP/COEP headers are not required.
- **`media_assets` single-`world_id` design (Audit A note):** `media_assets.id` is the SHA-256 content hash with a single `world_id` owner. To prevent cross-world data loss without a schema v3 migration, `ArtHistoryModal` checks `countMediaAssetReferences()` before deleting and `deleteWorld()` reassigns `world_id` for any media still referenced by another world's entities or maps before deleting unreferenced OPFS blobs.
