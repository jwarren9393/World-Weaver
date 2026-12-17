# World Weaver — Current Status

**Last updated:** 2026-12-17  
**Active Milestone:** Phase 5 Two-Lane R2 Sync Complete (`.ww-backup` & Polish remaining)  
**Repository:** `https://github.com/jwarren9393/World-Weaver` (branch `main`)  
**Hosting & Deploy:** Cloudflare Workers Static Assets (`wrangler.toml` serving `dist/` with SPA fallback; build command `npm run build`, deploy `npx wrangler deploy`) + optional `world-weaver-sync` R2 Worker (`worker/wrangler.toml`, deploy `npm run deploy:sync`)  
**Verification:** `npm test` — **21 files, 68 tests passing** · `npm run build` — **passing** (`tsc --noEmit && vite build` + PWA `sw.js`)

## What Was Just Completed (Phase 5 — Two-Lane R2 Sync & `README.md`)
- **Human-Facing `README.md`:** Added root [`README.md`](../README.md) in plain, direct English covering why World Weaver exists, how Atlas/Chronicle/Wiki/Play/Wands/Living Memory/Two-Lane R2 sync fit together, local-first privacy & PWA install, CLI commands, and honest scope. Added `README.md` to the living documents checklist in [`AGENTS.md`](../AGENTS.md).
- **Two-Lane Cloudflare R2 Sync (`src/core/sync/`, `worker/`):**
  - **Worker (`worker/sync-worker.js`, `worker/wrangler.toml`, `worker/deploy-sync.mjs`):** Constant-time Bearer auth, CORS via gitignored `worker/allowed-origins.local`, Lane 1 (`GET /ping`, `GET /sync`, `PUT /sync` with `If-Match` / `If-None-Match: *` ETag concurrency), and Lane 2 (`GET /media`, `HEAD/GET/PUT /media/<sha256>.<ext>`).
  - **Client (`src/core/sync/`):** `exportWorldLedger()` & atomic `restoreWorldLedger()` across all 17 synced tables (preserving branches, v2 CoW overrides/tombstones, `media_assets` + thumbnails, and `entities_fts` rebuild; strictly excluding `ww_secret_*`, API keys, sync tokens, passphrases, and UI/reading font sizes). Optional AES-256-GCM passphrase encryption (`PBKDF2-SHA256`, 250,000 iterations). `SyncClient` pushes/pulls Lane 2 media only when new or missing locally, verifies SHA-256 on download, and restores thumbnails to exact `opfs_path` via `OpfsMediaStore.putAtPath()`.
  - **UI (`SettingsPage.tsx`, `AppShell.tsx`):** Added Cloud Sync card (Worker URL, Sync Token, optional AES-256-GCM passphrase, Test Connection, two-step Pull confirmation, Push, Conflict resolution, and Lane 2 media counts) plus subtle top-bar Cloud status button.

## Previously Completed
- **Phase 4 (`src/modules/dropin/`, `memory/`, `play/`):** 4D Drop-In Slicer, Living Memory v2 (`Now / Canon / Episodes`), Live Play Mode, and post-session Canon Proposals.
- **Phase 3 (`src/modules/timeline/`, `src/modules/relations/`):** Schema v2 branch overrides/tombstones, global branch switcher, Eras, parallel-track Events, `BranchManagerModal` (Fork/Diff/Merge/Archive), Two-Way Chronicle ↔ Atlas sync, Diplomacy Web, Family Trees, and Gap-Spotter.
- **Phase 2 (`src/modules/atlas/`):** Interactive maps, nested hierarchy with cycle guard, Pan/Zoom + Pointer/Stylus drawing (`freehand`, `polyline`, `polygon`, `ruler`), layers, era filters, pins, and universal search.
- **Phase 1 (`src/modules/worlds/`, `entities/`, `knowledge/`, `wands/`, `core/cards/`):** Worlds, 9-type Wiki with `[[wikilink]]` & FTS5, Competing Perspectives, Universal AI Wand + `ProposalSheet`, NanoGPT Image Gen, and SillyTavern/Anima JSON & PNG cards.

## Known Limits & Remaining Phase 5 Items
- `.ww-backup` local export/restore and responsive tablet/phone polish remain open in Phase 5.
- NanoGPT base map generation and Map-aware AI Lenses remain deferred from Phase 2.
- Audits A, B, and C remain open in [`docs/ROADMAP.md`](ROADMAP.md).
