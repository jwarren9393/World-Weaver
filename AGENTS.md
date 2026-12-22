# World Weaver — Coding Agent Guide (`AGENTS.md`)

> **Owner profile:** Non-technical creative director. Keep all user-facing explanations in plain, jargon-free English. Keep all technical plumbing, schemas, and invariants detailed in `PROJECT_REFERENCE.md` for the external Gemini Checkpoint Agent.

## Active Phase Pointer
- **Current Status:** Version `0.10.5` — **Batch 6A Complete (Dead Code Cleanup, Route Code-Splitting & Living-Doc Sweep)**: **All Maps** default hub (`?map=<id>` deep links), decluttered header, **Terrain & City Grid** only (Star Sector / Sci-Fi UI & `scifi.json` removed, `City Grid` highways & stray diagonal road removed, districts clustered around dry city blocks, balanced bridges & crisp street labels), **Unified Visual Regions** visible by default with polygon hit-testing & corner reshaping, **Place vs. Pin clarity** (Wiki-linked ring badge, single clean marker on Promote to Wiki with no duplicate Pin), relative-zoom LOD (`fitScale` baseline: `Always / Overview / Mid Zoom / Close Zoom`), default **`mi`** scale units, dismissible Blank Canvas hint, crisp selection highlights across nodes/roads/regions, `Delete`/`Backspace` removal + 20-step **Undo/Redo** stack (`Ctrl/Cmd + Z`, `Ctrl/Cmd + Shift + Z` / `Ctrl/Cmd + Y`), **18 cartography stamps**, **9 AI map presets**, **13 Markov linguistic profiles** (incl. `vintage-en`), offline SSA/Census/CC0 `corpora`/GeoNames/USGS GNIS seed packs, Causal History & Bloodline/Org generators, Setting Packs (`neutral`, `fantasy`, `modern`), Phase 5 Complete, Phase 6 Rounds 1 & 2 complete, and Batches 1–5 + 6A of `docs/FULL_AUDIT_REPORT.md` complete; **44 Vitest files / 221 tests passing**. Top-level routes lazy-loaded via `React.lazy()`. Map-aware AI Lenses remain open in `docs/ROADMAP.md`.
- **Repository:** `https://github.com/jwarren9393/World-Weaver` (branch `main`)
- See [`docs/CURRENT_STATUS.md`](docs/CURRENT_STATUS.md) for the exact next-phase kickoff checklist and [`docs/ROADMAP.md`](docs/ROADMAP.md) for the full phased roadmap.

## Commands (Windows PowerShell 5.1)
```powershell
npm test          # Vitest unit/schema tests
npm run typecheck # tsc --noEmit
npm run build     # tsc --noEmit && vite build (+ PWA service worker)
npm run dev       # Vite dev server (http://localhost:5173)
npm run preview   # Production preview (+ /nano-gpt proxy)
npx wrangler deploy # Deploy dist/ to Cloudflare Workers Static Assets (run npm run build first)
npm run build:seeds # Rebuild compact offline SSA, 2010 Census & CC0 dariusk/corpora seed packs from gitignored data-seeds/
npm run docs:pdf    # Regenerate docs/USER_GUIDE.pdf from docs/USER_GUIDE.md
npm run deploy:sync # Deploy optional Two-Lane R2 Sync Worker (worker/)
```
> **PowerShell note:** Use `;` instead of `&&` when chaining commands, and quote `@`-scoped package names (`'@sqlite.org/sqlite-wasm'`).

## Non-Negotiable Architecture & Safety Rules
1. **Sealed Rooms (Modular Monolith):**
   - Every folder under `src/core/*` and `src/modules/*` exposes an `index.ts` barrel.
   - Cross-module imports MUST go through those `index.ts` barrels only — never reach into another module's internal files.
2. **Strict TypeScript:**
   - `strict: true`, `noUncheckedIndexedAccess: true`, `verbatimModuleSyntax: true`, `noUnusedLocals: true`, `noUnusedParameters: true`.
   - Never use `any` or `@ts-ignore` to silence compiler errors.
3. **SQLite WASM + OPFS Safety (CRITICAL):**
   - Uses `opfs-sahpool` inside `src/core/db/worker.ts`.
   - **`clearOnInit: false`** and **`preserveOnInitFailure: true`** MUST NEVER be changed. Never auto-wipe or fall back to `:memory:` on open failure.
   - Multi-tab access is guarded by `acquireTabLock()` (Web Locks API + `BroadcastChannel`).
   - `navigator.storage.persist()` is requested on boot via `src/core/db/storage.ts`.
4. **Zero Secrets in SQLite, Backups, Sync, or Git:**
   - Per-provider AI API keys (`ww_secret_nanogpt_api_key`, `ww_secret_openrouter_api_key`, `ww_secret_openai_api_key`, `ww_secret_gemini_api_key`, `ww_secret_custom_api_key`) and R2 sync credentials (`ww_secret_sync_token`, `ww_secret_sync_passphrase`) live **only** in `localStorage`.
   - Never store secrets in SQLite (`app_kv` or any table), never include them in `.ww-backup` or R2 sync payloads, and never commit `.env` or keys to Git.
5. **Mode Isolation & User-Initiated AI:**
   - Keep `Atlas`, `Chronicle`, `Wiki`, `Play`, and `Settings` calm and uncluttered (anti-cockpit rule).
   - All AI actions are user-initiated (except Living Memory's explicit silent fold loop in Play Mode, Phase 4), and all AI mutations to canon go through a reviewable Proposal Sheet.

## Model Recommendations (Double-Dip Workflow)
- **Default for UI, CRUD, forms, styling, tests, and Audits:** **Gemini 4 Hydrogen (Medium)** in a fresh chat per phase.
- **Upgrade to Orchestrator (or Neon / Carbon) only for `[CORE PLUMBING]` phases:** Phase 3 (Timeline branching/merge & 4D queries), Phase 4 (Drop-In Slicer & Living Memory v2), Phase 5 (Two-Lane R2 sync & crypto), or if stuck twice on the same bug.

## End-of-Phase Checklist
At the end of every phase (and after any user-facing feature, control, or workflow change):
1. Run `npm test` and `npm run build` and confirm both pass with zero errors.
2. Update `README.md`, `docs/CURRENT_STATUS.md`, `docs/ROADMAP.md`, `docs/USER_GUIDE.md` (whenever user-facing features, controls, or tutorials are affected — and regenerate `docs/USER_GUIDE.pdf` via `npm run docs:pdf`), and `PROJECT_REFERENCE.md` (written for the external Gemini Checkpoint Agent).
