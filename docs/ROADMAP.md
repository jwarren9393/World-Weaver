# World Weaver — Phased Build Roadmap

## Core Product Rules (Always Enforced)
- **4D Graph:** Every major world fact is anchored by **Branch + Time + Space + Perspective**.
- **Clean Slate:** No legacy Anima chat/workshop migration; ST/Anima Character & Persona cards are supported via JSON + PNG import/export.
- **Scope Guard (v1):** Narrative & lore only (no RPG stats/dice/inventory/economy; no long-form book/manuscript editor).
- **Mode Isolation:** Each mode stays calm and uncluttered. All AI is user-initiated (except Living Memory's explicit silent fold loop in Play Mode), and all AI canon edits go through a reviewable Proposal Sheet.

---

## Phase 0 — Project Foundation & Sealed Rooms `[CORE PLUMBING]` ✅
- [x] Scaffold React 19 + Strict TypeScript + Vite 8 + Tailwind v4 PWA (`vite-plugin-pwa`)
- [x] SQLite WASM (`opfs-sahpool`) Web Worker with `clearOnInit: false`, `preserveOnInitFailure: true`, Web Locks + `BroadcastChannel` multi-tab lock, `navigator.storage.persist()`
- [x] v1 relational schema (19 tables + FTS5 + triggers + indexes)
- [x] OPFS content-addressed media store (`/media/<sha256>.<ext>`) + WebP thumbnail generation
- [x] 5-mode shell (`Atlas`, `Chronicle`, `Wiki`, `Play`, `Settings`) + 5 literary skins (default `Parchment`) + Slide-Over Notebook drawer
- [x] NanoGPT settings/client foundation (device-local key, model picker, usage check, SSE streaming, image catalog)
- [x] Bootstrap living docs (`AGENTS.md`, `docs/CURRENT_STATUS.md`, `docs/ROADMAP.md`, `PROJECT_REFERENCE.md`)

## Phase 1 — Wiki, Perspectives, Wands, Cards & Image Gen ✅
- [x] Worlds module (`world_spine`, `art_style_prompt`, custom calendar)
- [x] Wiki Entity CRUD + templates + `stub → spark → draft → canon → retired`
- [x] `[[wikilink]]` auto-linking, hover tooltips, backlinks, 1-click stubs, universal FTS5 search (`Ctrl/Cmd + K`)
- [x] Competing Perspectives UI (`objective`, `faction`, `region`, `character`)
- [x] Universal AI Wand (`Create`, `Edit`, `Base On`) + reviewable `ProposalSheet`
- [x] SillyTavern / Anima JSON + PNG Character & Persona card import/export (`src/core/cards/`)
- [x] Context-plumbed NanoGPT Image Generation + Art History modal

## AUDIT A — Zero-Feature "Try to Break It" Audit ✅
- [x] Hunt for SQLite tab-lock races, OPFS leaks, orphan media blobs, broken wikilinks, perspective leaks, and TypeScript loopholes
- [x] Add automated tests for every bug found
- [x] Update `PROJECT_REFERENCE.md` → checkpoint review in Gemini

## Phase 2 — The Atlas (Interactive Maps & Stylus Cartography)
- [x] Offline Procedural Map Studio (zero AI, zero API key: **`Terrain` | `City Grid`** mode switcher auto-selected by Setting Pack; Terrain: 7 landmass templates, 5 sliders, 5 styles, dual-res preview + `2048px` bake, 4 sculpt brushes, dynamic scale bar, **Crop & Generate Child Map**; City Grid: 4 templates, 4 sliders, 3 vector styles, building footprints, unified water mask, arterials & bridges — highways removed in v0.10.3; discriminated `app_kv` recipe restore with zero schema v3 migration; unused Star Sector generator removed in v0.10.4)
- [x] **All Maps** default hub (`AllMapsView.tsx`, `?map=<id>` deep links), decluttered map header, **Unified Visual Regions** visible by default with polygon hit-testing & corner reshaping, **Place vs. Pin clarity** (Wiki-linked ring badge, single clean marker on Promote to Wiki), selectable vector roads, `Delete`/`Backspace` removal, and 20-step **Undo/Redo** (`v0.10.2–v0.10.5`)
- [x] Map import (shared map library, zero duplicate uploads) + blank cartographic canvas
- [x] Optional AI map generation from scratch (multi-provider text-to-image via NanoGPT or OpenRouter) & Sketch-to-Map / procedural AI polish (**9 style presets**, Text-Free default toggle omitting map title & world name, pin guide dots, fullscreen pan/zoom preview lightbox)
- [x] Pan/zoom canvas + Pointer Events API stylus drawing (Pin, Freehand, Polyline, Polygon, Travel Ruler)
- [x] Nested maps with breadcrumbs
- [x] Layer toggles + Era filters + Quick one-tap layer peeling chips
- [x] Azgaar-style polish (Phase B): zoom-tiered pins/labels (`always`/`world`/`region`/`local` + Auto/All toggle), pin hover tooltips, Wiki-linked Region Cards, **18 flat SVG cartography stamps** (`All / Fantasy / Modern`) & 3 map label typography presets
- [x] Lightweight Setting Packs (`neutral`, `fantasy`, `modern`) stored in `app_kv` (`world_setting_pack:<worldId>`) driving default skin, terrain style, AI map preset, label preset names, stamp ordering, and UI placeholders
- [ ] Map-aware AI Lenses (all via reviewable Proposals)

## Phase 3 — The Chronicle, Branching & Relations `[CORE PLUMBING]` ✅
- [x] Offline **Context-Aware Shuffle-Bag Spark Oracle** (`oracle_bag_state:<worldId>`, canon-bound `[[wikilink]]` injection, `Action/Theme` & `Descriptor/Focus` oracle pairs, **Reset Deck**) and **Auto-Generated Competing Truth Perspectives** routed through `ProposalSheet` on both Wiki entities and Chronicle events (v0.9.3)
- [x] Offline **Causal History ("Advance Time") Simulator** & **Stateful Bloodline / Org Tree Generator** (`historySim.ts`, `lineageGen.ts`, `SimulateHistoryModal`, `GenerateLineageModal`, mortality/causality invariants, strict branch isolation, `ProposalSheet`-gated commits) (v0.9.4)
- [x] Offline **SSA, 2010 Census & CC0 `dariusk/corpora` Seed-Pack Pipeline** (`scripts/build-seed-packs.mjs`, 10 lazy-loaded JSON packs totaling 184.4 KB, **13 focused linguistic profiles** incl. `vintage-en`, enriched sparks/oracle pairs/history sim/lineages, zero API calls, zero schema migration) (v0.9.5–v0.9.7, focused in v0.10.4)
- [x] Eras & parallel event tracks
- [x] Timeline Branching (fork from `Main Canon`, diff, merge back into `Main Canon`, archive)
- [x] Two-Way Chronicle sync (Timeline scrubbing filters Atlas; pin click filters Chronicle)
- [x] Asymmetric `-100..+100` Diplomacy Web, Family Tree view, Gap-Spotter + AI *"Collide these"*

## AUDIT B — Zero-Feature "Try to Break It" Audit ✅
- [x] Hammer branch isolation (verify forked edits never mutate `Main Canon` until merged)
- [x] Test date-range boundary queries, stylus stroke normalization across aspect ratios, and graph rendering perf
- [x] Audit UI/UX flow, mobile/tablet responsiveness, stylus ergonomics, keyboard navigation, and async race conditions across all 5 modes
- [x] Add automated tests + update `PROJECT_REFERENCE.md` → checkpoint review in Gemini

## Phase 4 — Drop-In Slicer, Live Play & Living Memory v2 `[CORE PLUMBING]` ✅
- [x] Meso Drop-In Slicer (pin + date + branch → Play session)
- [x] Play Mode (Anima parity: solo/group, streaming, swipes, Rewrite, Scene Moods, Narrator/Director, Paths)
- [x] Living Memory v2 (`Now / Canon / Episodes`) scoped to Branch + Date + Perspective
- [x] Context scaling: `World Spine` + `Index Card` summaries + Graph Neighborhood `Zoom Lens` + Two-Step `"Librarian"` retrieval
- [x] Post-session Canon Proposals loop

## Phase 5 — Two-Lane Cloudflare R2 Sync, Backups & Polish `[CORE PLUMBING]` ✅
- [x] Cloudflare Worker (`worker/`) + Two-Lane R2 Sync (Lane 1: `world_ledger_v1.json` w/ ETag + optional AES-256-GCM; Lane 2: `media/<sha256>.<ext>`)
- [x] `.ww-backup` local export/restore (ZIP archive via `fflate` with `manifest.json`, `ledger.json`, and media/thumbnails; API keys & UI prefs excluded)
- [x] Keyboard shortcuts (`Ctrl/Cmd + K`, `Ctrl/Cmd + /`)
- [x] Responsive tablet/phone polish

## AUDIT C — Final Pre-Daily-Driver Audit ✅
- [x] Full end-to-end test pass (create world → draw map → fork branch → play → apply canon proposal → encrypted sync push/pull round-trip; `.ww-backup` implemented in Phase 5)
- [x] Zero secrets in Git verification & secret/UI exclusion from SQLite/sync payloads

---

## Phase 6 — Multi-Provider AI Backends
### Round 1 — Multi-Provider Text / Chat Backends ✅
- [x] Add provider selector + OpenAI-compatible presets in `src/core/ai/` (`nanogpt` default, `openrouter`, `openai`, `gemini`, `custom` Base URL)
- [x] Store each provider's API key strictly in `localStorage` (`ww_secret_*` prefix, never in SQLite, backups, Cloud Sync, or Git); preserve existing `ww_secret_nanogpt_api_key` seamlessly
- [x] Keep **Balance & Usage**, **Billing Mode (`payg`/`subscription`)**, and **Use local dev proxy** gated to NanoGPT; hide cleanly on other text providers
- [x] Support both **Refresh Models** (for providers whose `/models` endpoint responds) and a **manual Model ID input** fallback for OpenAI-compatible/custom endpoints
- [x] Add optional headers support where helpful (e.g. OpenRouter `HTTP-Referer` / `X-Title`) and clear CORS/auth error messages for direct-browser requests
- [x] Keep **Image Generation** (`ArtGeneratorModal`, `RenderSketchModal`) working strictly against NanoGPT during Round 1, with a calm notice if the user's text provider is not NanoGPT and no NanoGPT key is saved
- [x] Update unit tests and all living docs (`README.md`, `AGENTS.md`, `PROJECT_REFERENCE.md`, `docs/CURRENT_STATUS.md`, `docs/ROADMAP.md`, `docs/USER_GUIDE.md`, and regenerated `docs/USER_GUIDE.pdf`)

### Round 2 — Multi-Provider Image AI Backends ✅
- [x] Separate **Image Provider** selector from **Text Provider** (`nanogpt`, `openrouter`, `none`)
- [x] Add OpenRouter Unified Image API (`/api/v1/images/models`, `/api/v1/images`, `input_references` gating, `size` vs. `resolution`/`aspect_ratio` guard, `402`/`403` credit-balance errors) behind a modular `ImageProviderAdapter` interface for future native OpenAI/Gemini adapters

---

## Offline Procedural Worldbuilding & Conlang Name Engine ✅
- [x] Sealed-room `src/modules/generators/` module (zero AI, zero API keys, zero SQLite schema v3 migration)
- [x] Genre-aware Name Generator, Tracery-style Spark Oracle (`characterHook`, `locationHook`, `conflictHook`, `artifactOrLead`), and Gap-Spotter **Roll Tension** matched to active Setting Pack
- [x] Order-2 Markov + Phonotactic Conlang Name Engine (`markov.ts`, `nameProfiles.ts`, `customCultureStore.ts`, `NameStylePanel.tsx`) with **13 lazy-loaded linguistic profiles** (8 Fantasy/Historical, 5 Modern/Urban incl. `vintage-en`) and custom culture training saved in `app_kv` (`custom_name_profile:<entityId>`) with automatic inheritance across linked characters/locations
- [x] Offline SSA, 2010 Census, CC0 `dariusk/corpora`, GeoNames, street & USGS GNIS seed-pack build pipeline (`scripts/build-seed-packs.mjs`, `npm run build:seeds`, gitignored `data-seeds/` raw dumps → 10 compact lazy-loaded packs totaling `184.4 KB`) (v0.9.5–v0.9.7)

## Audit Remediation & Hardening (`docs/FULL_AUDIT_REPORT.md`)
- [x] Batches 1–5: P0/P1/P2 data integrity, Atlas pointer/undo/race/LOD fixes, Play session-switch safety, multi-level CoW/merge completeness, backup/sync hardening, and mobile Play actions
- [x] Batch 6A: P3 dead-code cleanup (`F-43`–`F-50`), `React.lazy()` route code-splitting (`index.js` `1.17 MB` → `649 kB`), `package.json` & `BACKUP_APP_VERSION` aligned to `0.10.5`, and full living-doc sweep (`F-51`)
- [ ] Batch 6B: Oversized Atlas component extractions (`AtlasPage`, `TerrainStudioModal`, `AtlasCanvas`) and Playwright E2E smoke suite
