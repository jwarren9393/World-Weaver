import { normalizeSettingPackId, type SettingPackId } from '../worlds';
import {
  getCachedCorporaItemsPack,
  getCachedCorporaOraclePack,
  getCachedCorporaWorldPack,
  loadCorporaItemsPack,
  loadCorporaOraclePack,
  loadCorporaWorldPack,
} from './corporaPacks';
import { generateName, type NameCategory } from './names';
import { loadBranchCanonEntities, type CanonEntityRef } from './oracleDecks';
import { createGeneratorRng, pickOne } from './prng';
import {
  drawFromShuffleBag,
  loadOracleBagState,
  makeDeckKey,
  saveOracleBagState,
  type OracleBagState,
  type ShuffleBagKvAdapter,
} from './shuffleBag';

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
  boundToCanon?: boolean;
  injectedEntities?: string[];
  reshuffled?: boolean;
  remainingInDeck?: number;
}

export interface GenerateSparkOptions {
  packId: SettingPackId | string | null | undefined;
  category?: SparkCategory;
  seed?: string | number;
  bindToCanon?: boolean;
  canonEntities?: readonly CanonEntityRef[];
  bagState?: OracleBagState;
  worldId?: string | null;
  branchId?: string | null;
  adapter?: ShuffleBagKvAdapter;
}

export type GrammarTable = Readonly<Record<string, readonly string[]>>;

export interface ExpandGrammarOptions {
  packId?: SettingPackId;
  bindToCanon?: boolean;
  canonEntities?: readonly CanonEntityRef[];
  injectedEntities?: string[];
}

// ---------------------------------------------------------------------------
// Tracery-Style Nested Grammar Expander (with optional Canon Wikilink Binding)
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
      // Do not prepend article before a wikilink proper noun
      if (trimmed.startsWith('[[')) return trimmed;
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

function canonSlotToNameCategory(slot: string): NameCategory {
  switch (slot) {
    case 'character':
    case 'persona':
      return 'person';
    case 'location':
      return 'place';
    case 'faction':
      return 'faction';
    case 'item':
      return 'vesselOrItem';
    default:
      return 'person';
  }
}

function resolveEntitySlot(
  slotType: string,
  rng: () => number,
  options?: ExpandGrammarOptions,
  usedNames?: Set<string>,
): string | null {
  const normalizedSlot = slotType.toLowerCase();
  const bind = Boolean(options?.bindToCanon);
  const pool = options?.canonEntities ?? [];

  if (bind && pool.length > 0) {
    const matching = pool.filter((e) => {
      const et = e.entityType.toLowerCase();
      if (normalizedSlot === 'character') return et === 'character' || et === 'persona';
      return et === normalizedSlot;
    });
    const unused = usedNames
      ? matching.filter((e) => !usedNames.has(e.name.toLowerCase()))
      : matching;
    const candidates = unused.length > 0 ? unused : matching;
    if (candidates.length > 0) {
      const picked = pickOne(candidates, rng);
      usedNames?.add(picked.name.toLowerCase());
      options?.injectedEntities?.push(picked.name);
      return `[[${picked.name}]]`;
    }
  }

  // Fallback to procedural name generator if caller requested an entity slot without enough rows
  if (options?.packId) {
    const name = generateName(
      options.packId,
      canonSlotToNameCategory(normalizedSlot),
      Math.floor(rng() * 1_000_000),
    );
    usedNames?.add(name.toLowerCase());
    return name;
  }

  return null;
}

/**
 * Expand a Tracery-style template string containing `#token#`, `#entity:type#`,
 * or `#token.mod1.mod2#` placeholders against a grammar table.
 * Guaranteed to terminate and leave zero unresolved `#token#` placeholders.
 */
export function expandGrammar(
  template: string,
  grammar: GrammarTable,
  rng: () => number = Math.random,
  maxDepth = 16,
  options?: ExpandGrammarOptions,
  usedNames: Set<string> = new Set(),
): string {
  let current = template;
  const tokenRegex = /#([a-zA-Z0-9_:]+)((?:\.[a-zA-Z0-9_]+)*)#/g;

  for (let depth = 0; depth < maxDepth; depth++) {
    let replacedAny = false;
    const next = current.replace(tokenRegex, (_match, rawKey: string, rawMods: string) => {
      let value: string | null = null;

      if (rawKey.startsWith('entity:')) {
        const slotType = rawKey.slice('entity:'.length);
        value = resolveEntitySlot(slotType, rng, options, usedNames);
        if (value === null) {
          value = slotType;
        } else {
          replacedAny = true;
        }
      } else {
        const choices = grammar[rawKey];
        if (!choices || choices.length === 0) {
          return rawKey;
        }
        replacedAny = true;
        value = expandGrammar(
          pickOne(choices, rng),
          grammar,
          rng,
          maxDepth - depth - 1,
          options,
          usedNames,
        );
      }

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

  // Final safety scrub: guarantee zero unresolved `#token#` leaks
  return current
    .replace(/#([^#]+)#/g, (_m, inner: string) => inner.replace(/^entity:/, '').split('.')[0] ?? '')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

// ---------------------------------------------------------------------------
// Curated Genre-Matched Grammar Decks (multiple templates per category for Shuffle-Bag)
// ---------------------------------------------------------------------------

const FANTASY_GRAMMAR: GrammarTable = {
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
    '#charRole.a.capitalize# arrives at dusk bearing a torn crest, claiming someone #charEntanglement#.',
    'Everyone remembers the #charRole# #charTrait#, yet few realize they #charEntanglement#.',
    'A whispered plea reaches the council from #charRole.a# #charTrait#.',
    'Once loyal to #confActorA#, #charRole.a# now #charEntanglement#.',
    'At the crossroads market, #charRole.a# offers proof that a trusted figure #charEntanglement#.',
  ],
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
    'Travelers avoid the #locPlace#, #locAtmosphere#, ever since #locProblem#.',
    'Beneath #locPlace.a#, #locProblem# — a secret guarded by #confActorA#.',
    'Locals whisper that inside the #locPlace#, #locAtmosphere#, #locProblem#.',
    'A disputed charter names the #locPlace# as neutral ground, even though #locProblem#.',
  ],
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
    'An old truce frays overnight when #confSpark#, leaving #confActorA# blaming #confActorB#.',
    'Behind closed doors, #confActorA# quietly arms against #confActorB# over rumors that #confSpark#.',
    'A neutral envoy refuses to leave until #confActorA# and #confActorB# answer for how #confSpark#.',
  ],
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
    'A peddler quietly auctions #artItem.a# — rumor says it #artCatch#.',
    'Recovered from the ashes of a tollhouse: #artItem.a# that #artCatch#.',
    'Both #confActorA# and #confActorB# seek #artItem.a# because it #artCatch#.',
    'Stitched inside a pilgrim cloak waits #artItem.a# that #artCatch#.',
  ],
};

const MODERN_GRAMMAR: GrammarTable = {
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
    'After hours, #charRole.a# #charTrait# slips word that they #charEntanglement#.',
    'A colleague vouches for #charRole.a#, not realizing they #charEntanglement#.',
    'Security logs place #charRole.a# #charTrait# near the scene right after they #charEntanglement#.',
    'Someone at #confActorA# is paying to silence #charRole.a# who #charEntanglement#.',
  ],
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
    'Reporters keep staking out the #locPlace# because #locProblem#.',
    'An unsigned tip points to the #locPlace#, #locAtmosphere#, where #locProblem#.',
    'City Hall wants the #locPlace# rezoned quickly before anyone realizes #locProblem#.',
    'Night-shift crews refuse to enter the #locPlace# ever since #locProblem#.',
  ],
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
    'Lawyers for #confActorA# and #confActorB# trade subpoenas overnight once #confSpark#.',
    'An emergency hearing turns tense after #confSpark#, leaving #confActorA# scrambling to outmaneuver #confActorB#.',
    'Press lines go silent when #confSpark#, forcing #confActorA# to cut a deal with #confActorB#.',
  ],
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
    'Left anonymously at the front desk: #artItem.a# that #artCatch#.',
    'A retired clerk hands over #artItem.a#, swearing it #artCatch#.',
    'Both #confActorA# and #confActorB# are racing to bury #artItem.a# that #artCatch#.',
    'Found behind a loose ceiling tile: #artItem.a# that #artCatch#.',
  ],
};

const SCIFI_GRAMMAR: GrammarTable = {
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
    'Docking security flags #charRole.a# #charTrait# after word leaks they #charEntanglement#.',
    'On the outer ring, #charRole.a# quietly admits they #charEntanglement#.',
    'A frantic burst transmission comes from #charRole.a# #charTrait#.',
    'Before vanishing off-sensor, #charRole.a# #charTrait# #charEntanglement#.',
  ],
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
    'Freighter crews detour around the #locPlace# ever since #locProblem#.',
    'Customs locked down the #locPlace#, #locAtmosphere#, after #locProblem#.',
    'Salvagers swear the #locPlace# hides a black-box cache because #locProblem#.',
    'Emergency beacons pulse from the #locPlace#, #locAtmosphere#, where #locProblem#.',
  ],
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
    'An undeclared blockade forms once #confSpark#, pitting #confActorA# against #confActorB#.',
    'Encrypted dispatches blame #confActorA# for how #confSpark#, provoking #confActorB#.',
    'Trade lanes freeze overnight after #confSpark# catches #confActorA# and #confActorB# unprepared.',
  ],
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
    'Recovered from a drifting hulk: #artItem.a# that #artCatch#.',
    'A broker on the lower ring offers #artItem.a#, insisting it #artCatch#.',
    'Both #confActorA# and #confActorB# dispatched interceptors for #artItem.a# that #artCatch#.',
    'Found welded inside a coolant panel: #artItem.a# that #artCatch#.',
  ],
};

const NEUTRAL_GRAMMAR: GrammarTable = {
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
    'Townfolk trust #charRole.a# #charTrait#, unaware they #charEntanglement#.',
    'A courier delivers a sealed warning concerning #charRole.a# who #charEntanglement#.',
    'At the edge of the district, #charRole.a# #charTrait# prepares to disappear.',
    'Both sides try to recruit #charRole.a# once word leaks they #charEntanglement#.',
  ],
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
    'Travelers linger outside the #locPlace# because #locProblem#.',
    'Beneath the calm of the #locPlace#, #locAtmosphere#, #locProblem#.',
    'Local authorities quietly monitor the #locPlace# ever since #locProblem#.',
    'Old records contradict each other about the #locPlace#, where #locProblem#.',
  ],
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
    'A quiet pact unravels when #confSpark#, forcing #confActorA# to answer #confActorB#.',
    'Rumors point toward #confActorA# after #confSpark#, alarming #confActorB#.',
    'Mediators warn of an open breach between #confActorA# and #confActorB# once #confSpark#.',
  ],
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
    'An unmarked parcel arrives containing #artItem.a# that #artCatch#.',
    'Left behind after a hasty departure: #artItem.a# that #artCatch#.',
    'Both #confActorA# and #confActorB# want #artItem.a# because it #artCatch#.',
    'Tucked into an auction lot sits #artItem.a# that #artCatch#.',
  ],
};

// Canon-bound templates inject live branch-scoped `[[Entity Name]]` wikilinks.
const CANON_TEMPLATES_BY_CATEGORY: Readonly<Record<SparkCategory, readonly string[]>> = {
  characterHook: [
    '#entity:character# quietly confronts #entity:faction# near #entity:location#, claiming someone #charEntanglement#.',
    'Word reaches #entity:location# that #entity:character# #charEntanglement#.',
    '#entity:character# carries a secret ledger linking #entity:faction# to #entity:item#.',
    'After meeting secretly with #entity:character#, an envoy from #entity:faction# refuses to explain why they #charEntanglement#.',
  ],
  locationHook: [
    'At #entity:location#, #locAtmosphere#, #locProblem# — drawing the attention of #entity:faction#.',
    '#entity:character# warns travelers to stay clear of #entity:location# until #locProblem#.',
    'Hidden within #entity:location# lies evidence that #entity:faction# knew #locProblem#.',
    'Both #entity:faction# and #entity:character# claim jurisdiction over #entity:location#, where #locProblem#.',
  ],
  conflictHook: [
    'Tensions flare between #entity:faction# and #entity:character# at #entity:location# after #confSpark#.',
    'Rumors spread through #entity:location# that #confSpark#, putting #entity:faction# at odds with #entity:faction#.',
    '#entity:character# exposes a link between #entity:faction# and #entity:item# just as #confSpark#.',
    'An uneasy truce near #entity:location# unravels when #confSpark#, dragging #entity:character# into #entity:faction#’s dispute.',
  ],
  artifactOrLead: [
    '#entity:item# resurfaces at #entity:location#, where rumors say it #artCatch#.',
    '#entity:character# quietly offers #entity:item# to #entity:faction#, warning it #artCatch#.',
    'Missing from #entity:location#: #entity:item# — and #entity:faction# blames #entity:character#.',
    'A sealed note found beside #entity:item# at #entity:location# reveals it #artCatch#.',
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
  const cleaned = body.replace(/\[\[|\]\]/g, '').replace(/[.!?]+$/, '').trim();
  const words = cleaned.split(/\s+/).slice(0, 6).join(' ');
  if (words.length >= 8) {
    return words.length < cleaned.length ? `${words}…` : words;
  }
  return SPARK_CATEGORY_LABELS[category];
}

function mergeGrammarUnique(
  base: readonly string[] | undefined,
  extras: readonly string[],
): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const source of [base ?? [], extras]) {
    for (const item of source) {
      const cleaned = item.trim();
      if (!cleaned) continue;
      const key = cleaned.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      out.push(cleaned);
    }
  }
  return out;
}

/**
 * Enrich a base Setting Pack grammar with cached CC0 corpora seed packs.
 * Falls back transparently to the original built-in grammar before packs load.
 */
function resolveEnrichedGrammar(packId: SettingPackId): GrammarTable {
  const base = GRAMMAR_BY_PACK[packId];
  const world = getCachedCorporaWorldPack();
  const items = getCachedCorporaItemsPack();
  const oracle = getCachedCorporaOraclePack();
  if (!world && !items && !oracle) return base;

  const extraRoles: string[] = [];
  const extraPlaces: string[] = [];
  const extraAtmospheres: string[] = [];
  const extraProblems: string[] = [];
  const extraItems: string[] = [];
  const extraCatches: string[] = [];
  const extraSparks: string[] = [];

  if (oracle) {
    extraRoles.push(...oracle.characterArchetypes.slice(0, 40));
    extraPlaces.push(...oracle.settingArchetypes.slice(0, 35));
    extraItems.push(...oracle.artifactArchetypes.slice(0, 25));
    for (const omen of oracle.tarotOmens.slice(0, 20)) {
      extraCatches.push(`is tied to an omen — ${omen}`);
    }
    for (const hx of oracle.hexagrams.slice(0, 16)) {
      extraSparks.push(`echoes the sign of ${hx}`);
    }
    for (const prov of oracle.proverbs.slice(0, 20)) {
      extraCatches.push(`bears an inscription reading "${prov}"`);
    }
  }

  if (world) {
    extraPlaces.push(...world.rooms.slice(0, 30), ...world.passages.slice(0, 15));
    extraPlaces.push(...world.geographicFeatures.slice(0, 30));
    for (const wx of world.weatherConditions.slice(0, 24)) {
      extraAtmospheres.push(`beneath ${wx.toLowerCase()} skies`);
    }
    for (const hz of world.environmentalHazards.slice(0, 20)) {
      extraProblems.push(`reports of ${hz} force travelers onto longer routes`);
    }
    if (packId === 'fantasy' || packId === 'neutral') {
      for (const mon of world.monsters.slice(0, 24)) {
        extraProblems.push(`tracks suggesting a ${mon} is prowling the outskirts`);
      }
    }
    if (packId === 'modern' || packId === 'scifi') {
      for (const chem of world.toxicChemicals.slice(0, 20)) {
        extraProblems.push(`traces of ${chem} trigger a quiet containment sweep`);
      }
    }
  }

  if (items) {
    extraItems.push(
      ...items.objects.slice(0, 35),
      ...items.containers.slice(0, 20),
      ...items.clothing.slice(0, 20),
    );
    if (packId === 'fantasy' || packId === 'neutral') {
      extraItems.push(
        ...items.premodernWeapons.slice(0, 25),
        ...items.gemstones.slice(0, 25),
        ...items.fictionalMaterials.slice(0, 20),
      );
    } else {
      extraItems.push(
        ...items.metals.slice(0, 25),
        ...items.naturalMaterials.slice(0, 10),
      );
    }
    for (const scent of items.scents.slice(0, 24)) {
      extraAtmospheres.push(`carrying a faint scent of ${scent}`);
    }
  }

  return {
    ...base,
    charRole: mergeGrammarUnique(base['charRole'], extraRoles),
    locPlace: mergeGrammarUnique(base['locPlace'], extraPlaces),
    locAtmosphere: mergeGrammarUnique(base['locAtmosphere'], extraAtmospheres),
    locProblem: mergeGrammarUnique(base['locProblem'], extraProblems),
    artItem: mergeGrammarUnique(base['artItem'], extraItems),
    artCatch: mergeGrammarUnique(base['artCatch'], extraCatches),
    confSpark: mergeGrammarUnique(base['confSpark'], extraSparks),
  };
}

function generateSparkCore(
  options: GenerateSparkOptions,
): { result: SparkResult; nextBagState?: OracleBagState } {
  const normalizedPack = normalizeSettingPackId(options.packId);
  const rng = createGeneratorRng(options.seed);
  const resolvedCategory: SparkCategory = options.category ?? pickOne(SPARK_CATEGORIES, rng);
  const grammar = resolveEnrichedGrammar(normalizedPack);
  const canonEntities = options.canonEntities ?? [];
  const bindToCanon = Boolean(options.bindToCanon && canonEntities.length > 0);

  const templates = bindToCanon
    ? CANON_TEMPLATES_BY_CATEGORY[resolvedCategory]
    : (grammar[resolvedCategory] ?? []);

  let selectedTemplate = templates.length > 0 ? pickOne(templates, rng) : `#${resolvedCategory}#`;
  let nextBagState: OracleBagState | undefined;
  let reshuffled = false;
  let remainingInDeck: number | undefined;

  if (options.bagState && templates.length > 0) {
    const deckKey = makeDeckKey(
      normalizedPack,
      bindToCanon ? `canon:${resolvedCategory}` : resolvedCategory,
    );
    const draw = drawFromShuffleBag(options.bagState, deckKey, templates.length, options.seed ?? 'spark');
    selectedTemplate = templates[draw.index]!;
    nextBagState = draw.nextState;
    reshuffled = draw.reshuffled;
    remainingInDeck = draw.remaining;
  }

  const injectedEntities: string[] = [];
  const body = expandGrammar(selectedTemplate, grammar, rng, 16, {
    packId: normalizedPack,
    bindToCanon,
    canonEntities,
    injectedEntities,
  });

  return {
    result: {
      packId: normalizedPack,
      category: resolvedCategory,
      title: buildSparkTitle(body, resolvedCategory),
      body,
      entityType: categoryToEntityType(resolvedCategory),
      boundToCanon: bindToCanon,
      injectedEntities,
      reshuffled,
      remainingInDeck,
    },
    nextBagState,
  };
}

/**
 * Synchronous offline Spark generator (backward-compatible signature).
 * Supports both standalone blank-world expansion and optional canon binding.
 */
export function generateSpark(
  packId: SettingPackId | string | null | undefined,
  category?: SparkCategory,
  seed?: string | number,
  extra?: Pick<GenerateSparkOptions, 'bindToCanon' | 'canonEntities' | 'bagState'>,
): SparkResult {
  return generateSparkCore({
    packId,
    category,
    seed,
    bindToCanon: extra?.bindToCanon,
    canonEntities: extra?.canonEntities,
    bagState: extra?.bagState,
  }).result;
}

/**
 * Async shuffle-bag-persisted & optionally live SQLite-bound Spark Oracle.
 * Persists deck exhaustion indices in `app_kv` under `oracle_bag_state:<worldId>`
 * and respects the Branch Query Rule when loading canon entities.
 */
export async function generatePersistedSpark(
  options: GenerateSparkOptions,
): Promise<SparkResult> {
  // Lazily warm offline CC0 corpora packs (zero API calls, non-fatal if unavailable)
  await Promise.all([
    loadCorporaWorldPack(),
    loadCorporaItemsPack(),
    loadCorporaOraclePack(),
  ]);
  const bagState = options.bagState ?? (await loadOracleBagState(options.worldId, options.adapter));
  const canonEntities =
    options.bindToCanon && options.canonEntities === undefined
      ? await loadBranchCanonEntities(options.worldId, options.branchId)
      : (options.canonEntities ?? []);

  const { result, nextBagState } = generateSparkCore({
    ...options,
    bagState,
    canonEntities,
  });

  if (nextBagState) {
    try {
      await saveOracleBagState(options.worldId, nextBagState, options.adapter);
    } catch {
      // Non-fatal in offline/preview contexts without ready DB
    }
  }

  return result;
}
