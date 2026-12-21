import { normalizeSettingPackId, type SettingPackId } from '../worlds';
import { getCachedCorporaNamesPack, loadCorporaNamesPack } from './corporaPacks';
import {
  generateFromMarkovModel,
  trainMarkovModel,
  type MarkovModel,
} from './markov';
import { pickOne, randInt } from './prng';

export type NameProfileGroup = 'fantasy' | 'modern' | 'scifi';

export type NameProfileId =
  // Fantasy / Historical (8)
  | 'nordic-harsh'
  | 'latin-imperial'
  | 'celtic-soft'
  | 'slavic-heavy'
  | 'mediterranean'
  | 'semitic-consonant'
  | 'east-asian-tonal'
  | 'steppe-nomad'
  // Modern / Urban (5)
  | 'contemporary-en'
  | 'vintage-en'
  | 'continental-eu'
  | 'corporate-clean'
  | 'street-gritty'
  // Sci-Fi / Space (4)
  | 'orbital-callsign'
  | 'megacorp-tech'
  | 'colony-frontier'
  | 'alien-sibilant';

export interface NameProfileMeta {
  id: NameProfileId;
  label: string;
  shortLabel: string;
  description: string;
  settingPack: Exclude<SettingPackId, 'neutral'>;
  corpusGroup: NameProfileGroup;
}

export interface RawProfileCorpus {
  given: string[];
  family: string[];
  placePrefixes: string[];
  placeSuffixes: string[];
  factionTemplates: string[];
  factionAdjs: string[];
  vesselNouns: string[];
}

export interface CompiledProfileCorpus {
  raw: RawProfileCorpus;
  givenModel: MarkovModel;
  familyModel: MarkovModel;
}

export interface SsaNamePack {
  firstMale: string[];
  firstFemale: string[];
}

export interface CensusSurnamePack {
  surnames: string[];
}

export const NAME_PROFILE_LIST: readonly NameProfileMeta[] = [
  // Fantasy / Historical
  {
    id: 'nordic-harsh',
    label: 'Nordic Harsh',
    shortLabel: 'Nordic',
    description: 'Hard consonants, fjords, jarldoms, and saga-style names.',
    settingPack: 'fantasy',
    corpusGroup: 'fantasy',
  },
  {
    id: 'latin-imperial',
    label: 'Latin Imperial',
    shortLabel: 'Latin',
    description: 'Senatorial cadences, legions, marble forums, and classic suffixes.',
    settingPack: 'fantasy',
    corpusGroup: 'fantasy',
  },
  {
    id: 'celtic-soft',
    label: 'Celtic Soft',
    shortLabel: 'Celtic',
    description: 'Liquid vowels, misty glens, clans, and lyrical patronymics.',
    settingPack: 'fantasy',
    corpusGroup: 'fantasy',
  },
  {
    id: 'slavic-heavy',
    label: 'Slavic Heavy',
    shortLabel: 'Slavic',
    description: 'Crisp clusters, boyar houses, timber forts, and -ov/-grad roots.',
    settingPack: 'fantasy',
    corpusGroup: 'fantasy',
  },
  {
    id: 'mediterranean',
    label: 'Mediterranean',
    shortLabel: 'Med.',
    description: 'Warm vowel endings, maritime republics, ports, and merchant houses.',
    settingPack: 'fantasy',
    corpusGroup: 'fantasy',
  },
  {
    id: 'semitic-consonant',
    label: 'Semitic Consonant',
    shortLabel: 'Semitic',
    description: 'Triliteral-inspired rhythm, oasis cities, and caravan orders.',
    settingPack: 'fantasy',
    corpusGroup: 'fantasy',
  },
  {
    id: 'east-asian-tonal',
    label: 'East Asian Tonal',
    shortLabel: 'East Asian',
    description: 'Compact CV syllables, mountain ports, clans, and courtly houses.',
    settingPack: 'fantasy',
    corpusGroup: 'fantasy',
  },
  {
    id: 'steppe-nomad',
    label: 'Steppe Nomad',
    shortLabel: 'Steppe',
    description: 'Open vowel harmony, banners, riders, and sweeping horizons.',
    settingPack: 'fantasy',
    corpusGroup: 'fantasy',
  },
  // Modern / Urban
  {
    id: 'contemporary-en',
    label: 'Contemporary English',
    shortLabel: 'Modern EN',
    description: 'Grounded everyday names, suburban/civic places, and trusts.',
    settingPack: 'modern',
    corpusGroup: 'modern',
  },
  {
    id: 'vintage-en',
    label: 'Vintage English (1886–1930)',
    shortLabel: 'Vintage EN',
    description: 'Classic early-modern names, civic halls, foundries, and presses.',
    settingPack: 'modern',
    corpusGroup: 'modern',
  },
  {
    id: 'continental-eu',
    label: 'Continental European',
    shortLabel: 'Euro',
    description: 'Pan-European given names, surnames, plazas, and institutes.',
    settingPack: 'modern',
    corpusGroup: 'modern',
  },
  {
    id: 'corporate-clean',
    label: 'Corporate Clean',
    shortLabel: 'Corp',
    description: 'Executive names, glass towers, holdings, and advisory firms.',
    settingPack: 'modern',
    corpusGroup: 'modern',
  },
  {
    id: 'street-gritty',
    label: 'Street Gritty',
    shortLabel: 'Street',
    description: 'Noir docklands, nicknames, alleys, crews, and back-room syndicates.',
    settingPack: 'modern',
    corpusGroup: 'modern',
  },
  // Sci-Fi / Space
  {
    id: 'orbital-callsign',
    label: 'Orbital Callsign',
    shortLabel: 'Callsign',
    description: 'Pilot handles, numbered relays, flight wings, and sleek hulls.',
    settingPack: 'scifi',
    corpusGroup: 'scifi',
  },
  {
    id: 'megacorp-tech',
    label: 'Megacorp Tech',
    shortLabel: 'Megacorp',
    description: 'Sleek synthetic roots, arcologies, charters, and tech hardware.',
    settingPack: 'scifi',
    corpusGroup: 'scifi',
  },
  {
    id: 'colony-frontier',
    label: 'Colony Frontier',
    shortLabel: 'Frontier',
    description: 'Rough-edged pioneers, rimward basins, mining crews, and cutters.',
    settingPack: 'scifi',
    corpusGroup: 'scifi',
  },
  {
    id: 'alien-sibilant',
    label: 'Alien Sibilant',
    shortLabel: 'Sibilant',
    description: 'Flowing s/sh/ss/x phonotactics for non-human houses and spires.',
    settingPack: 'scifi',
    corpusGroup: 'scifi',
  },
];

export const NAME_PROFILE_IDS: readonly NameProfileId[] = NAME_PROFILE_LIST.map((p) => p.id);

export const NAME_PROFILES: Readonly<Record<NameProfileId, NameProfileMeta>> = Object.fromEntries(
  NAME_PROFILE_LIST.map((p) => [p.id, p]),
) as Record<NameProfileId, NameProfileMeta>;

export function isNameProfileId(raw: unknown): raw is NameProfileId {
  return typeof raw === 'string' && raw in NAME_PROFILES;
}

export function getNameProfile(id: string | null | undefined): NameProfileMeta | null {
  if (!id || !isNameProfileId(id)) return null;
  return NAME_PROFILES[id];
}

export function getDefaultProfileIdForPack(packId: SettingPackId | string | null | undefined): NameProfileId {
  const normalized = normalizeSettingPackId(packId);
  switch (normalized) {
    case 'fantasy':
      return 'nordic-harsh';
    case 'modern':
      return 'contemporary-en';
    case 'scifi':
      return 'orbital-callsign';
    case 'neutral':
    default:
      return 'contemporary-en';
  }
}

/**
 * Sort all 16 profiles so the active Setting Pack's matching profiles appear first,
 * without ever hiding any profile from cross-genre worlds.
 */
export function sortProfilesBySettingPack(
  packId: SettingPackId | string | null | undefined,
): NameProfileMeta[] {
  const normalized = normalizeSettingPackId(packId);
  if (normalized === 'neutral') return [...NAME_PROFILE_LIST];
  return [...NAME_PROFILE_LIST].sort((a, b) => {
    const am = a.settingPack === normalized ? 0 : 1;
    const bm = b.settingPack === normalized ? 0 : 1;
    return am - bm;
  });
}

// ---------------------------------------------------------------------------
// Lazy-Loaded JSON Seed Corpora Cache
// ---------------------------------------------------------------------------

const groupLoadPromises = new Map<NameProfileGroup, Promise<Record<string, RawProfileCorpus>>>();
const compiledCache = new Map<NameProfileId, CompiledProfileCorpus>();
let ssaModernPromise: Promise<SsaNamePack | null> | null = null;
let ssaVintagePromise: Promise<SsaNamePack | null> | null = null;
let censusSurnamesPromise: Promise<CensusSurnamePack | null> | null = null;

const VINTAGE_EN_FALLBACK: RawProfileCorpus = {
  given: [
    'Arthur', 'Beatrice', 'Charles', 'Clara', 'Dorothy', 'Edward', 'Eleanor', 'Florence',
    'Frank', 'Frederick', 'George', 'Grace', 'Harold', 'Helen', 'Henry', 'Irene',
    'James', 'Josephine', 'Margaret', 'Mary', 'Mildred', 'Pearl', 'Raymond', 'Robert',
    'Ruth', 'Thomas', 'Virginia', 'Walter', 'William', 'Winnifred',
  ],
  family: [
    'Adams', 'Allen', 'Baker', 'Bennett', 'Brooks', 'Carter', 'Clark', 'Collins',
    'Cooper', 'Davis', 'Edwards', 'Ellis', 'Foster', 'Grant', 'Gray', 'Hall',
    'Harris', 'Hayes', 'Hill', 'Howard', 'Hughes', 'Johnson', 'Miller', 'Moore',
    'Morgan', 'Nelson', 'Parker', 'Price', 'Reed', 'Roberts', 'Smith', 'Walker',
  ],
  placePrefixes: ['Alder', 'Bridge', 'Cedar', 'Copper', 'Foundry', 'Harbor', 'Mill', 'Oak', 'Union', 'West'],
  placeSuffixes: ['crossing', 'field', 'ford', 'gate', 'hall', 'haven', 'hurst', 'square', 'vale', 'works'],
  factionTemplates: ['{root} Gazette', '{root} Foundry', 'The {adj} {root} Exchange', '{root} & Sons'],
  factionAdjs: ['Civic', 'Central', 'Grand', 'Mercantile', 'Northern', 'Royal', 'Union'],
  vesselNouns: ['Ledger', 'Telegraph', 'Broadsheet', 'Charter', 'Manifest', 'Steamer', 'Docket', 'Trunk'],
};

function mergeUniqueNames(base: readonly string[], extras: readonly string[] | undefined): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const source of [base, extras ?? []]) {
    for (const raw of source) {
      const cleaned = raw.trim();
      if (!cleaned) continue;
      const key = cleaned.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      out.push(cleaned);
    }
  }
  return out;
}

/** Lazy-load the cleaned SSA modern given-name seed pack (`yob1965`–`yob2025`). */
export function loadSsaModernPack(): Promise<SsaNamePack | null> {
  if (!ssaModernPromise) {
    ssaModernPromise = import('./data/ssa-modern-en.json')
      .then((mod) => mod.default as SsaNamePack)
      .catch(() => null);
  }
  return ssaModernPromise;
}

/** Lazy-load the cleaned SSA vintage given-name seed pack (`yob1886`–`yob1930`). */
export function loadSsaVintagePack(): Promise<SsaNamePack | null> {
  if (!ssaVintagePromise) {
    ssaVintagePromise = import('./data/ssa-vintage-en.json')
      .then((mod) => mod.default as SsaNamePack)
      .catch(() => null);
  }
  return ssaVintagePromise;
}

/** Lazy-load the cleaned 2010 US Census top surnames seed pack. */
export function loadCensusSurnamesPack(): Promise<CensusSurnamePack | null> {
  if (!censusSurnamesPromise) {
    censusSurnamesPromise = import('./data/census-surnames.json')
      .then((mod) => mod.default as CensusSurnamePack)
      .catch(() => null);
  }
  return censusSurnamesPromise;
}

async function importCorpusGroup(
  group: NameProfileGroup,
): Promise<Record<string, RawProfileCorpus>> {
  switch (group) {
    case 'fantasy': {
      const [mod, corporaNames] = await Promise.all([
        import('./data/fantasy.json'),
        loadCorporaNamesPack(),
      ]);
      const base = mod.default as Record<string, RawProfileCorpus>;
      const enriched: Record<string, RawProfileCorpus> = { ...base };

      if (corporaNames) {
        const nordic = base['nordic-harsh'];
        if (nordic) {
          enriched['nordic-harsh'] = {
            ...nordic,
            placePrefixes: mergeUniqueNames(nordic.placePrefixes, corporaNames.norwegianCities),
          };
        }
        const med = base['mediterranean'];
        if (med) {
          enriched['mediterranean'] = {
            ...med,
            given: mergeUniqueNames(med.given, corporaNames.spanishFirstNames),
            family: mergeUniqueNames(med.family, corporaNames.spanishLastNames),
          };
        }
        const celtic = base['celtic-soft'];
        if (celtic) {
          enriched['celtic-soft'] = {
            ...celtic,
            placePrefixes: mergeUniqueNames(
              celtic.placePrefixes,
              corporaNames.englishTownsCities.slice(0, 120),
            ),
          };
        }
      }
      return enriched;
    }
    case 'modern': {
      const [mod, ssaModern, ssaVintage, census, corporaNames] = await Promise.all([
        import('./data/modern.json'),
        loadSsaModernPack(),
        loadSsaVintagePack(),
        loadCensusSurnamesPack(),
        loadCorporaNamesPack(),
      ]);
      const base = mod.default as Record<string, RawProfileCorpus>;
      const enriched: Record<string, RawProfileCorpus> = { ...base };
      const censusSurnames = census?.surnames;

      const contemporary = base['contemporary-en'];
      if (contemporary) {
        enriched['contemporary-en'] = {
          ...contemporary,
          given: mergeUniqueNames(
            contemporary.given,
            ssaModern ? [...ssaModern.firstMale, ...ssaModern.firstFemale] : undefined,
          ),
          family: mergeUniqueNames(contemporary.family, censusSurnames),
          placePrefixes: mergeUniqueNames(
            contemporary.placePrefixes,
            corporaNames?.englishTownsCities,
          ),
        };
      }

      const euro = base['continental-eu'];
      if (euro && corporaNames) {
        enriched['continental-eu'] = {
          ...euro,
          given: mergeUniqueNames(euro.given, corporaNames.spanishFirstNames),
          family: mergeUniqueNames(euro.family, corporaNames.spanishLastNames),
        };
      }

      const corporate = base['corporate-clean'];
      if (corporate) {
        enriched['corporate-clean'] = {
          ...corporate,
          family: mergeUniqueNames(
            corporate.family,
            censusSurnames ? censusSurnames.slice(0, 800) : undefined,
          ),
          vesselNouns: mergeUniqueNames(
            corporate.vesselNouns,
            corporaNames
              ? [
                  ...corporaNames.surveillanceProjects,
                  ...corporaNames.milOperations.slice(0, 60),
                ]
              : undefined,
          ),
        };
      }

      const street = base['street-gritty'];
      if (street) {
        enriched['street-gritty'] = {
          ...street,
          family: mergeUniqueNames(street.family, censusSurnames),
          vesselNouns: mergeUniqueNames(
            street.vesselNouns,
            corporaNames ? corporaNames.milOperations.slice(60, 120) : undefined,
          ),
        };
      }

      enriched['vintage-en'] = {
        ...VINTAGE_EN_FALLBACK,
        given: mergeUniqueNames(
          VINTAGE_EN_FALLBACK.given,
          ssaVintage ? [...ssaVintage.firstMale, ...ssaVintage.firstFemale] : undefined,
        ),
        family: mergeUniqueNames(VINTAGE_EN_FALLBACK.family, censusSurnames),
        placePrefixes: mergeUniqueNames(
          VINTAGE_EN_FALLBACK.placePrefixes,
          corporaNames?.englishTownsCities.slice(0, 150),
        ),
      };

      return enriched;
    }
    case 'scifi': {
      const [mod, corporaNames] = await Promise.all([
        import('./data/scifi.json'),
        loadCorporaNamesPack(),
      ]);
      const base = mod.default as Record<string, RawProfileCorpus>;
      const enriched: Record<string, RawProfileCorpus> = { ...base };

      if (corporaNames) {
        const frontier = base['colony-frontier'];
        if (frontier) {
          enriched['colony-frontier'] = {
            ...frontier,
            placePrefixes: mergeUniqueNames(frontier.placePrefixes, corporaNames.minorPlanets),
          };
        }
        const orbital = base['orbital-callsign'];
        if (orbital) {
          enriched['orbital-callsign'] = {
            ...orbital,
            placePrefixes: mergeUniqueNames(
              orbital.placePrefixes,
              corporaNames.minorPlanets.slice(0, 100),
            ),
            vesselNouns: mergeUniqueNames(orbital.vesselNouns, corporaNames.launchVehicles),
          };
        }
        const megacorp = base['megacorp-tech'];
        if (megacorp) {
          enriched['megacorp-tech'] = {
            ...megacorp,
            vesselNouns: mergeUniqueNames(megacorp.vesselNouns, [
              ...corporaNames.surveillanceProjects,
              ...corporaNames.launchVehicles.slice(0, 40),
            ]),
          };
        }
      }
      return enriched;
    }
  }
}

/**
 * Lazy-load a corpus group JSON chunk and train its compact order-2 Markov models once.
 */
export async function preloadCorpusGroup(group: NameProfileGroup): Promise<void> {
  let promise = groupLoadPromises.get(group);
  if (!promise) {
    promise = importCorpusGroup(group);
    groupLoadPromises.set(group, promise);
  }
  const data = await promise;
  for (const meta of NAME_PROFILE_LIST) {
    if (meta.corpusGroup !== group || compiledCache.has(meta.id)) continue;
    const raw = data[meta.id];
    if (!raw) continue;
    compiledCache.set(meta.id, {
      raw,
      givenModel: trainMarkovModel(raw.given, 2),
      familyModel: trainMarkovModel(raw.family, 2),
    });
  }
}

/** Lazy-load and return the compiled Markov corpus for a specific built-in profile. */
export async function loadNameProfileCorpus(
  profileId: NameProfileId,
): Promise<CompiledProfileCorpus> {
  const cached = compiledCache.get(profileId);
  if (cached) return cached;
  const meta = NAME_PROFILES[profileId];
  await preloadCorpusGroup(meta.corpusGroup);
  const loaded = compiledCache.get(profileId);
  if (!loaded) {
    throw new Error(`Missing name corpus for profile "${profileId}".`);
  }
  return loaded;
}

/** Synchronously retrieve a cached compiled profile corpus if already loaded. */
export function getCachedProfileCorpus(profileId: NameProfileId): CompiledProfileCorpus | null {
  return compiledCache.get(profileId) ?? null;
}

function joinPlaceParts(prefix: string, suffix: string): string {
  const p = prefix.trim();
  const s = suffix.trim();
  if (prefix.endsWith('-') || prefix.endsWith(' ')) {
    return `${prefix}${s.charAt(0).toUpperCase()}${s.slice(1)}`;
  }
  if (p.toLowerCase() === s.toLowerCase()) {
    return `${p}haven`;
  }
  return `${p}${s}`;
}

/**
 * Generate a name for any category using a compiled built-in linguistic profile.
 */
export function generateNameFromCompiledProfile(
  profileId: NameProfileId,
  corpus: CompiledProfileCorpus,
  category: 'person' | 'place' | 'faction' | 'vesselOrItem',
  rng: () => number,
  temperature = 1.0,
): string {
  const { raw, givenModel, familyModel } = corpus;

  switch (category) {
    case 'person': {
      const first = generateFromMarkovModel(givenModel, rng, { temperature });
      if (profileId === 'orbital-callsign' && rng() < 0.55) {
        const last = generateFromMarkovModel(familyModel, rng, { temperature });
        return `"${first}" ${last}`;
      }
      const last = generateFromMarkovModel(familyModel, rng, { temperature });
      const honorifics = getCachedCorporaNamesPack()?.englishHonorifics;
      if (
        honorifics &&
        honorifics.length > 0 &&
        (profileId === 'vintage-en' ||
          profileId === 'latin-imperial' ||
          profileId === 'contemporary-en' ||
          profileId === 'continental-eu') &&
        rng() < 0.12
      ) {
        return `${pickOne(honorifics, rng)} ${first} ${last}`;
      }
      return `${first} ${last}`;
    }
    case 'place': {
      const roll = rng();
      if (roll < 0.55 && raw.placePrefixes.length > 0 && raw.placeSuffixes.length > 0) {
        return joinPlaceParts(
          pickOne(raw.placePrefixes, rng),
          pickOne(raw.placeSuffixes, rng),
        );
      }
      const root = generateFromMarkovModel(givenModel, rng, { temperature });
      if (raw.placeSuffixes.length > 0 && roll < 0.85) {
        const suf = pickOne(raw.placeSuffixes, rng);
        return joinPlaceParts(root, suf.startsWith(' ') ? suf : suf.toLowerCase());
      }
      if (profileId === 'orbital-callsign') {
        return `${pickOne(raw.placePrefixes, rng)} ${root}-${randInt(2, 99, rng)}`;
      }
      return `${root} ${pickOne(raw.placeSuffixes, rng)}`;
    }
    case 'faction': {
      const root = generateFromMarkovModel(familyModel, rng, { temperature });
      const adj = pickOne(raw.factionAdjs, rng);
      const tpl = pickOne(raw.factionTemplates, rng);
      return tpl.replace(/\{root\}/g, root).replace(/\{adj\}/g, adj);
    }
    case 'vesselOrItem': {
      const root = generateFromMarkovModel(givenModel, rng, { temperature });
      const noun = pickOne(raw.vesselNouns, rng);
      if (profileId === 'orbital-callsign' || profileId === 'megacorp-tech') {
        return `${root}-${randInt(1, 9, rng)} ${noun}`;
      }
      if (rng() < 0.5) {
        return `The ${pickOne(raw.factionAdjs, rng)} ${noun}`;
      }
      return `${root}'s ${noun}`;
    }
  }
}

/**
 * Generate a name from a custom user-trained Markov model (for Factions / Locations / Cultures).
 */
export function generateNameFromCustomModel(
  model: MarkovModel,
  category: 'person' | 'place' | 'faction' | 'vesselOrItem',
  rng: () => number,
  temperature = 1.0,
): string {
  const root = generateFromMarkovModel(model, rng, { temperature });
  switch (category) {
    case 'person': {
      if (rng() < 0.45 && model.sampleCount >= 8) {
        const second = generateFromMarkovModel(model, rng, { temperature });
        if (second.toLowerCase() !== root.toLowerCase()) {
          return `${root} ${second}`;
        }
      }
      return root;
    }
    case 'place': {
      if (rng() < 0.4) {
        return `${root} ${pickOne(['Hold', 'Bay', 'Gate', 'Port', 'Reach', 'Square', 'Station'], rng)}`;
      }
      return root;
    }
    case 'faction': {
      return pickOne(
        [`House ${root}`, `The ${root} Pact`, `${root} Guild`, `Order of ${root}`],
        rng,
      );
    }
    case 'vesselOrItem': {
      return `${root}'s ${pickOne(['Relic', 'Seal', 'Key', 'Banner', 'Ledger', 'Vessel'], rng)}`;
    }
  }
}
