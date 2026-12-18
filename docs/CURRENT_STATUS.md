# World Weaver — Current Status

**Last updated:** 2026-12-17  
**Active Milestone:** Phase 5 Two-Lane R2 Sync + Audits A & B Complete (`.ww-backup` remaining)  
**Repository:** `https://github.com/jwarren9393/World-Weaver` (branch `main`)  
**Hosting & Deploy:** Cloudflare Workers Static Assets (`wrangler.toml` serving `dist/` with SPA fallback; build command `npm run build`, deploy `npx wrangler deploy`) + optional `world-weaver-sync` R2 Worker (`worker/wrangler.toml`, deploy `npm run deploy:sync`)  
**Verification:** `npm test` — **23 files, 84 tests passing** · `npm run build` — **passing** (`tsc --noEmit && vite build` + PWA `sw.js`)

## What Was Just Completed (Audit B — UI/UX, Responsiveness, Stylus & Boundary Fixes)
- **Mobile & Tablet Responsiveness:** Made `AppShell` header wrap cleanly on narrow phones; converted `PlayPage` Sessions sidebar (`< md`) and Context & Living Memory drawer (`< lg`) into overlay drawers with backdrops so they no longer crush the Play reading pane; made `PlayPage` session delete buttons visible on touch devices; made `PinPopover` full-width-safe on narrow phones and tightened `ProposalSheet` mobile padding and `SearchModal` virtual-keyboard height.
- **Keyboard, Draft & Stylus Ergonomics:** Added `Escape` close support to `ProposalSheet` and keyboard focus/toggle (`Enter`/`Space`) to `DiplomacyWeb` SVG nodes; flushed debounced `NotebookDrawer` drafts to SQLite `app_kv` on close, unmount, and `Promote to Wiki`; switched `AtlasCanvas` wheel zoom to a non-passive native listener with unmount timer cleanup.
- **Async Race Guards & State Hygiene:** Added request-ID race guards to `AtlasPage`, `ChroniclePage`, `WikiPage`, `RelationsView`, and `PlayPage` world/session loaders; reset stale world filters (`activeEraId`, `eraFilter`, `trackFilter`, `scrubDateOrder`) on world switch; added error handling and double-click stub guard to `SearchModal`.
- **Tests:** Added `tests/auditB.uxAndBoundaries.test.ts` (4 tests covering date-range/era boundaries, extreme aspect-ratio stylus normalization, 150-node graph layout & gap-spotter performance, and branch isolation), bringing the suite to **23 files, 84 tests passing**.

## What Was Just Completed (Audit A — Stability & 4D Invariant Fixes)
- **4D Branching & Merge Isolation:** Fixed grandchild branch merges (`mergeBranch` now re-homes overrides whose root lives in a higher ancestor instead of mutating `Main Canon`, remaps `play_sessions.cast_entity_ids_json`, remaps `overrides_*_id` on all 7 branched tables, and skips `merged`/`archived` parents in `resolveMergeTargetId`), re-parented child branches on `deleteBranch`, and blocked `deleteMapLayer` from forked branches when another branch owns pins/strokes on that layer.
- **CoW Partial-Patch & Canonical Lookup Fixes:** Fixed all 7 CoW `update*` writers (`updateEntity`, `updatePerspective`, `updateMapPin`, `updateMapStroke`, `updateEra`, `updateEvent`, `updateRelationship`) so partial patches merge onto existing branch overrides instead of clobbering earlier edits; soft-deleted root perspectives in `deletePerspective`; normalized canonical root ID lookups across `WikiPage`, `ChroniclePage`, `PinPopover`, `AtlasPage`, `relations/graph.ts`, `DropInModal`, `ArtGeneratorModal`, and `WandModal`; fixed `listBacklinks` for padded/field wikilinks and `searchEntitiesFts` on punctuation-only queries.
- **ProposalSheet, Play, Living Memory v2 & Drop-In Slicer:** Added `applyingRef` + inline error banner in `ProposalSheet`; preserved omitted entity fields in Wand `edit` mode and `applyPlayProposals`; swapped asymmetric scores on reversed relationship updates; prevented `foldLivingMemory` from advancing `covered_through_message_id` on malformed AI JSON and added `coveredThroughSortOrder` fallback in `selectMessagesToFold`; guarded `PlayPage` auto-fold against session switching; fixed `assembleDropInContext` to include overridden-event perspectives and exclude tombstoned anchor/relationship endpoints.
- **Core DB, OPFS Media & Two-Lane Sync:** Made `acquireTabLock` fail closed on Web Locks rejection, hardened `DbClient` init/close/unload races and `worker.ts` migration failure cleanup, enforced single-segment OPFS path validation + `writable.abort()` on write errors, added media reference checks in `ArtHistoryModal` and cross-world media preservation + OPFS cleanup in `deleteWorld`, preserved excluded `app_kv` keys and v1 snapshot compatibility in `restoreWorldLedger`, bounded PBKDF2 iterations in `crypto.ts`, guarded concurrent `SyncClient` calls + `lastEtag` ordering, and added SHA-256 verification on Worker `PUT /media`.
- **Tests:** Added `tests/auditA.invariants.test.ts` (12 tests) bringing the suite to **22 files, 80 tests passing**.

## Previously Completed
- **Phase 5 (Two-Lane R2 Sync & `README.md`):** Cloudflare Worker (`worker/`), `src/core/sync/`, Settings Cloud Sync card, and root `README.md`.
- **Phase 4 (`src/modules/dropin/`, `memory/`, `play/`):** 4D Drop-In Slicer, Living Memory v2 (`Now / Canon / Episodes`), Live Play Mode, and post-session Canon Proposals.
- **Phase 3 (`src/modules/timeline/`, `src/modules/relations/`):** Schema v2 branch overrides/tombstones, global branch switcher, Eras, parallel-track Events, `BranchManagerModal` (Fork/Diff/Merge/Archive), Two-Way Chronicle ↔ Atlas sync, Diplomacy Web, Family Trees, and Gap-Spotter.
- **Phase 2 (`src/modules/atlas/`):** Interactive maps, nested hierarchy with cycle guard, Pan/Zoom + Pointer/Stylus drawing (`freehand`, `polyline`, `polygon`, `ruler`), layers, era filters, pins, and universal search.
- **Phase 1 (`src/modules/worlds/`, `entities/`, `knowledge/`, `wands/`, `core/cards/`):** Worlds, 9-type Wiki with `[[wikilink]]` & FTS5, Competing Perspectives, Universal AI Wand + `ProposalSheet`, NanoGPT Image Gen, and SillyTavern/Anima JSON & PNG cards.

## Known Limits & Remaining Phase 5 Items
- `.ww-backup` local export/restore remains open in Phase 5.
- NanoGPT base map generation and Map-aware AI Lenses remain deferred from Phase 2.
- Audit C remains open in [`docs/ROADMAP.md`](ROADMAP.md).
