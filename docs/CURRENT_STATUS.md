# World Weaver — Current Status

**Last updated:** 2026-12-17  
**Active Milestone:** Phase 4 Complete — Ready for Phase 5 (or Audits A/B)  
**Repository:** `https://github.com/jwarren9393/World-Weaver` (branch `main`)  
**Hosting & Deploy:** Cloudflare Workers Static Assets (`wrangler.toml` serving `dist/` with SPA fallback; build command `npm run build`, deploy `npx wrangler deploy`)  
**Verification:** `npm test` — **18 files, 55 tests passing** · `npm run build` — **passing** (`tsc --noEmit && vite build` + PWA `sw.js`)

## What Was Just Completed (Phase 4 — Drop-In Slicer, Live Play & Living Memory v2)
- **Meso Drop-In Slicer & 4D Context Scaling (`src/modules/dropin/`):** Implemented `assembleDropInContext()` and `formatDropInContextForPrompt()` strictly scoped by **Branch + Era/Date + Space + Perspective** (`canScopeSeePerspective`, `isOrderActiveAtDate`, `isEventVisibleAtDate`, `isEraActiveAtDate`) so future timeline events/pins/relationships and unshared secrets never leak. Added `world_spine`, concise `IndexCard` summaries, 1-hop Graph Neighborhood `Zoom Lens`, and Two-Step `"Librarian"` retrieval (`runLibrarianRetrieval` via NanoGPT or deterministic FTS5 fallback). Added `Drop In` button on `PinPopover` (`/play?map=&pin=&date=`).
- **Living Memory v2 & Canon Proposals (`src/modules/memory/`):** Implemented `living_memory_states` persistence (`getLivingMemoryState`, `saveLivingMemoryState`), sliding-window `selectMessagesToFold`, silent background `foldLivingMemory()` (`Now`, `Canon`, `Episodes`, `Open Threads`, `Cast Notes`), `canon_proposals` lifecycle CRUD, and user-initiated `extractCanonProposalsFromSession()` + `parseExtractedProposals()`.
- **Live Play Mode (`src/modules/play/`):** Implemented `play_sessions` & `play_messages` repositories (with `app_kv` session metadata `play_session_meta:<id>`), `DropInModal`, `buildPlayMessagesPayload()`, `PlayPage` (solo/group cast, Narrator/Director modes, Scene Moods, SSE streaming + Cancel, Swipes, inline Rewrite, Edit, Branch Path via `forkPlaySessionAtMessage`, and Context & Memory drawer), and `applyPlayProposals()` routing all canon updates through the extended `ProposalSheet` (Entities, Events, Relationships, Perspectives).

## Previously Completed
- **Phase 3 (`src/modules/timeline/`, `src/modules/relations/`):** Schema v2 branch overrides/tombstones, global branch switcher, Eras, parallel-track Events, `BranchManagerModal` (Fork/Diff/Merge/Archive), Two-Way Chronicle ↔ Atlas sync, Diplomacy Web, Family Trees, and Gap-Spotter.

## Previously Completed
- **Phase 2 (`src/modules/atlas/`):** Interactive maps, nested hierarchy with cycle guard, Pan/Zoom + Pointer/Stylus drawing (`freehand`, `polyline`, `polygon`, `ruler`), layers, era filters, pins, and universal search.
- **Phase 1 (`src/modules/worlds/`, `entities/`, `knowledge/`, `wands/`, `core/cards/`):** Worlds, 9-type Wiki with `[[wikilink]]` & FTS5, Competing Perspectives, Universal AI Wand + `ProposalSheet`, NanoGPT Image Gen, and SillyTavern/Anima JSON & PNG cards.

## Known Limits
- NanoGPT base map generation and Map-aware AI Lenses remain deferred from Phase 2.
- `src/core/sync/` remains a barrel-only placeholder until Phase 5.

## Next-Phase Kickoff: Phase 5 (Two-Lane R2 Sync, Backups & Polish) or Audits A/B
- **Recommended Model:** Orchestrator (or Neon / Carbon) for Phase 5 `[CORE PLUMBING]`; Gemini 4 Hydrogen (Medium) for Audits A/B.
- **Scope:**
  - Two-Lane Cloudflare R2 Sync (`worker/` + `src/core/sync/`), `.ww-backup` local export/restore, and keyboard/mobile polish (Phase 5).
  - Zero-feature stress-testing of OPFS, branch isolation, 4D perspective gating, and Living Memory (Audits A/B/C).
