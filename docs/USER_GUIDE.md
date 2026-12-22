# World Weaver — Complete User Guide & Tutorial

> **Version:** 0.10.5 · **Last updated:** 2026-12-21 · **Live App:** [https://world-weaver.jakwanwwarren.workers.dev/](https://world-weaver.jakwanwwarren.workers.dev/)  
> **Work in Progress:** World Weaver is actively under development. Its core tools—interactive vector maps (including the **All Maps** card hub, unified visual **Regions** with tints/borders visible by default, clickable region editing/reshaping & Undo, and the 100% offline **Procedural Map Studio** for live **Terrain** & clean highway-free **City Grid** vector maps with curved river/street names, clickable landmarks & zoom LOD, plus optional AI map polish), timelines, causal history simulation, bloodline/org tree generation, branching, the Wiki, offline Markov names & Shuffle-Bag sparks, competing perspectives, AI Wands, Drop-In Play, portable `.ww-backup` exports, and optional Cloud Sync—are up and running today. A few planned features (such as map-aware AI lenses) are still on the roadmap and screens continue to be refined.

> **A plain-English handbook for building living worlds, generating and illustrating interactive maps, branching timelines, and playing inside your own lore.**  
> **Platform:** Offline-First Web App & Installable App (Desktop, Tablet & Phone) · **AI Backends:** Bring-Your-Own Key (NanoGPT, OpenRouter, OpenAI, Google Gemini, or Custom)

---

## Table of Contents
1. [Welcome to World Weaver (The Big Picture)](#1-welcome-to-world-weaver-the-big-picture)
2. [Getting Around: Menus, Bars, Search & Notebook](#2-getting-around-menus-bars-search--notebook)
3. [First-Time Setup (5-Minute Quick Start)](#3-first-time-setup-5-minute-quick-start)
4. [Where to Start, End-to-End Workflows & Quick "Where Do I Find That?" Guide](#4-where-to-start-end-to-end-workflows--quick-where-do-i-find-that-guide)
5. [The Wiki: Building Your World Bible](#5-the-wiki-building-your-world-bible)
6. [Universal AI Wands & The Proposal Sheet](#6-universal-ai-wands--the-proposal-sheet)
7. [Competing Truth & Perspectives](#7-competing-truth--perspectives)
8. [The Atlas: Procedural Map Studio, Stylus Drawing & Optional AI Art](#8-the-atlas-procedural-map-studio-stylus-drawing--optional-ai-art)
9. [The Chronicle: Timelines, Branching & Relationships](#9-the-chronicle-timelines-branching--relationships)
10. [Play Mode: Drop-In Roleplay & Living Memory](#10-play-mode-drop-in-roleplay--living-memory)
11. [Settings, Storage Safety, Cloud Sync & Installing the App](#11-settings-storage-safety-cloud-sync--installing-the-app)
12. [Troubleshooting & Common Questions](#12-troubleshooting--common-questions)

---

## 1. Welcome to World Weaver (The Big Picture)

**World Weaver** is a private, offline-first worldbuilding and narrative roleplay studio that runs right in your browser and installs like a native app on your laptop, tablet, or phone.

Instead of scattering your setting across messy folders of separate notes, World Weaver connects everything across four dimensions:
- **Branch** (which timeline you are looking at—Main Canon or an alternate "What-If" fork)
- **Time** (which era or date in history an event, pin, border, or relationship belongs to)
- **Space** (where things sit on nested continents, regions, and city maps)
- **Perspective** (what is objectively true versus what a specific character, faction, or region believes, whispers, or hides)

### What World Weaver Is Built For (Its Scope)
World Weaver is designed purely for **narrative, lore, maps, timelines, and character-driven story play**. To keep your workspace calm and focused, it **intentionally leaves out**:
- RPG stat sheets, dice rollers, hit points, inventories, and game economies
- Long-form book or chapter manuscript editors

You do not need an account, and there is no World Weaver server storing your stories. Your worlds live directly on your device, and you bring your own API key from **NanoGPT**, **OpenRouter**, **OpenAI**, **Google Gemini**, or any **OpenAI-compatible server** (such as Ollama or LM Studio) if you want to use AI writing features. Image generation (Wiki Art, From-Scratch Base Maps, and Sketch-to-Map) works independently with **NanoGPT**, **OpenRouter** (paid credits required), or can be turned **Off**. You can also use the entire app completely offline without any AI key at all.

> **The Golden Rule of World Weaver:** Your canon is always protected. AI never silently rewrites your Wiki, maps, or timeline behind your back. Every AI-generated entry, edit, or post-scene lore extraction opens in a **Proposal Sheet** where you can **Accept**, **Edit**, or **Reject** each item individually before anything is saved. (The only background AI action is Play Mode's optional **Living Memory** summary fold, which only summarizes your active play chat and can be turned off anytime.)

---

## 2. Getting Around: Menus, Bars, Search & Notebook

World Weaver keeps your screen uncluttered by separating your work into **five focused modes**. On desktop and tablet, these sit on a slim vertical rail along the left edge (`WW` logo at the top); on phones, they sit in a navigation bar across the bottom of the screen.

| Mode | Icon / Name | What You Do Here |
| :--- | :--- | :--- |
| **Atlas** | Compass / **Atlas** | Generate instant offline landmasses or city grids in the **Procedural Map Studio** (zero AI required), upload or sketch maps, nest child maps inside pins, draw borders/routes/rulers, filter by era or date, optionally polish maps with AI, and **Drop In** to Play Mode. |
| **Chronicle** | Scroll / **Chronicle** | Build **Eras** and parallel-track **Events**, scrub through dates, fork and merge **"What-If" Branches**, and view **Diplomacy Webs**, **Family Trees**, and **Gap-Spotter**. |
| **Wiki** | Book / **Wiki** | Create and link **Characters**, **Player Personas**, **Locations**, **Factions**, **Items**, **Species**, **Religions**, **Concepts**, and **Stubs**, record **Competing Perspectives**, generate portraits, and import/export character cards. |
| **Play** | Feather / **Play** | Step into live roleplay scenes anchored to a map, pin, date, and timeline branch, with **Scene Moods**, **Living Memory**, branching story paths, and **Canon Proposals**. |
| **Settings** | Gear / **Settings** | Change literary skins and font sizes, choose your AI text provider and API keys, pick models, run manual **Cloud Sync**, and inspect database storage safety. |

### The Top Bar
Across the top of every mode sits a compact bar showing where you are and giving you quick global tools:
- **World Switcher:** Switch between different worlds using the dropdown, click **Edit** to open World Settings (Spine, Art Style, Calendar, or Delete World), or click **+** to create a new world. (If you have no worlds yet, a **New World** button appears here.)
- **Timeline Branch Switcher:** Appears whenever a world is active and shows which timeline you are viewing (usually **Main Canon**). Merged and archived branches also appear in the list with `(merged)` or `(archived)` labels. Whenever you switch away from **Main Canon**, a clear banner appears under the top bar reminding you that Main Canon is untouched until you merge, with a one-click **Return to Main Canon** link.
- **Search (`Ctrl/Cmd + K`):** Opens **Universal Search** from any screen.
- **Notebook (`Ctrl/Cmd + /`):** Opens your **Slide-Over Notebook** scratchpad from any screen.
- **Fullscreen Toggle:** Enters or exits real browser/OS fullscreen mode (hiding browser tabs or Android system bars while keeping all of World Weaver's own menus and drawing tools visible).
- **Cloud Sync Shortcut:** Appears once Cloud Sync is configured (or if a sync conflict/error needs attention). Clicking it jumps straight to **Settings**.
- **Status & Update Banners:** If a new version of World Weaver is ready, a quiet banner offers **Reload** or **Later**. If the app is already open in another tab or hits a storage lock, a calm warning banner appears with a **Retry** button.

### Universal Search (`Ctrl/Cmd + K`)
Press `Ctrl/Cmd + K` (or tap **Search** in the top bar) to search your active world and timeline branch:
- Searches both **Atlas** (maps and pins—clicking jumps directly to that map and centers on that pin) and **Wiki** (entry names, aliases, tags, summaries, and lore bodies).
- **Instant Stub Creation:** If nothing matches what you typed, click **Create Stub "..."** right inside the search window to create a new Wiki stub with that name and jump straight to it.

### Slide-Over Notebook (`Ctrl/Cmd + /`) — Scratchpad, Spark Oracle & Name Roller
Press `Ctrl/Cmd + /` (or tap **Notebook** in the top bar) to pull out your quick offline studio from the right side of the screen without losing your place:
- **Scratchpad & Sparks:** Saves automatically as you type (`Saving…` → `Saved`). Pick a category (**Any Spark**, **Character Hook**, **Location Hook**, **Conflict / Rumor**, or **Artifact / Lead**) and click **Roll Spark** to append an instant, zero-AI writing prompt matched to your world's active **Setting Pack** (*Neutral*, *Fantasy*, or *Modern*). Prompts draw from a **Shuffle-Bag deck** remembered in your world so you won't see repeats until every pattern in the deck has been used (click the circular **Reset Deck** button anytime to start fresh). Toggle **Bind to World Canon** to weave real `[[Entity Name]]` links from your active timeline branch directly into rolled sparks, or click **Action/Theme** and **Desc/Focus** for crisp two-word abstract oracle pairs. Click **Promote Spark →** to turn the latest spark directly into a Wiki entry at the `spark` stage, or click **Promote to Wiki** to promote the full scratchpad.
- **Name Roller:** Switch to the **Name Roller** tab to choose any of the **13 built-in linguistic profiles** (8 Fantasy/Historical, 5 Modern/Urban including **Vintage English 1886–1930** — backed by compact, lazy-loaded offline SSA, 2010 Census & CC0 `dariusk/corpora` seed packs) or any **Custom Trained Culture** you created on a Faction or Location. Pick **Person**, **Place**, **Faction**, or **Vessel / Item**, optionally tweak the seed, and click **Roll 5** for a fresh batch of 5 cohesive names. Click the copy icon to copy a name, **+** to drop it into your scratchpad, or **Wiki →** to create a new `spark` Wiki entry with that name immediately.

### Essential Keyboard Shortcuts

| Shortcut | Where It Works | Action |
| :--- | :--- | :--- |
| `Ctrl/Cmd + K` | Anywhere | Open or close **Universal Search**. |
| `Ctrl/Cmd + /` | Anywhere | Toggle the **Slide-Over Notebook**. |
| `Ctrl/Cmd + Z` | Atlas | Context-aware **Undo** (removes your last corner point mid-draft, or undoes your last saved pin/stroke/vector edit). |
| `Ctrl/Cmd + Shift + Z` / `Ctrl/Cmd + Y` | Atlas | **Redo** the last undone vector edit (20-step stack). |
| `Delete` / `Backspace` | Atlas (Browse) | Remove the selected vector **place**, **road**, or **region** (undoable; ignored while typing in fields). |
| `Enter` / `Backspace` / `Escape` | Atlas (while drawing) | Finish a multi-point Route/Region/Ruler (`Enter`), remove the last point (`Backspace`), or cancel the in-progress draft (`Escape`). |
| `Enter` / `Shift + Enter` | Play Mode composer | Send your message (`Enter`) or insert a line break (`Shift + Enter`). |
| `Escape` | Modals & Drawers | Close Search, Notebook, or the Proposal Sheet cleanly. |

---

## 3. First-Time Setup (5-Minute Quick Start)

> **Before You Start — No Account Required:** You do **not** need a Cloudflare account, GitHub account, or developer tools to use or install World Weaver. Opening [https://world-weaver.jakwanwwarren.workers.dev/](https://world-weaver.jakwanwwarren.workers.dev/) loads World Weaver privately in your own browser; your worlds, maps, lore, and API keys stay strictly on your device—nobody else can see them. Optional **Cloud Sync** (Cloudflare R2) is only for moving data across your own devices later. **Avoid Incognito / Private mode** if you want to keep what you build, because closing a private window or clearing browser site data erases local worlds—save a portable `.ww-backup` file anytime from **Settings** to keep a safe offline copy.

You can generate rich procedural maps offline in seconds, write Wiki entries, build timelines, and map relationships completely offline with no API key. Taking five minutes to configure your look, optional AI provider, and first world unlocks everything.

### Step 1: Pick Your Look (Settings → Appearance & Literary Skins)
1. Open **Settings** from the left rail (or bottom bar on mobile).
2. Choose **Light** or **Dark** mode, and pick one of five literary themes: **Parchment** (warm archival paper, the default), **Ink** (crisp folio cream / deep iron-gall), **Slate** (cool cartographic stone), **Crimson** (wax-seal burgundy), or **Forest** (botanical sage and woodland moss).
3. Adjust **Interface scale** (`85%` to `120%`) and **Reading font size** (`14px` to `22px`), checking the live **Typography Preview** right below. Tap **Reset** anytime to return to defaults.
4. Note that appearance and font sizes stay strictly on your current device, so your phone and desktop can each have their own comfortable sizes.

### Step 2: Connect Your AI Provider (Settings → AI Providers & Models)
1. Under **Text / Chat Provider**, pick **NanoGPT** (default), **OpenRouter**, **OpenAI**, **Google Gemini**, or **Custom (OpenAI-compatible)** for services like Ollama or LM Studio.
2. If you pick **Custom**, paste your server's Base URL (for example `https://api.example.com/v1` or `http://localhost:11434/v1` for local Ollama). Trailing slashes and `/chat/completions` are trimmed automatically, and an API key is optional for local `localhost` / `127.0.0.1` servers.
3. Paste your API key for the chosen provider and click **Save Key** (use the eye icon to peek or **Clear** to remove it). Each provider's key is stored separately in your browser's local storage and is never written into your world database, synced to the cloud, or saved in backups.
4. When using **NanoGPT**, choose your **Billing Mode** (**Pay-as-you-go** or **Subscription**), optionally leave **Use local dev proxy** off unless developing locally, and click **Check Balance & Usage** to verify your balance or remaining allowance.
5. Under **Default Text Model**, you can type or paste any **Model ID** directly (helpful if a provider's model list is unavailable from the browser), or click **Refresh Models** to search and pick from the provider's list. This model powers AI Wands, Play Mode, Living Memory, and Gap-Spotter's *Collide these*.
6. Under **Image Provider & Catalog**, choose your image backend independently of your text provider: **NanoGPT** (Pay-as-you-go or Subscription), **OpenRouter** (uses paid credits — no free-tier image models), or **Off (Disabled)**. If your image provider differs from your text provider, a separate API key box appears right there; otherwise it reuses the key you saved above. Type a model ID directly or click **Browse Image Models** — **Generate Base Map (From Scratch)** can use any model in the list, while **Render Sketch** uses models tagged **Img2Img** (*image-to-image*, which turns an existing sketch into finished art).

### Step 3: Create Your First World
Every map, Wiki entry, timeline, and Play session belongs to a **World**. You can create your first world right on the **Atlas** welcome screen (just type a name and click **Create World & Start Mapping**), or click **New World** / **+** in the top bar (or in Wiki/Play empty states).
- **World Name (Required):** This is all you need to get started. Creating a world automatically sets up its protected **Main Canon** timeline branch.
- **Setting Pack (Optional — Defaults to Neutral):** Choose **Neutral**, **Fantasy / Medieval**, or **Modern / Urban** when creating or editing a world. Setting Packs tailor your world's suggested visual skin (still overridable), initial **Procedural Map Studio** generator (*Terrain* or *City Grid*) and AI Map style presets, map label wording, stamp picker order, and example placeholders—without ever hiding tools from other genres, so crossover worlds can still use everything.
- **Genre & Tone and Tagline (Optional):** High-level flavor (for example, *"Gaslamp noir fantasy, melancholy"* or *"Contemporary thriller"*), tucked inside **Optional Details & Custom Calendar** when creating a new world (or visible anytime when you click **Edit** next to the world selector).
- **World Spine (Optional):** A short 1-to-2 page cheat sheet of your world's core rules, magic/tech limits, major eras, and central conflicts. Every AI Wand and Play session receives this Spine so the AI stays faithful to your setting's bedrock rules.
- **Art Style Prompt (Optional):** A reusable visual style line (for example, *"Painterly oil illustration, muted copper and slate palette"*) automatically prepended to portraits and rendered maps in this world.
- **Custom Calendar (Optional):** Set your **Epoch / Era Label**, **Days per Week** (1–30), and add, rename, or remove **Months** with custom day counts.
- **Deleting a World:** Open **Edit** next to the world switcher in the top bar, scroll to the bottom, and click **Delete World** → **Confirm Delete**. (This permanently removes the world and its exclusive local media from your device.)

---

## 4. Where to Start, End-to-End Workflows & Quick "Where Do I Find That?" Guide

The easiest way to burn out in a worldbuilding tool is treating it like homework—trying to fill in every single field before having any fun. Instead, follow the natural rhythm World Weaver is built for: **World → Map → People & History → Lore & Tension → Play → Grow.**

### How It All Fits Together (Complete End-to-End Workflow)

Once you have a map on screen, what do you actually do next? World Weaver supports two complete end-to-end loops—a **100% Offline / Zero-Key Path** and an **Optional AI-Assisted Path**—and you can mix and match them freely at any point.

### Path A: Pure Offline / Zero-Key Worldbuilding (No API Key Needed)
1. **Create Your World & Setting Pack:** Name your world and pick a **Setting Pack** (*Neutral*, *Fantasy / Medieval*, or *Modern / Urban*) so maps, stamps, names, sparks, and history events match your genre from minute one.
2. **Generate a Map & Edit Places, Regions & Pins (Atlas):** Open the **All Maps** hub and click **Generate Procedural Map** to launch the **Procedural Map Studio** (**Terrain** or **City Grid**), tweak sliders or sculpt coastlines, and save. Click any generated **Place**, **Road**, or **Region** interior right on the map to rename it, reshape corners, connect roads, or **Promote to Wiki** (stays one clean marker with a green Wiki-linked ring—no duplicate pin!). Use regular **Pins** for custom overlays and nested child-map links, **Crop Region** for nested child maps, **`Delete` / `Backspace`** to remove selected vector items, and **Undo / Redo** (`Ctrl/Cmd + Z` / `Ctrl/Cmd + Shift + Z`) anytime.
3. **Kickstart Your Cast & History (Chronicle → Simulate History):** Open **Chronicle** and click **Simulate History**. Check **Seed starter cast if empty** (if your world is brand new), choose a span (`+10` to `+200` years) and intensity, and click **Roll History**. Review the linked causal events, character lifespans, relationship shifts, and optional Competing Truths in the **Proposal Sheet**, then click **Apply** to populate your timeline and cast in one click.
4. **Build Bloodlines & Org Charts (Chronicle → Relations → Generate Tree):** Switch to **Relations** (or **Family & Bloodlines** / **Diplomacy Web**) and click **Generate Tree** to draft a multi-generation royal family, noble house, or 2–4 tier faction hierarchy anchored to an existing character or faction—again reviewed cleanly in the **Proposal Sheet**.
5. **Flesh Out Your Lore (Wiki & Notebook):** Open your new **Wiki** entries and fill in 1–2 sentence **Index Card Summaries**, weave `[[Entity Name]]` wikilinks between people and places, roll cohesive names with the inline dice icon, and open **Name Style / Culture** on key Factions or Locations (paste 8–50 example names → **Train Style**) so every linked character inherits that culture's naming feel. Pull out the **Notebook** (`Ctrl/Cmd + /`) anytime to roll non-repeating **Shuffle-Bag Sparks** (with **Bind to World Canon** ON to weave your real `[[Entity Name]]` links into prompts), draw **Action/Theme** or **Desc/Focus** oracle pairs, or batch-roll names in **Name Roller**, then click **Promote Spark →** or **Wiki →**.
6. **Add Unreliable History & Drama (Competing Truth & Gap-Spotter):** Click **Generate Perspectives** on any Wiki entry (or the eye icon on any Chronicle event) to draft offline *Objective Fact*, *Faction Propaganda*, *Regional Rumor*, and *Character Secret* claims via the **Proposal Sheet**. Then check **Chronicle → Relations → Unconnected Pairs (Gap-Spotter)** and click **Roll Tension** to turn unlinked characters and factions into asymmetric `-100..+100` rivalries, alliances, or debts.
7. **Track Canon & Explore "What-If" Branches:** Move Wiki entries from `stub → spark → draft → canon → retired`, scrub dates in **Chronicle** to watch your **Atlas** change over time, or fork a **Timeline Branch** to test an alternate outcome without touching **Main Canon**.

### Path B: Optional AI-Assisted & Live Play Workflow
1. **Connect Your Keys (Settings):** Add a **Text / Chat Provider** key (NanoGPT, OpenRouter, OpenAI, Google Gemini, or local Ollama/LM Studio) and—if you want portraits or painted maps—an **Image Provider** (**NanoGPT** or **OpenRouter**).
2. **Draft Prose & Subtext (Universal AI Wand):** Click **Wand** anywhere in the **Wiki** (`Create New`, `Edit Current`, or `Base On…`) to expand entries, spin up rival factions, or polish lore—always reviewing every change in the **Proposal Sheet** first.
3. **Illustrate Characters & Maps (Art Studio & AI Render):** Click **Art** on any Wiki entry to generate portraits automatically plumbed with your world's **Art Style Prompt** and visual fields. In **Atlas**, optionally open **AI Render** to shift a procedural map or rough sketch into a painted, parchment, or illustrated style.
4. **Step Inside Your World (Atlas → Drop In → Play Mode):** Click any pin (or linked Region) on your **Atlas** and hit **Drop In** (or open **Play → Drop In**), pick a date, mood, persona, and cast, and play a live scene. The **4D Drop-In Slicer** automatically loads your World Spine, nearby landmarks, 1-hop Index Cards, active relationships, and **Librarian Lookup** while blocking future events and unshared secrets. Use **Scene Moods**, **Swipes**, **Rewrite**, **Paths**, and **Living Memory v2** as the story unfolds.
5. **Close the Loop (Extract Canon → Proposal Sheet):** When a scene wraps up, click **Extract Canon** in Play Mode. World Weaver proposes new characters, events, relationship shifts, and perspectives in the **Proposal Sheet**; everything you accept flows straight back into your **Wiki**, **Chronicle**, and **Atlas**.

### How Every Section Connects (Cross-Section Cheat Sheet)

| Starting Point | Action You Take | Where It Flows Next |
| :--- | :--- | :--- |
| **Atlas Pin / Region** | Link to Wiki Entry / Child Map | Opens **Wiki** entry or nested child **Atlas** map; hovering shows the Wiki Index Card summary. |
| **Atlas Pin / Region** | Click **Drop In** | Opens **Play Mode** pre-anchored to that exact map, pin, date, and timeline branch. |
| **Play Mode** | Click **Extract Canon** | Opens **Proposal Sheet** → commits new/edited entries, events, relations, and perspectives into **Wiki** & **Chronicle**. |
| **Chronicle** | Drag **Scrub Date** → **Open Atlas at Date** | Filters **Atlas** pins, borders, and routes to that exact historical moment. |
| **Chronicle** | Click **Simulate History** or **Generate Tree** | Opens **Proposal Sheet** → populates **Wiki** cast, **Chronicle** events, **Relations**, and **Perspectives**. |
| **Wiki** | Train **Name Style / Culture** on a Faction/Location | Automatically shapes inline dice rolls on linked **Wiki** entries and appears in **Notebook → Name Roller**. |
| **Notebook (`Ctrl/Cmd + /`)** | **Roll Spark** (**Bind to World Canon**) → **Promote Spark →** | Reads live active-branch **Wiki** entries as `[[wikilinks]]` and saves the promoted spark back into **Wiki**. |
| **Timeline Branch** | Fork in **Chronicle → Branches** | Isolates all **Atlas**, **Wiki**, **Chronicle**, **Relations**, and **Play** edits until you review the diff and **Confirm Merge**. |

### Lost? Quick "Where Do I Find That?" Table

| If You Want To… | Go Here |
| :--- | :--- |
| Rename your world, switch **Setting Pack**, edit **World Spine / Art Style / Calendar**, or delete a world | Top bar → **Edit** next to the World dropdown |
| Switch to or return from an alternate **"What-If" timeline** | Top bar → **Branch** dropdown (or **Chronicle → Branches**) |
| Fork, diff, merge, archive, or delete a timeline branch | **Chronicle → Branches** button |
| Generate an offline **Terrain** or **City Grid** map, crop a nested child map, or polish with AI | **Atlas** (**All Maps** → **Generate Procedural Map** / **Studio** / **Edit Terrain · Edit City** / **AI Render**) |
| Change map title, parent map, map scale/units, or base image | **Atlas → Layers → Map Settings** (or **Settings** on the map card in **All Maps**) |
| Roll offline names, non-repeating sparks, or `Action/Theme` oracle pairs from any screen | Top bar → **Notebook** (`Ctrl/Cmd + /`) |
| Train a custom naming culture for a faction or region | **Wiki** (open any Faction or Location → **Name Style / Culture**) |
| Set up a playable character (**Player Persona**) or import/export a `.png`/`.json` card | **Wiki** (type `Player Persona` or upload icon in sidebar) |
| Record or auto-generate secrets, rumors, or competing beliefs | **Wiki → Competing Truth & Perspectives** (**Generate Perspectives**) or eye icon on any **Chronicle** event |
| Simulate decades of offline history with mortality & causal chains | **Chronicle → Timeline → Simulate History** |
| Generate an offline family bloodline or org hierarchy tree | **Chronicle → Relations → Generate Tree** |
| Map `-100..+100` diplomacy scores or brainstorm missing ties (**Roll Tension** / *Collide these*) | **Chronicle → Relations** (or the **Relationships** panel inside any Wiki entry) |
| Jump to a roleplay scene at a specific place and historical date | **Atlas** (click a pin or Region → **Drop In**) or **Play → Drop In** |
| Change colors, light/dark mode, text size, AI providers/keys/models, export `.ww-backup`, or run Cloud Sync | **Settings** |

---

## 5. The Wiki: Building Your World Bible

The **Wiki** is your encyclopedia for everything in your world. Every entry has an **Entity Type** and a **Status** so half-baked sparks stay cleanly separated from established canon.

### The 9 Entity Types & Custom Templates
Each type gives you tailored template fields when editing (plus custom visual fields that automatically feed into the Art Generator):
- **Character** (`character`): Appearance, Personality, Goals & Motivations, Voice & Speech, Backstory, Visual Prompt Notes.
- **Player Persona** (`persona`): Appearance, Mannerisms, Background, Visual Prompt Notes. Entries of this type automatically mark you as a playable persona in Play Mode's **Drop-In** picker.
- **Location** (`location`): Atmosphere & Mood, Architecture & Layout, Climate & Terrain, Notable Landmarks, Visual Prompt Notes.
- **Faction** (`faction`): Ideology & Creed, Leadership & Structure, Territory & Strongholds, Symbols & Colors, Visual Prompt Notes.
- **Item / Relic** (`item`): Appearance, Origin & Maker, Properties & Lore, Visual Prompt Notes.
- **Species** (`species`): Anatomy & Traits, Native Habitat, Culture & Society, Lifespan & Cycle, Visual Prompt Notes.
- **Religion / Creed** (`religion`): Deities / Revered Figures, Core Tenets, Rituals & Festivals, Sacred Symbols, Visual Prompt Notes.
- **Concept / Lore** (`concept`): Overview, Laws & Mechanics, Cultural Implications, Visual Prompt Notes.
- **Stub** (`stub`): Quick Notes (lightweight placeholder created from wikilinks or Search).

### Status Stages & Sidebar Filtering
Click the status pills right beneath any entry's title to move it along its lifecycle:
- `stub` (quick placeholder) → `spark` (rough idea) → `draft` (work in progress) → `canon` (established lore) → `retired` (archived/historical).
- Use the left sidebar to **Filter entries…** by text, click a type chip (`All`, `character`, `persona`, `location`, etc.), or filter by **Status** stage.
- When viewing a forked timeline branch, entries display **Modified in this branch** or **Branch-only** badges so you always know what differs from Main Canon.

### Offline Name Roller & Spark Oracle in the Wiki (Zero AI)
You don't need an AI key to beat a blank page in the Wiki:
- **Inline Name Roll:** While editing any Wiki entry, click the subtle dice icon inside the **Name** input to instantly roll a cohesive name tailored to your world's **Setting Pack** and entry type (`Character`/`Persona` → Person, `Location` → Place, `Faction` → Faction, `Item` → Vessel / Item). If the entry is linked to a Faction or Location with a custom trained **Name Style / Culture**, it automatically uses that culture's naming rules!
- **Custom Culture Training ("Name Style / Culture"):** Open any **Faction** or **Location** entry and scroll to **Name Style / Culture → Configure**. Pick any of the **13 built-in linguistic profiles** (8 Fantasy/Historical + 5 Modern/Urban including **Vintage English 1886–1930**, enriched by `184.4 KB` of lazy-loaded offline SSA, 2010 Census, CC0 `dariusk/corpora`, GeoNames, street & USGS GNIS seed packs) as its default, **or** paste 8–50 example names (one per line or comma-separated) and click **Train Style** to build an offline naming model unique to that faction or region. Preview 5 sample rolls immediately, or click **Reset to Default** anytime. Trained cultures inherit automatically onto linked Wiki entries, appear in the Notebook **Name Roller**, and sync/back up with your world.
- **Roll Offline Spark:** Click **Roll Offline Spark** on the Wiki empty state (or **Spark** next to **Wand** in the left sidebar) to generate a complete zero-AI character, location, conflict, or artifact prompt drawn from your world's persistent Shuffle-Bag deck. When your world has entries on the active branch, it automatically weaves in live `[[Entity Name]]` links and saves the result immediately as a new `spark` Wiki entry.

### Index Card Summary, Wikilinks, Hover Tooltips & Backlinks
- **Index Card Summary:** Write 1 to 2 crisp sentences here. World Weaver uses this summary for hover tooltips and feeds it to Play Mode's AI context so it stays fast and focused without bloating prompts.
- **Wikilinks:** While writing in **Summary**, **Lore & Notes**, or any template field, wrap another entry's name (or alias) in double brackets—such as `[[Ironhold]]` or `[[Ironhold|the northern fortress]]`.
- **Hover & Click:** In read mode, hovering over a wikilink shows a tooltip with the target entry's type, status, and summary; clicking jumps straight to it.
- **1-Click Stub Creation:** If you link to a name that does not exist yet, it renders as a dashed `+ Name` chip. Click it to create a **Stub** entry in one click without breaking your flow.
- **Backlinks:** At the bottom of every Wiki entry, **Backlinks** lists every other entry that links to it.

### Importing & Exporting Character Cards (SillyTavern / Anima)
World Weaver supports standard **SillyTavern / Anima Character Card v2** files in both `.json` and `.png` formats:
- **Import:** Click the **Upload** icon button next to **Wand** in the Wiki sidebar and select a `.json` or `.png` card. World Weaver imports the character (or Persona if tagged `persona`) at `draft` status, maps its personality, scenario, first message, example speech, and creator notes, and—for `.png` cards—automatically saves the embedded portrait into your local media library.
- **Export:** Open any **Character** or **Player Persona** entry and click **JSON** or **PNG** in the top-right action bar to download a v2 card (embedding the entry's current PNG portrait if one is set).

### Built-In Art Studio & Art History
Open any Wiki entry and click **Art** to open **Generate Art**, or click the **History** (clock) icon to open **Art History**:
- **Context-Plumbed Prompt:** **Generate Art** automatically builds an editable prompt combining your world's **Art Style Prompt**, the entry's name, type, summary, and visual fields (such as Appearance, Architecture, Symbols, or Visual Prompt Notes).
- **Model Filters & Safety:** Filter to **Subscription-only** image models if desired. Selecting a pay-as-you-go paid model shows a warning badge and always asks for confirmation before spending credits.
- **Save & Reuse:** Check **Set as entry portrait when finished** to attach the image directly to the entry. All generated images and WebP thumbnails save locally in your world's media library.
- **Art History:** Browse every portrait and illustration generated in the current world, click **Use Portrait** to swap an entry's portrait, or click the trash icon to delete unused images. Images still referenced by any Wiki entry or map are protected from accidental deletion until replaced or cleared.

---

## 6. Universal AI Wands & The Proposal Sheet

You never have to stare at a blank page. Click **Wand** (in the Wiki sidebar or on an open entry) to summon the **Universal AI Wand** in any of three modes:
- **Create New:** Choose an **Entry Type to Create**, describe what you want in plain English (for example, *"A weathered lighthouse keeper who trades bottled fog for forgotten memories"*), and click **Draft Proposal**. You can even ask for several related entries at once.
- **Edit Current:** Open an entry first, then click **Wand** on that entry (or switch to the **Edit Current** tab). Ask the Wand to expand, sharpen, or revise it; untouched fields, tags, and aliases are preserved automatically.
- **Base On…:** Pick an existing entry from the **Inspire / Base On Entry** dropdown, choose the new entry type you want to create, and tell the Wand how it connects (for example, *"Create a rival faction that broke away from them a century ago"*).

### Reviewing Everything in the Proposal Sheet
Every Wand generation—and every post-session canon extraction from Play Mode—opens in the **Proposal Sheet** before touching your database:
- Each proposed item is labeled (**New Entry**, **Edit Entry**, **New Event**, **New Relation**, **Update Relation**, or **New Perspective**) and shows its status (`pending`, `accepted`, `edited`, or `rejected`).
- Click **Accept**, **Edit** (to tweak names, summaries, lore, dates, scores, or confidence levels inline before saving), or **Reject** on each card individually—or click **Accept All Pending** at the bottom.
- Nothing is saved until you click **Apply**. Clicking **Cancel** or pressing `Escape` leaves your world untouched.

---

## 7. Competing Truth & Perspectives

In living worlds, people disagree—and factions lie. Scroll below any Wiki entry's main card to find **Competing Truth & Perspectives** and click **Add Perspective**—or click **Generate Perspectives** (and the eye icon on any event in **Chronicle**) to auto-generate a balanced set of offline, zero-AI competing claims (*Objective Fact*, *Faction Propaganda*, *Regional Rumor*, and *Character Secret*) anchored to your world's real factions and characters. Every generated claim opens in the **Proposal Sheet** so you can edit, accept, or reject each one before saving:
- **Perspective Kind:** Tag who holds the claim: **Objective Truth** (what actually happened), **Faction View** (official doctrine or guild teaching), **Regional Lore** (local folklore), or **Character Belief** (one person's personal view or secret).
- **Confidence Level:** Mark each claim as `fact`, `belief`, `rumor`, `propaganda`, or `secret`.
- **Held By:** For Faction, Regional, or Character perspectives, optionally link the specific Wiki entry (faction, location, or character) that holds that view.
- **Claim Summary & Details:** Summarize the claim in one punchy line plus optional supporting details.

### How Play Mode Enforces Perspectives
When you launch a **Play Mode** scene, World Weaver enforces strict visibility rules so AI characters never blurt out things they could not possibly know:
- **Objective Truth (`fact`, `belief`, `rumor`, `propaganda`)** is visible to the scene.
- **Objective Secrets (`secret` with Objective Truth)** are never leaked into Play Mode.
- **Character, Faction, and Regional Perspectives (including `secret` claims)** are only shared with the scene if that character is in the active cast/persona, a cast member belongs to that faction (via an **Organization / Guild** relationship link), or the scene takes place at that location!
- *(Note: The underlying database also supports date bounds on perspectives for historical era gating in Play Mode, while the Wiki Perspectives panel currently lets you create and delete perspective type, holder, confidence, summary, and details.)*

---

## 8. The Atlas: Procedural Map Studio, Stylus Drawing & Optional AI Art

The **Atlas** lets you generate instant, high-resolution landmasses or city grids completely offline—or bring in uploaded map art, blank sketch canvases, or optional AI-painted maps—and turn them into interactive, multi-layered worlds tuned for mouse/keyboard, touchscreens, and tablet styluses.

### Offline Procedural Map Studio (Terrain & City Grid — Zero AI Required)
Click **Generate Procedural Map** on an empty world, choose the **Studio** tab inside **New Map**, or click **Studio** (or **Edit Terrain / Edit City** on a saved procedural map) in the Atlas header to open the full-screen **Procedural Map Studio**. Use the top-level **`Terrain` | `City Grid`** switcher to pick your generator—World Weaver automatically selects the best starting mode from your world's **Setting Pack** (*Modern* → City Grid, *Fantasy/Neutral* → Terrain), and you can switch freely anytime:
- **Full-Screen Live Preview:** Drag to pan and scroll or pinch to zoom while adjusting controls. Sliders stay responsive and bake to crisp `2048px`-class images (`2048×1280` Landscape, `2048×2048` Square, `1536×2048` Portrait) so Atlas panning stays silky-smooth at 60 FPS. Collapse or expand the side panel (or bottom drawer on mobile/tablet) anytime for maximum map view.
- **Dynamic Scale Bar:** A cartographic scale bar in the bottom-left corner updates live with your zoom level and map scale (new maps default to **`mi`**, with `km` and other units selectable).
- **Terrain Mode:**
  - **7 Landmass Templates & Seed Reroll:** Pick from **Island**, **Volcano Island**, **Continents**, **Archipelago**, **Peninsula**, **Inland Sea**, or **Twin Continents**, and type any **World Seed** or click the dice button to reroll instantly.
  - **5 Core Terrain Sliders:** Drag **Sea Level**, **Roughness**, **Mountains**, **Moisture**, and **Rivers** (real downhill flow from high peaks to the sea) with instant live redraw.
  - **5 Built-In Offline Cartography Styles:** Switch between **Parchment & Ink**, **Biome Atlas**, **B&W Line Art**, **Topographic**, and **Tactical Blueprint**.
  - **Interactive Vector World Layer (Default ON):** Toggle **Include Vector Settlements, Roads & Names** before saving to automatically populate your new terrain map with clickable capitals, coastal ports, cities, towns, villages, ruins, peaks, named rivers, roads, and translucent realm borders. All vector elements stay razor-sharp at high zoom and automatically reveal more detail as you zoom in relative to fit-to-screen (**Overview `< 1.25×`**: realms, capitals & major landmarks; **Mid Zoom `1.25×–2.2×`**: cities, ports & roads; **Close Zoom `≥ 2.2×`**: towns, villages & ruins). Click any generated place in **Browse** mode to rename it inline, add lore notes, **Connect Road**, **Promote to Wiki** (stays one clean marker with a subtle green Wiki-linked ring—no duplicate pin!), link an existing Wiki entry, **Drop In** to Play Mode, or remove it (`Delete` / `Backspace`). Use the quick **Vector** chip or the **Layers** popover to toggle *Borders*, *Rivers & Roads*, *Settlements*, and *Labels*.
  - **Guided Sculpt Brushes, Hand Pan & Tablet Support:** Switch to **Sculpt Brushes** to shape the map with **Raise Land**, **Carve Water**, **Raise Peak**, and **Paint Forest**, or **Hand / Pan** to move around safely. Fine-tune brush size down to ~1 grid cell, toggle **Soft Edge / Hard Edge**, and enable **Pen only** on tablets. On desktop, right-click drag, middle-click drag, or `Space` + drag pans cleanly without leaving stray marks.
  - **Nested / Cropped Child Regions:** Why create a cropped child region instead of just zooming in on your world map? Because zooming deep into a continent image eventually gets blurry, whereas a **Cropped Child Region** re-evaluates the exact same underlying geography at full `2048px` detail for crisp local bays, islands, and valleys—linked cleanly to the parent map via breadcrumbs. Click **Crop Region** in the top bar, drag a rectangle over the area you want, and click **Create Nested Region Map** (if you change your mind before saving, **Restore Parent** returns you to your unsaved parent draft without losing work). To prevent a child map's coastlines from drifting out of sync with its parent, global terrain controls (template, seed, and terrain sliders) start locked (**Locked to match parent map**), while **Cartography Style** and **Title** stay freely editable. If you intentionally want to reshape the child region independently, click **Unlock Terrain** (*Detached from parent terrain*)—and click **Re-lock** anytime to protect it again.
- **City Grid Mode (Modern / Urban):**
  - **4 Urban Templates:** **Coastal City** (waterfront bay), **River City** (winding river with bridges), **Grid Metro** (dense inland grid), and **Island City** (harbor & island districts linked by bridges).
  - **4 Sliders:** **Density**, **Grid Regularity** (strict grid vs. organic curved streets), **Waterfront**, and **Green Space** (parks & plazas).
  - **3 Built-In Styles (zero baked text):** **Clean Roadmap**, **Dark Metro**, and **Blueprint Urban**—with live vector districts clustered around dry city blocks (no flat stripes across water), continuous arterial streets and softly blended bridges visible right at Overview zoom, crisp street names when zoomed in, and clickable urban landmarks. (Highways and stray diagonal roads are cleanly removed so grids stay calm and readable.)
- **Save & Edit Anytime:** Enter a title and click **Create as New Map** or **Apply as Base Image** (non-destructive—your previous map image stays in the Map Library). World Weaver remembers your generator mode, seed, sliders, sculpt edits, and cropped region bounds so clicking **Edit Terrain / Edit City** later picks up right where you left off.

### Navigating the "All Maps" Hub
Opening **Atlas** without a specific map link now lands on your **All Maps** card grid:
- Every map card shows its **preview thumbnail** (or a subtle icon for blank maps), **map type badge** (*Terrain*, *City*, *Uploaded*, or *Blank*), **scale** (such as `1,200 mi`), **quick counts** (pins, vector places, and child maps), and a **`Child of <Parent>`** label when nested.
- Click a card's thumbnail or title to open the map. Use the card buttons to jump straight into **Studio** (for procedural maps), open **Settings** (rename, reparent, adjust scale, or swap base image), or **Delete** with inline confirmation (deleting removes the map and any unreferenced base image).
- Use the hub header's **+ New Map** and **Generate Procedural Map** buttons to add maps, or use the **search box and type filters** (*All*, *Terrain*, *City*, *Uploaded*) once you have more than one map.
- Inside any open map, click **`← All Maps`** on the far left of the header to return to the grid. Use the clickable **parent → child breadcrumbs** beside it to jump up to a parent map.

### Creating, Nesting & Configuring Maps
Click **+ New Map** on the **All Maps** hub (or **Map Settings** on a map card or inside the **Layers** popover on an open map):
- **Map Title & Parent Map:** Name your map and optionally pick a **Parent Map** to nest it inside a larger world or continent map (cycle protection prevents circular links).
- **Full Map Width (for Ruler):** Enter how wide the full map is and choose a unit (**`mi`** default for new maps, plus `km`, `leagues`, `days`, `m`, or `ft`). The **Ruler** tool uses this scale—adjusted accurately for your map's aspect ratio—to calculate travel distances.
- **Base Cartography (5 choices):** Choose **Studio** (open the offline Procedural Map Studio for Terrain or City Grid maps), **Upload** (pick a `PNG`, `JPG`, `WebP`, or `SVG` image from your device, stored privately in your browser's local file storage with a thumbnail), **Library** (reuse any map image already stored in this world without uploading duplicates), **Blank** (start with a clean cartographic grid in **Landscape 1600×1000**, **Square 2000×2000**, or **Portrait 1200×1600**—shows a subtle dismissible hint with an **Open Studio** button until you draw or dismiss it), or **AI Map** (jump straight into optional AI map generation).

### Nesting, Breadcrumbs & Pin Popovers
- Use the **Pin** tool in the bottom dock and click/tap anywhere on the map to drop a pin. Atlas automatically switches back to **Browse** and opens the **Map Pin** popover.
- Inside the **Map Pin** popover (*Custom overlay & child-map link*), set a **Label**, choose from **12 Pin Icons** (pin, city, castle, landmark, mountain, trees, anchor, compass, flag, star, flame, skull), pick a **Zoom Tier** (**Always**, **Overview**, **Mid Zoom**, or **Close Zoom**), assign a **Layer**, link a **Wiki Entry**, link a **Child Map**, and optionally set **Valid From / Valid To** date numbers so the pin appears only during certain historical periods. Click **Save Pin** when done (or the trash icon to delete).
- **Desktop Hover Tooltips:** On desktop, hover over any pin to peek at its label, type, status badge, and 2-sentence Wiki Index Card summary without even clicking to open the popover.
- **Quick Actions on Any Selected Pin:** At the top of the Pin Popover you can click **Drop In** (start a Play scene right at that pin), **Open Child Map** (pins linked to child maps show a small dot badge—you can also double-click the pin), **Open in Wiki** (also triggered by double-clicking if there is no child map), or **Chronicle** (view timeline events for that map/entry).
- When viewing a nested child map, **Breadcrumbs** in the Atlas header let you jump back up to parent maps in one click.

### Layers, Zoom Tiers, Eras & Timeline Sync
- **Quick Vector Controls (Places vs. Pins):** When a map includes an interactive vector layer, a compact strip right beneath the Atlas header shows **`Vector`** (toggle all vector layers on/off) and **`Add Place`** (click anywhere on the map to drop a new vector place inside the editable road & region network). Use **Pins** for custom overlays and nested child-map links—when you **Promote to Wiki** on a vector place, it keeps that single clean vector marker with a green ring instead of adding a duplicate pin.
- **Relative Zoom Tiers (Auto vs. All Tiers):** Fit-to-screen always counts as **`1.0×` Overview** (even on large `2048px` maps). Vector elements, pins, stamps, labels, and regions use three clean zoom bands: **`Tier 1 (Always / Overview)`** (`< 1.25×`, plus core City Grid arterials & bridges), **`Tier 2 (Mid Zoom)`** (`1.25×–2.2×`), and **`Tier 3 (Close Zoom)`** (`≥ 2.2×`, including local streets and inline street names). Switch between **Auto** and **All Tiers** inside the **Layers** popover to inspect everything at once while editing.
- Click **Layers** in the Atlas header to open the full Map Layers popover:
  - Every new map starts with four layers: **Pins**, **Borders**, **Routes**, and **Annotations**.
  - Click any layer's eye icon to show or hide it on screen, add custom layers at the bottom (`New layer…` + kind), or delete extra layers (at least one layer must remain, and layers that hold pins/strokes from another branch cannot be deleted from a forked branch).
  - **Map Settings & Clear All Drawings** also live neatly at the bottom of the **Layers** popover to keep the top header uncluttered.
  - **Era Filtering:** Pick an **Era Filter** at the top of the popover to show only layers, pins, and strokes active in that era, or assign an era restriction to an individual layer.
  - **Chronicle Date Filter:** If you clicked **Open Atlas at Date** from Chronicle, a `Date: #` pill appears in the Atlas header filtering pins and drawings to that exact point in time. Click the `×` on the pill to clear it.

### Unified Visual Regions & Legacy Region Cards
- Every generated Terrain realm, City Grid district, and newly drawn **Region** polygon is visible by default beneath pins and labels, with a subtle translucent tint and crisp dashed border.
- Click a region's label **or anywhere inside its polygon** in **Browse** mode to open its unified popover: edit **Name**, **Summary / Notes**, **Border & Tint Color** (8 cartography colors), **LOD Tier**, **Wiki Link / Promote to Wiki / Open in Wiki / Drop In**, click **Edit Shape** to drag corner handles right on the map, or **Delete Region** (`Delete` / `Backspace`, undoable via the Undo toast).
- Legacy hand-drawn `map_strokes` polygons remain fully readable, clickable across their filled interior, and Wiki-linkable through the **Region Card** popover.

### Drawing Tools, Cartography Stamps, Map Labels & Stylus Support
Atlas locks neatly to your viewport height so the bottom drawing dock never scrolls off-screen, and your zoom and pan stay right where you left them when switching tools (only fitting to screen when you switch maps).

**The 9 Bottom Dock Tools:**
- **Browse:** Drag to pan the map; click a **Vector Place** (Wiki-linked places show a subtle green outer ring), **Vector Road** (lights up with a bottom **Road** pill), **Region** interior/label, or **Pin** to inspect/edit it; click a **Stamp** or **Label** to edit its size, color, tilt, zoom tier, or text—and drag it to reposition; click any drawn stroke, route, or ruler to open the **Selected Stroke Pill**. When a **Route**, **Ruler**, or **Region** (**Edit Shape**) is selected in **Browse**, white corner dots appear so you can drag corners to reshape it!
- **Pin:** Tap or click to drop a new map pin.
- **Stamp:** Drop crisp, flat vector symbols on the **Annotations** layer without cluttering your Wiki—choose from **18 stamps** across **Fantasy / Terrain** (*Mountain*, *Peaks*, *Volcano*, *Pine Forest*, *Deciduous Forest*, *Walled City*, *Town*, *Castle*, *Ruins*, *Port*, *Compass Rose*, *Danger*) and **Modern / Urban** (*Building / Tower*, *Transit Hub*, *Airport*, *Park*, *Industrial*, *Hospital*). Stamps automatically sort to match your world's **Setting Pack** (with quick `All / Fantasy / Modern` filter chips), and support **Size** (`S / M / L`), **7 cartography colors**, and **Zoom Tier**.
- **Label:** Place toggleable cartographic text directly on the **Annotations** layer with **3 typography presets** whose wording adapts to your **Setting Pack** (for example, *Ocean / Sea*, *Empire / Region*, *Settlement* for Fantasy; *Water / Bay*, *District / State*, *City / Landmark* for Modern)—plus **Size** (`S / M / L`), **Color**, optional **Tilt** angle, and **Zoom Tier**.
- **Draw:** Smooth freehand sketching (supports stylus pressure on pens).
- **Route:** Multi-point line tool for roads, borders, rivers, and sea lanes.
- **Region:** Enclosed, filled area for kingdoms, forests, or territories. Switch between **Corners** mode (crisp point-by-point or drag-and-release segments with white corner dots) and **Freeform** mode (draw a smooth loop that closes and fills automatically on release), and pick fill opacity (`15%`, `30%`, or `45%`).
- **Ruler:** Multi-point measurement tool that shows live distance at the top of the canvas as you draw, and saves a dashed line with a midpoint distance badge (plus any custom label you add in Browse mode).
- **Eraser:** Tap or swipe across **Draw**, **Route**, **Ruler**, **Stamp**, or **Label** marks to erase them quickly. **Regions** are protected from accidental eraser swipes—delete Regions in **Browse** mode or via **Clear**.

**Style Strip & Finishing Multi-Point Shapes:**
- While **Draw**, **Route**, **Region**, or **Ruler** is active, a floating strip above the dock lets you pick from **7 cartography colors**, **3 line widths** (`2px`, `4px`, `7px`), Region mode/opacity, and **Pen only**.
- To finish a multi-point **Route**, **Corners Region**, or **Ruler**: click **Finish** in the strip, **double-click**, **right-click** on desktop, press `Enter`, or (for Corners Regions) **tap the first white corner dot**.
- Click **Undo** in the dock (or press `Ctrl/Cmd + Z`) to remove the last placed point mid-draft, or undo your last pin, stroke, or vector edit (20-step stack with Undo toast). Click **Redo** (or press `Ctrl/Cmd + Shift + Z` / `Ctrl/Cmd + Y`) to reapply an undone vector edit. Press **`Delete` / `Backspace`** in **Browse** mode to delete a selected vector place (automatically cleaning up connected roads), road, or region—safely ignored while typing in text fields. Press **`Escape`** to cancel placement/road-connect modes or clear selection.
- Open **Layers → Clear All Drawings** (visible whenever strokes exist) and confirm **Clear All** to wipe all drawings on the current map while keeping your base image, vector layer, and pins intact.

**Desktop & Tablet Navigation Tips:**
- **Desktop:** Scroll wheel zooms toward your cursor (or use the `- / 100% / +` zoom controls in the header, clicking the `%` to fit the map to screen). On any drawing or pin tool, **right-click and hold** to drag and pan the map without switching tools (a quick right-click still finishes a multi-point shape or deselects in Browse).
- **Tablet & Stylus:** Use a two-finger pinch to zoom and pan (if the first finger accidentally places a stray point at the start of a pinch, Atlas automatically reverts it). On any drawing or pin tool, **tap and hold briefly (~320ms)** with one finger to pan until you lift. Turn on **Pen only** in the style strip so your stylus draws while single-finger touch always pans cleanly without leaving stray marks.

### Optional AI Art Polish & Map Generation ("AI Render")
If you want to paint over a procedural map or rough sketch—or generate a base map from a text description—click **AI Map** on an empty world, choose the **AI Map** tab in **New Map**, or click **AI Render** in the Atlas header. You can switch cleanly between two modes (when viewing an existing map).

> **Honest Cartography Tip:** For realistic, topographic, or crisp navigable geography, World Weaver's offline **Procedural Map Studio** often beats Img2Img AI (which can hallucinate extra islands or soften coastlines). **AI Render** shines most when you want a bold artistic **style shift**—such as turning a procedural base into a hand-painted fantasy illustration or vintage parchment plate.

**9 Top-Down Map Style Presets (Available in Both Modes):**
- *World Default Style*, *2D Tolkien Parchment / Ink*, *Hand-Drawn Atlas*, *Painted Fantasy*, *Black & White Line Art* (strict monochrome ink with no color washes), *Medieval Political Map* (clean kingdom borders & muted heraldic fills), *Modern / Contemporary Map* (vector streets, roads, parks, and water), *Realistic Top-Down Terrain* (satellite-style elevation & biomes), and *Post-Apocalyptic Survey* (weathered wasteland/ruined zones).

**Text-Free / No Labels (Default ON):**
- Checked by default in both modes. When enabled, World Weaver omits **both** your map title and your world name and uses clean flat-cartography phrasing—preventing models from baking unwanted title banners or garbled lettering onto the map so your real interactive Atlas pins handle naming crisply. Uncheck it only if you explicitly want baked-in lettering.

**Mode 1: Render Sketch / Polish Procedural Map (Img2Img)**
1. Start from any saved **Procedural Map Studio** map or rough sketch. Make sure the layers you want included have their default visibility enabled (hiding every layer excludes all strokes and pins cleanly). Optionally select strokes in **Browse** mode to give them descriptive labels (like `"Dragonspine Mountains"` or `"King's Road"`).
2. Open **AI Render** (defaults to **Render Sketch (Img2Img)** whenever your map has a base image or strokes). World Weaver flattens your base map and visible strokes into a reference image (rulers are excluded) and translates visible stroke labels, layer names, and pin positions into a structured **Cartography Prompt**.
3. Optionally check **Include subtle pin guide dots on sketch** to draw tiny unlabeled dots at visible pin positions so tight renders keep settlements and landmarks aligned with your pins.
4. Pick a **Map Style Preset**, **Sketch Adherence** (*Tight to sketch*, *Balanced*, or *Creative polish*), and an **Img2Img**-compatible **Image Model**, then click **Render Sketch**.

**Mode 2: From Scratch (Text-to-Image)**
1. Describe your geography in plain English (for example, *"Island archipelago with a central volcano, dense pine forests in the north, and two sheltered coastal bays"*).
2. Choose a **Map Scale** (*World / Planet*, *Continent*, *Region / Kingdom*, *City / District*, or *Dungeon / Site*), **Orientation / Size** (*Landscape*, *Square*, or *Portrait*), and a **Map Style Preset**.
3. Pick **any** text-to-image model from your configured **NanoGPT** or **OpenRouter** catalog (no `Img2Img` restriction applies in From Scratch mode; paid models still ask confirmation).
4. Optionally add **Extra Direction** or edit the prompt directly (**Reset prompt** restores the auto-built version), then click **Generate Map**.

**Fullscreen Inspection, Draft Persistence & Non-Destructive Saving:**
- **Fullscreen Pan/Zoom Lightbox & Before/After Compare:** Click the generated preview image, click the **Reference Sketch (Current Canvas)** thumbnail, or click **Compare** / **Inspect** to open a full-screen pan/zoom lightbox. When both a reference sketch and an AI render exist, switch freely between **AI Render**, **Original**, and **Side-by-Side** tabs to inspect coastlines and details up close before saving.
- **Unsaved Draft Persistence:** If you close **AI Render** to double-check a pin or note and reopen it for the same map, your unsaved AI render and settings are still waiting for you. Click **Discard** anytime to clear the unsaved preview and start fresh.
- **Non-Destructive Saving:** Your original map and sketch are never overwritten. Once satisfied, optionally tweak the **Title** and click **Create as New Map** (creates a sibling map) or **Apply as Base Image** (keeps your old background safely in the Map Library while swapping the current map's background).

---

## 9. The Chronicle: Timelines, Branching & Relationships

The **Chronicle** has two main tabs—**Timeline** and **Relations**—plus the **Branches** manager for alternate histories.

### Timeline Tab: Eras, Parallel Tracks & Date Scrubber
- **Eras (`+ Era`):** Group history into color-coded epochs (such as *Age of Ash* or *First Age*) with a **Start Order**, optional **End Order** (leave blank for ongoing), color dot, and summary. Click any Era card to filter the events below to that era (click again or **Show all eras** to clear). Click the pencil icon on an Era card to edit or delete it.
- **Events (`+ Event`):** Log historical moments with a **Title**, **In-World Date** label (free text like *"14th Bloom, 312"*), numeric **Sort Order** (for chronological sorting and scrubbing), optional **End Order**, **Era**, **Track / Lane** (suggested defaults: `main`, `politics`, `war`, `magic`, `culture`, or type any custom track name), linked **Map Location**, **Summary**, **Chronicle Details**, and **Participants**.
- **Parallel Tracks & Links:** Events stack cleanly inside vertical track lanes (use the track dropdown to filter). Clicking **View on Atlas** on an event jumps straight to its map at that event's date; clicking any participant chip jumps to that entry in the Wiki.
- **Two-Way Date Scrubber:** When you have events on your timeline, drag the **Scrub Date** slider across your history and click **Open Atlas at Date** to view your Atlas filtered to that exact moment. Conversely, clicking **Chronicle** on an Atlas pin opens Chronicle pre-filtered to that map and entry.
- **Simulate History ("Advance Time", 100% Offline):** Click **Simulate History** in the Timeline toolbar to advance your world by `+10`, `+25`, `+50`, `+100`, or `+200` years with zero AI and zero API key. Pick an **Intensity** (*Calm*, *Standard*, or *Volatile*), edit or reroll the **Seed**, optionally check **Seed starter cast if empty** (for brand-new worlds) or **Include Competing Truth perspectives**, and click **Roll History**. Characters marked deceased never act after their death date, and events link together in realistic chains (disputes, skirmishes/audits, settlements, betrayals, and succession crises). Nothing is saved until you review, edit, accept, or reject each item in the **Proposal Sheet**.

### Timeline Branching ("What-If" Timelines)
Click **Branches** at the top of Chronicle to open **Timeline Branches**:
- **Fork a Timeline:** Give your alternate timeline a name, choose **Fork From** (**Main Canon** or any active branch), set **Fork at Date Order** (defaults to your current scrubber position), add an optional **Premise**, and click **Fork Timeline**.
- **Safe Copy-on-Write Isolation:** Inside a forked branch, you can rewrite Wiki entries, kill characters, change relationships, move or delete map pins, redraw borders, and add divergent events or eras without ever touching **Main Canon**.
- **Review Diff & Merge:** Click **Merge** next to an active branch to inspect its **Branch Diff**—showing exact counts and line-by-line items (`added`, `modified`, `deleted`) across entities, eras, events, pins, strokes, relationships, and perspectives. Click **Confirm Merge** to fold those changes back into the parent branch.
- **Archive, Restore & Discard:** Use the archive icon to shelf an active branch without deleting it, the restore icon to bring an archived branch back, or the trash icon (**Discard**) to permanently delete a non-canon branch. **Main Canon** is always protected and cannot be deleted.

### Relations Tab: Diplomacy Web, Family Trees & Gap-Spotter
Switch to **Relations** inside Chronicle (or use the **Relationships** panel directly on any Wiki entry) to connect entries across four sub-tabs: **Diplomacy Web**, **Family & Bloodlines**, **Org & Personal**, and **All**.
- **Asymmetric Sentiment (`-100` to `+100`):** Every relationship tracks two separate directional scores: **A → B** and **B → A**. That way, a faction's `+70` trust toward a secret traitor who holds `-80` hostility in return shows up clearly. Solid and dashed curved edges on the interactive Diplomacy Web reflect each direction's sentiment. Click (or focus with keyboard and press `Enter`/`Space`) any node on the graph to highlight only its connections.
- **Categories & Date Bounds:** Tag relationships as **Diplomacy**, **Family & Bloodline**, **Organization / Guild** (used by Play Mode to figure out which faction perspectives a character knows!), or **Personal**, with optional **Valid From / Valid To** date orders and notes.
- **Family & Bloodlines:** Family links support **Biological** (`bio`), **Half-blood** (`half`), **Adopted** (`adopted`), and **Spouse / Marriage** (`spouse`) tags, organized into *Marriages & Unions* and *Lineage & Kinship* sections.
- **Generate Tree (Offline Bloodline & Org Hierarchy Generator):** Click **Generate Tree** in **Relations**, **Family & Bloodlines**, or **Diplomacy Web** to draft a complete 2–4 generation **Bloodline / Family** tree (with shared house surname, sensible birth/death dates, and realistic or cutthroat sibling drama) or a **2–4 tier Org Hierarchy** tailored to your world's Setting Pack. Optionally pick an existing **Anchor Founder** or **Anchor Faction**, adjust **Size**, **Drama Level**, and **Seed**, and review every drafted entry and relationship inside the **Proposal Sheet** before saving.
- **Gap-Spotter, "Roll Tension" & "Collide these":** Below the graph, **Unconnected Pairs (Gap-Spotter)** highlights characters and factions with no recorded connection yet. Click **Connect** to link them manually, click **Roll Tension** to roll an instant 100% offline dramatic hook matched to your world's Setting Pack (with pre-filled category, role, asymmetric `-100..+100` scores, and notes you can freely edit before saving), or click **Collide these** to let AI draft a custom dynamic.

---

## 10. Play Mode: Drop-In Roleplay & Living Memory

**Play Mode** lets you step into any place and moment in your world for interactive narrative roleplay—no copying and pasting lore into external chat apps.

### Starting a Scene (The 4D Drop-In Slicer)
Click **Drop In** on any Atlas pin, or open **Play** and click **Drop In** / **New Drop-In Scene**:
- **Scene Title & Scene Mood:** Name your scene (or let it auto-title from the chosen pin) and pick one of seven **Scene Moods**: *Balanced*, *Atmospheric*, *Tense*, *Intimate*, *Dramatic*, *Whimsical*, or *Investigative*.
- **Space (Anchor Map & Pin):** Optionally anchor the scene to a map and pin so nearby landmarks and the location's dossier are loaded automatically.
- **Time (Timeline Date Order & Era Jump):** Enter a numeric **Timeline Date Order** (or use **Jump to Era Start** to fill it in) to block all future events, future pins, future relationships, and out-of-era perspectives. Leave it blank to play at the latest state of the active branch.
- **Your Persona & Active Cast:** Pick a **Player Persona** (auto-defaults to your `Player Persona` entry if you have one, or play as **Narrator / Unbound POV**), and select one character/faction for solo play or several for a group scene.
- **Opening Premise:** Optional 1–2 sentence setup shown at the top of the scene.

### How the 4D Slicer & Librarian Work Behind the Scenes
Before every AI turn, World Weaver automatically assembles a compact, spoiler-safe scene packet containing:
- Your **World Spine** and active **Branch**
- Full dossiers for your **Anchor Location**, **Persona**, and **Active Cast**, plus **Nearby Landmarks**
- Up to 12 **Neighborhood Index Cards** (1-hop related characters, factions, locations, and wikilinked entries)
- Recent **History** up to your scene's date, **Active Relationships**, and strictly **Scoped Perspectives** (never leaking future lore or unshared secrets)
- **Librarian Lookup:** Enabled by default inside the Context drawer; before generating a reply, it scans what you just wrote for extra lore terms and retrieves up to 3 relevant Wiki entries that weren't already in the room.

### Playing & Controlling the Scene
- **Left Sessions Sidebar:** Switch between scenes in your active branch, start a new **Drop In**, or delete old sessions (collapses cleanly; overlays on phones).
- **Mood Switcher:** Change the **Scene Mood** dropdown in the scene header anytime as a scene shifts from calm to tense.
- **Reply Roles:** Above the message box, pick **Character** (plus a specific cast speaker if in a group scene), **Narrator** (vivid third-person staging, environment, and reactions), or **Director** (concise out-of-character scene beats and pacing options).
- **Send & Continue:** Press `Enter` (or click **Send**) to post your action and stream a reply, or click **Continue** to let the AI generate the next beat without adding a user message. Click **Stop** anytime to cancel mid-stream.

### Message Actions (Hover or Tap a Message)
- **Swipe:** Generate an alternate take and use the `< 1/2 >` arrows on the message to flip between takes.
- **Rewrite:** Type a short instruction (for example, *"shorter, colder tone"*) to generate a directed alternate take.
- **Edit:** Edit any message's text directly.
- **Path:** Fork a brand-new Play session branching off from that exact message (marked with a **Branched Path** badge) to try a different story choice without losing the original thread.
- **Delete:** Remove a single message.

### Living Memory v2 & Extracting Canon Proposals
Open **Context & Memory** in the Play header to inspect the right-hand drawer (slides over on phones/tablets, docks on wide desktops):
- **Living Memory v2:** Keeps your most recent messages verbatim while silently folding older turns (when **Silent Auto-Fold** is checked, or on demand via **Fold Now**) into structured memory: **Now**, **Session Canon**, **Open Threads**, **Past Episodes**, and **Cast Notes**.
- **4D Scene Slice Readout:** Shows your active Branch, how many future items and hidden secrets/perspectives were blocked from the scene, Active Cast, Neighborhood Index Cards, Scoped Perspectives, and the **Librarian Lookup** toggle.
- **Extract Canon:** Whenever something meaningful happens (or when a scene wraps up), click **Extract Canon** in the header. World Weaver reads your recent transcript and Living Memory, creates proposed updates (new or edited Wiki entries, historical events, relationship shifts, or perspectives), and opens the **Proposal Sheet**. Anything you accept is written straight into your active timeline branch—and if you close the sheet early, **Pending Canon Proposals** stay saved in the Context drawer until you review them.

---

## 11. Settings, Storage Safety, Cloud Sync & Installing the App

### Local-First Storage & Safety Protections
Your worlds are stored directly on your device in a real local database inside your browser's private file storage (no external account or server required), while map images, portraits, and thumbnails are saved once by content hash so duplicates never waste space.
- Under **Settings → Storage & Database Safety**, you can inspect your database status, **Browser Persistent Storage** status (click **Request** if not yet `persisted` so the browser treats your data as protected), **Auto-Wipe Protection** (World Weaver never wipes or falls back to a temporary empty database if a startup hiccup happens), and stored media file count.
- **Multi-Tab Lock:** To stop two browser tabs from corrupting your database at the same time, only one tab can edit at once. A second tab displays **Open in another tab** and unlocks as soon as you close the first tab and click **Retry**.
- **Important Reminder:** Avoid **Incognito / Private mode** if you want to keep what you build. Because data lives in your browser's site storage on your device, clearing your browser's site data for World Weaver will erase local worlds—download a **`.ww-backup` file** below (or set up optional **Cloud Sync**) before clearing browser storage or switching devices.

### Portable Local Backup (`.ww-backup`)
Under **Settings → Storage & Database Safety**, you can save or restore a single offline backup file with no cloud account needed:
1. Click **Export Backup (.ww-backup)** to download `world-weaver-YYYY-MM-DD.ww-backup` containing all of your worlds, timeline branches, Wiki entries, maps, play sessions, Notebook draft, and local artwork/thumbnails.
2. To restore on another device (or after clearing browser storage), click **Import Backup (.ww-backup)** and pick your `.ww-backup` (or `.zip`) file.
3. World Weaver validates the archive first and shows a summary preview (creation date, world/entry/map/media counts, and file size) before changing anything. Click **Confirm Restore** to replace local worlds on this device, or **Cancel** to back out.
4. **What Stays Private on Each Device:** AI provider API keys, sync tokens/passphrases, and appearance/font sizes are never placed inside `.ww-backup` files and are left untouched when you restore.

### Optional Two-Lane Cloud Sync (Cloudflare R2)
If you want to move worlds between your desktop, tablet, and phone, you can connect your own self-hosted Cloudflare R2 sync worker under **Settings → Cloud Sync (Cloudflare R2)**:
1. Paste your **Sync Worker URL** and **Sync Token (Bearer)**.
2. *(Optional)* Check **Encrypt cloud ledger with a passphrase (AES-256-GCM)** and enter a passphrase. Your Worker only ever sees encrypted text—**if you forget this passphrase, your encrypted cloud snapshot cannot be recovered.**
3. Click **Save Sync Settings**, then **Test Connection** to verify the Worker responds.
4. **Strictly Manual Push & Pull:** Sync never runs behind your back. Click **Push to Cloud** to upload changes, or **Pull from Cloud** (with confirmation) to replace local worlds on this device with the cloud snapshot.
5. **Two-Lane Speed:** Lane 1 syncs your structured worlds, branches, Wiki, maps, timelines, relationships, Notebook draft, and Play sessions; Lane 2 syncs map and portrait images separately, uploading or downloading only files that are new or missing.
6. **Conflict Protection:** If another device pushed newer changes since your last sync, World Weaver stops and shows a **Conflict** notice so you can choose **Pull Latest** or **Overwrite Cloud** deliberately.
7. **What Never Syncs:** Your AI provider API keys, Sync Token, encryption passphrase, and per-device UI/reading font sizes stay strictly on each device (use **Clear Credentials** to wipe the sync token and passphrase from a shared device).

### Installing & Updating the App (PWA)
Anyone with the World Weaver link ([https://world-weaver.jakwanwwarren.workers.dev/](https://world-weaver.jakwanwwarren.workers.dev/)) can open it right away—**no Cloudflare account, GitHub account, or developer tools needed**—and install it like a regular app. Open it in Chrome, Edge, or Safari and choose **Install App** (desktop) or **Add to Home Screen** (phone/tablet). Once installed, the app shell loads offline and launches in fullscreen display mode. (If you installed a home-screen shortcut from an earlier version, removing and re-adding it lets Android pick up fullscreen launch.) When a new update is published, a quiet banner invites you to **Reload** when ready.

---

## 12. Troubleshooting & Common Questions

### I see "World Weaver is currently open in another browser tab."
Another tab on the same browser holds the database lock so your edits cannot collide. Close the other World Weaver tab and click **Retry**.

### AI features say I need an API key or model, or fail to respond.
Open **Settings → AI Providers & Models**, confirm the right **Text / Chat Provider** is selected, paste your API key (or check your Custom Base URL), click **Save Key**, and either type a **Model ID** directly or click **Refresh Models** to pick one. If using **NanoGPT**, also verify your **Billing Mode** (`Pay-as-you-go` vs. `Subscription`). If a browser CORS error appears for a third-party provider, check whether that provider permits direct browser calls or try **OpenRouter** / **NanoGPT** / a local server.

### My "Generate Base Map", "Render Sketch", or "Art" model list is empty or shows models as Paid.
Check **Settings → Image Provider & Catalog** to confirm an image provider (**NanoGPT** or **OpenRouter**) is selected with a saved API key. On **NanoGPT**, try unchecking **Subscription-included only** (the model list reloads automatically). On **OpenRouter**, all image models require a paid credit balance (none are free): **Generate Base Map (From Scratch)** and Wiki **Art** can use any text-to-image model, while **Render Sketch (Img2Img)** only enables models tagged **Img2Img**.

### On a tablet, my finger keeps drawing stray lines when I try to zoom or pan.
Turn on **Pen only** in the Atlas style strip so single-finger touch always pans while your stylus draws. Even without **Pen only**, you can **tap and hold briefly (~320ms)** with one finger to pan on any drawing tool, and two-finger pinch-zoom automatically reverts stray first-finger points.

### Why won't the Eraser delete a Region?
**Regions** (kingdom borders and filled territories) are intentionally protected from accidental Eraser swipes. Switch to **Browse**, click the Region to select it, and click **Delete Region** inside its popover (or use **Clear All Drawings** inside the **Layers** popover to clear all drawings on the map).

### I changed or deleted something in a forked branch—did I ruin Main Canon?
No. Every edit and deletion you make in a forked branch is isolated to that branch. Use the **Branch** dropdown in the top bar (or **Return to Main Canon** in the notice banner) to verify Main Canon is intact. Changes only enter the parent branch if you open **Chronicle → Branches**, inspect the diff, and click **Confirm Merge**.

### Why didn't Play Mode mention a secret or a future event I added?
The **4D Drop-In Slicer** is doing its job! Future events, future pins/relationships, objective secrets, and private faction/character/regional secrets held by people not in the scene are deliberately blocked. Open **Context & Memory** in Play Mode to see the exact count of excluded future items and hidden secrets.

### Cloud Sync says "Conflict: Another device pushed newer changes."
Another device pushed a snapshot after your last sync on this device. Under **Settings → Cloud Sync**, choose **Pull Latest** if the cloud copy has the work you want to keep, or **Overwrite Cloud** if this device has the version you want to keep.
