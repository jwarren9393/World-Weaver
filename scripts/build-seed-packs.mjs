import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '..');
const SEEDS_DIR = path.join(ROOT, 'data-seeds');
const OUT_DIR = path.join(ROOT, 'src', 'modules', 'generators', 'data');

const VINTAGE_FILES = ['yob1886.txt', 'yob1910.txt', 'yob1930.txt'];
const MODERN_FILES = ['yob1965.txt', 'yob1985.txt', 'yob2005.txt', 'yob2025.txt'];
const CENSUS_FILE = 'Names_2010Census.csv';

const VINTAGE_TOP_PER_SEX = 300;
const MODERN_TOP_PER_SEX = 350;
const CENSUS_TOP_SURNAMES = 1800;

const ALPHA_ONLY_RE = /^[A-Za-z]+$/;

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

  males.sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
  females.sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));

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
      path.join(SEEDS_DIR, filename),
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

  firstMale.sort((a, b) => a.localeCompare(b));
  firstFemale.sort((a, b) => a.localeCompare(b));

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
  rows.sort((a, b) => b.count - a.count || a.rank - b.rank || a.name.localeCompare(b.name));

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

function main() {
  if (!fs.existsSync(SEEDS_DIR)) {
    throw new Error(`Missing data-seeds directory at ${SEEDS_DIR}`);
  }

  const vintage = buildSsaPack(VINTAGE_FILES, VINTAGE_TOP_PER_SEX);
  const modern = buildSsaPack(MODERN_FILES, MODERN_TOP_PER_SEX);
  const surnames = parseCensusSurnames(path.join(SEEDS_DIR, CENSUS_FILE), CENSUS_TOP_SURNAMES);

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
  ];

  console.log('\nWorld Weaver offline seed packs built cleanly:\n');
  let totalBytes = 0;
  for (const out of outputs) {
    totalBytes += out.bytes;
    console.log(
      `  • ${out.label.padEnd(22)} ${formatBytes(out.bytes).padStart(9)}  (${out.summary})`,
    );
  }
  console.log(`\n  Total output size: ${formatBytes(totalBytes)}\n`);
}

main();
