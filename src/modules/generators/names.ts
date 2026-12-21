import { normalizeSettingPackId, type SettingPackId } from '../worlds';
import { getCachedCorporaNamesPack } from './corporaPacks';
import type { MarkovModel } from './markov';
import {
  generateNameFromCompiledProfile,
  generateNameFromCustomModel,
  getCachedProfileCorpus,
  isNameProfileId,
  loadNameProfileCorpus,
  type NameProfileId,
} from './nameProfiles';
import { createGeneratorRng, pickOne, randInt } from './prng';

export type NameCategory = 'person' | 'place' | 'faction' | 'vesselOrItem';

export const NAME_CATEGORIES: readonly NameCategory[] = [
  'person',
  'place',
  'faction',
  'vesselOrItem',
];

export const NAME_CATEGORY_LABELS: Readonly<Record<NameCategory, string>> = {
  person: 'Person',
  place: 'Place',
  faction: 'Faction',
  vesselOrItem: 'Vessel / Item',
};

/** Map a Wiki entityType to the best matching Name Generator category. */
export function entityTypeToNameCategory(entityType: string): NameCategory {
  switch (entityType) {
    case 'character':
    case 'persona':
      return 'person';
    case 'location':
      return 'place';
    case 'faction':
    case 'religion':
    case 'species':
      return 'faction';
    case 'item':
      return 'vesselOrItem';
    default:
      return 'place';
  }
}

/** Map a Name Generator category back to a default Wiki entityType. */
export function nameCategoryToEntityType(
  category: NameCategory,
): 'character' | 'location' | 'faction' | 'item' {
  switch (category) {
    case 'person':
      return 'character';
    case 'place':
      return 'location';
    case 'faction':
      return 'faction';
    case 'vesselOrItem':
      return 'item';
  }
}

function capitalize(word: string): string {
  if (!word) return '';
  return word.charAt(0).toUpperCase() + word.slice(1);
}

// ---------------------------------------------------------------------------
// FANTASY: Cohesive consonant-vowel syllable stitching + grounded compounds
// ---------------------------------------------------------------------------

const FANTASY_ONSETS = [
  'al', 'ar', 'bel', 'br', 'cael', 'cor', 'da', 'dor', 'el', 'er', 'fael',
  'gal', 'hal', 'ir', 'kael', 'kor', 'la', 'lor', 'ma', 'mar', 'na', 'or',
  'ra', 'ren', 'sa', 'ser', 'ta', 'tor', 'vael', 'val', 'ver', 'ys',
] as const;

const FANTASY_MEDIALS = [
  'a', 'e', 'i', 'o', 'ae', 'ia', 'an', 'en', 'in', 'or', 'al', 'el', 'is', 'ar',
] as const;

const FANTASY_CODAS = [
  'n', 'r', 's', 'th', 'l', 'd', 'v', 'en', 'or', 'is', 'an', 'ia', 'yn', 'as', 'el',
] as const;

const FANTASY_SURNAME_PREFIX = [
  'Ash', 'Black', 'Briar', 'Cinder', 'Crow', 'Dawn', 'Dusk', 'Elder', 'Ember',
  'Frost', 'Gale', 'Gray', 'Hawke', 'Iron', 'Lark', 'Moss', 'Night', 'Oak',
  'Pale', 'Red', 'Rowan', 'Salt', 'Silver', 'Stone', 'Storm', 'Thorn', 'Vale', 'Winter',
] as const;

const FANTASY_SURNAME_SUFFIX = [
  'born', 'bridge', 'brook', 'crest', 'fell', 'ford', 'garde', 'hall', 'hart',
  'helm', 'hold', 'keep', 'lock', 'mere', 'moor', 'ridge', 'shade', 'shield',
  'spire', 'stone', 'stride', 'vale', 'wall', 'ward', 'watch', 'weaver', 'wood',
] as const;

const FANTASY_PLACE_PREFIX = [
  'Alder', 'Ash', 'Black', 'Briar', 'Cinder', 'Cold', 'Crow', 'Dusk', 'East',
  'Elder', 'Ember', 'Frost', 'Gold', 'Gray', 'Green', 'High', 'Iron', 'King',
  'Mist', 'Moon', 'North', 'Oak', 'Pale', 'Red', 'River', 'Salt', 'Silver',
  'South', 'Stone', 'Sun', 'Thorn', 'Valen', 'West', 'White', 'Wind',
] as const;

const FANTASY_PLACE_SUFFIX = [
  'barrow', 'bay', 'bridge', 'brook', 'burg', 'cliff', 'crest', 'crossing',
  'fell', 'field', 'ford', 'gate', 'glen', 'haven', 'heath', 'hold', 'hollow',
  'keep', 'landing', 'march', 'mere', 'mill', 'moor', 'pass', 'port', 'reach',
  'ridge', 'rock', 'spire', 'stead', 'vale', 'watch', 'water', 'wick', 'wood',
] as const;

const FANTASY_PLACE_TITLES = [
  'Port', 'Fort', 'Mount', 'Keep of', 'Vale of', 'Cairn of', 'Abbey of', 'Bridge of',
] as const;

const FANTASY_FACTION_NOUNS = [
  'Lantern', 'Bell', 'Chalice', 'Crown', 'Thorn', 'Anvil', 'Banner', 'Cinder',
  'Compass', 'Crow', 'Key', 'Loom', 'Marrow', 'Mirror', 'Quill', 'Rose',
  'Scale', 'Shield', 'Spire', 'Stag', 'Tower', 'Veil', 'Wheel', 'Wolf',
] as const;

const FANTASY_FACTION_ADJS = [
  'Ashen', 'Crimson', 'Gilded', 'Hollow', 'Iron', 'Ivory', 'Obsidian', 'Ochre',
  'Pale', 'Quiet', 'Sable', 'Shattered', 'Silver', 'Sunken', 'Verdant', 'Wandering',
] as const;

const FANTASY_FACTION_KINDS = [
  'Order', 'Guild', 'Covenant', 'Fellowship', 'Circle', 'Company', 'Court',
  'Syndicate', 'Wardens', 'Consortium', 'Brotherhood', 'Conclave', 'Charter',
] as const;

const FANTASY_ITEM_ADJS = [
  'Ashen', 'Sunken', 'Gilded', 'Weeping', 'Oathbound', 'Pale', 'Glass', 'Ember',
  'Iron', 'Silver', 'Hollow', 'Shattered', 'Whispering', 'Starlit', 'Warden', 'Salt',
] as const;

const FANTASY_ITEM_NOUNS = [
  'Astrolabe', 'Blade', 'Chalice', 'Compass', 'Crown', 'Grimoire', 'Key',
  'Lantern', 'Locket', 'Mask', 'Quill', 'Reliquary', 'Ring', 'Scepter',
  'Seal', 'Spindle', 'Tome', 'Vial', 'Caravel', 'Galleon', 'Sloop',
] as const;

function stitchFantasySyllableName(rng: () => number): string {
  const onset = pickOne(FANTASY_ONSETS, rng);
  const useThree = rng() < 0.35;
  const medial = pickOne(FANTASY_MEDIALS, rng);
  const coda = pickOne(FANTASY_CODAS, rng);
  const raw = useThree
    ? `${onset}${medial}${pickOne(['l', 'r', 'n', 's', 'v', 'th'], rng)}${coda}`
    : `${onset}${coda}`;
  // Avoid triple repeated characters
  const cleaned = raw.replace(/(.)\1\1+/g, '$1$1');
  return capitalize(cleaned);
}

function generateFantasyName(category: NameCategory, rng: () => number): string {
  switch (category) {
    case 'person': {
      const first = stitchFantasySyllableName(rng);
      const roll = rng();
      if (roll < 0.65) {
        const pre = pickOne(FANTASY_SURNAME_PREFIX, rng);
        const suf = pickOne(FANTASY_SURNAME_SUFFIX, rng);
        const surname = pre.toLowerCase() === suf.toLowerCase() ? `${pre}ward` : `${pre}${suf}`;
        return `${first} ${surname}`;
      }
      if (roll < 0.85) {
        const place = `${pickOne(FANTASY_PLACE_PREFIX, rng)}${pickOne(FANTASY_PLACE_SUFFIX, rng)}`;
        return `${first} of ${place}`;
      }
      return `${first} ${stitchFantasySyllableName(rng)}`;
    }
    case 'place': {
      const roll = rng();
      const extraPlaces = getCachedCorporaNamesPack()?.englishTownsCities;
      if (extraPlaces && extraPlaces.length > 0 && roll < 0.18) {
        return pickOne(extraPlaces, rng);
      }
      if (roll < 0.6) {
        const pre = pickOne(FANTASY_PLACE_PREFIX, rng);
        const suf = pickOne(FANTASY_PLACE_SUFFIX, rng);
        return pre.toLowerCase() === suf.toLowerCase() ? `${pre}hold` : `${pre}${suf}`;
      }
      if (roll < 0.85) {
        const title = pickOne(FANTASY_PLACE_TITLES, rng);
        return `${title} ${stitchFantasySyllableName(rng)}`;
      }
      return `The ${pickOne(FANTASY_FACTION_ADJS, rng)} ${capitalize(pickOne(FANTASY_PLACE_SUFFIX, rng))}`;
    }
    case 'faction': {
      const roll = rng();
      if (roll < 0.45) {
        return `The ${pickOne(FANTASY_FACTION_ADJS, rng)} ${pickOne(FANTASY_FACTION_NOUNS, rng)} ${pickOne(FANTASY_FACTION_KINDS, rng)}`;
      }
      if (roll < 0.75) {
        return `${pickOne(FANTASY_FACTION_KINDS, rng)} of the ${pickOne(FANTASY_FACTION_ADJS, rng)} ${pickOne(FANTASY_FACTION_NOUNS, rng)}`;
      }
      return `House ${stitchFantasySyllableName(rng)}`;
    }
    case 'vesselOrItem': {
      const roll = rng();
      if (roll < 0.55) {
        return `The ${pickOne(FANTASY_ITEM_ADJS, rng)} ${pickOne(FANTASY_ITEM_NOUNS, rng)}`;
      }
      return `${stitchFantasySyllableName(rng)}'s ${pickOne(FANTASY_ITEM_NOUNS, rng)}`;
    }
  }
}

// ---------------------------------------------------------------------------
// MODERN: Grounded contemporary first/last, street/district, org, artifact
// ---------------------------------------------------------------------------

const MODERN_FIRST = [
  'Mara', 'Devon', 'Nadia', 'Tomas', 'Claire', 'Samir', 'Hannah', 'Kenji',
  'Elena', 'Marcus', 'Priya', 'Owen', 'Sofia', 'caleb', 'Tessa', 'Darius',
  'Mei', 'Gavin', 'Lucia', 'Tariq', 'Rachel', 'Noah', 'Amina', 'Victor',
  'Chloe', 'Rafael', 'Sora', 'Ben', 'Ingrid', 'Hector', 'Maya', 'Leo',
].map(capitalize);

const MODERN_LAST = [
  'Sato', 'Kowalski', 'Okafor', 'Herrera', 'Lindqvist', 'Patel', 'Mercer',
  'Delgado', 'Nguyen', 'Vance', 'Alvarez', 'Cho', 'Bauer', 'Haddad', 'Moreau',
  'Sullivan', 'Keller', 'Ramos', 'Park', 'Ferreira', 'Walsh', 'Idris',
  'Romero', 'Sorensen', 'Gallagher', 'Mendez', 'Tanaka', 'Brooks', 'Nolan', 'Cruz',
] as const;

const MODERN_PLACE_ROOTS = [
  'Mercer', 'Cedar', 'Harbor', 'Redwood', 'Bayside', 'Northgate', 'Oakridge',
  'Westbrook', 'Alder', 'Fairview', 'Riverton', 'Ashford', 'Linden', 'Summit',
  'Clearwater', 'Crestview', 'Midtown', 'Dockside', 'Eastport', 'Pinehurst',
] as const;

const MODERN_PLACE_TYPES = [
  'District', 'Station', 'Commons', 'Heights', 'Harbor', 'Square', 'Annex',
  'Landing', 'Park', 'Quarter', 'Point', 'Avenue', 'Plaza', 'Terminal', 'Row',
] as const;

const MODERN_STREETS = [
  'Maple', 'Cedar', '9th', '4th', 'Harbor', 'Broad', 'Union', 'Market',
  'Pine', 'Front', 'Canal', 'Main', 'State', 'Vine', 'Pearl',
] as const;

const MODERN_ORG_PREFIX = [
  'Vanguard', 'Harborline', 'Blackwood', 'Kestrel', 'Meridian', 'Northstar',
  'Summit', 'Cinder', 'Clearwater', 'Redline', 'Civic', 'Metro', 'Pacific',
  'Ironwood', 'Beacon', 'Keystone', 'Aegis', 'Cornerstone', 'Alder',
] as const;

const MODERN_ORG_SUFFIX = [
  'Logistics', 'Transit Authority', 'Capital', 'Security Group', 'Holdings',
  'Partners', 'Advisory', 'BioLabs', 'Media', 'Press', 'Dockworkers Union',
  'Foundation', 'Systems', 'Civic Trust', 'Freight', 'Clinic', 'Dispatch',
] as const;

const MODERN_ITEM_PREFIX = [
  'Project', 'Dossier', 'Ledger', 'Protocol', 'Manifest', 'Keycard',
  'Prototype', 'File', 'Tape', 'Ferry', 'Unit', 'Archive',
] as const;

const MODERN_ITEM_CODE = [
  'Glasswing', 'Redline', 'Nightjar', 'Halcyon', 'Blackwater', 'Kestrel',
  'Coldharbor', 'Clearview', 'Sunburst', 'Bayside', 'Mercer-7', '4B', '1988', '09',
] as const;

function generateModernName(category: NameCategory, rng: () => number): string {
  switch (category) {
    case 'person':
      return `${pickOne(MODERN_FIRST, rng)} ${pickOne(MODERN_LAST, rng)}`;
    case 'place': {
      const roll = rng();
      if (roll < 0.55) {
        return `${pickOne(MODERN_PLACE_ROOTS, rng)} ${pickOne(MODERN_PLACE_TYPES, rng)}`;
      }
      if (roll < 0.8) {
        const a: string = pickOne(MODERN_STREETS, rng);
        let b: string = pickOne(MODERN_STREETS, rng);
        if (b === a) b = 'Central';
        return `${a} & ${b}`;
      }
      return `Pier ${randInt(2, 48, rng)}, ${pickOne(MODERN_PLACE_ROOTS, rng)}`;
    }
    case 'faction': {
      const roll = rng();
      if (roll < 0.75) {
        return `${pickOne(MODERN_ORG_PREFIX, rng)} ${pickOne(MODERN_ORG_SUFFIX, rng)}`;
      }
      return `${pickOne(MODERN_LAST, rng)} & ${pickOne(MODERN_LAST, rng)} LLP`;
    }
    case 'vesselOrItem': {
      const roll = rng();
      const cn = getCachedCorporaNamesPack();
      if (cn && cn.milOperations.length > 0 && roll < 0.25) {
        return `Operation ${pickOne(cn.milOperations, rng)}`;
      }
      if (cn && cn.surveillanceProjects.length > 0 && roll < 0.38) {
        return `Project ${pickOne(cn.surveillanceProjects, rng)}`;
      }
      if (roll < 0.6) {
        return `${pickOne(MODERN_ITEM_PREFIX, rng)} ${pickOne(MODERN_ITEM_CODE, rng)}`;
      }
      return `The ${pickOne(MODERN_PLACE_ROOTS, rng)} ${pickOne(['Audit', 'Ledger', 'Blueprint', 'Manifest', 'Key'] as const, rng)}`;
    }
  }
}

// ---------------------------------------------------------------------------
// SCI-FI: Callsigns, relay codes, orbital colonies, charters, vessels
// ---------------------------------------------------------------------------

const SCIFI_FIRST = [
  'Kira', 'Soren', 'Tarin', 'Jex', 'Vesper', 'Reyes', 'Nyx', 'Dax',
  'Lyra', 'Cassian', 'Maren', 'Orin', 'Zara', 'Kael', 'Cora', 'Vane',
  'Ilya', 'Sable', 'Ronan', 'Ariadne', 'Talia', 'Bram', 'Nadia', 'Quill',
] as const;

const SCIFI_LAST = [
  'Vance', 'Takahashi', 'Orlov', 'Solis', 'Reyes', 'Korr', 'Mercer', 'Chen',
  'Voss', 'Al-Mansoor', 'Kovac', 'Sato', 'Harrow', 'Lind', 'Tarek', 'Novak',
  'Stratos', 'Mori', 'Calder', 'Okafor', 'Dorn', 'Vega', 'Kestrel', 'Hale',
] as const;

const SCIFI_CALLSIGNS = [
  'Spark', 'Vector', 'Drift', 'Echo', 'Glitch', 'Cinder', 'Pulse', 'Zero',
  'Static', 'Comet', 'Relay', 'Kestrel', 'Nova', 'Ghost', 'Beacon', 'Flux',
] as const;

const SCIFI_PLACE_NAMES = [
  'Kepler', 'Vesper', 'Helios', 'Vela', 'Cygnus', 'Aegis', 'Cinder', 'Lyra',
  'Borealis', 'Janus', 'Kestrel', 'Nadir', 'Orion', 'Perseus', 'Rift', 'Sable',
  'Tarsis', 'Valkyrie', 'Zenith', 'Kovacs', 'Meridian', 'Solstice',
] as const;

const SCIFI_PLACE_KINDS = [
  'Station', 'Anchorage', 'Relay', 'Outpost', 'Gate', 'Drift', 'Colony',
  'Orbital', 'Dock', 'Array', 'Citadel', 'Spindle', 'Port', 'Ring',
] as const;

const SCIFI_FACTION_PREFIX = [
  'Helios', 'Rimward', 'Aegis', 'Vesper', 'Free Relay', 'Kepler', 'Orbital',
  'Cygnus', 'Meridian', 'Solaris', 'Deep-Void', 'Ironclad', 'Frontier', 'Vela',
] as const;

const SCIFI_FACTION_KIND = [
  'Charter', 'Salvage Collective', 'Directorate', 'Mining Syndicate', 'Coalition',
  'Logistics', 'Navigators Guild', 'Free Fleet', 'Accord', 'Consortium', 'Cartel',
] as const;

const SCIFI_SHIP_PREFIX = ['ISV', 'RSV', 'CSS', 'MV', 'USV', 'FSV'] as const;

const SCIFI_VESSEL_ADJS = [
  'Quiet', 'Rust', 'Long', 'Pale', 'Drift', 'Red', 'Amber', 'Hollow',
  'Far', 'Glass', 'Cold', 'Last', 'Star', 'Deep', 'Silver', 'Iron',
] as const;

const SCIFI_VESSEL_NOUNS = [
  'Horizon', 'Runner', 'Meridian', 'Lantern', 'Kestrel', 'Vanguard', 'Vector',
  'Beacon', 'Nomad', 'Spindle', 'Cinder', 'Compass', 'Drifter', 'Courier',
] as const;

const SCIFI_TECH_ITEMS = [
  'Nav-Core', 'Cryo-Vault', 'Beacon Key', 'Jump-Chip', 'Blackbox', 'Transponder',
  'Data-Shard', 'Relay Cipher', 'Hull-Tag', 'Sensor Array',
] as const;

const GREEK_CODES = ['Alpha', 'Beta', 'Delta', 'Kappa', 'Sigma', 'Theta', 'Omega', 'Vega'] as const;

function generateScifiName(category: NameCategory, rng: () => number): string {
  switch (category) {
    case 'person': {
      const roll = rng();
      const first = pickOne(SCIFI_FIRST, rng);
      const last = pickOne(SCIFI_LAST, rng);
      if (roll < 0.35) {
        return `${first} "${pickOne(SCIFI_CALLSIGNS, rng)}" ${last}`;
      }
      if (roll < 0.55) {
        const rank = pickOne(['Cmdr.', 'Dr.', 'Capt.', 'Tech', 'Pilot', 'Envoy'] as const, rng);
        return `${rank} ${first} ${last}`;
      }
      return `${first} ${last}`;
    }
    case 'place': {
      const roll = rng();
      const planets = getCachedCorporaNamesPack()?.minorPlanets;
      const root =
        planets && planets.length > 0 && rng() < 0.45
          ? pickOne(planets, rng)
          : pickOne(SCIFI_PLACE_NAMES, rng);
      if (roll < 0.45) {
        return `${root}-${randInt(2, 19, rng)} ${pickOne(SCIFI_PLACE_KINDS, rng)}`;
      }
      if (roll < 0.75) {
        const letter = String.fromCharCode(65 + randInt(0, 25, rng));
        return `${pickOne(['Relay', 'Sector', 'Outpost', 'Gate'] as const, rng)} ${letter}-${randInt(1, 99, rng)}`;
      }
      return `${pickOne(SCIFI_PLACE_KINDS, rng)} ${root}`;
    }
    case 'faction': {
      const roll = rng();
      if (roll < 0.75) {
        return `${pickOne(SCIFI_FACTION_PREFIX, rng)} ${pickOne(SCIFI_FACTION_KIND, rng)}`;
      }
      return `${pickOne(SCIFI_PLACE_NAMES, rng)}-${randInt(2, 9, rng)} ${pickOne(SCIFI_FACTION_KIND, rng)}`;
    }
    case 'vesselOrItem': {
      const roll = rng();
      const vehicles = getCachedCorporaNamesPack()?.launchVehicles;
      if (vehicles && vehicles.length > 0 && roll < 0.25) {
        return `${pickOne(SCIFI_SHIP_PREFIX, rng)} ${pickOne(vehicles, rng)}`;
      }
      if (roll < 0.6) {
        return `${pickOne(SCIFI_SHIP_PREFIX, rng)} ${pickOne(SCIFI_VESSEL_ADJS, rng)} ${pickOne(SCIFI_VESSEL_NOUNS, rng)}`;
      }
      return `${pickOne(SCIFI_TECH_ITEMS, rng)} ${pickOne(GREEK_CODES, rng)}-${randInt(1, 14, rng)}`;
    }
  }
}

// ---------------------------------------------------------------------------
// NEUTRAL: Timeless, grounded names for any genre or crossover setting
// ---------------------------------------------------------------------------

const NEUTRAL_FIRST = [
  'Rowan', 'Elena', 'Julian', 'Maren', 'Soren', 'Tessa', 'Arthur', 'Clara',
  'Gideon', 'Nora', 'felix', 'Iris', 'Callum', 'Vera', 'Owen', 'Lydia',
  'Silas', 'Freya', 'Henrik', 'Amina', 'Cyrus', 'Juno', 'Elias', 'Corinne',
].map(capitalize);

const NEUTRAL_LAST = [
  'Mercer', 'Hale', 'Cross', 'Cole', 'Ward', 'Vance', 'Harbor', 'Stone',
  'Brenner', 'Shaw', 'Voss', 'Lin', 'Kerr', 'Morrow', 'Dunn', 'Fletcher',
  'bell', 'Quarry', 'Alden', 'Marsh', 'Rowe', 'Sutton', 'Vale', 'Wren',
].map(capitalize);

const NEUTRAL_PLACE_PRE = [
  'Port', 'North', 'South', 'East', 'West', 'Gray', 'Cedar', 'Stone',
  'Iron', 'Clear', 'High', 'Low', 'Old', 'New', 'Fair', 'Salt', 'Bridge',
] as const;

const NEUTRAL_PLACE_SUF = [
  'Mercer', 'watch', 'bridge', 'water', 'ridge', 'haven', 'ford', 'bay',
  'crossing', 'point', 'field', 'hollow', 'gate', 'market', 'landing', 'vale',
] as const;

const NEUTRAL_ORG_ADJS = [
  'Harbor', 'Northern', 'Southern', 'Archivist', 'Ironbridge', 'Survey',
  'Beacon', 'Crossroads', 'Frontier', 'Civic', 'Merchant', 'Free', 'Quiet',
] as const;

const NEUTRAL_ORG_NOUNS = [
  'Guild', 'Circle', 'Company', 'Watch', 'Council', 'Charter', 'League',
  'Exchange', 'Archive', 'Union', 'Compact', 'Bureau', 'Assembly',
] as const;

const NEUTRAL_ITEM_ADJS = [
  'Brass', 'Iron', 'Weathered', 'Sealed', 'Gilded', 'Forgotten', 'Silver',
  'Carved', 'Unmarked', 'Copper', 'Ciphered', 'Stolen', 'Tarnished',
] as const;

const NEUTRAL_ITEM_NOUNS = [
  'Compass', 'Ledger', 'Key', 'Lantern', 'Map-Case', 'Seal', 'Signal Box',
  'Chronometer', 'Charter', 'Manifest', 'Pendant', 'Journal', 'Vessel',
] as const;

function generateNeutralName(category: NameCategory, rng: () => number): string {
  switch (category) {
    case 'person':
      return `${pickOne(NEUTRAL_FIRST, rng)} ${pickOne(NEUTRAL_LAST, rng)}`;
    case 'place': {
      const roll = rng();
      if (roll < 0.5) {
        const pre = pickOne(NEUTRAL_PLACE_PRE, rng);
        const suf = pickOne(NEUTRAL_PLACE_SUF, rng);
        return pre === 'Port' || pre === 'Old' || pre === 'New'
          ? `${pre} ${capitalize(suf)}`
          : `${pre}${suf.toLowerCase()}`;
      }
      return `The ${pickOne(NEUTRAL_ORG_ADJS, rng)} ${capitalize(pickOne(NEUTRAL_PLACE_SUF, rng))}`;
    }
    case 'faction':
      return `The ${pickOne(NEUTRAL_ORG_ADJS, rng)} ${pickOne(NEUTRAL_ORG_NOUNS, rng)}`;
    case 'vesselOrItem':
      return `The ${pickOne(NEUTRAL_ITEM_ADJS, rng)} ${pickOne(NEUTRAL_ITEM_NOUNS, rng)}`;
  }
}

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

/** Generate a single genre-matched name for the given Setting Pack and category. */
export function generateName(
  packId: SettingPackId | string | null | undefined,
  category: NameCategory,
  seed?: string | number,
): string {
  const normalizedPack = normalizeSettingPackId(packId);
  const rng = createGeneratorRng(seed);
  return generateNameWithRng(normalizedPack, category, rng);
}

function generateNameWithRng(
  packId: SettingPackId,
  category: NameCategory,
  rng: () => number,
): string {
  switch (packId) {
    case 'fantasy':
      return generateFantasyName(category, rng);
    case 'modern':
      return generateModernName(category, rng);
    case 'scifi':
      return generateScifiName(category, rng);
    case 'neutral':
    default:
      return generateNeutralName(category, rng);
  }
}

/** Generate a batch of distinct genre-matched names (default 5). */
export function generateNameBatch(
  packId: SettingPackId | string | null | undefined,
  category: NameCategory,
  count = 5,
  seed?: string | number,
): string[] {
  const normalizedPack = normalizeSettingPackId(packId);
  const target = Math.max(1, Math.min(25, Math.floor(count)));
  const rng = createGeneratorRng(seed);
  const seen = new Set<string>();
  const results: string[] = [];
  const maxAttempts = target * 12;

  for (let i = 0; i < maxAttempts && results.length < target; i++) {
    const candidate = generateNameWithRng(normalizedPack, category, rng).trim();
    if (!candidate) continue;
    const key = candidate.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    results.push(candidate);
  }

  return results;
}

export interface ProfileBatchOptions {
  /** Built-in linguistic profile ID (lazy-loaded on demand). */
  profileId?: NameProfileId | null;
  /** Optional custom user-trained Markov model (takes precedence over built-in profile). */
  customModel?: MarkovModel | null;
  /** Fallback Setting Pack when neither customModel nor profileId is specified. */
  packId?: SettingPackId | string | null;
  category: NameCategory;
  count?: number;
  seed?: string | number;
  temperature?: number;
}

/**
 * Generate a batch of distinct names using a custom Markov model, a lazy-loaded
 * built-in linguistic profile, or the synchronous Setting Pack generator fallback.
 */
export async function generateProfileNameBatch(
  options: ProfileBatchOptions,
): Promise<string[]> {
  const target = Math.max(1, Math.min(25, Math.floor(options.count ?? 5)));
  const rng = createGeneratorRng(options.seed);
  const temperature = options.temperature ?? 1.0;

  let customModel = options.customModel ?? null;
  let profileId: NameProfileId | null =
    options.profileId && isNameProfileId(options.profileId) ? options.profileId : null;
  let corpus = profileId ? getCachedProfileCorpus(profileId) : null;

  if (!customModel && profileId && !corpus) {
    corpus = await loadNameProfileCorpus(profileId);
  }

  const seen = new Set<string>();
  const results: string[] = [];
  const maxAttempts = target * 16;
  const fallbackPack = normalizeSettingPackId(options.packId);

  for (let i = 0; i < maxAttempts && results.length < target; i++) {
    let candidate = '';
    if (customModel) {
      candidate = generateNameFromCustomModel(customModel, options.category, rng, temperature);
    } else if (profileId && corpus) {
      candidate = generateNameFromCompiledProfile(
        profileId,
        corpus,
        options.category,
        rng,
        temperature,
      );
    } else {
      candidate = generateNameWithRng(fallbackPack, options.category, rng);
    }
    const trimmed = candidate.trim();
    if (!trimmed) continue;
    const key = trimmed.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    results.push(trimmed);
  }

  return results;
}
