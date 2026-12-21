import { normalizeSettingPackId, type SettingPackId } from '../worlds';
import { createGeneratorRng, pickOne } from './prng';

export type SparkCategory =
  | 'characterHook'
  | 'locationHook'
  | 'conflictHook'
  | 'artifactOrLead';

export const SPARK_CATEGORIES: readonly SparkCategory[] = [
  'characterHook',
  'locationHook',
  'conflictHook',
  'artifactOrLead',
];

export const SPARK_CATEGORY_LABELS: Readonly<Record<SparkCategory, string>> = {
  characterHook: 'Character Hook',
  locationHook: 'Location Hook',
  conflictHook: 'Conflict / Rumor',
  artifactOrLead: 'Artifact / Lead',
};

export interface SparkResult {
  packId: SettingPackId;
  category: SparkCategory;
  title: string;
  body: string;
  entityType: 'character' | 'location' | 'concept' | 'item';
}

export type GrammarTable = Readonly<Record<string, readonly string[]>>;

// ---------------------------------------------------------------------------
// Tracery-Style Nested Grammar Expander
// ---------------------------------------------------------------------------

function applyModifier(text: string, mod: string): string {
  switch (mod) {
    case 'capitalize':
      return text.length > 0 ? text.charAt(0).toUpperCase() + text.slice(1) : text;
    case 'capitalizeAll':
      return text.replace(/\b([a-z])/g, (m) => m.toUpperCase());
    case 'a': {
      const trimmed = text.trim();
      if (!trimmed) return text;
      const lower = trimmed.toLowerCase();
      // Simple English indefinite article heuristic
      const anExceptions = /^(honest|hour|heir|honor|honour)/;
      const aExceptions = /^(uni[a-z]+|use[a-z]*|euro|one\b|once\b)/;
      const useAn =
        anExceptions.test(lower) || (!aExceptions.test(lower) && /^[aeiou]/.test(lower));
      return `${useAn ? 'an' : 'a'} ${trimmed}`;
    }
    case 's': {
      const trimmed = text.trim();
      if (!trimmed) return text;
      if (/(s|sh|ch|x|z)$/i.test(trimmed)) return `${trimmed}es`;
      if (/[^aeiou]y$/i.test(trimmed)) return `${trimmed.slice(0, -1)}ies`;
      return `${trimmed}s`;
    }
    default:
      return text;
  }
}

/**
 * Expand a Tracery-style template string containing `#token#` or `#token.mod1.mod2#`
 * placeholders against a grammar table. Guaranteed to terminate and never leave
 * unresolved `#token#` leaks when all referenced keys exist in `grammar`.
 */
export function expandGrammar(
  template: string,
  grammar: GrammarTable,
  rng: () => number = Math.random,
  maxDepth = 16,
): string {
  let current = template;
  const tokenRegex = /#([a-zA-Z0-9_]+)((?:\.[a-zA-Z0-9_]+)*)#/g;

  for (let depth = 0; depth < maxDepth; depth++) {
    let replacedAny = false;
    const next = current.replace(tokenRegex, (_match, rawKey: string, rawMods: string) => {
      const choices = grammar[rawKey];
      if (!choices || choices.length === 0) {
        return rawKey;
      }
      replacedAny = true;
      // Recursively expand chosen value before applying modifiers
      let value = expandGrammar(pickOne(choices, rng), grammar, rng, maxDepth - depth - 1);
      if (rawMods) {
        const mods = rawMods.split('.').filter(Boolean);
        for (const mod of mods) {
          value = applyModifier(value, mod);
        }
      }
      return value;
    });
    current = next;
    if (!replacedAny) break;
  }

  return current.replace(/\s{2,}/g, ' ').trim();
}

// ---------------------------------------------------------------------------
// Curated Genre-Matched Grammar Decks
// ---------------------------------------------------------------------------

const FANTASY_GRAMMAR: GrammarTable = {
  // Character
  charRole: [
    'disgraced cartographer',
    'retired siege engineer',
    'hedge apothecary',
    'oathbound courier',
    'lantern-keeper',
    'debt-ridden tax bailiff',
    'wandering bell-founder',
    'exiled court archivist',
  ],
  charTrait: [
    'who refuses to cross running water',
    'who keeps a ledger of unspoken favors',
    'whose left hand bears a faded guild brand',
    'who speaks to nobody after dusk',
    'who carries a key with no known lock',
    'who can read forged royal seals on sight',
  ],
  charEntanglement: [
    'is secretly sheltering an heir everyone believes dead',
    'owes a blood debt to the local harbor magistrate',
    'stole the only reliable map of the flooded pass',
    'was paid to sabotage the upcoming treaty',
    'knows which noble house funded the border raids',
    'is bargaining with a rival guild to erase their past',
  ],
  characterHook: [
    '#charRole.a.capitalize# #charTrait# #charEntanglement#.',
  ],

  // Location
  locPlace: [
    'salt-crusted watchtower',
    'sunken bell-abbey',
    'toll-bridge market',
    'cliffside lantern-house',
    'abandoned glassworks',
    'mist-wrapped river lock',
    'walled pilgrim hospice',
  ],
  locAtmosphere: [
    'smelling of wet peat and forged iron',
    'lit only by green tallow candles',
    'crowded with merchants waiting out a three-day fog',
    'echoing with distant river barges and wind-chimes',
    'draped in faded banners from a forgotten truce',
  ],
  locProblem: [
    'the cellar cistern has begun draining into an uncharted ruin',
    'two rival wardens claim toll rights over the same gate',
    'every courier who sleeps here wakes missing one specific memory',
    'a sealed vault beneath the flagstones has started humming at low tide',
    'someone is quietly buying up every deed before the winter freeze',
  ],
  locationHook: [
    '#locPlace.a.capitalize#, #locAtmosphere#, where #locProblem#.',
  ],

  // Conflict
  confActorA: [
    'the River Guild',
    'the northern garrison',
    'House Vaelen',
    'the lantern wardens',
    'the salt-road caravaneers',
    'the cathedral chapter',
  ],
  confActorB: [
    'the harbor magistrate',
    'a splinter order of scribes',
    'the hill-fort barons',
    'smugglers from the marshes',
    'an envoy from the capital',
  ],
  confSpark: [
    'a border stone was moved overnight',
    'a grain barge arrived half-empty and locked from the inside',
    'the winter truce bell rang three days early',
    'a forged decree stripped fishing rights from the lower docks',
    'an heirloom seal vanished during a feast',
  ],
  conflictHook: [
    'Tensions flare between #confActorA# and #confActorB# after #confSpark#.',
    'Word spreads through the taverns that #confSpark#, forcing #confActorA# to confront #confActorB#.',
  ],

  // Artifact / Lead
  artItem: [
    'cracked brass astrolabe',
    'wax-sealed treaty draft',
    'hollow silver signet ring',
    'water-stained ship logbook',
    'carved bone tally-stick',
    'tarnished sanctuary bell',
  ],
  artCatch: [
    'reveals a hidden harbor only during lunar eclipses, but the ink fades when read aloud',
    'proves a sitting lord was never legally sworn in, and two assassins already know it exists',
    'unlocks an old treasury vault, though it requires a second half held by a sworn enemy',
    'names every spy in the port, except three of the names belong to trusted allies',
    'grants safe passage across the borderlands, yet binds the bearer to an old oath',
  ],
  artifactOrLead: [
    '#artItem.a.capitalize# that #artCatch#.',
  ],
};

const MODERN_GRAMMAR: GrammarTable = {
  // Character
  charRole: [
    'municipal zoning inspector',
    'night-shift transit dispatcher',
    'forensic accountant',
    'burned-out local reporter',
    'harbor crane operator',
    'independent title researcher',
    'retired precinct archivist',
    'off-the-books fixer',
  ],
  charTrait: [
    'who still carries a burner phone from an old case',
    'who never sits with their back to an exit',
    'who keeps photocopies of every deleted memo',
    'who knows every freight schedule in the county',
    'who refuses to use company email',
  ],
  charEntanglement: [
    'just discovered their own signature on a falsified permit',
    'is quietly feeding tips to a rival investigative desk',
    'owes a steep favor to the city council majority whip',
    'spotted a missing witness on a commuter platform at 2 a.m.',
    'holds the only unredacted copy of last year’s environmental audit',
  ],
  characterHook: [
    '#charRole.a.capitalize# #charTrait# #charEntanglement#.',
  ],

  // Location
  locPlace: [
    'half-renovated ferry terminal',
    'all-night diner under the expressway',
    'decommissioned water-pumping station',
    'glass-walled civic records annex',
    'rain-slicked container yard',
    'quiet rooftop parking deck',
  ],
  locAtmosphere: [
    'buzzing with fluorescent light and distant commuter rail',
    'smelling of burnt coffee, wet asphalt, and sea air',
    'empty except for a security guard who never looks up',
    'tucked between two stalled condo developments',
  ],
  locProblem: [
    'a private shell company just filed an emergency demolition order',
    'the security cameras loop fifteen minutes of old footage every Thursday',
    'local union stewards and city contractors are one argument from a shutdown',
    'a locked storage locker in the basement has been paid in cash for twelve years',
  ],
  locationHook: [
    '#locPlace.a.capitalize#, #locAtmosphere#, where #locProblem#.',
  ],

  // Conflict
  confActorA: [
    'the port authority',
    'the dockworkers union',
    'a Midtown development group',
    'the district attorney’s office',
    'a neighborhood housing coalition',
  ],
  confActorB: [
    'city hall',
    'a private logistics contractor',
    'an investigative podcast',
    'the transit board',
    'a rival brokerage',
  ],
  confSpark: [
    'a leaked memo exposed a quiet land-swap deal',
    'three substation transformers failed during the budget vote',
    'a key whistleblower missed their morning train',
    'an unsigned bid beat every local firm by exactly one percent',
    'a routine audit uncovered a decade-old phantom payroll',
  ],
  conflictHook: [
    'A quiet standoff erupts between #confActorA# and #confActorB# after #confSpark#.',
    'Rumors race through the district that #confSpark#, putting #confActorA# on a collision course with #confActorB#.',
  ],

  // Artifact / Lead
  artItem: [
    'water-damaged courier satchel',
    'encrypted USB drive taped inside a locker',
    '1998 zoning blueprint with margin notes',
    'unlisted maintenance keycard',
    'stamped customs manifest',
    'voicemail recording on an old flip phone',
  ],
  artCatch: [
    'links three shell companies to the same address, but the timestamp implicates a close ally',
    'opens a restricted freight elevator, though every swipe logs straight to corporate security',
    'proves the bridge inspection was falsified, yet the original engineer vanished last month',
    'names the real buyer behind the harbor buyout, and someone is already offering cash to bury it',
  ],
  artifactOrLead: [
    '#artItem.a.capitalize# that #artCatch#.',
  ],
};

const SCIFI_GRAMMAR: GrammarTable = {
  // Character
  charRole: [
    'rimward salvage pilot',
    'orbital traffic controller',
    'black-market cryo-medic',
    'disgraced jump-gate surveyor',
    'hydroponics chief',
    'charter compliance auditor',
    'retired relay technician',
  ],
  charTrait: [
    'who keeps a hand-drawn star chart off the network',
    'whose ship transponder still broadcasts a dead hull-code',
    'who refuses to enter a stasis pod',
    'who can diagnose a failing reactor by the hull hum',
    'who trades in unindexed telemetry',
  ],
  charEntanglement: [
    'pulled an unregistered beacon out of a restricted debris field',
    'owes three months of docking fees to a syndicate boss',
    'recognizes the voice on an anonymous distress loop',
    'smuggled a quarantined seed vault past customs',
    'knows which charter corp quietly disabled the outer relay',
  ],
  characterHook: [
    '#charRole.a.capitalize# #charTrait# #charEntanglement#.',
  ],

  // Location
  locPlace: [
    'spin-gravity refueling ring',
    'decommissioned listening relay',
    'sub-surface ice-mining habitat',
    'crowded free-port docking bay',
    'amber-lit salvage yard in high orbit',
    'quarantined botanical dome',
  ],
  locAtmosphere: [
    'humming with recycled air and flickering status strips',
    'smelling of ozone, machine oil, and damp moss',
    'packed with stranded freighter crews waiting on jump clearance',
    'bathed in cold blue light from a nearby gas giant',
  ],
  locProblem: [
    'the outer airlock logs show a docking that never appeared on radar',
    'coolant rationing has split the upper decks against the maintenance crew',
    'a ghost signal keeps overriding local comms every six hours',
    'two rival charters just declared competing salvage rights over the same hulk',
  ],
  locationHook: [
    '#locPlace.a.capitalize#, #locAtmosphere#, where #locProblem#.',
  ],

  // Conflict
  confActorA: [
    'the Rimward Salvage Collective',
    'the Orbital Transit Authority',
    'Helios Charter',
    'the Free Relay Coalition',
    'Station Nine’s dock union',
  ],
  confActorB: [
    'an outer-system mining syndicate',
    'the sector customs fleet',
    'a rival courier guild',
    'the habitat council',
    'an independent surveyor crew',
  ],
  confSpark: [
    'a jump-gate toll doubled without notice',
    'a sealed cargo pod drifted out of the exclusion zone',
    'the main comms relay went dark for forty minutes',
    'a defected navigator sold a shortcut through the debris belt',
    'a customs frigate impounded a medical supply runner',
  ],
  conflictHook: [
    'Sector channels light up between #confActorA# and #confActorB# after #confSpark#.',
    'Tension spikes across the lanes as #confSpark#, forcing #confActorA# to answer #confActorB#.',
  ],

  // Artifact / Lead
  artItem: [
    'scorched flight-recorder core',
    'encrypted jump-lane cipher',
    'unregistered cryo-pod manifest',
    'cracked orbital survey beacon',
    'forged diplomatic hull-tag',
    'pre-collapse nav-shard',
  ],
  artCatch: [
    'plots a stable route through a charted hazard, but the coordinates are forty years out of date',
    'proves a lost colony ship arrived intact, yet someone scrubbed the docking logs',
    'unlocks a dormant orbital cache, though activating it broadcasts a sector-wide ping',
    'contains an uncorrupted passenger list where one name shouldn’t exist',
  ],
  artifactOrLead: [
    '#artItem.a.capitalize# that #artCatch#.',
  ],
};

const NEUTRAL_GRAMMAR: GrammarTable = {
  // Character
  charRole: [
    'quiet archivist',
    'harbor master',
    'itinerant surveyor',
    'retired negotiator',
    'night watchman',
    'ledger clerk',
    'border courier',
  ],
  charTrait: [
    'who remembers every face that passes the gate',
    'who keeps two sets of books',
    'who never answers a direct question twice the same way',
    'who always arrives ten minutes before trouble starts',
    'who carries an unmarked letter they refuse to open',
  ],
  charEntanglement: [
    'is protecting a witness neither side knows survived',
    'owes a steep debt to the very person they are investigating',
    'quietly altered a boundary map five years ago',
    'holds the missing piece to an unresolved disappearance',
    'has been approached by two rival factions on the same night',
  ],
  characterHook: [
    '#charRole.a.capitalize# #charTrait# #charEntanglement#.',
  ],

  // Location
  locPlace: [
    'fog-bound harbor warehouse',
    'hilltop signal house',
    'half-empty crossroads inn',
    'stone archive above the river',
    'old foundry converted into a market',
    'quiet ferry landing at the edge of town',
  ],
  locAtmosphere: [
    'filled with low voices and the smell of rain',
    'lit by a single warm lamp visible from miles away',
    'crowded with travelers delayed by a sudden storm',
    'quiet enough to hear footsteps on the dock below',
  ],
  locProblem: [
    'the official map omits a whole wing of the building',
    'local supply shipments have been arriving a day late and lighter each week',
    'two prominent families both claim ownership of the land deed',
    'a locked room upstairs has been rented continuously by someone nobody has seen',
  ],
  locationHook: [
    '#locPlace.a.capitalize#, #locAtmosphere#, where #locProblem#.',
  ],

  // Conflict
  confActorA: [
    'the Harbor Guild',
    'the Northern Survey',
    'the local council',
    'the river merchants',
    'the Watchers',
  ],
  confActorB: [
    'an outside envoy',
    'a rival trading house',
    'the dockside union',
    'a former ally',
    'the archive keepers',
  ],
  confSpark: [
    'a vital bridge closed indefinitely for "repairs"',
    'an old charter surfaced contradicting the current border',
    'a trusted courier vanished with both keys to the vault',
    'a routine shipment turned out to be full of empty crates',
    'a private meeting was overheard by the wrong witness',
  ],
  conflictHook: [
    'An uneasy standoff builds between #confActorA# and #confActorB# after #confSpark#.',
    'Whispers spread quickly that #confSpark#, putting #confActorA# at odds with #confActorB#.',
  ],

  // Artifact / Lead
  artItem: [
    'sealed brass map-case',
    'annotated ledger with torn pages',
    'unmarked iron key',
    'water-stained travel journal',
    'cracked signal lantern',
    'signed letter never delivered',
  ],
  artCatch: [
    'points to a forgotten cache, yet the route crosses contested territory',
    'contradicts the official history of the founding, and someone wants it burned',
    'proves two rivals were once partners, though the final page is missing',
    'grants access to a restricted archive, but only at a steep personal cost',
  ],
  artifactOrLead: [
    '#artItem.a.capitalize# that #artCatch#.',
  ],
};

const GRAMMAR_BY_PACK: Readonly<Record<SettingPackId, GrammarTable>> = {
  neutral: NEUTRAL_GRAMMAR,
  fantasy: FANTASY_GRAMMAR,
  modern: MODERN_GRAMMAR,
  scifi: SCIFI_GRAMMAR,
};

function categoryToEntityType(
  category: SparkCategory,
): 'character' | 'location' | 'concept' | 'item' {
  switch (category) {
    case 'characterHook':
      return 'character';
    case 'locationHook':
      return 'location';
    case 'conflictHook':
      return 'concept';
    case 'artifactOrLead':
      return 'item';
  }
}

function buildSparkTitle(body: string, category: SparkCategory): string {
  const cleaned = body.replace(/[.!?]+$/, '').trim();
  const words = cleaned.split(/\s+/).slice(0, 6).join(' ');
  if (words.length >= 8) {
    return words.length < cleaned.length ? `${words}…` : words;
  }
  return SPARK_CATEGORY_LABELS[category];
}

/** Generate an offline genre-matched Spark prompt using the Tracery-style grammar. */
export function generateSpark(
  packId: SettingPackId | string | null | undefined,
  category?: SparkCategory,
  seed?: string | number,
): SparkResult {
  const normalizedPack = normalizeSettingPackId(packId);
  const rng = createGeneratorRng(seed);
  const resolvedCategory: SparkCategory = category ?? pickOne(SPARK_CATEGORIES, rng);
  const grammar = GRAMMAR_BY_PACK[normalizedPack];
  const body = expandGrammar(`#${resolvedCategory}#`, grammar, rng);

  return {
    packId: normalizedPack,
    category: resolvedCategory,
    title: buildSparkTitle(body, resolvedCategory),
    body,
    entityType: categoryToEntityType(resolvedCategory),
  };
}
