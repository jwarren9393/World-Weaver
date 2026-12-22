# World Weaver

World Weaver is a private, offline-first worldbuilding studio—with optional narrative roleplay and AI tools—that runs right in your browser (and installs like a native app on phone, tablet, or desktop).

I built World Weaver because I wanted one calm, uncluttered place to map out a setting, write lore, and track how history and factions change over time—without bloated dashboards, accounts, or middleman servers. **You do not need AI or roleplay to use World Weaver:** it works completely offline as a pure worldbuilding notebook, interactive map atlas, timeline manager, and wiki. When (and only when) you *want* extra help, you can bring your own AI API key (NanoGPT, OpenRouter, OpenAI, Google Gemini, or any OpenAI-compatible server like Ollama/LM Studio) for drafting, artwork, or live scenes inside the world you've built.

Your worlds stay privately on your device, there is no World Weaver account, and whether you're a pure cartographer and lore-keeper or someone who loves alternate timelines and character-driven roleplay, grab it and make it yours.

> **Launch World Weaver:** [https://world-weaver.jakwanwwarren.workers.dev/](https://world-weaver.jakwanwwarren.workers.dev/) — No account, Node.js, or API key required. Opens privately in your browser.  
> **New to World Weaver?** Read the [**Complete User Guide & Tutorial (`docs/USER_GUIDE.md`)**](docs/USER_GUIDE.md) (or the printable [**PDF version (`docs/USER_GUIDE.pdf`)**](docs/USER_GUIDE.pdf) with clickable Table of Contents) for a plain-English walkthrough of every mode, control, and workflow.

## Table of Contents

- [What Makes World Weaver Different](#what-makes-world-weaver-different)
- [How It All Fits Together](#how-it-all-fits-together)
  - [Atlas (Interactive Maps & Stylus Cartography)](#atlas-interactive-maps--stylus-cartography)
  - [Chronicle & Branching (Timelines & Relationships)](#chronicle--branching-timelines--relationships)
  - [Wiki & Competing Perspectives](#wiki--competing-perspectives)
  - [Play Mode, Drop-In Slicer & Living Memory](#play-mode-drop-in-slicer--living-memory)
  - [Universal AI Wands & Image Studio](#universal-ai-wands--image-studio)
  - [Appearance & Atmosphere](#appearance--atmosphere)
- [Your Data & Optional Two-Lane Cloud Sync](#your-data--optional-two-lane-cloud-sync)
- [Getting Started & Technical Details](#getting-started--technical-details)
  - [Requirements](#requirements)
  - [Run Locally](#run-locally)
  - [Install as an App (PWA)](#install-as-an-app-pwa)
  - [Tech Stack](#tech-stack)
  - [CLI Commands](#cli-commands)
  - [Deeper Documentation](#deeper-documentation)
- [Honest Scope](#honest-scope)

## What Makes World Weaver Different

- **One connected 4D world (Branch + Time + Space + Perspective):** A city on your map, an event in your timeline, a faction secret in your wiki, and a roleplay scene in Play Mode all point to the same living truth—anchored to where it is, when it happened, which timeline branch you're on, and who actually knows about it.
- **Genre-native Setting Packs:** Pick a **Setting Pack** (*Neutral*, *Fantasy / Medieval*, or *Modern / Urban*) for each world to tailor default aesthetics, map label phrasing, stamp ordering (18 flat SVG stamps across Fantasy and Modern), and example placeholders—without ever hiding tools or locking out cross-genre worlds.
- **Worldbuilding and play under one roof:** No more building lore in one app and copy-pasting walls of text into another. Click any pin on your map, pick a date, and **Drop In** straight into a live scene with the right cast, location, and era already loaded.
- **Calm, user-initiated AI:** AI helps when you ask—drafting entries with Wands, illustrating portraits, or running a scene—and every AI change to your canon goes through a reviewable **Proposal Sheet** so nothing overwrites your world behind your back.
- **Private and local-first by default:** Your worlds, maps, artwork, and stories live in your browser's local SQLite database and OPFS media storage, with multi-tab locking and strict no-auto-wipe protection. Nothing leaves your device except the prompts you send to your chosen AI provider (and optional cloud sync if you deploy your own Cloudflare R2 bucket).

## How It All Fits Together

### Atlas (Interactive Maps, Procedural Map Studio & Stylus Cartography)

- **Offline Procedural Map Studio — Terrain & City Grid (zero AI, zero API key):** Generate instant, high-resolution (`2048×1280` / `2048×2048` / `1536×2048`) maps completely offline using the top-level **Terrain | City Grid** switcher (auto-selected from your world's Setting Pack):
  - **Terrain:** 7 landmass templates (*Island*, *Volcano Island*, *Continents*, *Archipelago*, *Peninsula*, *Inland Sea*, *Twin Continents*), 5 live sliders (*Sea Level*, *Roughness*, *Mountains*, *Moisture*, *Rivers*), 5 offline styles (*Parchment & Ink*, *Biome Atlas*, *B&W Line Art*, *Topographic*, *Tactical Blueprint*), 4 guided sculpt brushes (*Raise Land*, *Carve Water*, *Raise Peak*, *Paint Forest*) with fine quadratic brush sizing, Soft/Hard edge toggle, `Hand / Pan` + right-click/Space pan, `Pen only` tablet mode, dynamic scale bar, and **Crop & Generate Child Map**.
  - **City Grid:** 4 urban templates (*Coastal City*, *River City*, *Grid Metro*, *Island City*), 4 live sliders (*Density*, *Grid Regularity*, *Waterfront*, *Green Space*), and 3 crisp vector styles (*Clean Roadmap*, *Dark Metro*, *Blueprint Urban*) with parks, building footprints, road hierarchy, and automatic bridges (zero baked text). Reopen **Edit Terrain / Edit City** anytime to tweak your saved generator, seed, and sliders.
- **All Maps hub & nested maps:** Open **Atlas** on the calm **All Maps** card grid (`All`, `Terrain`, `City`, `Uploaded` filters + quick counts), create/import from a shared library without duplicate uploads, start from a blank canvas, or generate a procedural or AI base map, then nest regional or city maps inside world **Pins** with breadcrumb navigation and `← All Maps`.
- **Vector Places, Unified Regions & Pins:** Generated **Places**, **Roads**, and **Unified Regions** (visible by default beneath pins) live inside the map's editable vector network—click any place, road, or region interior to edit, reshape corners, connect roads, or **Promote to Wiki** (stays a single clean marker with a subtle green Wiki-linked ring—no duplicate pin). Regular **Pins** are custom overlays and nested child-map links. Full **Undo/Redo** (20-step stack, `Ctrl/Cmd + Z` / `Ctrl/Cmd + Shift + Z`), **`Delete`/`Backspace`** removal, and `Esc` to cancel/deselect.
- **Pan, zoom, and stylus drawing:** Draw borders, routes, regions (**Corners** or **Freeform** mode with draggable corner handles), freehand notes, and aspect-ratio-accurate travel rulers with mouse, touch, or pen (`Pen only` mode, tap/swipe **Eraser**, **Clear** canvas, context-aware Undo, and fullscreen mode on mobile/tablet).
- **Optional AI Map Art ("AI Render"):** Polish any procedural map or rough sketch with **Render Sketch (Img2Img)** or create a base map **From Scratch** (text-to-image across NanoGPT/OpenRouter catalogs). Includes **9 top-down style presets**, a **Text-Free / No Labels** toggle (default ON, omitting both map title and world name so models don't bake text banners), a fullscreen pan/zoom **AI Render / Original / Side-by-Side** comparison lightbox, unsaved draft persistence (**Discard** to clear), and non-destructive saving.
- **Layers, zoom tiers, stamps, labels, and Drop In:** Open the **Layers** popover to peel layers on and off, switch between **Auto Zoom** and **All Tiers**, filter by Era, open **Map Settings**, or **Clear All Drawings**. Place **18 vector cartography stamps** and **3 styled map label presets**, hover pins for instant Wiki summaries, link drawn **Regions** to Wiki entries with clickable **Region Cards**, and click any pin or linked region to **Drop In** directly into Play Mode at that exact place and time.

### Chronicle & Branching (Timelines & Relationships)
- **Eras & parallel tracks:** Organize history into colored Eras and parallel event tracks, then scrub any date to filter the Atlas and see the world as it stood in that moment.
- **Offline Causal History ("Advance Time") Simulator:** Click **Simulate History** in Chronicle to roll decades or centuries of linked causal event chains (disputes → skirmishes/audits → truces/settlements → betrayals/succession crises) matched to your world's Setting Pack—tracking character mortality (`death_order`, `is_deceased`), asymmetric `-100..+100` sentiment shifts, optional starter cast seeding, and optional Competing Truth perspectives. Every change is reviewed in `ProposalSheet` before saving.
- **Copy-on-write timeline branches:** Fork `Main Canon` into alternate timelines to explore "what if" scenarios. Branch edits and deletions never touch `Main Canon` until you review the diff and explicitly merge—or archive the branch.
- **Diplomacy Web, Family Trees, Lineage/Org Generator & Gap-Spotter:** Map asymmetric `-100..+100` faction and personal feelings, trace bloodlines (`bio`, `half`, `adopted`, `spouse`), click **Generate Tree** to draft multi-generation Family Trees or 3-tier Org Hierarchies offline with realistic drama weights, and use the Gap-Spotter's offline **Roll Tension** button or optional AI *"Collide these"* drafting to turn unlinked characters into real connections.

### Wiki, Offline Generators & Competing Perspectives

- **9-type Wiki with instant search:** Track characters, personas, locations, factions, items, species, religions, concepts, and stubs through `stub → spark → draft → canon → retired`.
- **Offline Shuffle-Bag Spark Oracle & Competing Truth (zero AI):** Roll non-repeating sparks (persisted per world via `app_kv` shuffle bags), toggle **Bind to World Canon** to weave live `[[Entity Name]]` links into prompts, draw two-word **Action/Theme** & **Desc/Focus** oracle pairs in `NotebookDrawer` (`Ctrl/Cmd + /`), and auto-generate reviewable **Competing Truth** perspectives on any Wiki entry or Chronicle event via `ProposalSheet`.
- **Offline Procedural Worldbuilding Kit (zero AI, zero API key):** Genre-matched to your world's active Setting Pack (`Neutral`, `Fantasy`, `Modern`):
  - **Markov & Phonetic Conlang Name Engine:** Choose from **13 built-in linguistic profiles** (8 Fantasy/Historical, 5 Modern/Urban including **Vintage English 1886–1930**) lazy-loaded on demand and enriched with compact offline **SSA, 2010 US Census, CC0 `dariusk/corpora`, GeoNames (CC BY 4.0), USGS GNIS & municipal street seed packs** (`184.4 KB` total across 10 lazy-loaded packs; rebuildable via `npm run build:seeds` from gitignored `data-seeds/`), or open **Name Style / Culture** on any **Faction** or **Location** Wiki entry to paste 8–50 example names and train a custom order-2 Markov naming style. Linked characters and places inherit that culture automatically, and the **Name Roller** tab in the Slide-Over Notebook (`Ctrl/Cmd + /`) rolls batches of 5 names from any built-in or custom culture with 1-click Copy, add to Scratchpad, or send straight to Wiki.
  - **Offline Spark Oracle:** Roll Tracery-style character, location, conflict, or artifact prompts from the **Wiki** (**Roll Offline Spark** / **Spark**) or the **Notebook** (**Roll Spark** + **Promote Spark →**).
  - **Gap-Spotter "Roll Tension":** Instantly pre-fill asymmetric relationship drafts in **Chronicle → Relations** with genre-authentic hooks and scores.
- **`[[wikilink]]` auto-linking:** Link entries naturally as you write, with hover previews, automatic backlinks, 1-click stub creation, and universal FTS5 search (`Ctrl/Cmd + K`).
- **Competing Perspectives:** Record objective facts alongside what a specific faction, region, or character believes—tagged as `fact`, `belief`, `rumor`, `propaganda`, or `secret`—so unreliable narrators and hidden plots stay intact.
- **SillyTavern / Anima Cards:** Import and export `.json` and `.png` Character & Persona cards with embedded metadata and portraits.

### Play Mode, Drop-In Slicer & Living Memory

- **4D Drop-In Slicer:** When you launch a scene from a map pin, date, and branch, World Weaver slices your world down to what is true *then* and *there*—blocking future events, unshared secrets, and out-of-branch edits while scaling context cleanly (`World Spine` + concise `Index Cards` + 1-hop `Zoom Lens` + Two-Step `"Librarian"` retrieval).
- **Solo & group play:** Run solo scenes or multi-character casts with Narrator staging beats, Director whispers, Scene Moods, streaming replies, swipes, inline Rewrites, and forked story paths.
- **Living Memory v2 & Canon Proposals:** Recent messages stay verbatim while older beats fold silently into `Now`, `Canon`, `Episodes`, `Open Threads`, and `Cast Notes`. After a scene, extract reviewable Canon Proposals to promote new characters, events, relationships, or perspectives back into your Wiki and Chronicle.

### Universal AI Wands & Image Studio

- **AI Wands:** Use `Create`, `Edit`, or `Base On` anywhere you're building lore, reviewing every suggested change in `ProposalSheet` before it touches SQLite.
- **Art & Portraits Studio:** Generate portraits and world art via **NanoGPT** or **OpenRouter** (or disable images entirely) with your world's `art_style_prompt` and visual entity fields automatically plumbed in, saved with WebP thumbnails and a browsable Art History gallery.

### Appearance & Atmosphere

- **5 literary skins in Light & Dark:** Switch between `Parchment` (default), `Ink`, `Slate`, `Crimson`, and `Forest`, plus adjustable UI scale and reading font size.
- **Slide-over Notebook (`Ctrl/Cmd + /`):** Jot down quick sparks from any screen, roll offline genre-matched **Spark Oracle** prompts, switch to the **Name Roller** tab for batches of 5 names, and promote notes or names straight into Wiki entries with one click.

## Your Data & Optional Two-Lane Cloud Sync

- **Local-first storage & portable backups (`.ww-backup`):** Everything lives on your device in SQLite WASM (`opfs-sahpool`) and OPFS (`/media/`), with persistent storage requested on boot and a multi-tab lock so two open tabs never collide. Export or restore a single offline `.ww-backup` file (containing your worlds, branches, wiki, maps, play sessions, and local artwork/thumbnails) anytime under **Settings → Storage & Database Safety**.
- **Optional Two-Lane Cloudflare R2 Sync:** Want to move between desktop, tablet, and phone? Deploy the included Cloudflare Worker + R2 bucket (`worker/`) for strictly **manual** Pull / Push sync:
  - **Lane 1 (`world_ledger_v1.json`):** Syncs your worlds, branches, wiki, maps, timelines, relationships, and play sessions with ETag conflict checks (so two devices never silently overwrite each other) and optional AES-256-GCM passphrase encryption.
  - **Lane 2 (`media/<sha256>.<ext>`):** Syncs maps, portraits, generated art, and thumbnails separately by content hash, uploading or downloading only files that are new or missing locally.
- **What never leaves your device:** Your AI provider API keys, R2 sync token, encryption passphrase, and UI/reading font sizes stay strictly in local browser storage and are never written to SQLite, backups, or cloud sync payloads.

## Getting Started & Technical Details

### Requirements

Node.js and API keys are **only** needed if you want to run/self-host locally or use optional AI features. Anyone just trying or installing World Weaver only needs the browser URL—no account, no Node.js, and no API key required.

- Node.js (v20+ recommended, local dev/self-hosting only)
- Optional: A text/chat API key for **NanoGPT**, **OpenRouter**, **OpenAI**, **Google Gemini**, or a **Custom (OpenAI-compatible)** server (like Ollama or LM Studio).
- Optional: For **Wiki Art, From-Scratch Base Maps & Sketch-to-Map**, choose **NanoGPT** (Pay-as-you-go or Subscription), **OpenRouter** (paid credit balance required — no free-tier image models), or **Off (Disabled)** independently of your text provider.

### Run Locally

```bash
git clone https://github.com/jwarren9393/World-Weaver.git
cd World-Weaver
npm install
npm run dev
```

Open **http://localhost:5173** in your browser, then:

1. Click **New World** in the top bar to name your setting and choose a calendar.
2. Go to **Settings → AI Providers & Models**, choose your **Text / Chat Provider** (and optional separate **Image Provider**), paste your API key(s), and pick or type your default models.
3. Start sketching maps in **Atlas**, logging eras in **Chronicle**, or building entries in **Wiki** (press `Ctrl/Cmd + /` anytime for your scratchpad Notebook).
4. Click any map pin and hit **Drop In**—or open **Play**—to step into a live scene.

### Install as an App (PWA)

Open [https://world-weaver.jakwanwwarren.workers.dev/](https://world-weaver.jakwanwwarren.workers.dev/) (or your local URL) in Chrome, Edge, or Safari and choose **Install** / **Add to Home Screen**. The service worker caches the app shell for offline use; AI completions, image generation, and manual cloud sync require an internet connection when you trigger them.

### Tech Stack

| Layer | Technology |
| :--- | :--- |
| Frontend | React 19, TypeScript (strict), Vite 8, Tailwind CSS 4 |
| Routing & Icons | React Router 7, Lucide React |
| Offline & Storage | Vite PWA (Workbox), `@sqlite.org/sqlite-wasm` (`opfs-sahpool` + FTS5), OPFS media store |
| Hosting & Sync (Optional) | Cloudflare Workers Static Assets + Cloudflare R2 Two-Lane Sync Worker |
| Testing | Vitest 5 (`npm test` — 44 files, 221 tests) |

### CLI Commands

| Command | Purpose |
| :--- | :--- |
| `npm run dev` | Start local Vite dev server on `:5173` |
| `npm test` | Run the Vitest suite |
| `npm run test:watch` | Run Vitest in watch mode |
| `npm run typecheck` | Run strict TypeScript checking (`tsc --noEmit`) |
| `npm run build` | Type-check and build production `dist/` (+ PWA service worker) |
| `npm run preview` | Preview the production build locally |
| `npx wrangler deploy` | Deploy the static PWA Worker (`wrangler.toml`) |
| `npm run build:seeds` | Rebuild compact offline SSA, 2010 Census, CC0 `dariusk/corpora`, GeoNames, street & USGS GNIS seed packs from gitignored `data-seeds/` |
| `npm run docs:pdf` | Regenerate `docs/USER_GUIDE.pdf` from `docs/USER_GUIDE.md` |
| `npm run deploy:sync` | Deploy the optional `world-weaver-sync` R2 Worker (`worker/`) |

### Deeper Documentation

- [PROJECT_REFERENCE.md](PROJECT_REFERENCE.md) — Full architectural, schema, and persistence reference
- [docs/CURRENT_STATUS.md](docs/CURRENT_STATUS.md) — Active milestone and recent changes
- [docs/ROADMAP.md](docs/ROADMAP.md) — Phased build roadmap and audits
- [AGENTS.md](AGENTS.md) — Coding-agent rules and repository map

## Honest Scope

- World Weaver is built for **narrative & lore**—it intentionally excludes RPG stat sheets, dice rollers, inventories, economies, and long-form book manuscript editors.
- Native OpenAI/Gemini image adapters and map-aware AI lenses are planned on the roadmap and not yet implemented.
- Clearing your browser's site data for World Weaver's origin wipes local storage—export a `.ww-backup` file (or set up optional Two-Lane R2 Sync) before clearing browser data.

### Seed Data Attribution

Offline generator seed packs in `src/modules/generators/data/` are built locally from the following public/open datasets via `npm run build:seeds`:

- **GeoNames (`cities15000.txt`):** City/place names licensed under [Creative Commons Attribution 4.0 (CC BY 4.0)](https://creativecommons.org/licenses/by/4.0/) © GeoNames (`https://www.geonames.org/`).
- **USGS GNIS (`DomesticNames_*.txt`):** Geographic feature names (streams, lakes, peaks, valleys, coastal features, woods) from the U.S. Geological Survey Geographic Names Information System (public domain).
- **U.S. Social Security Administration (`yob*.txt`) & U.S. Census Bureau (`Names_2010Census.csv`):** Historical/modern given names and 2010 Census surnames (public domain).
- **City of San Antonio Street Centerlines (`san_antonio_streets.csv`):** Municipal street names & stems (public open data).
- **`dariusk/corpora`:** Thematic word/prompt lists released under CC0 1.0 Universal (`https://github.com/dariusk/corpora`).
