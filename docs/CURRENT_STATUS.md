# World Weaver — Current Status

**Last updated:** 2026-12-17  
**Active Milestone:** Phase 3 Complete — Ready for Audit A / Audit B  
**Repository:** `https://github.com/jwarren9393/World-Weaver` (branch `main`)  
**Hosting & Deploy:** Cloudflare Workers Static Assets (`wrangler.toml` serving `dist/` with SPA fallback; build command `npm run build`, deploy `npx wrangler deploy`)  
**Verification:** `npm test` — **15 files, 44 tests passing** · `npm run build` — **passing** (`tsc --noEmit && vite build` + PWA `sw.js`)

## What Was Just Completed (Phase 3 — The Chronicle, Branching & Relations)
- **Schema v2 & Branch Query Rule (`src/core/db/`):** Added `MIGRATION_V2_SQL` (`overrides_*_id` + `is_deleted` across `map_pins`, `map_strokes`, `eras`, `events`, `relationships`, and `entity_perspectives`) and `src/core/db/branches.ts` (`buildBranchLineage`, `resolveBranchedRows`, `resolveRootId`) so every branched query reads ancestor rows up to `fork_date_order`, applies branch overrides/additions, and respects tombstones without mutating `Main Canon`.
- **Global Branch Switcher & Copy-on-Write Isolation (`src/modules/worlds/`, `src/app/AppShell.tsx`):** Persisted `active_branch_id:<worldId>` in `app_kv`, added the top-bar branch selector and alternate-timeline banner, and enforced Copy-on-Write overrides/tombstones across `entities` (including FTS5 search & `listBacklinks`), `wands` (branch context), `knowledge`, `atlas` (pins, strokes, eras, `searchAtlas`), `timeline`, and `relations`.
- **The Chronicle (`src/modules/timeline/`):** Implemented Eras, parallel-track Events, `BranchManagerModal` (Fork, Diff preview, Atomic Merge into parent/Main Canon, Archive/Restore/Discard with `Main Canon` protection), and Two-Way Chronicle ↔ Atlas sync (Date scrubber → `/atlas?date=`, Pin `Chronicle` link → `/chronicle?map=&pin=`).
- **Diplomacy Web, Family Trees & Gap-Spotter (`src/modules/relations/`):** Implemented asymmetric `-100..+100` two-way relationships (`diplomacy`, `family`, `org`, `personal`) with `bio` / `half` / `adopted` / `spouse` bloodlines, interactive SVG `DiplomacyWeb`, `FamilyTreeView`, `EntityRelationsPanel` on Wiki entries, and Gap-Spotter with user-initiated AI *"Collide these"* drafting into `RelationshipModal`.

## Previously Completed
- **Phase 2 (`src/modules/atlas/`):** Interactive maps, nested hierarchy with cycle guard, Pan/Zoom + Pointer/Stylus drawing (`freehand`, `polyline`, `polygon`, `ruler`), layers, era filters, pins, and universal search.
- **Phase 1 (`src/modules/worlds/`, `entities/`, `knowledge/`, `wands/`, `core/cards/`):** Worlds, 9-type Wiki with `[[wikilink]]` & FTS5, Competing Perspectives, Universal AI Wand + `ProposalSheet`, NanoGPT Image Gen, and SillyTavern/Anima JSON & PNG cards.

## Known Limits
- `Play` route still displays a calm Phase-4 preview placeholder.
- NanoGPT base map generation and Map-aware AI Lenses remain deferred from Phase 2.
- `src/core/sync/` remains a barrel-only placeholder until Phase 5.

## Next-Phase Kickoff: AUDIT A / AUDIT B (Zero-Feature "Try to Break It" Audits)
- **Recommended Model:** Gemini 4 Hydrogen (Medium) in a fresh chat.
- **Scope:**
  - Hunt for SQLite tab-lock races, OPFS leaks, orphan media blobs, broken wikilinks, perspective leaks, and TypeScript loopholes (Audit A).
  - Stress-test branch isolation, date-range boundary queries, stylus stroke normalization, and graph rendering perf (Audit B).
  - Update `PROJECT_REFERENCE.md` for checkpoint review in Gemini.
