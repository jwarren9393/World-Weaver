import {
  buildInPlaceholders,
  dbClient,
  getBranchLineage,
  resolveBranchedRows,
  type BranchQueryFn,
} from '../../core/db';
import { normalizeSettingPackId, type SettingPackId } from '../worlds';
import {
  getCachedCorporaItemsPack,
  getCachedCorporaOraclePack,
  getCachedCorporaWorldPack,
  loadCorporaItemsPack,
  loadCorporaOraclePack,
  loadCorporaWorldPack,
} from './corporaPacks';
import { createGeneratorRng, pickOne } from './prng';
import {
  drawFromShuffleBag,
  loadOracleBagState,
  makeDeckKey,
  saveOracleBagState,
  type OracleBagState,
  type ShuffleBagKvAdapter,
} from './shuffleBag';

export type OraclePairKind = 'actionTheme' | 'descriptorFocus';

export const ORACLE_PAIR_KINDS: readonly OraclePairKind[] = ['actionTheme', 'descriptorFocus'];

export const ORACLE_PAIR_KIND_LABELS: Readonly<Record<OraclePairKind, string>> = {
  actionTheme: 'Action + Theme',
  descriptorFocus: 'Descriptor + Focus',
};

export interface OraclePairDeck {
  actions: readonly string[];
  themes: readonly string[];
  descriptors: readonly string[];
  focuses: readonly string[];
}

export interface OraclePairResult {
  packId: SettingPackId;
  kind: OraclePairKind;
  first: string;
  second: string;
  pairText: string;
  reshuffled: boolean;
  remaining: number;
}

/** Lightweight canon entity reference pulled branch-safely from SQLite. */
export interface CanonEntityRef {
  id: string;
  name: string;
  entityType: string;
  summary: string;
  aliases: string[];
}

// ---------------------------------------------------------------------------
// Curated Abstract Oracle Pair Decks (~64 items per slot per SettingPack)
// ---------------------------------------------------------------------------

const NEUTRAL_PAIRS: OraclePairDeck = {
  actions: [
    'Abandon', 'Accuse', 'Alter', 'Bargain', 'Betray', 'Blockade', 'Bribe', 'Bury',
    'Claim', 'Conceal', 'Confront', 'Contain', 'Corrupt', 'Counter', 'Cross', 'Decipher',
    'Defend', 'Delay', 'Deliver', 'Deny', 'Detain', 'Discredit', 'Divert', 'Endure',
    'Enforce', 'Escort', 'Evacuate', 'Expose', 'Fabricate', 'Forsake', 'Fracture', 'Guard',
    'Hide', 'Implicate', 'Infiltrate', 'Inspect', 'Intercept', 'Isolate', 'Leverage', 'Lose',
    'Mask', 'Mediate', 'Mislead', 'Negotiate', 'Omit', 'Pardon', 'Petition', 'Poison',
    'Preserve', 'Provoke', 'Pursue', 'Ration', 'Reclaim', 'Refute', 'Relocate', 'Reveal',
    'Sabotage', 'Salvage', 'Secure', 'Seize', 'Sever', 'Silence', 'Smuggle', 'Withhold',
  ],
  themes: [
    'Alliance', 'Archive', 'Authority', 'Betrayal', 'Birthright', 'Border', 'Burden', 'Charter',
    'Debt', 'Deception', 'Decree', 'Defection', 'Dispute', 'Duty', 'Evidence', 'Exile',
    'Famine', 'Favor', 'Feud', 'Grievance', 'Harbor', 'Heirloom', 'Honor', 'Identity',
    'Inheritance', 'Judgment', 'Jurisdiction', 'Key', 'Ledger', 'Legacy', 'Leverage', 'Lineage',
    'Loss', 'Loyalty', 'Mandate', 'Memory', 'Mercy', 'Messenger', 'Oath', 'Omen',
    'Pardon', 'Passage', 'Patron', 'Privilege', 'Promise', 'Proof', 'Protection', 'Reputation',
    'Rumor', 'Sanctuary', 'Scandal', 'Secret', 'Silence', 'Succession', 'Supply', 'Surrender',
    'Testimony', 'Trade', 'Treason', 'Truce', 'Trust', 'Vault', 'Vengeance', 'Witness',
  ],
  descriptors: [
    'Absent', 'Ancient', 'Anonymous', 'Bitter', 'Brittle', 'Buried', 'Clandestine', 'Closed',
    'Contested', 'Costly', 'Cracked', 'Deceptive', 'Delayed', 'Desperate', 'Disgraced', 'Distant',
    'Dormant', 'Doubtful', 'Eager', 'Empty', 'Estranged', 'Exhausted', 'Exiled', 'Faded',
    'Falsified', 'Forged', 'Forgotten', 'Fragile', 'Guarded', 'Hidden', 'Hollow', 'Hostile',
    'Hushed', 'Illicit', 'Incomplete', 'Indebted', 'Isolated', 'Leaked', 'Locked', 'Lost',
    'Marked', 'Missing', 'Muted', 'Narrow', 'Obscured', 'Outdated', 'Overdue', 'Owed',
    'Partial', 'Public', 'Quarantined', 'Quiet', 'Rationed', 'Redacted', 'Reluctant', 'Remote',
    'Rival', 'Sealed', 'Shared', 'Shifting', 'Silent', 'Stolen', 'Strained', 'Unspoken',
  ],
  focuses: [
    'Alibi', 'Apprentice', 'Barge', 'Beacon', 'Boundary', 'Bridge', 'Cache', 'Caretaker',
    'Cask', 'Charter', 'Cistern', 'Clerk', 'Contract', 'Convoy', 'Council', 'Courier',
    'Covenant', 'Deed', 'Deputy', 'Dock', 'Docket', 'Envoy', 'Estate', 'Ferry',
    'Gatehouse', 'Grant', 'Guardhouse', 'Guild', 'Harbor', 'Heir', 'Inn', 'Inspector',
    'Inventory', 'Journal', 'Keyhole', 'Lantern', 'Ledger', 'Letter', 'Lock', 'Manifest',
    'Map', 'Market', 'Mill', 'Notice', 'Passage', 'Permit', 'Pier', 'Quarry',
    'Records', 'Road', 'Seal', 'Sentinel', 'Shipment', 'Signet', 'Sluice', 'Storehouse',
    'Survey', 'Toll', 'Tower', 'Treaty', 'Tribute', 'Vault', 'Warden', 'Watch',
  ],
};

const FANTASY_PAIRS: OraclePairDeck = {
  actions: [
    'Abjure', 'Anoint', 'Banish', 'Bargain', 'Bequeath', 'Betray', 'Bind', 'Bless',
    'Break', 'Call', 'Carve', 'Cast', 'Claim', 'Consecrate', 'Corrupt', 'Crown',
    'Curse', 'Defile', 'Desecrate', 'Divine', 'Drown', 'Ensnare', 'Entomb', 'Exile',
    'Exorcise', 'Fetter', 'Forge', 'Forswear', 'Fracture', 'Guard', 'Hallow', 'Harrow',
    'Hide', 'Invoke', 'Kindle', 'Kneel', 'Brand', 'Marry', 'Mourn', 'Oathbreak',
    'Pilfer', 'Pledge', 'Plunder', 'Purge', 'Ransom', 'Reap', 'Reclaim', 'Renounce',
    'Resurrect', 'Sanctify', 'Scry', 'Seal', 'Sever', 'Shackle', 'Shatter', 'Shelter',
    'Smuggle', 'Summon', 'Swear', 'Tithe', 'Unbind', 'Usurp', 'Ward', 'Whisper',
  ],
  themes: [
    'Ash', 'Bane', 'Barrow', 'Bell', 'Birthright', 'Blight', 'Bloodline', 'Bond',
    'Chalice', 'Charter', 'Cinder', 'Covenant', 'Crown', 'Crypt', 'Curse', 'Dawn',
    'Debt', 'Demesne', 'Dirge', 'Doom', 'Dynasty', 'Eclipse', 'Ember', 'Fealty',
    'Fief', 'Grail', 'Hearth', 'Heresy', 'Hollow', 'Honor', 'Idol', 'Kinship',
    'Lantern', 'Lore', 'Martyr', 'Memory', 'Mire', 'Myth', 'Oath', 'Omen',
    'Oracle', 'Pact', 'Penance', 'Pilgrim', 'Plague', 'Prophecy', 'Pyre', 'Relic',
    'Rite', 'Ruin', 'Runes', 'Sanctuary', 'Scepter', 'Sepulcher', 'Shroud', 'Siege',
    'Sigil', 'Sovereignty', 'Spell', 'Throne', 'Tithe', 'Truce', 'Vow', 'Wraith',
  ],
  descriptors: [
    'Accursed', 'Ashen', 'Asleep', 'Blighted', 'Bloodied', 'Brazen', 'Brittle', 'Broken',
    'Charnel', 'Cloaked', 'Craven', 'Crowned', 'Cursed', 'Drowned', 'Elder', 'Eldritch',
    'Faded', 'Fallen', 'Fallow', 'False', 'Feckless', 'Fettered', 'Forgotten', 'Forsaken',
    'Frostbound', 'Gilded', 'Grim', 'Hallowed', 'Haunted', 'Hearthless', 'Hollow', 'Horned',
    'Ironbound', 'Mourning', 'Nameless', 'Oathbound', 'Pale', 'Penitent', 'Profane', 'Rusted',
    'Sacred', 'Salt-crusted', 'Scarred', 'Sealed', 'Severed', 'Shrouded', 'Silenced', 'Sunken',
    'Sworn', 'Tarnished', 'Thorned', 'Toll-bound', 'Unburied', 'Unclaimed', 'Unforgiven', 'Unlit',
    'Veiled', 'Waning', 'Warded', 'Weeping', 'Wicked', 'Wintered', 'Withered', 'Woven',
  ],
  focuses: [
    'Abbey', 'Altar', 'Astrolabe', 'Banner', 'Barrow', 'Belfry', 'Blade', 'Bridge',
    'Cairn', 'Cathedral', 'Cauldron', 'Censer', 'Chalice', 'Citadel', 'Cloister', 'Codex',
    'Crown', 'Crypt', 'Dagger', 'Gate', 'Grimoire', 'Hearth', 'Heir', 'Hospice',
    'Keep', 'Key', 'Lantern', 'Loom', 'Manor', 'Mask', 'Mausoleum', 'Monolith',
    'Obelisk', 'Orchard', 'Ossuary', 'Pillar', 'Quarry', 'Reliquary', 'Ring', 'Road',
    'Saddle', 'Scroll', 'Seal', 'Sentinel', 'Sept', 'Shrine', 'Signet', 'Spire',
    'Staff', 'Standard', 'Stele', 'Swords', 'Tapestry', 'Temple', 'Throne', 'Tollgate',
    'Tome', 'Tower', 'Vault', 'Vellum', 'Watchtower', 'Waystone', 'Well', 'Wyvern',
  ],
};

const MODERN_PAIRS: OraclePairDeck = {
  actions: [
    'Audit', 'Bailout', 'Blackmail', 'Block', 'Bribe', 'Bug', 'Bury', 'Cancel',
    'Check', 'Clear', 'Close', 'Coerce', 'Collude', 'Cover', 'Cut', 'Default',
    'Delete', 'Demolish', 'Deport', 'Detain', 'Dilute', 'Discredit', 'Divert', 'Dock',
    'Dodge', 'Draft', 'Evict', 'Expose', 'Extradite', 'Falsify', 'File', 'Freeze',
    'Gerrymander', 'Hijack', 'Implicate', 'Impound', 'Indict', 'Infiltrate', 'Intercept', 'Launder',
    'Leak', 'Lobby', 'Lockout', 'Mediate', 'Merge', 'Outbid', 'Pardon', 'Plant',
    'Plead', 'Press', 'Quarantine', 'Raid', 'Redact', 'Refinance', 'Repossess', 'Retract',
    'Sanction', 'Scrub', 'Sell', 'Settle', 'Shred', 'Subpoena', 'Tap', 'Tip',
  ],
  themes: [
    'Acquisition', 'Alibi', 'Amendment', 'Approval', 'Audit', 'Bail', 'Ballot', 'Bid',
    'Bond', 'Bribery', 'Budget', 'Buyout', 'Campaign', 'Charter', 'Clearance', 'Collateral',
    'Commission', 'Compliance', 'Conflict', 'Consent', 'Contract', 'Coverage', 'Deadline', 'Debt',
    'Deed', 'Default', 'Dossier', 'Easement', 'Election', 'Embargo', 'Escrow', 'Ethics',
    'Eviction', 'Evidence', 'Extension', 'Filing', 'Foreclosure', 'Fraud', 'Grant', 'Grievance',
    'Hush', 'Immunity', 'Injunction', 'Insurance', 'Jurisdiction', 'Lease', 'Leverage', 'License',
    'Lien', 'Merger', 'Motion', 'Oversight', 'Payroll', 'Permit', 'Plea', 'Precedent',
    'Privacy', 'Proxy', 'Quorum', 'Ransom', 'Recall', 'Recusal', 'Sanction', 'Zoning',
  ],
  descriptors: [
    'After-hours', 'Anonymous', 'Backdated', 'Bankrupt', 'Blacklisted', 'Buried', 'Cash-only', 'Certified',
    'Classified', 'Closed-door', 'Condemned', 'Contested', 'Decommissioned', 'Defaulted', 'Delayed', 'Deleted',
    'Disputed', 'Dormant', 'Duplicate', 'Emergency', 'Encrypted', 'Expired', 'Falsified', 'Federal',
    'Frozen', 'Ghost', 'High-rise', 'Hollow', 'Hostile', 'Illicit', 'Inactive', 'Indicted',
    'Informal', 'Interim', 'Leaked', 'Liquidated', 'Locked', 'Low-ball', 'Midtown', 'Missing',
    'Municipal', 'Off-book', 'Offshore', 'Outdated', 'Overdue', 'Pending', 'Private', 'Probationary',
    'Public', 'Quiet', 'Redacted', 'Restricted', 'Retroactive', 'Sealed', 'Secondary', 'Shell',
    'Stalled', 'Suspended', 'Temp', 'Unfiled', 'Unionized', 'Unlisted', 'Unsecured', 'Vacant',
  ],
  focuses: [
    'Account', 'Alley', 'Annex', 'Badge', 'Blueprint', 'Broker', 'Burner', 'Camera',
    'Checkbook', 'Clinic', 'Container', 'Contract', 'Corner', 'Courthouse', 'Crane', 'Desk',
    'Dispatch', 'Docket', 'Drive', 'Elevator', 'Escrow', 'Fax', 'File', 'Folder',
    'Garage', 'Gate', 'Helpline', 'Hospital', 'Hotel', 'Inspector', 'Keycard', 'Kiosk',
    'Ledger', 'Locker', 'Lobby', 'Manifest', 'Memo', 'Meter', 'Overpass', 'Parking',
    'Passport', 'Payroll', 'Permit', 'Platform', 'Precinct', 'Press', 'Receipt', 'Router',
    'Safe', 'Server', 'Shipment', 'Station', 'Substation', 'Subway', 'Switchboard', 'Tabloid',
    'Terminal', 'Ticker', 'Trailer', 'Truck', 'Union', 'Vault', 'Voicemail', 'Warehouse',
  ],
};

const SCIFI_PAIRS: OraclePairDeck = {
  actions: [
    'Abort', 'Airlock', 'Beam', 'Blockade', 'Board', 'Breach', 'Broadcast', 'Burn',
    'Bypass', 'Calibrate', 'Capture', 'Claim', 'Cloak', 'Clone', 'Compile', 'Contain',
    'Corrupt', 'Decrypt', 'Deorbit', 'Deploy', 'Dock', 'Drift', 'Dump', 'Encrypt',
    'Evacuate', 'Extract', 'Fabricate', 'Flush', 'Force', 'Hack', 'Hail', 'Harvest',
    'Impound', 'Inject', 'Intercept', 'Isolate', 'Jam', 'Jettison', 'Jump', 'Lock',
    'Mask', 'Mine', 'Mutate', 'Navigate', 'Override', 'Patch', 'Ping', 'Purge',
    'Quarantine', 'Reboot', 'Reclaim', 'Redirect', 'Relay', 'Rendezvous', 'Reroute', 'Salvage',
    'Scan', 'Scrub', 'Scuttle', 'Seal', 'Sever', 'Signal', 'Spoof', 'Transmit',
  ],
  themes: [
    'Aether', 'Allocation', 'Anomaly', 'Autonomy', 'Beacon', 'Biomass', 'Blacklist', 'Breach',
    'Bounty', 'Cargo', 'Charter', 'Cipher', 'Clearance', 'Colony', 'Contagion', 'Coolant',
    'Coordinates', 'Corridor', 'Crew', 'Cryo', 'Cycle', 'Data', 'Debris', 'Drift',
    'Ecology', 'Emission', 'Encryption', 'Entropy', 'Exclusion', 'Faction', 'Fuel', 'Gravity',
    'Habitat', 'Harvest', 'Hazard', 'Horizon', 'Hull', 'Immunity', 'Impulse', 'Jump-lane',
    'Latency', 'License', 'Life-support', 'Manifest', 'Memory', 'Mutation', 'Orbit', 'Outpost',
    'Override', 'Payload', 'Protocol', 'Proxy', 'Quarantine', 'Quota', 'Radiation', 'Ration',
    'Relay', 'Salvage', 'Sector', 'Signal', 'Stasis', 'Telemetry', 'Transit', 'Uplink',
  ],
  descriptors: [
    'Abandoned', 'Adrift', 'Amber', 'Analog', 'Anchored', 'Automated', 'Blackout', 'Bleed-off',
    'Broken', 'Cached', 'Cold', 'Corrupted', 'Damaged', 'Dark', 'Decommissioned', 'Deep-space',
    'Degraded', 'Depleted', 'Derelict', 'Docked', 'Dormant', 'Encrypted', 'Expended', 'Failed',
    'Forged', 'Fractured', 'Ghost', 'High-orbit', 'Hostile', 'Hot', 'Impounded', 'Inbound',
    'Infected', 'Isolated', 'Jammed', 'Lagging', 'Leaking', 'Locked', 'Low-power', 'Offline',
    'Orbital', 'Outbound', 'Outer', 'Overheated', 'Partial', 'Pre-collapse', 'Pressurized', 'Primary',
    'Quarantined', 'Radiation-lit', 'Rationed', 'Recursive', 'Restricted', 'Rimward', 'Rogue', 'Salvaged',
    'Scrambled', 'Sealed', 'Secondary', 'Silent', 'Stalled', 'Static', 'Sub-surface', 'Unregistered',
  ],
  focuses: [
    'Airlock', 'Antenna', 'Array', 'Barge', 'Battery', 'Bay', 'Beacon', 'Bridge',
    'Bulkhead', 'Cache', 'Capsule', 'Chart', 'Cipher', 'Colony', 'Comm-sat', 'Conduit',
    'Console', 'Core', 'Cradle', 'Crate', 'Cryo-pod', 'Deck', 'Dome', 'Drone',
    'Emitter', 'Engine', 'Freighter', 'Frigate', 'Gate', 'Generator', 'Habitat', 'Hangar',
    'Hull', 'Hydroponics', 'Injector', 'Interface', 'Keel', 'Lab', 'Lift', 'Lock',
    'Log', 'Manifest', 'Module', 'Nav-shard', 'Node', 'Pod', 'Port', 'Probe',
    'Pump', 'Reactor', 'Recorder', 'Relay', 'Ring', 'Rover', 'Scanner', 'Scrubber',
    'Sensor', 'Shroud', 'Shuttle', 'Silo', 'Station', 'Suite', 'Transponder', 'Valve',
  ],
};

export const ORACLE_PAIR_DECKS: Readonly<Record<SettingPackId, OraclePairDeck>> = {
  neutral: NEUTRAL_PAIRS,
  fantasy: FANTASY_PAIRS,
  modern: MODERN_PAIRS,
  scifi: SCIFI_PAIRS,
};

function titleWord(word: string): string {
  const t = word.trim();
  if (!t) return '';
  return t.charAt(0).toUpperCase() + t.slice(1);
}

function mergeUniqueWords(base: readonly string[], extras: readonly string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const source of [base, extras]) {
    for (const item of source) {
      const cleaned = titleWord(item);
      if (!cleaned) continue;
      const key = cleaned.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      out.push(cleaned);
    }
  }
  return out;
}

function resolveEnrichedPairDeck(packId: SettingPackId): OraclePairDeck {
  const base = ORACLE_PAIR_DECKS[packId];
  const oracle = getCachedCorporaOraclePack();
  const items = getCachedCorporaItemsPack();
  const world = getCachedCorporaWorldPack();
  if (!oracle && !items && !world) return base;

  const actions = oracle
    ? mergeUniqueWords(base.actions, oracle.actionWords.slice(0, 48))
    : [...base.actions];
  const themes = mergeUniqueWords(base.themes, [
    ...(oracle ? oracle.eventArchetypes.slice(0, 24) : []),
    ...(oracle ? oracle.tarotOmens.slice(0, 24).map((o) => o.split(':')[0] ?? o) : []),
    ...(world ? world.governmentForms.slice(0, 16) : []),
  ]);
  const descriptors = oracle
    ? mergeUniqueWords(base.descriptors, [
        ...oracle.descriptions.slice(0, 40),
        ...oracle.adjs.slice(0, 32),
      ])
    : [...base.descriptors];
  const focuses = mergeUniqueWords(base.focuses, [
    ...(oracle ? oracle.artifactArchetypes.slice(0, 20) : []),
    ...(oracle ? oracle.characterArchetypes.slice(0, 20) : []),
    ...(oracle ? oracle.settingArchetypes.slice(0, 20) : []),
    ...(items ? items.objects.slice(0, 24) : []),
    ...(items ? items.containers.slice(0, 12) : []),
    ...(items ? items.premodernWeapons.slice(0, 12) : []),
    ...(world ? world.passages.slice(0, 10) : []),
  ]);

  return { actions, themes, descriptors, focuses };
}

/** Roll an abstract oracle pair (`Action + Theme` or `Descriptor + Focus`) offline. */
export function rollOraclePair(options: {
  packId: SettingPackId | string | null | undefined;
  kind?: OraclePairKind;
  seed?: string | number;
  bagState?: OracleBagState;
}): { result: OraclePairResult; nextBagState?: OracleBagState } {
  const normalizedPack = normalizeSettingPackId(options.packId);
  const deck = resolveEnrichedPairDeck(normalizedPack);
  const rng = createGeneratorRng(options.seed);
  const kind: OraclePairKind = options.kind ?? pickOne(ORACLE_PAIR_KINDS, rng);

  const listA = kind === 'actionTheme' ? deck.actions : deck.descriptors;
  const listB = kind === 'actionTheme' ? deck.themes : deck.focuses;

  if (options.bagState) {
    const keyA = makeDeckKey(normalizedPack, `${kind}:a`);
    const keyB = makeDeckKey(normalizedPack, `${kind}:b`);
    const drawA = drawFromShuffleBag(options.bagState, keyA, listA.length, options.seed ?? 'pair');
    const drawB = drawFromShuffleBag(drawA.nextState, keyB, listB.length, options.seed ?? 'pair');
    const first = listA[drawA.index]!;
    const second = listB[drawB.index]!;
    return {
      result: {
        packId: normalizedPack,
        kind,
        first,
        second,
        pairText: `${first} / ${second}`,
        reshuffled: drawA.reshuffled || drawB.reshuffled,
        remaining: Math.min(drawA.remaining, drawB.remaining),
      },
      nextBagState: drawB.nextState,
    };
  }

  const first = pickOne(listA, rng);
  const second = pickOne(listB, rng);
  return {
    result: {
      packId: normalizedPack,
      kind,
      first,
      second,
      pairText: `${first} / ${second}`,
      reshuffled: false,
      remaining: Math.min(listA.length, listB.length),
    },
  };
}

/** Roll an abstract oracle pair backed by persistent `app_kv` shuffle-bag state. */
export async function rollPersistedOraclePair(
  worldId: string | null | undefined,
  options: {
    packId: SettingPackId | string | null | undefined;
    kind?: OraclePairKind;
    seed?: string | number;
    adapter?: ShuffleBagKvAdapter;
  },
): Promise<OraclePairResult> {
  await Promise.all([
    loadCorporaOraclePack(),
    loadCorporaItemsPack(),
    loadCorporaWorldPack(),
  ]);
  const bagState = await loadOracleBagState(worldId, options.adapter);
  const { result, nextBagState } = rollOraclePair({
    packId: options.packId,
    kind: options.kind,
    seed: options.seed,
    bagState,
  });
  if (nextBagState) {
    try {
      await saveOracleBagState(worldId, nextBagState, options.adapter);
    } catch {
      // Non-fatal if DB is not ready
    }
  }
  return result;
}

/**
 * Load live branch-scoped entities from SQLite without leaking rows from other
 * branches or tombstoned (`is_deleted = 1`) rows.
 */
export async function loadBranchCanonEntities(
  worldId: string | null | undefined,
  branchId: string | null | undefined,
  queryFn?: BranchQueryFn,
): Promise<CanonEntityRef[]> {
  if (!worldId || !branchId) return [];
  const runQuery: BranchQueryFn =
    queryFn ?? ((sql, bind) => dbClient.query(sql, bind));

  if (!queryFn && dbClient.getState().status !== 'ready') return [];

  try {
    const lineage = await getBranchLineage(worldId, branchId, runQuery);
    if (lineage.length === 0) return [];
    const branchIds = lineage.map((n) => n.id);
    const placeholders = buildInPlaceholders(branchIds.length);
    const rows = await runQuery(
      `SELECT id, branch_id, overrides_entity_id, is_deleted, entity_type, name, summary, aliases_json
       FROM entities
       WHERE world_id = ? AND branch_id IN (${placeholders})`,
      [worldId, ...branchIds],
    );

    const mapped = rows.map((r) => {
      let aliases: string[] = [];
      if (typeof r['aliases_json'] === 'string' && r['aliases_json']) {
        try {
          const parsed = JSON.parse(r['aliases_json']) as unknown;
          if (Array.isArray(parsed)) {
            aliases = parsed.filter((x): x is string => typeof x === 'string');
          }
        } catch {
          aliases = [];
        }
      }
      return {
        id: String(r['id'] ?? ''),
        branchId: String(r['branch_id'] ?? ''),
        overridesEntityId:
          typeof r['overrides_entity_id'] === 'string' ? r['overrides_entity_id'] : null,
        isDeleted: Number(r['is_deleted'] ?? 0) === 1,
        entityType: String(r['entity_type'] ?? 'concept'),
        name: String(r['name'] ?? '').trim(),
        summary: String(r['summary'] ?? ''),
        aliases,
      };
    });

    const resolved = resolveBranchedRows(mapped, lineage, {
      getId: (r) => r.id,
      getBranchId: (r) => r.branchId,
      getOverridesId: (r) => r.overridesEntityId,
      isDeleted: (r) => r.isDeleted,
    });

    return resolved
      .filter((r) => r.name.length > 0)
      .map((r) => ({
        id: r.id,
        name: r.name,
        entityType: r.entityType,
        summary: r.summary,
        aliases: r.aliases,
      }));
  } catch {
    return [];
  }
}
