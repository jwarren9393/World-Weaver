import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '..');
const SEEDS_DIR = path.join(ROOT, 'data-seeds');
const NAMES_DIR = path.join(SEEDS_DIR, 'names');
const CORPORA_DIR = path.join(SEEDS_DIR, 'corpora');
const PLACES_DIR = path.join(SEEDS_DIR, 'places');
const STREETS_DIR = path.join(SEEDS_DIR, 'streets');
const TERRAIN_DIR = path.join(SEEDS_DIR, 'terrain');
const BUILDINGS_DIR = path.join(SEEDS_DIR, 'buildings');
const OUT_DIR = path.join(ROOT, 'src', 'modules', 'generators', 'data');

/** Resolve a seed file inside its preferred subfolder with fallback to root data-seeds/. */
function resolveSeedPath(subdir, filename) {
  const preferred = path.join(SEEDS_DIR, subdir, filename);
  if (fs.existsSync(preferred)) return preferred;
  const fallback = path.join(SEEDS_DIR, filename);
  if (fs.existsSync(fallback)) return fallback;
  return preferred;
}

const VINTAGE_FILES = ['yob1886.txt', 'yob1910.txt', 'yob1930.txt'];
const MODERN_FILES = ['yob1965.txt', 'yob1985.txt', 'yob2005.txt', 'yob2025.txt'];
const CENSUS_FILE = 'Names_2010Census.csv';

const VINTAGE_TOP_PER_SEX = 300;
const MODERN_TOP_PER_SEX = 350;
const CENSUS_TOP_SURNAMES = 1800;

const ALPHA_ONLY_RE = /^[A-Za-z]+$/;
const enCompare = new Intl.Collator('en').compare;

/**
 * Known Census surnames beginning with "Mc" that should NOT capitalize the 3rd letter
 * (rare, usually short or non-Scottish roots). Keep conservative so McDonald, McCarthy,
 * McHenry, etc. all format cleanly.
 */
const MC_LOWER_EXCEPTIONS = new Set([]);

/** Clean Title Case for SSA given names. */
function toTitleCaseGiven(raw) {
  const cleaned = String(raw ?? '').trim();
  if (!cleaned) return '';
  return cleaned.charAt(0).toUpperCase() + cleaned.slice(1).toLowerCase();
}

/** Clean Title Case for US Census ALL-CAPS surnames, handling Mc- prefixes cleanly. */
function toTitleCaseSurname(raw) {
  const cleaned = String(raw ?? '').trim().toLowerCase();
  if (!cleaned) return '';
  const base = cleaned.charAt(0).toUpperCase() + cleaned.slice(1);
  if (
    base.startsWith('Mc') &&
    base.length >= 5 &&
    !MC_LOWER_EXCEPTIONS.has(cleaned) &&
    /^[A-Za-z]/.test(base.charAt(2))
  ) {
    return `Mc${base.charAt(2).toUpperCase()}${base.slice(3)}`;
  }
  return base;
}

/**
 * Parse a single SSA `yobYYYY.txt` file (`name,sex,count`).
 * Returns top `limit` male and top `limit` female names sorted by count descending.
 */
function parseSsaYearFile(filePath, limitPerSex) {
  if (!fs.existsSync(filePath)) {
    throw new Error(`Missing SSA seed file: ${filePath}`);
  }
  const text = fs.readFileSync(filePath, 'utf8');
  const males = [];
  const females = [];

  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line) continue;
    const parts = line.split(',');
    if (parts.length < 3) continue;
    const rawName = (parts[0] ?? '').trim();
    const sex = (parts[1] ?? '').trim().toUpperCase();
    const count = Number.parseInt((parts[2] ?? '').trim(), 10);
    if (!rawName || rawName.length < 2 || !ALPHA_ONLY_RE.test(rawName)) continue;
    if (!Number.isFinite(count) || count <= 0) continue;

    const entry = { name: toTitleCaseGiven(rawName), count };
    if (sex === 'M') males.push(entry);
    else if (sex === 'F') females.push(entry);
  }

  males.sort((a, b) => b.count - a.count || enCompare(a.name, b.name));
  females.sort((a, b) => b.count - a.count || enCompare(a.name, b.name));

  return {
    firstMale: males.slice(0, limitPerSex).map((e) => e.name),
    firstFemale: females.slice(0, limitPerSex).map((e) => e.name),
  };
}

function buildSsaPack(filenames, limitPerSex) {
  const maleSeen = new Set();
  const femaleSeen = new Set();
  const firstMale = [];
  const firstFemale = [];

  for (const filename of filenames) {
    const { firstMale: m, firstFemale: f } = parseSsaYearFile(
      resolveSeedPath('names', filename),
      limitPerSex,
    );
    for (const name of m) {
      const key = name.toLowerCase();
      if (maleSeen.has(key)) continue;
      maleSeen.add(key);
      firstMale.push(name);
    }
    for (const name of f) {
      const key = name.toLowerCase();
      if (femaleSeen.has(key)) continue;
      femaleSeen.add(key);
      firstFemale.push(name);
    }
  }

  firstMale.sort((a, b) => enCompare(a, b));
  firstFemale.sort((a, b) => enCompare(a, b));

  return { firstMale, firstFemale };
}

function parseCensusSurnames(filePath, limit) {
  if (!fs.existsSync(filePath)) {
    throw new Error(`Missing Census seed file: ${filePath}`);
  }
  const text = fs.readFileSync(filePath, 'utf8');
  const lines = text.split(/\r?\n/);
  const seen = new Set();
  const rows = [];

  for (let i = 1; i < lines.length; i++) {
    const line = (lines[i] ?? '').trim();
    if (!line) continue;
    const parts = line.split(',');
    if (parts.length < 3) continue;
    const rawName = (parts[0] ?? '').trim().replace(/^"|"$/g, '');
    if (!rawName) continue;
    const upper = rawName.toUpperCase();
    if (upper === 'ALL OTHER NAMES' || upper === 'NAME') continue;
    if (rawName.length < 2 || !ALPHA_ONLY_RE.test(rawName)) continue;

    const rank = Number.parseInt((parts[1] ?? '').trim(), 10);
    const count = Number.parseInt((parts[2] ?? '').trim(), 10);
    if (!Number.isFinite(count) || count <= 0) continue;

    const formatted = toTitleCaseSurname(rawName);
    const key = formatted.toLowerCase();
    if (!formatted || seen.has(key)) continue;
    seen.add(key);
    rows.push({ name: formatted, rank: Number.isFinite(rank) && rank > 0 ? rank : 999999, count });
  }

  // Census CSV is already ordered by rank/count, sort defensively.
  rows.sort((a, b) => b.count - a.count || a.rank - b.rank || enCompare(a.name, b.name));

  return rows.slice(0, limit).map((r) => r.name);
}

function formatBytes(bytes) {
  if (bytes < 1024) return `${bytes} B`;
  return `${(bytes / 1024).toFixed(1)} KB`;
}

function writeMinifiedJson(filename, payload) {
  fs.mkdirSync(OUT_DIR, { recursive: true });
  const target = path.join(OUT_DIR, filename);
  const json = JSON.stringify(payload);
  fs.writeFileSync(target, json, 'utf8');
  return { target, bytes: Buffer.byteLength(json, 'utf8') };
}

// ---------------------------------------------------------------------------
// CC0 dariusk/corpora JSON Ingestion Helpers
// ---------------------------------------------------------------------------

const NUMERIC_ONLY_RE = /^[\d\s.,:/\-+()]+$/;
const HAS_LETTER_RE = /[A-Za-z]/;

function readCorporaJson(filename) {
  const candidates = [
    path.join(CORPORA_DIR, filename),
    path.join(NAMES_DIR, filename),
    path.join(SEEDS_DIR, filename),
  ];
  const target = candidates.find((p) => fs.existsSync(p));
  if (!target) {
    console.warn(`  [warn] Missing optional corpora file: ${filename}`);
    return null;
  }
  return JSON.parse(fs.readFileSync(target, 'utf8'));
}

function cleanToken(raw) {
  if (raw === null || raw === undefined) return '';
  let s = String(raw).replace(/[\r\n\t]+/g, ' ').replace(/\s{2,}/g, ' ').trim();
  // Strip accidental Tracery delimiter chars so packs can never leak #token#
  s = s.replace(/#/g, '');
  if (!s || s.length < 2) return '';
  if (NUMERIC_ONLY_RE.test(s)) return '';
  if (!HAS_LETTER_RE.test(s)) return '';
  return s;
}

/**
 * Clean, deduplicate (case-insensitive), and cap a string list.
 * Optionally uses evenly-spaced sampling when capping so alphabetical files
 * still preserve full A-Z diversity instead of only keeping A-D entries.
 */
function cleanAndCapList(items, limit, options = {}) {
  const { sampleSpread = true, filterFn } = options;
  const seen = new Set();
  const unique = [];

  for (const raw of items) {
    const cleaned = cleanToken(raw);
    if (!cleaned) continue;
    if (filterFn && !filterFn(cleaned)) continue;
    const key = cleaned.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    unique.push(cleaned);
  }

  if (!limit || unique.length <= limit) return unique;
  if (!sampleSpread) return unique.slice(0, limit);

  const sampled = [];
  const step = unique.length / limit;
  for (let i = 0; i < limit; i++) {
    const idx = Math.min(unique.length - 1, Math.floor(i * step));
    sampled.push(unique[idx]);
  }
  return sampled;
}

function buildCorporaNamesPack() {
  const esFirst = readCorporaJson('spanishFirstNames.json');
  const esLast = readCorporaJson('spanishLastNames.json');
  const enPlaces = readCorporaJson('english_towns_cities.json');
  const noPlaces = readCorporaJson('norwegian_cities.json');
  const honorifics = readCorporaJson('englishHonorifics.json');
  const minorPlanets = readCorporaJson('minor_planets.json');
  const launchVehicles = readCorporaJson('launchVehicleList.json');
  const milOps = readCorporaJson('us_mil_operations.json');
  const surveillance = readCorporaJson('mass-surveillance-project-names.json');

  const rawEsFirst = Array.isArray(esFirst?.firstNames) ? esFirst.firstNames : [];
  const rawEsLast = Array.isArray(esLast?.lastNames) ? esLast.lastNames : [];
  const rawEnCities = Array.isArray(enPlaces?.cities) ? enPlaces.cities : [];
  const rawEnTowns = Array.isArray(enPlaces?.towns) ? enPlaces.towns : [];
  const rawNoCities = Array.isArray(noPlaces?.cities)
    ? noPlaces.cities.map((c) => (typeof c === 'string' ? c : c?.city))
    : [];
  const rawHonorifics = Array.isArray(honorifics?.englishHonorifics)
    ? honorifics.englishHonorifics
    : [];

  // Strip catalog numbers like "1 Ceres" -> "Ceres"
  const rawPlanets = Array.isArray(minorPlanets?.minor_planets)
    ? minorPlanets.minor_planets.map((p) => String(p ?? '').replace(/^\d+\s+/, ''))
    : [];

  const rawVehicles = Array.isArray(launchVehicles?.aerospaceCompany)
    ? launchVehicles.aerospaceCompany.flatMap((co) =>
        Array.isArray(co?.rockets) ? co.rockets.map((r) => r?.vehicle) : [],
      )
    : [];

  const rawMilOps = Array.isArray(milOps?.operations) ? milOps.operations : [];
  const rawSurveillance = Array.isArray(surveillance?.projects)
    ? surveillance.projects.map((p) => p?.Name ?? p?.name)
    : [];

  return {
    spanishFirstNames: cleanAndCapList(rawEsFirst, 380, {
      filterFn: (s) => !s.includes(' '),
    }),
    spanishLastNames: cleanAndCapList(rawEsLast, 150),
    englishTownsCities: cleanAndCapList([...rawEnCities, ...rawEnTowns], 300, {
      filterFn: (s) => s.length <= 24 && !s.includes('('),
    }),
    norwegianCities: cleanAndCapList(rawNoCities, 100, {
      filterFn: (s) => s.length <= 24 && !s.includes('('),
    }),
    englishHonorifics: cleanAndCapList(rawHonorifics, 120, {
      filterFn: (s) => s.length <= 24 && !/\./.test(s),
    }),
    minorPlanets: cleanAndCapList(rawPlanets, 260, {
      filterFn: (s) => /^[A-Za-z][A-Za-z'\- ]{2,22}$/.test(s),
    }),
    launchVehicles: cleanAndCapList(rawVehicles, 120, {
      filterFn: (s) => s.length <= 28 && !s.includes('('),
    }),
    milOperations: cleanAndCapList(rawMilOps, 240, {
      filterFn: (s) => s.length >= 4 && s.length <= 28 && !/\b(I{2,}|IV|VI{0,3}|IX|X+)\b/.test(s),
    }),
    surveillanceProjects: cleanAndCapList(rawSurveillance, 60, {
      filterFn: (s) => s.length >= 3 && s.length <= 28 && !s.includes('('),
    }),
  };
}

function buildCorporaWorldPack() {
  const gov = readCorporaJson('governmentForms.json');
  const fam = readCorporaJson('familyRelations.json');
  const geo = readCorporaJson('geographic_features.json');
  const rooms = readCorporaJson('rooms.json');
  const passages = readCorporaJson('passages.json');
  const weather = readCorporaJson('weather_conditions.json');
  const hazards = readCorporaJson('environmental_hazards.json');
  const monsters = readCorporaJson('monsters.json');
  const toxic = readCorporaJson('toxic_chemicals.json');
  const elements = readCorporaJson('elements.json');

  const rawFam = Array.isArray(fam?.familyRelations)
    ? fam.familyRelations.flatMap((r) => [r?.member, r?.inverse])
    : [];
  const rawToxic = [
    ...(Array.isArray(toxic?.gases) ? toxic.gases : []),
    ...(Array.isArray(toxic?.chemicals) ? toxic.chemicals : []),
  ];
  const rawElements = Array.isArray(elements?.elements)
    ? elements.elements.map((e) => e?.name)
    : [];

  return {
    governmentForms: cleanAndCapList(gov?.governmentForms ?? [], 40),
    familyRelations: cleanAndCapList(rawFam, 50),
    geographicFeatures: cleanAndCapList(geo?.entries ?? [], 200, {
      filterFn: (s) => s.length <= 30,
    }),
    rooms: cleanAndCapList(rooms?.rooms ?? [], 120),
    passages: cleanAndCapList(passages?.passages ?? [], 50),
    weatherConditions: cleanAndCapList(weather?.conditions ?? [], 120, {
      filterFn: (s) => s.length <= 34,
    }),
    environmentalHazards: cleanAndCapList(hazards?.entries ?? [], 80, {
      filterFn: (s) => s.length <= 34,
    }),
    monsters: cleanAndCapList(monsters?.names ?? [], 100),
    toxicChemicals: cleanAndCapList(rawToxic, 140, {
      filterFn: (s) => s.length <= 32 && !s.includes('('),
    }),
    elements: cleanAndCapList(rawElements, 120),
  };
}

function buildCorporaItemsPack() {
  const objects = readCorporaJson('objects.json');
  const containers = readCorporaJson('containers.json');
  const clothing = readCorporaJson('clothing.json');
  const weapons = readCorporaJson('premodern_weapons.json');
  const metals = readCorporaJson('metals.json');
  const gemstones = readCorporaJson('gemstones.json');
  const naturalMats = readCorporaJson('natural-materials.json');
  const fictionalMats = readCorporaJson('fictional-materials.json');
  const scents = readCorporaJson('scents.json');

  const rawWeapons = [
    ...(Array.isArray(weapons?.data?.melee) ? weapons.data.melee : []),
    ...(Array.isArray(weapons?.data?.ranged) ? weapons.data.ranged : []),
  ];

  return {
    objects: cleanAndCapList(objects?.objects ?? [], 200, {
      filterFn: (s) => s.length <= 26,
    }),
    containers: cleanAndCapList(containers?.containers ?? [], 60),
    clothing: cleanAndCapList(clothing?.clothes ?? [], 100),
    premodernWeapons: cleanAndCapList(rawWeapons, 80),
    metals: cleanAndCapList(metals?.metals ?? [], 100),
    gemstones: cleanAndCapList(gemstones?.gemstones ?? [], 160, {
      filterFn: (s) => s.length <= 24,
    }),
    naturalMaterials: cleanAndCapList(naturalMats?.['natural materials'] ?? [], 30),
    fictionalMaterials: cleanAndCapList(fictionalMats?.['fictional materials'] ?? [], 140, {
      filterFn: (s) => s.length <= 28,
    }),
    scents: cleanAndCapList(scents?.scent ?? [], 140, {
      filterFn: (s) => s.length <= 26,
    }),
  };
}

function buildCorporaOraclePack() {
  const chars = readCorporaJson('character.json');
  const artifacts = readCorporaJson('artifact.json');
  const events = readCorporaJson('event.json');
  const settings = readCorporaJson('setting.json');
  const tarot = readCorporaJson('tarot_interpretations.json');
  const hexagrams = readCorporaJson('hexagrams.json');
  const proverbs = readCorporaJson('proverbs.json');
  const actions = readCorporaJson('resume_action_words.json');
  const descriptions = readCorporaJson('descriptions.json');
  const adjs = readCorporaJson('adjs.json');
  const nouns = readCorporaJson('nouns.json');

  const extractArchetypes = (arr) =>
    Array.isArray(arr)
      ? arr.flatMap((entry) => [
          entry?.name,
          ...(Array.isArray(entry?.synonyms) ? entry.synonyms : []),
        ])
      : [];

  // Concise tarot omens: "The Fool: freedom, faith, innocence"
  const rawTarot = Array.isArray(tarot?.tarot_interpretations)
    ? tarot.tarot_interpretations.map((card) => {
        const name = cleanToken(card?.name);
        const kws = Array.isArray(card?.keywords)
          ? card.keywords.map(cleanToken).filter(Boolean).slice(0, 3)
          : [];
        if (!name) return '';
        return kws.length > 0 ? `${name}: ${kws.join(', ')}` : name;
      })
    : [];

  // Concise I Ching hexagram titles/themes: "Returning — Thunder regenerates deep within Earth's womb"
  const rawHexagrams =
    hexagrams?.hexagrams && typeof hexagrams.hexagrams === 'object'
      ? Object.values(hexagrams.hexagrams).map((hx) => {
          const def = String(hx?.definition ?? '')
            .replace(/^\d+\.\s*/, '')
            .replace(/\([^)]*\)/g, '')
            .split(';')[0]
            ?.trim();
          const descFirst = String(hx?.description ?? '')
            .split(/[:.]/)[0]
            ?.trim();
          if (!def) return '';
          if (descFirst && descFirst.length <= 60) {
            return `${def} — ${descFirst}`;
          }
          return def;
        })
      : [];

  const rawProverbs = Array.isArray(proverbs?.proverbs)
    ? proverbs.proverbs.flatMap((group) =>
        group && typeof group === 'object'
          ? Object.values(group).flatMap((list) => (Array.isArray(list) ? list : []))
          : [],
      )
    : [];

  return {
    characterArchetypes: cleanAndCapList(extractArchetypes(chars?.characters), 100),
    artifactArchetypes: cleanAndCapList(extractArchetypes(artifacts?.artifacts), 60),
    eventArchetypes: cleanAndCapList(extractArchetypes(events?.events), 80),
    settingArchetypes: cleanAndCapList(extractArchetypes(settings?.settings), 90),
    tarotOmens: cleanAndCapList(rawTarot, 78),
    hexagrams: cleanAndCapList(rawHexagrams, 64),
    proverbs: cleanAndCapList(rawProverbs, 180, {
      filterFn: (s) => s.length >= 12 && s.length <= 90,
    }),
    actionWords: cleanAndCapList(actions?.resume_action_words ?? [], 140),
    descriptions: cleanAndCapList(descriptions?.descriptions ?? [], 180),
    adjs: cleanAndCapList(adjs?.adjs ?? [], 220),
    nouns: cleanAndCapList(nouns?.nouns ?? [], 220, {
      filterFn: (s) => s.length <= 20,
    }),
  };
}

function summarizePackCounts(pack) {
  const total = Object.values(pack).reduce((sum, arr) => sum + (Array.isArray(arr) ? arr.length : 0), 0);
  return `${Object.keys(pack).length} lists, ${total} entries`;
}

// ---------------------------------------------------------------------------
// Geographic / Street / Terrain Seed Pack Builders
// ---------------------------------------------------------------------------

const CLEAN_PLACE_RE = /^[A-Za-z][A-Za-z'\- ]{1,23}$/;
const CLEAN_FEATURE_RE = /^[A-Za-z][A-Za-z'\- ]{2,27}$/;
const CLEAN_STEM_RE = /^[A-Za-z][A-Za-z'\- ]{1,21}$/;

const ENGLISH_COUNTRIES = new Set(['US', 'GB', 'CA', 'AU', 'NZ', 'IE']);
const EUROPEAN_COUNTRIES = new Set([
  'FR', 'DE', 'IT', 'ES', 'PT', 'NL', 'BE', 'AT', 'CH',
  'SE', 'NO', 'DK', 'FI', 'IS', 'PL', 'CZ', 'SK', 'HU',
  'RO', 'BG', 'GR', 'HR', 'RS', 'SI', 'BA', 'ME', 'MK',
  'AL', 'LT', 'LV', 'EE', 'UA', 'BY', 'MD', 'LU', 'MT',
]);

const STREET_TYPE_MAP = new Map([
  ['ST', 'St'],
  ['STREET', 'St'],
  ['AVE', 'Ave'],
  ['AV', 'Ave'],
  ['AVENUE', 'Ave'],
  ['BLVD', 'Blvd'],
  ['BOULEVARD', 'Blvd'],
  ['RD', 'Rd'],
  ['ROAD', 'Rd'],
  ['LN', 'Ln'],
  ['LANE', 'Ln'],
  ['DR', 'Dr'],
  ['DRIVE', 'Dr'],
  ['WAY', 'Way'],
  ['PKWY', 'Pkwy'],
  ['PARKWAY', 'Pkwy'],
  ['CT', 'Ct'],
  ['COURT', 'Ct'],
  ['PL', 'Pl'],
  ['PLACE', 'Pl'],
  ['ROW', 'Row'],
  ['CIR', 'Cir'],
  ['CIRCLE', 'Cir'],
  ['TER', 'Ter'],
  ['TERR', 'Ter'],
  ['TERRACE', 'Ter'],
  ['TRL', 'Trl'],
  ['TRAIL', 'Trl'],
  ['SQ', 'Sq'],
  ['SQUARE', 'Sq'],
  ['WALK', 'Walk'],
  ['PASS', 'Pass'],
  ['RUN', 'Run'],
  ['CV', 'Cv'],
  ['COVE', 'Cv'],
  ['XING', 'Xing'],
  ['CROSSING', 'Xing'],
]);

const STREET_SKIP_RE =
  /\b(FM|RM|IH|SH|US|HWY|HIGHWAY|FRWY|FREEWAY|EXPY|EXPWY|LOOP|SPUR|INTERSTATE|RAMP|ACCESS|PRIVATE|ALLEY|UNNAMED|TBD|NB|SB|EB|WB|ROUTE|RTE|CR|COUNTY|STATE|OLD\s+FM|FRONTAGE)\b/i;

const DIRECTIONAL_RE = /^(?:N|S|E|W|NE|NW|SE|SW|NORTH|SOUTH|EAST|WEST)\s+/i;
const TRAILING_DIRECTIONAL_RE = /\s+(?:N|S|E|W|NE|NW|SE|SW)$/i;

const TERRAIN_SKIP_RE = /\b(historical|unnamed|unknown|no\s+\d+|site|area)\b/i;

const TERRAIN_CLASS_MAP = new Map([
  ['stream', 'streams'],
  ['lake', 'lakes'],
  ['reservoir', 'lakes'],
  ['summit', 'peaks'],
  ['ridge', 'peaks'],
  ['range', 'peaks'],
  ['valley', 'valleys'],
  ['basin', 'valleys'],
  ['gap', 'valleys'],
  ['flat', 'valleys'],
  ['bay', 'coast'],
  ['island', 'coast'],
  ['cape', 'coast'],
  ['peninsula', 'coast'],
  ['channel', 'coast'],
  ['forest', 'woods'],
  ['woods', 'woods'],
  ['swamp', 'woods'],
]);

function toTitleCasePhrase(raw) {
  const cleaned = String(raw ?? '')
    .replace(/\([^)]*\)/g, ' ')
    .replace(/[\r\n\t]+/g, ' ')
    .replace(/\s{2,}/g, ' ')
    .trim();
  if (!cleaned) return '';
  return cleaned
    .split(' ')
    .map((word) => {
      if (!word) return '';
      if (/^mc[a-z]{3,}$/i.test(word)) {
        return `Mc${word.charAt(2).toUpperCase()}${word.slice(3).toLowerCase()}`;
      }
      if (word.includes('-')) {
        return word
          .split('-')
          .map((part) => (part ? part.charAt(0).toUpperCase() + part.slice(1).toLowerCase() : ''))
          .join('-');
      }
      return word.charAt(0).toUpperCase() + word.slice(1).toLowerCase();
    })
    .filter(Boolean)
    .join(' ');
}

function parseCsvRow(line) {
  const fields = [];
  let current = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line.charAt(i);
    if (ch === '"') {
      if (inQuotes && line.charAt(i + 1) === '"') {
        current += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === ',' && !inQuotes) {
      fields.push(current);
      current = '';
    } else {
      current += ch;
    }
  }
  fields.push(current);
  return fields;
}

function buildPlacesCitiesPack() {
  const filePath = resolveSeedPath('places', 'cities15000.txt');
  if (!fs.existsSync(filePath)) {
    console.warn(`  [warn] Missing optional GeoNames file: ${filePath}`);
    return null;
  }

  const text = fs.readFileSync(filePath, 'utf8');
  const byName = new Map();

  for (const rawLine of text.split(/\r?\n/)) {
    if (!rawLine) continue;
    const cols = rawLine.split('\t');
    if (cols.length < 15) continue;

    const rawAscii = (cols[2] ?? '').trim();
    const rawName = (cols[1] ?? '').trim();
    const cc = (cols[8] ?? '').trim().toUpperCase();
    const pop = Number.parseInt((cols[14] ?? '').trim(), 10) || 0;

    let candidate = (rawAscii || rawName).replace(/\([^)]*\)/g, ' ').replace(/\s{2,}/g, ' ').trim();
    if (!candidate || !CLEAN_PLACE_RE.test(candidate)) continue;
    if (/\d/.test(candidate)) continue;
    // Normalize weird leading/trailing punctuation
    candidate = candidate.replace(/^['\- ]+|['\- ]+$/g, '').trim();
    if (candidate.length < 2 || candidate.length > 24 || !CLEAN_PLACE_RE.test(candidate)) continue;

    const key = candidate.toLowerCase();
    const prev = byName.get(key);
    if (!prev || pop > prev.pop) {
      byName.set(key, { name: candidate, cc, pop });
    }
  }

  const all = Array.from(byName.values()).sort((a, b) => b.pop - a.pop || enCompare(a.name, b.name));

  const english = [];
  const european = [];
  const other = [];
  for (const entry of all) {
    if (ENGLISH_COUNTRIES.has(entry.cc)) {
      if (english.length < 500) english.push(entry.name);
    } else if (EUROPEAN_COUNTRIES.has(entry.cc)) {
      if (european.length < 550) european.push(entry.name);
    } else if (other.length < 600) {
      other.push(entry.name);
    }
  }

  const global = all.slice(0, 500).map((e) => e.name);

  return {
    global: cleanAndCapList(global, 500, { sampleSpread: false }),
    english: cleanAndCapList(english, 500, { sampleSpread: false }),
    european: cleanAndCapList(european, 550, { sampleSpread: false }),
    other: cleanAndCapList(other, 600, { sampleSpread: false }),
  };
}

function buildStreetsPack() {
  if (!fs.existsSync(STREETS_DIR)) {
    console.warn(`  [warn] Missing optional streets directory: ${STREETS_DIR}`);
    return null;
  }

  const csvFiles = fs
    .readdirSync(STREETS_DIR)
    .filter((f) => f.toLowerCase().endsWith('.csv'))
    .sort((a, b) => enCompare(a, b));
  if (csvFiles.length === 0) {
    console.warn(`  [warn] No CSV files found in ${STREETS_DIR}`);
    return null;
  }

  const fullStreets = [];
  const stemList = [];
  const observedTypes = new Set(['Row']);

  for (const csvFile of csvFiles) {
    const filePath = path.join(STREETS_DIR, csvFile);
    const text = fs.readFileSync(filePath, 'utf8');
    const lines = text.split(/\r?\n/);
    if (lines.length < 2) continue;

    const header = parseCsvRow(lines[0] ?? '').map((h) => h.trim().toLowerCase());
    const nameIdx = header.findIndex((h) =>
      ['msag_name', 'street_name', 'full_name', 'streetname', 'name'].includes(h),
    );
    const prefixIdx = header.findIndex((h) => ['prefix', 'dir_prefix', 'pre_dir'].includes(h));
    const suffixIdx = header.findIndex((h) => ['suffix', 'street_type', 'type', 'suf_type'].includes(h));

    if (nameIdx < 0) {
      console.warn(`  [warn] Could not detect street name column in ${csvFile} (headers: ${header.join(', ')})`);
      continue;
    }

    for (let i = 1; i < lines.length; i++) {
      const line = lines[i];
      if (!line) continue;
      const cols = parseCsvRow(line);
      let raw = [
        prefixIdx >= 0 ? cols[prefixIdx] : '',
        cols[nameIdx] ?? '',
        suffixIdx >= 0 ? cols[suffixIdx] : '',
      ]
        .filter(Boolean)
        .join(' ')
        .replace(/\([^)]*\)/g, ' ')
        .replace(/\s{2,}/g, ' ')
        .trim();

      if (!raw || raw.length < 3 || raw.length > 36) continue;
      if (/\d/.test(raw)) continue;
      if (STREET_SKIP_RE.test(raw)) continue;

      // Strip leading/trailing directional tokens
      raw = raw.replace(DIRECTIONAL_RE, '').replace(TRAILING_DIRECTIONAL_RE, '').trim();
      if (!raw || raw.length < 3) continue;

      const tokens = raw.split(' ').filter(Boolean);
      if (tokens.length === 0 || tokens.length > 4) continue;

      const lastUpper = (tokens[tokens.length - 1] ?? '').replace(/\.$/, '').toUpperCase();
      const mappedType = STREET_TYPE_MAP.get(lastUpper);

      if (mappedType && tokens.length >= 2) {
        const rawStem = tokens.slice(0, -1).join(' ');
        const stem = toTitleCasePhrase(rawStem);
        if (stem && stem.length >= 3 && stem.length <= 22 && CLEAN_STEM_RE.test(stem)) {
          observedTypes.add(mappedType);
          stemList.push(stem);
          const full = `${stem} ${mappedType}`;
          if (full.length <= 28) fullStreets.push(full);
        }
      } else if (tokens.length >= 1 && tokens.length <= 2) {
        const stem = toTitleCasePhrase(raw);
        if (stem && stem.length >= 4 && stem.length <= 22 && CLEAN_STEM_RE.test(stem)) {
          stemList.push(stem);
        }
      }
    }
  }

  const orderedTypes = [
    'St', 'Ave', 'Blvd', 'Rd', 'Ln', 'Dr', 'Way', 'Pkwy', 'Ct', 'Pl',
    'Row', 'Cir', 'Ter', 'Trl', 'Sq', 'Walk', 'Pass', 'Run', 'Cv', 'Xing',
  ].filter((t) => observedTypes.has(t));

  return {
    streets: cleanAndCapList(fullStreets, 700, { sampleSpread: true }).sort((a, b) => enCompare(a, b)),
    stems: cleanAndCapList(stemList, 900, { sampleSpread: true }).sort((a, b) => enCompare(a, b)),
    types: orderedTypes,
  };
}

function buildTerrainFeaturesPack() {
  const buckets = {
    streams: [],
    lakes: [],
    peaks: [],
    valleys: [],
    coast: [],
    woods: [],
  };

  if (!fs.existsSync(TERRAIN_DIR)) {
    console.warn(`  [warn] Missing optional terrain directory: ${TERRAIN_DIR}`);
    return null;
  }

  const files = fs
    .readdirSync(TERRAIN_DIR)
    .filter((f) => f.toLowerCase().endsWith('.txt'))
    .sort((a, b) => enCompare(a, b));

  if (files.length === 0) {
    console.warn(`  [warn] No GNIS .txt files found in ${TERRAIN_DIR}`);
    return null;
  }

  for (const filename of files) {
    const filePath = path.join(TERRAIN_DIR, filename);
    const text = fs.readFileSync(filePath, 'utf8');
    const lines = text.split(/\r?\n/);
    if (lines.length < 2) continue;

    const header = (lines[0] ?? '').split('|').map((h) => h.trim().toLowerCase());
    const nameIdx = header.indexOf('feature_name');
    const classIdx = header.indexOf('feature_class');

    if (nameIdx < 0 || classIdx < 0) {
      console.warn(`  [warn] Missing feature_name/feature_class header in ${filename}`);
      continue;
    }

    for (let i = 1; i < lines.length; i++) {
      const line = lines[i];
      if (!line) continue;
      const cols = line.split('|');
      const rawClass = (cols[classIdx] ?? '').trim().toLowerCase();
      const bucketKey = TERRAIN_CLASS_MAP.get(rawClass);
      if (!bucketKey) continue;

      const rawName = (cols[nameIdx] ?? '').trim();
      if (!rawName || /\d/.test(rawName) || TERRAIN_SKIP_RE.test(rawName)) continue;

      const cleaned = toTitleCasePhrase(rawName);
      if (!cleaned || cleaned.length < 3 || cleaned.length > 28) continue;
      if (!CLEAN_FEATURE_RE.test(cleaned)) continue;

      buckets[bucketKey].push(cleaned);
    }
  }

  const sortAlpha = (arr) => [...arr].sort((a, b) => enCompare(a, b));

  return {
    streams: sortAlpha(cleanAndCapList(buckets.streams, 400, { sampleSpread: true })),
    lakes: sortAlpha(cleanAndCapList(buckets.lakes, 400, { sampleSpread: true })),
    peaks: sortAlpha(cleanAndCapList(buckets.peaks, 400, { sampleSpread: true })),
    valleys: sortAlpha(cleanAndCapList(buckets.valleys, 350, { sampleSpread: true })),
    coast: sortAlpha(cleanAndCapList(buckets.coast, 350, { sampleSpread: true })),
    woods: sortAlpha(cleanAndCapList(buckets.woods, 300, { sampleSpread: true })),
  };
}

function main() {
  if (!fs.existsSync(SEEDS_DIR)) {
    throw new Error(`Missing data-seeds directory at ${SEEDS_DIR}`);
  }

  // Handle optional future data-seeds/buildings/ gracefully
  if (fs.existsSync(BUILDINGS_DIR)) {
    const buildingFiles = fs.readdirSync(BUILDINGS_DIR).filter((f) => !f.startsWith('.'));
    if (buildingFiles.length === 0) {
      console.log('  [info] data-seeds/buildings/ is empty — skipping building pack.');
    }
  }

  const vintage = buildSsaPack(VINTAGE_FILES, VINTAGE_TOP_PER_SEX);
  const modern = buildSsaPack(MODERN_FILES, MODERN_TOP_PER_SEX);
  const surnames = parseCensusSurnames(resolveSeedPath('names', CENSUS_FILE), CENSUS_TOP_SURNAMES);

  const corporaNames = buildCorporaNamesPack();
  const corporaWorld = buildCorporaWorldPack();
  const corporaItems = buildCorporaItemsPack();
  const corporaOracle = buildCorporaOraclePack();

  const placesCities = buildPlacesCitiesPack();
  const streetsEn = buildStreetsPack();
  const terrainFeatures = buildTerrainFeaturesPack();

  const allowEmpty = process.argv.includes('--allow-empty');
  const writeOptionalPack = (filename, data, emptyFallback) => {
    const outPath = path.join(OUT_DIR, filename);
    if (data === null) {
      if (fs.existsSync(outPath) && !allowEmpty) {
        console.log(`  [skip] Keeping existing ${filename} (optional source missing; pass --allow-empty to overwrite).`);
        return { bytes: fs.statSync(outPath).size, summary: 'preserved existing', skipped: true };
      }
      if (!allowEmpty) {
        console.log(`  [skip] Skipping ${filename} (optional source missing).`);
        return { bytes: 0, summary: 'missing source', skipped: true };
      }
      return {
        summary: summarizePackCounts(emptyFallback),
        ...writeMinifiedJson(filename, emptyFallback),
      };
    }
    return {
      summary: summarizePackCounts(data),
      ...writeMinifiedJson(filename, data),
    };
  };

  const outputs = [
    {
      label: 'ssa-vintage-en.json',
      summary: `${vintage.firstMale.length}M / ${vintage.firstFemale.length}F`,
      ...writeMinifiedJson('ssa-vintage-en.json', vintage),
    },
    {
      label: 'ssa-modern-en.json',
      summary: `${modern.firstMale.length}M / ${modern.firstFemale.length}F`,
      ...writeMinifiedJson('ssa-modern-en.json', modern),
    },
    {
      label: 'census-surnames.json',
      summary: `${surnames.length} surnames`,
      ...writeMinifiedJson('census-surnames.json', { surnames }),
    },
    {
      label: 'corpora-names.json',
      summary: summarizePackCounts(corporaNames),
      ...writeMinifiedJson('corpora-names.json', corporaNames),
    },
    {
      label: 'corpora-world.json',
      summary: summarizePackCounts(corporaWorld),
      ...writeMinifiedJson('corpora-world.json', corporaWorld),
    },
    {
      label: 'corpora-items.json',
      summary: summarizePackCounts(corporaItems),
      ...writeMinifiedJson('corpora-items.json', corporaItems),
    },
    {
      label: 'corpora-oracle.json',
      summary: summarizePackCounts(corporaOracle),
      ...writeMinifiedJson('corpora-oracle.json', corporaOracle),
    },
    {
      label: 'places-cities.json',
      ...writeOptionalPack('places-cities.json', placesCities, {
        global: [],
        english: [],
        european: [],
        other: [],
      }),
    },
    {
      label: 'streets-en.json',
      ...writeOptionalPack('streets-en.json', streetsEn, {
        streets: [],
        stems: [],
        types: [],
      }),
    },
    {
      label: 'terrain-features.json',
      ...writeOptionalPack('terrain-features.json', terrainFeatures, {
        streams: [],
        lakes: [],
        peaks: [],
        valleys: [],
        coast: [],
        woods: [],
      }),
    },
  ];

  console.log('\nWorld Weaver offline seed packs built cleanly:\n');
  let totalBytes = 0;
  for (const out of outputs) {
    totalBytes += out.bytes;
    console.log(
      `  • ${out.label.padEnd(23)} ${formatBytes(out.bytes).padStart(9)}  (${out.summary})`,
    );
  }
  console.log(`\n  Total output size: ${formatBytes(totalBytes)}\n`);
}

main();
