import type {
  ProposalEntityPayload,
  ProposalEventPayload,
  ProposalItem,
  ProposalRelationshipPayload,
} from '../../shared';
import { normalizeSettingPackId, type SettingPackId } from '../worlds';
import { generateCompetingTruthProposals } from './competingTruth';
import { getCachedCorporaWorldPack } from './corporaPacks';
import type { MarkovModel } from './markov';
import {
  generateNameFromCompiledProfile,
  generateNameFromCustomModel,
  getCachedProfileCorpus,
  isNameProfileId,
  type NameProfileId,
} from './nameProfiles';
import { generateName, type NameCategory } from './names';
import { createMulberry32, hashSeedString, pickOne, randInt } from './prng';

export type SimIntensity = 'calm' | 'standard' | 'volatile';

export interface SimActorSnapshot {
  id: string;
  overridesEntityId?: string | null;
  name: string;
  entityType: string;
  status?: string;
  summary?: string;
  body?: string;
  fields?: Record<string, string>;
  tags?: string[];
  aliases?: string[];
}

export interface SimEraSnapshot {
  id: string;
  name: string;
  startOrder: number;
  endOrder: number | null;
}

export interface SimEventSnapshot {
  id: string;
  title: string;
  sortOrder: number;
  track?: string;
}

export interface SimRelationshipSnapshot {
  id: string;
  overridesRelationshipId?: string | null;
  sourceEntityId: string;
  targetEntityId: string;
  category: 'diplomacy' | 'family' | 'org' | 'personal';
  label: string;
  sourceToTargetScore: number;
  targetToSourceScore: number;
  notes?: string;
}

export interface HistorySimInput {
  entities: readonly SimActorSnapshot[];
  eras?: readonly SimEraSnapshot[];
  events?: readonly SimEventSnapshot[];
  relationships?: readonly SimRelationshipSnapshot[];
  packId: SettingPackId | string | null | undefined;
  startOrder?: number;
  stepYears?: number;
  intensity: SimIntensity;
  seed: string | number;
  seedStarterCastIfEmpty?: boolean;
  includeCompetingTruths?: boolean;
  cultureProfileId?: NameProfileId | null;
  customModel?: MarkovModel | null;
}

export interface SimulatedMortalityUpdate {
  entityId: string;
  entityName: string;
  deathOrder: number;
  reason: string;
}

export interface HistorySimResult {
  proposals: ProposalItem[];
  eventsCount: number;
  entityCreatesCount: number;
  entityUpdatesCount: number;
  relationshipUpdatesCount: number;
  perspectivesCount: number;
  mortalityUpdates: SimulatedMortalityUpdate[];
  startOrder: number;
  endOrder: number;
  seed: string;
}

export const SIM_STATE_KV_PREFIX = 'sim_state:';

/** Builds the `app_kv` key for optional persisted simulation metadata per world & branch. */
export function simStateKvKey(worldId: string, branchId: string): string {
  return `${SIM_STATE_KV_PREFIX}${worldId}:${branchId}`;
}

export function clampSimScore(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.max(-100, Math.min(100, Math.round(value)));
}

function canonicalEntityId(entity: Pick<SimActorSnapshot, 'id' | 'overridesEntityId'>): string {
  return entity.overridesEntityId ?? entity.id;
}

function canonicalRelId(rel: Pick<SimRelationshipSnapshot, 'id' | 'overridesRelationshipId'>): string {
  return rel.overridesRelationshipId ?? rel.id;
}

export interface EntityLifespan {
  birthOrder: number | null;
  deathOrder: number | null;
  isDeceased: boolean;
}

function parseOptionalInt(raw: string | undefined): number | null {
  if (raw === undefined) return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const num = Number(trimmed);
  if (!Number.isFinite(num)) return null;
  return Math.round(num);
}

/**
 * Safely parse lifespan/mortality metadata stored inside `entities.fields_json`
 * (zero SQLite schema change).
 */
export function parseEntityLifespan(
  fields: Record<string, string> | undefined,
  status?: string,
): EntityLifespan {
  const birthOrder = parseOptionalInt(fields?.['birth_order']);
  const deathOrder = parseOptionalInt(fields?.['death_order']);
  const flagRaw = (fields?.['is_deceased'] ?? '').trim().toLowerCase();
  const statusRaw = (status ?? '').trim().toLowerCase();
  const isDeceased =
    flagRaw === 'true' ||
    flagRaw === '1' ||
    flagRaw === 'yes' ||
    deathOrder !== null ||
    statusRaw === 'retired' ||
    statusRaw === 'deceased';
  return { birthOrder, deathOrder, isDeceased };
}

/** Returns true if the actor is alive and eligible to take active actions at `order`. */
export function isActorAliveAt(actor: SimActorSnapshot, order: number): boolean {
  const statusRaw = (actor.status ?? '').trim().toLowerCase();
  if (statusRaw === 'deceased' || statusRaw === 'retired') return false;
  const lifespan = parseEntityLifespan(actor.fields, actor.status);
  if (lifespan.deathOrder !== null && lifespan.deathOrder <= order) return false;
  const flagRaw = (actor.fields?.['is_deceased'] ?? '').trim().toLowerCase();
  if ((flagRaw === 'true' || flagRaw === '1' || flagRaw === 'yes') && lifespan.deathOrder === null) {
    return false;
  }
  return true;
}

// ---------------------------------------------------------------------------
// Internal mutable simulation state
// ---------------------------------------------------------------------------

interface SimActorState {
  id: string;
  name: string;
  entityType: string;
  status: string;
  summary: string;
  fields: Record<string, string>;
  birthOrder: number | null;
  deathOrder: number | null;
  isAlive: boolean;
  isDraft: boolean;
  factionId: string | null;
}

interface PairSentiment {
  relId: string | null;
  sourceId: string;
  targetId: string;
  category: 'diplomacy' | 'family' | 'org' | 'personal';
  label: string;
  sourceToTarget: number;
  targetToSource: number;
  notes: string;
}

function pairKey(a: string, b: string): string {
  return a < b ? `${a}::${b}` : `${b}::${a}`;
}

function formatDateLabel(order: number, packId: SettingPackId): string {
  if (packId === 'modern') {
    const year = order >= 1000 ? order : 2025 + order;
    return String(year);
  }
  if (packId === 'scifi') {
    const year = order >= 1000 ? order : 2310 + order;
    return `CY ${year}`;
  }
  if (packId === 'fantasy') {
    return `Year ${order}`;
  }
  return `Y${order}`;
}

function rollName(
  packId: SettingPackId,
  category: NameCategory,
  rng: () => number,
  options: {
    customModel?: MarkovModel | null;
    cultureProfileId?: NameProfileId | null;
  },
  usedNames: Set<string>,
): string {
  const profileId =
    options.cultureProfileId && isNameProfileId(options.cultureProfileId)
      ? options.cultureProfileId
      : null;
  const corpus = profileId ? getCachedProfileCorpus(profileId) : null;

  for (let attempt = 0; attempt < 20; attempt++) {
    let candidate = '';
    if (options.customModel) {
      candidate = generateNameFromCustomModel(options.customModel, category, rng, 1.0);
    } else if (profileId && corpus) {
      candidate = generateNameFromCompiledProfile(profileId, corpus, category, rng, 1.0);
    } else {
      const subSeed = Math.floor(rng() * 0x7fffffff);
      candidate = generateName(packId, category, subSeed);
    }
    const clean = candidate.trim();
    if (clean && !usedNames.has(clean.toLowerCase())) {
      usedNames.add(clean.toLowerCase());
      return clean;
    }
  }
  const fallback = `${generateName(packId, category, Math.floor(rng() * 0x7fffffff))} ${randInt(2, 9, rng)}`;
  usedNames.add(fallback.toLowerCase());
  return fallback;
}

// ---------------------------------------------------------------------------
// Setting-Pack causal chain blueprints
// ---------------------------------------------------------------------------

interface ChainStepTemplate {
  track: string;
  title: string;
  summary: string;
  body: string;
  deltaAtoB: number;
  deltaBtoA: number;
  relLabel: string;
  relCategory: 'diplomacy' | 'personal' | 'org';
  offsetMin: number;
  offsetMax: number;
}

interface CausalChainBlueprint {
  id: string;
  requiresDeceasedSubject?: boolean;
  steps: readonly ChainStepTemplate[];
}

const CHAIN_BLUEPRINTS: Readonly<Record<SettingPackId, readonly CausalChainBlueprint[]>> = {
  fantasy: [
    {
      id: 'border-skirmish-treaty',
      steps: [
        {
          track: 'politics',
          title: 'Border Dispute at {place}',
          summary: '{a} contests old boundary stones claimed by {b} near {place}.',
          body: 'Envoys exchanged sealed charters alleging encroachment along the marches near {place}, raising alarms across neighboring holds.',
          deltaAtoB: -18,
          deltaBtoA: -22,
          relLabel: 'Border Rival',
          relCategory: 'diplomacy',
          offsetMin: 1,
          offsetMax: 4,
        },
        {
          track: 'war',
          title: 'Skirmish of {place}',
          summary: 'Armed retinues under {a} and {b} clash after talks stall.',
          body: 'What began as a toll standoff escalated into a brief but bloody skirmish, forcing local lords to pick sides.',
          deltaAtoB: -28,
          deltaBtoA: -34,
          relLabel: 'Hostile',
          relCategory: 'diplomacy',
          offsetMin: 1,
          offsetMax: 5,
        },
        {
          track: 'politics',
          title: 'Truce of the Ash Gate',
          summary: '{a} and {b} sign a fragile peace while harboring old grievances.',
          body: 'Exhausted by winter costs, both camps agreed to hostages and tariff limits, yet captains quietly expect the truce to break.',
          deltaAtoB: 10,
          deltaBtoA: 6,
          relLabel: 'Uneasy Truce',
          relCategory: 'diplomacy',
          offsetMin: 2,
          offsetMax: 7,
        },
      ],
    },
    {
      id: 'grudge-betrayal-coup',
      steps: [
        {
          track: 'politics',
          title: 'Whispered Grudge Against {b}',
          summary: '{a} discovers a hidden slight involving {b} and begins gathering allies.',
          body: 'Court rumors circulated that {b} withheld critical aid, souring loyalty among retainers loyal to {a}.',
          deltaAtoB: -20,
          deltaBtoA: -4,
          relLabel: 'Estranged',
          relCategory: 'personal',
          offsetMin: 1,
          offsetMax: 4,
        },
        {
          track: 'war',
          title: 'Betrayal in the Council Hall',
          summary: '{a} turns openly against {b}, breaking an old sworn pact.',
          body: 'At the height of the seasonal assembly, {a} revealed private correspondence and withdrew support from {b}.',
          deltaAtoB: -12,
          deltaBtoA: -52,
          relLabel: 'Sworn Enemy',
          relCategory: 'personal',
          offsetMin: 2,
          offsetMax: 6,
        },
      ],
    },
    {
      id: 'succession-crisis',
      requiresDeceasedSubject: true,
      steps: [
        {
          track: 'politics',
          title: 'Succession Crisis After {deceased}',
          summary: 'Following the passing of {deceased}, {a} and {b} contest the vacant seat.',
          body: 'Rival factions cited conflicting wills and ancient oaths left behind by {deceased}, plunging the court into uncertainty.',
          deltaAtoB: -24,
          deltaBtoA: -26,
          relLabel: 'Succession Rival',
          relCategory: 'diplomacy',
          offsetMin: 1,
          offsetMax: 3,
        },
        {
          track: 'culture',
          title: 'Vigil & Oath-Taking for {deceased}',
          summary: '{a} claims the legacy of {deceased} during a tense public memorial.',
          body: 'Though the crowd honored {deceased}, armed watchers lined the colonnade while {b} refused to kneel.',
          deltaAtoB: -8,
          deltaBtoA: -14,
          relLabel: 'Bitter Claimant',
          relCategory: 'diplomacy',
          offsetMin: 1,
          offsetMax: 4,
        },
      ],
    },
  ],
  modern: [
    {
      id: 'regulatory-strike-settlement',
      steps: [
        {
          track: 'politics',
          title: 'Regulatory Clash Over {place}',
          summary: '{a} challenges permits held by {b} across {place}.',
          body: 'Emergency zoning filings and public hearings pitted {a} directly against {b} as local press picked up the story.',
          deltaAtoB: -16,
          deltaBtoA: -20,
          relLabel: 'Disputed Partner',
          relCategory: 'diplomacy',
          offsetMin: 1,
          offsetMax: 3,
        },
        {
          track: 'main',
          title: 'Work Stoppage & Audit',
          summary: 'Operations halt around {place} as {a} forces an independent review of {b}.',
          body: 'Unions and regulators piled onto the stalemate, halting supply lines and depressing confidence among backers.',
          deltaAtoB: -24,
          deltaBtoA: -30,
          relLabel: 'Adversary',
          relCategory: 'diplomacy',
          offsetMin: 1,
          offsetMax: 4,
        },
        {
          track: 'politics',
          title: 'Closed-Door Settlement',
          summary: '{a} and {b} reach a costly compromise to reopen {place}.',
          body: 'Lawyers announced a staged payout and oversight board, though insiders note neither side forgave the publicity hit.',
          deltaAtoB: 10,
          deltaBtoA: 6,
          relLabel: 'Guarded Settlement',
          relCategory: 'diplomacy',
          offsetMin: 2,
          offsetMax: 5,
        },
      ],
    },
    {
      id: 'whistleblower-leak-ouster',
      steps: [
        {
          track: 'politics',
          title: 'Internal Whistleblower Leak',
          summary: 'Unredacted memos implicating {b} circulate near {a}.',
          body: 'An anonymous dump hit journalists late Friday, putting {b} under immediate board scrutiny and turning suspicion toward {a}.',
          deltaAtoB: -22,
          deltaBtoA: -36,
          relLabel: 'Suspected Leaker',
          relCategory: 'personal',
          offsetMin: 1,
          offsetMax: 3,
        },
        {
          track: 'main',
          title: 'Emergency Boardroom Ouster',
          summary: '{a} moves to sideline {b} before the quarterly vote.',
          body: 'Facing investor revolt, leadership restructured overnight while {b} vowed legal retaliation.',
          deltaAtoB: -12,
          deltaBtoA: -48,
          relLabel: 'Ousted Rival',
          relCategory: 'org',
          offsetMin: 1,
          offsetMax: 4,
        },
      ],
    },
    {
      id: 'leadership-vacuum',
      requiresDeceasedSubject: true,
      steps: [
        {
          track: 'politics',
          title: 'Power Vacuum After {deceased}',
          summary: 'The loss of {deceased} triggers a fierce contest between {a} and {b}.',
          body: 'Without {deceased} to broker compromises, rival deputies immediately began courting stakeholders.',
          deltaAtoB: -20,
          deltaBtoA: -22,
          relLabel: 'Succession Rival',
          relCategory: 'org',
          offsetMin: 1,
          offsetMax: 2,
        },
        {
          track: 'culture',
          title: 'Memorial Foundation for {deceased}',
          summary: 'Public tributes honor {deceased} as {a} consolidates control.',
          body: 'A joint press conference praised {deceased}, masking deep friction between {a} and {b}.',
          deltaAtoB: -6,
          deltaBtoA: -10,
          relLabel: 'Uneasy Colleague',
          relCategory: 'org',
          offsetMin: 1,
          offsetMax: 3,
        },
      ],
    },
  ],
  scifi: [
    {
      id: 'lane-blockade-accord',
      steps: [
        {
          track: 'politics',
          title: 'Transit Lane Dispute at {place}',
          summary: '{a} contests docking tolls enforced by {b} around {place}.',
          body: 'Automated beacons flagged overlapping charter claims, delaying freight convoys across the outer ring.',
          deltaAtoB: -18,
          deltaBtoA: -20,
          relLabel: 'Charter Rival',
          relCategory: 'diplomacy',
          offsetMin: 1,
          offsetMax: 3,
        },
        {
          track: 'war',
          title: 'Blockade of {place}',
          summary: 'Escort wings under {a} lock down jump corridors used by {b}.',
          body: 'Comms went tight-beam only for forty-eight hours after warning shots disabled an unmanned tug.',
          deltaAtoB: -28,
          deltaBtoA: -36,
          relLabel: 'Hostile Fleet',
          relCategory: 'diplomacy',
          offsetMin: 1,
          offsetMax: 4,
        },
        {
          track: 'politics',
          title: 'Relay Accord',
          summary: '{a} and {b} sign shared telemetry quotas to reopen {place}.',
          body: 'Insurance guilds forced a truce, installing neutral observers who trust neither signatory.',
          deltaAtoB: 12,
          deltaBtoA: 8,
          relLabel: 'Fragile Accord',
          relCategory: 'diplomacy',
          offsetMin: 2,
          offsetMax: 5,
        },
      ],
    },
    {
      id: 'sabotage-mutiny',
      steps: [
        {
          track: 'main',
          title: 'Sensor Sabotage Near {place}',
          summary: 'Corrupted logs tied to {b} nearly blind patrol craft supporting {a}.',
          body: 'Engineers traced the override key to a retired clearance cipher, igniting paranoia throughout the command deck.',
          deltaAtoB: -24,
          deltaBtoA: -14,
          relLabel: 'Distrusted',
          relCategory: 'org',
          offsetMin: 1,
          offsetMax: 3,
        },
        {
          track: 'war',
          title: 'Command Split & Data Dump',
          summary: '{a} breaks encrypted channels with {b} and publishes raw flight logs.',
          body: 'Crews refused orders across two relays as the breach turned into an open fracture.',
          deltaAtoB: -16,
          deltaBtoA: -48,
          relLabel: 'Breached Trust',
          relCategory: 'diplomacy',
          offsetMin: 1,
          offsetMax: 4,
        },
      ],
    },
    {
      id: 'station-succession',
      requiresDeceasedSubject: true,
      steps: [
        {
          track: 'politics',
          title: 'Command Crisis After {deceased}',
          summary: 'After {deceased} is lost, {a} and {b} contest emergency authority.',
          body: 'Automated succession protocols locked out both claimants until the charter council convened.',
          deltaAtoB: -22,
          deltaBtoA: -24,
          relLabel: 'Command Rival',
          relCategory: 'org',
          offsetMin: 1,
          offsetMax: 3,
        },
        {
          track: 'culture',
          title: 'Beacon Vigil for {deceased}',
          summary: 'Crews dim running lights to honor {deceased} as {a} assumes interim command.',
          body: 'The silence was brief; {b} lodged a formal objection within the hour.',
          deltaAtoB: -8,
          deltaBtoA: -12,
          relLabel: 'Contested Authority',
          relCategory: 'org',
          offsetMin: 1,
          offsetMax: 3,
        },
      ],
    },
  ],
  neutral: [
    {
      id: 'territory-settlement',
      steps: [
        {
          track: 'politics',
          title: 'Dispute Over {place}',
          summary: '{a} and {b} clash over access rights and influence in {place}.',
          body: 'Competing records surfaced at the same time, forcing neighbors to choose whom to back.',
          deltaAtoB: -16,
          deltaBtoA: -18,
          relLabel: 'Disputed Tie',
          relCategory: 'diplomacy',
          offsetMin: 1,
          offsetMax: 4,
        },
        {
          track: 'war',
          title: 'Open Confrontation at {place}',
          summary: 'Tensions spill over between {a} and {b} after negotiations collapse.',
          body: 'Both sides mobilized loyal supporters, causing lasting damage to local trust.',
          deltaAtoB: -26,
          deltaBtoA: -30,
          relLabel: 'Rival',
          relCategory: 'diplomacy',
          offsetMin: 1,
          offsetMax: 4,
        },
        {
          track: 'politics',
          title: 'Uneasy Settlement',
          summary: '{a} and {b} accept a temporary accord to restore order around {place}.',
          body: 'The terms calmed immediate unrest while leaving the core disagreement unresolved.',
          deltaAtoB: 10,
          deltaBtoA: 8,
          relLabel: 'Uneasy Peace',
          relCategory: 'diplomacy',
          offsetMin: 2,
          offsetMax: 6,
        },
      ],
    },
    {
      id: 'resentment-upheaval',
      steps: [
        {
          track: 'politics',
          title: 'Growing Resentment Toward {b}',
          summary: '{a} privately accuses {b} of breaking an earlier promise.',
          body: 'Allies took notice when {a} stopped sharing plans and began securing alternate backing.',
          deltaAtoB: -20,
          deltaBtoA: -6,
          relLabel: 'Strained',
          relCategory: 'personal',
          offsetMin: 1,
          offsetMax: 3,
        },
        {
          track: 'main',
          title: 'Sudden Power Shift',
          summary: '{a} forces a public break from {b}, redrawing loyalties.',
          body: 'What looked like calm cooperation unraveled overnight, leaving {b} bitterly angered.',
          deltaAtoB: -12,
          deltaBtoA: -46,
          relLabel: 'Broken Pact',
          relCategory: 'personal',
          offsetMin: 1,
          offsetMax: 4,
        },
      ],
    },
    {
      id: 'memorial-succession',
      requiresDeceasedSubject: true,
      steps: [
        {
          track: 'politics',
          title: 'Succession Crisis After {deceased}',
          summary: 'With {deceased} gone, {a} and {b} struggle to claim leadership.',
          body: 'Old alliances fractured immediately without {deceased} mediating between camps.',
          deltaAtoB: -22,
          deltaBtoA: -22,
          relLabel: 'Succession Rival',
          relCategory: 'diplomacy',
          offsetMin: 1,
          offsetMax: 3,
        },
      ],
    },
  ],
};

function interpolateChain(
  text: string,
  vars: { a: string; b: string; place: string; deceased?: string },
): string {
  return text
    .replaceAll('{a}', vars.a)
    .replaceAll('{b}', vars.b)
    .replaceAll('{place}', vars.place)
    .replaceAll('{deceased}', vars.deceased ?? 'a former leader');
}

function intensityChainCount(intensity: SimIntensity, stepYears: number): number {
  const base = stepYears <= 15 ? 2 : stepYears <= 40 ? 3 : stepYears <= 80 ? 4 : 5;
  if (intensity === 'calm') return Math.max(1, base - 1);
  if (intensity === 'volatile') return Math.min(7, base + 2);
  return base;
}

/**
 * Pure, deterministic, 100% offline Causal History ("Advance Time") simulator.
 * Respects actor mortality (`death_order`, `is_deceased`, `status === 'retired'`),
 * causal ordering (`followUp.sortOrder >= cause.sortOrder`), pairwise asymmetric
 * relationship deltas, SettingPack flavor, and ProposalSheet review gating.
 */
export function simulateHistory(input: HistorySimInput): HistorySimResult {
  const packId = normalizeSettingPackId(input.packId);
  const seedStr = String(input.seed).trim() || '424242';
  const rng = createMulberry32(hashSeedString(seedStr));
  const stepYears = Math.max(1, Math.min(500, Math.round(input.stepYears ?? 50)));

  const latestEventOrder = (input.events ?? []).reduce<number | null>(
    (max, ev) => (max === null || ev.sortOrder > max ? ev.sortOrder : max),
    null,
  );
  const startOrder = Math.round(input.startOrder ?? latestEventOrder ?? 0);
  const endOrder = startOrder + stepYears;

  const proposals: ProposalItem[] = [];
  const usedNames = new Set<string>();
  const actors = new Map<string, SimActorState>();
  const locations: Array<{ id: string; name: string }> = [];

  for (const ent of input.entities) {
    const cid = canonicalEntityId(ent);
    usedNames.add(ent.name.toLowerCase());
    const lifespan = parseEntityLifespan(ent.fields, ent.status);
    const aliveAtStart = isActorAliveAt(ent, startOrder);
    if (ent.entityType === 'location') {
      locations.push({ id: cid, name: ent.name });
    }
    actors.set(cid, {
      id: cid,
      name: ent.name,
      entityType: ent.entityType,
      status: ent.status ?? 'draft',
      summary: ent.summary ?? '',
      fields: { ...(ent.fields ?? {}) },
      birthOrder: lifespan.birthOrder,
      deathOrder: lifespan.deathOrder,
      isAlive: aliveAtStart,
      isDraft: false,
      factionId: null,
    });
  }

  // Build pairwise sentiment map from existing branch-visible relationships
  const sentiments = new Map<string, PairSentiment>();
  for (const rel of input.relationships ?? []) {
    const key = pairKey(rel.sourceEntityId, rel.targetEntityId);
    sentiments.set(key, {
      relId: canonicalRelId(rel),
      sourceId: rel.sourceEntityId,
      targetId: rel.targetEntityId,
      category: rel.category,
      label: rel.label,
      sourceToTarget: clampSimScore(rel.sourceToTargetScore),
      targetToSource: clampSimScore(rel.targetToSourceScore),
      notes: rel.notes ?? '',
    });

    if (rel.category === 'org') {
      const sActor = actors.get(rel.sourceEntityId);
      const tActor = actors.get(rel.targetEntityId);
      if (sActor && tActor) {
        if (sActor.entityType === 'character' && tActor.entityType === 'faction') {
          sActor.factionId = tActor.id;
        } else if (tActor.entityType === 'character' && sActor.entityType === 'faction') {
          tActor.factionId = sActor.id;
        }
      }
    }
  }

  let entityCreatesCount = 0;
  let entityUpdatesCount = 0;
  let relationshipUpdatesCount = 0;
  let eventsCount = 0;
  let perspectivesCount = 0;
  const mortalityUpdates: SimulatedMortalityUpdate[] = [];

  const nameOpts = {
    customModel: input.customModel ?? null,
    cultureProfileId: input.cultureProfileId ?? null,
  };

  // Optional starter cast fallback when world is sparse
  const activeActorsNow = () =>
    Array.from(actors.values()).filter(
      (a) =>
        a.isAlive &&
        (a.entityType === 'character' ||
          a.entityType === 'persona' ||
          a.entityType === 'faction'),
    );

  if (input.seedStarterCastIfEmpty && activeActorsNow().length < 2) {
    const factionCount = randInt(2, 3, rng);
    const createdFactions: SimActorState[] = [];
    for (let i = 0; i < factionCount; i++) {
      const name = rollName(packId, 'faction', rng, nameOpts, usedNames);
      const id = `draft-faction-${i}-${Math.floor(rng() * 1e6)}`;
      const entityPayload: ProposalEntityPayload = {
        name,
        entityType: 'faction',
        status: 'draft',
        summary: `Starter ${packId} faction seeded by the offline history simulator.`,
        body: `${name} emerged as a key power broker during the years leading up to ${formatDateLabel(startOrder, packId)}.`,
        fields: {},
        tags: ['sim-starter'],
        aliases: [],
      };
      actors.set(id, {
        id,
        name,
        entityType: 'faction',
        status: 'draft',
        summary: entityPayload.summary,
        fields: {},
        birthOrder: null,
        deathOrder: null,
        isAlive: true,
        isDraft: true,
        factionId: null,
      });
      createdFactions.push(actors.get(id)!);
      proposals.push({
        id: `sim-ent-${id}`,
        proposalKind: 'create_entity',
        title: name,
        summary: 'Starter faction (offline history seed)',
        entityPayload,
        status: 'pending',
      });
      entityCreatesCount += 1;
    }

    const locCount = randInt(1, 2, rng);
    for (let i = 0; i < locCount; i++) {
      const name = rollName(packId, 'place', rng, nameOpts, usedNames);
      const id = `draft-loc-${i}-${Math.floor(rng() * 1e6)}`;
      const entityPayload: ProposalEntityPayload = {
        name,
        entityType: 'location',
        status: 'draft',
        summary: `Key contested site seeded for ${packId} chronicle events.`,
        body: `${name} sits at a strategic crossroads where rival factions frequently collide.`,
        fields: {},
        tags: ['sim-starter'],
        aliases: [],
      };
      locations.push({ id, name });
      proposals.push({
        id: `sim-ent-${id}`,
        proposalKind: 'create_entity',
        title: name,
        summary: 'Starter location (offline history seed)',
        entityPayload,
        status: 'pending',
      });
      entityCreatesCount += 1;
    }

    const charCount = randInt(3, 4, rng);
    for (let i = 0; i < charCount; i++) {
      const name = rollName(packId, 'person', rng, nameOpts, usedNames);
      const id = `draft-char-${i}-${Math.floor(rng() * 1e6)}`;
      const birthOrder = startOrder - randInt(24, 48, rng);
      const assignedFaction = createdFactions[i % createdFactions.length] ?? null;
      const fields: Record<string, string> = {
        birth_order: String(birthOrder),
        is_deceased: 'false',
      };
      const entityPayload: ProposalEntityPayload = {
        name,
        entityType: 'character',
        status: 'draft',
        summary: assignedFaction
          ? `Key figure aligned with ${assignedFaction.name}.`
          : `Notable figure seeded for offline chronicle simulation.`,
        body: `Born around ${formatDateLabel(birthOrder, packId)}, ${name} steps into the coming decades as a central actor.`,
        fields,
        tags: ['sim-starter'],
        aliases: [],
      };
      actors.set(id, {
        id,
        name,
        entityType: 'character',
        status: 'draft',
        summary: entityPayload.summary,
        fields,
        birthOrder,
        deathOrder: null,
        isAlive: true,
        isDraft: true,
        factionId: assignedFaction?.id ?? null,
      });
      proposals.push({
        id: `sim-ent-${id}`,
        proposalKind: 'create_entity',
        title: name,
        summary: 'Starter character (offline history seed)',
        entityPayload,
        status: 'pending',
      });
      entityCreatesCount += 1;

      if (assignedFaction) {
        const relPayload: ProposalRelationshipPayload = {
          sourceName: name,
          targetName: assignedFaction.name,
          category: 'org',
          label: i === 0 ? 'Leader' : 'Representative',
          sourceToTargetScore: randInt(25, 65, rng),
          targetToSourceScore: randInt(15, 55, rng),
          validFromOrder: startOrder,
          notes: `Starter faction tie seeded during history simulation.`,
        };
        proposals.push({
          id: `sim-rel-starter-${id}-${assignedFaction.id}`,
          proposalKind: 'create_relationship',
          title: `${name} → ${assignedFaction.name}`,
          summary: 'Starter faction allegiance',
          relationshipPayload: relPayload,
          status: 'pending',
        });
        relationshipUpdatesCount += 1;
      }
    }
  }

  // Helper to update pairwise sentiment and record proposal
  const dirtyPairs = new Map<string, PairSentiment>();
  const applySentimentDelta = (
    a: SimActorState,
    b: SimActorState,
    deltaAtoB: number,
    deltaBtoA: number,
    category: 'diplomacy' | 'personal' | 'org',
    label: string,
    noteText: string,
    atOrder: number,
  ) => {
    const key = pairKey(a.id, b.id);
    const existing = sentiments.get(key);
    if (!existing) {
      const next: PairSentiment = {
        relId: null,
        sourceId: a.id,
        targetId: b.id,
        category,
        label,
        sourceToTarget: clampSimScore(deltaAtoB),
        targetToSource: clampSimScore(deltaBtoA),
        notes: `${formatDateLabel(atOrder, packId)}: ${noteText}`,
      };
      sentiments.set(key, next);
      dirtyPairs.set(key, next);
      return;
    }

    const forward = existing.sourceId === a.id;
    existing.sourceToTarget = clampSimScore(
      existing.sourceToTarget + (forward ? deltaAtoB : deltaBtoA),
    );
    existing.targetToSource = clampSimScore(
      existing.targetToSource + (forward ? deltaBtoA : deltaAtoB),
    );
    existing.label = label;
    existing.notes = `${formatDateLabel(atOrder, packId)}: ${noteText}`;
    dirtyPairs.set(key, existing);
  };

  // Run causal chain loop
  const blueprints = CHAIN_BLUEPRINTS[packId];
  const standardBlueprints = blueprints.filter((b) => !b.requiresDeceasedSubject);
  const successionBlueprints = blueprints.filter((b) => b.requiresDeceasedSubject);

  const totalChains = intensityChainCount(input.intensity, stepYears);
  const simulatedEventsForTruth: Array<{ id: string; title: string; summary: string }> = [];
  let cursorOrder = startOrder + 1;
  let recentlyDeceased: SimActorState | null = null;

  for (let chainIdx = 0; chainIdx < totalChains; chainIdx++) {
    if (cursorOrder > endOrder) break;

    // 1. Check natural mortality for older living characters before selecting actors
    if (stepYears >= 20) {
      for (const actor of actors.values()) {
        if (!actor.isAlive) continue;
        if (actor.entityType !== 'character' && actor.entityType !== 'persona') continue;
        const age = actor.birthOrder !== null ? cursorOrder - actor.birthOrder : null;
        const shouldDie =
          (age !== null && age >= 78) ||
          (age !== null && age >= 60 && rng() < 0.35) ||
          (age === null && stepYears >= 60 && chainIdx > 0 && rng() < 0.18);

        if (shouldDie) {
          actor.isAlive = false;
          actor.deathOrder = cursorOrder;
          actor.fields['death_order'] = String(cursorOrder);
          actor.fields['is_deceased'] = 'true';
          const reason = `Passed around ${formatDateLabel(cursorOrder, packId)} during the simulated span.`;
          mortalityUpdates.push({
            entityId: actor.id,
            entityName: actor.name,
            deathOrder: cursorOrder,
            reason,
          });
          recentlyDeceased = actor;

          if (!actor.isDraft) {
            proposals.push({
              id: `sim-death-${actor.id}-${cursorOrder}`,
              proposalKind: 'edit_entity',
              title: `${actor.name} (Deceased)`,
              summary: `Record death at ${formatDateLabel(cursorOrder, packId)}`,
              targetEntityId: actor.id,
              entityPayload: {
                name: actor.name,
                entityType: actor.entityType,
                status: 'retired',
                summary: actor.summary,
                body: '',
                fields: { ...actor.fields },
                tags: [],
                aliases: [],
              },
              status: 'pending',
            });
            entityUpdatesCount += 1;
          }
          break;
        }
      }
    }

    // 2. Gather ONLY living actors eligible at cursorOrder
    const alivePool = Array.from(actors.values()).filter(
      (a) =>
        a.isAlive &&
        (a.deathOrder === null || a.deathOrder > cursorOrder) &&
        (a.entityType === 'character' ||
          a.entityType === 'persona' ||
          a.entityType === 'faction'),
    );
    if (alivePool.length < 2) break;

    const actorA = pickOne(alivePool, rng);
    const otherPool = alivePool.filter((a) => a.id !== actorA.id);
    if (otherPool.length === 0) break;
    const actorB = pickOne(otherPool, rng);

    const useSuccession = recentlyDeceased !== null && successionBlueprints.length > 0;
    const blueprint = useSuccession
      ? pickOne(successionBlueprints, rng)
      : pickOne(standardBlueprints, rng);
    const deceasedName = recentlyDeceased?.name;
    if (useSuccession) {
      recentlyDeceased = null;
    }

    const placeName =
      locations.length > 0 ? pickOne(locations, rng).name : 'the frontier';

    let prevStepOrder = cursorOrder;
    for (let stepIdx = 0; stepIdx < blueprint.steps.length; stepIdx++) {
      const step = blueprint.steps[stepIdx]!;
      const stepOrder =
        stepIdx === 0
          ? cursorOrder
          : Math.min(endOrder, Math.max(prevStepOrder, prevStepOrder + randInt(step.offsetMin, step.offsetMax, rng)));
      prevStepOrder = stepOrder;

      // Double-check mortality guard at stepOrder
      if (
        (actorA.deathOrder !== null && actorA.deathOrder <= stepOrder) ||
        (actorB.deathOrder !== null && actorB.deathOrder <= stepOrder)
      ) {
        break;
      }

      const title = interpolateChain(step.title, {
        a: actorA.name,
        b: actorB.name,
        place: placeName,
        deceased: deceasedName,
      });
      const summary = interpolateChain(step.summary, {
        a: actorA.name,
        b: actorB.name,
        place: placeName,
        deceased: deceasedName,
      });
      let body = interpolateChain(step.body, {
        a: actorA.name,
        b: actorB.name,
        place: placeName,
        deceased: deceasedName,
      });

      const worldPack = getCachedCorporaWorldPack();
      if (worldPack && rng() < 0.35) {
        const notes: string[] = [];
        if (worldPack.weatherConditions.length > 0 && rng() < 0.45) {
          notes.push(`Conditions: ${pickOne(worldPack.weatherConditions, rng).toLowerCase()}.`);
        }
        if (worldPack.environmentalHazards.length > 0 && rng() < 0.35) {
          notes.push(`Local disruption: ${pickOne(worldPack.environmentalHazards, rng)}.`);
        }
        if (packId === 'fantasy' && worldPack.monsters.length > 0 && rng() < 0.25) {
          notes.push(`Witnesses also claimed a ${pickOne(worldPack.monsters, rng)} stalked the border.`);
        } else if (
          (packId === 'modern' || packId === 'scifi') &&
          worldPack.toxicChemicals.length > 0 &&
          rng() < 0.25
        ) {
          notes.push(`Investigators flagged traces of ${pickOne(worldPack.toxicChemicals, rng)}.`);
        }
        if (step.track === 'politics' && worldPack.governmentForms.length > 0 && rng() < 0.3) {
          notes.push(`Factions debated shifting toward a ${pickOne(worldPack.governmentForms, rng)}.`);
        }
        if (notes.length > 0) {
          body = `${body} ${notes.join(' ')}`;
        }
      }

      const participantNames = deceasedName
        ? [actorA.name, actorB.name, deceasedName]
        : [actorA.name, actorB.name];

      const eventPayload: ProposalEventPayload = {
        title,
        dateLabel: formatDateLabel(stepOrder, packId),
        sortOrder: stepOrder,
        track: step.track,
        summary,
        body,
        participantNames,
      };

      const draftEventId = `sim-ev-${chainIdx}-${stepIdx}-${Math.floor(rng() * 1e6)}`;
      proposals.push({
        id: draftEventId,
        proposalKind: 'create_event',
        title,
        summary: `${eventPayload.dateLabel} · ${step.track}`,
        eventPayload,
        status: 'pending',
      });
      eventsCount += 1;

      if (stepIdx === 0 || stepIdx === blueprint.steps.length - 1) {
        simulatedEventsForTruth.push({ id: draftEventId, title, summary });
      }

      applySentimentDelta(
        actorA,
        actorB,
        step.deltaAtoB,
        step.deltaBtoA,
        step.relCategory,
        step.relLabel,
        title,
        stepOrder,
      );
    }

    const gapSpan = Math.max(2, Math.floor(stepYears / (totalChains + 1)));
    cursorOrder = Math.max(prevStepOrder + 1, cursorOrder + randInt(1, gapSpan, rng));
  }

  // Emit dirty relationship updates/creates
  for (const [key, pair] of dirtyPairs.entries()) {
    const src = actors.get(pair.sourceId);
    const dst = actors.get(pair.targetId);
    if (!src || !dst) continue;

    const payload: ProposalRelationshipPayload = {
      sourceName: src.name,
      targetName: dst.name,
      sourceEntityId: src.isDraft ? undefined : src.id,
      targetEntityId: dst.isDraft ? undefined : dst.id,
      category: pair.category,
      label: pair.label,
      sourceToTargetScore: clampSimScore(pair.sourceToTarget),
      targetToSourceScore: clampSimScore(pair.targetToSource),
      validFromOrder: startOrder,
      notes: pair.notes,
    };

    proposals.push({
      id: `sim-rel-${key}`,
      proposalKind: pair.relId ? 'update_relationship' : 'create_relationship',
      title: `${src.name} ↔ ${dst.name}`,
      summary: pair.relId ? 'Updated by history simulation' : 'New link from history simulation',
      targetRelationshipId: pair.relId ?? undefined,
      relationshipPayload: payload,
      status: 'pending',
    });
    relationshipUpdatesCount += 1;
  }

  // Optional Competing Truth perspectives on up to 2 headline events
  if (input.includeCompetingTruths && simulatedEventsForTruth.length > 0) {
    const holders = Array.from(actors.values())
      .filter((a) => !a.isDraft)
      .map((a) => ({
        id: a.id,
        name: a.name,
        entityType: a.entityType,
        summary: a.summary,
        aliases: [],
      }));

    const pickCount = Math.min(2, simulatedEventsForTruth.length);
    for (let i = 0; i < pickCount; i++) {
      const ev = simulatedEventsForTruth[i]!;
      const truthItems = generateCompetingTruthProposals({
        subject: {
          id: ev.id,
          name: ev.title,
          kind: 'event',
          summary: ev.summary,
        },
        packId,
        holders,
        count: 3,
        seed: `${seedStr}-truth-${i}`,
      });
      for (const t of truthItems) {
        proposals.push(t);
        perspectivesCount += 1;
      }
    }
  }

  return {
    proposals,
    eventsCount,
    entityCreatesCount,
    entityUpdatesCount,
    relationshipUpdatesCount,
    perspectivesCount,
    mortalityUpdates,
    startOrder,
    endOrder,
    seed: seedStr,
  };
}
