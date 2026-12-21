import { normalizeSettingPackId, type SettingPackId } from '../worlds';
import { createGeneratorRng, pickOne, randInt } from './prng';

export type TensionCategory = 'diplomacy' | 'family' | 'org' | 'personal';

export interface TensionInput {
  packId: SettingPackId | string | null | undefined;
  entityAName: string;
  entityBName: string;
  entityAType?: string;
  entityBType?: string;
  seed?: string | number;
}

export interface TensionResult {
  category: TensionCategory;
  label: string;
  sourceToTargetScore: number;
  targetToSourceScore: number;
  notes: string;
}

interface TensionTemplate {
  category: TensionCategory;
  label: string;
  /** Baseline asymmetric scores [A->B, B->A] before small jitter. */
  aToB: number;
  bToA: number;
  /** Supports `{A}` and `{B}` placeholders. */
  notes: string;
}

const FANTASY_TENSIONS: readonly TensionTemplate[] = [
  {
    category: 'personal',
    label: 'Unpaid Blood Debt',
    aToB: -35,
    bToA: 25,
    notes: '{A} owes their survival to {B}, a debt {B} has not yet called in—and {A} dreads the price.',
  },
  {
    category: 'diplomacy',
    label: 'Broken Border Truce',
    aToB: -55,
    bToA: -40,
    notes: 'Both {A} and {B} blame the other for violating last winter’s ceasefire along the river.',
  },
  {
    category: 'personal',
    label: 'Stolen Relic Claim',
    aToB: -65,
    bToA: -15,
    notes: '{A} believes {B} holds a family heirloom taken during the siege; {B} insists it was won fairly.',
  },
  {
    category: 'diplomacy',
    label: 'Disputed Succession',
    aToB: -45,
    bToA: -60,
    notes: '{A} and {B} back rival claimants to the same charter, keeping courtly smiles over sharp knives.',
  },
  {
    category: 'family',
    label: 'Secret Kinship',
    aToB: 30,
    bToA: -20,
    notes: '{A} quietly protects {B} because of a shared bloodline that would ruin both houses if exposed.',
  },
  {
    category: 'org',
    label: 'Vassal Resentment',
    aToB: -40,
    bToA: 15,
    notes: '{A} still pays the seasonal tithe to {B}, while quietly sounding out rivals for a new patron.',
  },
  {
    category: 'diplomacy',
    label: 'Uneasy Sanctuary Pact',
    aToB: 20,
    bToA: -10,
    notes: '{A} relies on {B} to shelter travelers through the pass, though {B} charges more each season.',
  },
];

const MODERN_TENSIONS: readonly TensionTemplate[] = [
  {
    category: 'personal',
    label: 'Unpaid Favor',
    aToB: -25,
    bToA: 30,
    notes: '{B} buried an embarrassing mistake for {A} years ago and still reminds {A} whenever a vote is close.',
  },
  {
    category: 'org',
    label: 'Zoning & Land Bribe',
    aToB: -50,
    bToA: -20,
    notes: '{A} suspects {B} greased the permit board to lock up the waterfront parcel before bids opened.',
  },
  {
    category: 'personal',
    label: 'Estranged Ex-Partners',
    aToB: -30,
    bToA: 15,
    notes: '{A} and {B} built their first venture together before a bitter split left both holding half the contacts.',
  },
  {
    category: 'org',
    label: 'Whistleblower Leverage',
    aToB: 10,
    bToA: -65,
    notes: '{A} quietly holds unredacted files that could sink {B}’s career, keeping an unspoken truce alive.',
  },
  {
    category: 'diplomacy',
    label: 'Corporate Poaching',
    aToB: -55,
    bToA: -30,
    notes: '{B} recruited key staff straight out of {A}’s division, sparking an escalating turf war.',
  },
  {
    category: 'personal',
    label: 'Old Cover-Up',
    aToB: -15,
    bToA: -45,
    notes: '{A} and {B} both signed off on a flawed report years ago; neither trusts the other to stay quiet.',
  },
  {
    category: 'org',
    label: 'Reluctant Coalition',
    aToB: 25,
    bToA: -10,
    notes: '{A} needs {B}’s backing to pass the district plan, even though {B} openly disagrees on the terms.',
  },
];

const SCIFI_TENSIONS: readonly TensionTemplate[] = [
  {
    category: 'diplomacy',
    label: 'Relay Embargo',
    aToB: -60,
    bToA: -35,
    notes: '{B} throttled comms bandwidth through {A}’s sector over an unpaid transit surcharge.',
  },
  {
    category: 'org',
    label: 'Competing Salvage Claim',
    aToB: -45,
    bToA: -55,
    notes: '{A} tagged the derelict hulk first, but {B} arrived with heavier tugs and a corporate writ.',
  },
  {
    category: 'personal',
    label: 'Black-Market Debt',
    aToB: -30,
    bToA: 20,
    notes: '{A} owes {B} for off-ledger fuel and forged docking codes that kept their crew flying.',
  },
  {
    category: 'org',
    label: 'Defected Crew',
    aToB: -50,
    bToA: 10,
    notes: 'A veteran navigator jumped ship from {A} to {B}, taking proprietary jump-lane notes along.',
  },
  {
    category: 'diplomacy',
    label: 'Quarantined Cargo Dispute',
    aToB: -40,
    bToA: -25,
    notes: '{B} impounded {A}’s medical shipment at customs, claiming a bio-seal anomaly {A} calls a pretext.',
  },
  {
    category: 'diplomacy',
    label: 'Competing Charters',
    aToB: -35,
    bToA: -50,
    notes: '{A} and {B} hold overlapping orbital mining rights issued by two different core bureaus.',
  },
  {
    category: 'personal',
    label: 'Quiet Sensor Pact',
    aToB: 30,
    bToA: -15,
    notes: '{A} tips {B} off about patrol sweeps in exchange for parts, though {B} suspects a double-cross.',
  },
];

const NEUTRAL_TENSIONS: readonly TensionTemplate[] = [
  {
    category: 'personal',
    label: 'Quiet Leverage',
    aToB: 15,
    bToA: -45,
    notes: '{A} knows a truth about {B}’s past that neither mentions aloud, tilting every conversation.',
  },
  {
    category: 'diplomacy',
    label: 'Bitter Rivalry',
    aToB: -55,
    bToA: -40,
    notes: '{A} and {B} compete for the same scarce backing and treat every concession as a defeat.',
  },
  {
    category: 'org',
    label: 'Mutual Dependency',
    aToB: 25,
    bToA: -15,
    notes: '{A} controls the supply route while {B} holds the local trust—neither can move without the other.',
  },
  {
    category: 'personal',
    label: 'Broken Promise',
    aToB: -60,
    bToA: -10,
    notes: '{A} has never forgiven {B} for walking away when the crisis hit; {B} insists there was no choice.',
  },
  {
    category: 'diplomacy',
    label: 'Hidden Alliance',
    aToB: 40,
    bToA: 20,
    notes: 'Publicly {A} and {B} keep their distance, while secretly trading information behind closed doors.',
  },
  {
    category: 'org',
    label: 'Disputed Territory',
    aToB: -45,
    bToA: -50,
    notes: 'Old records give both {A} and {B} a plausible claim to the same crossroads, fueling constant friction.',
  },
];

const TENSIONS_BY_PACK: Readonly<Record<SettingPackId, readonly TensionTemplate[]>> = {
  neutral: NEUTRAL_TENSIONS,
  fantasy: FANTASY_TENSIONS,
  modern: MODERN_TENSIONS,
  scifi: SCIFI_TENSIONS,
};

function clampScore(value: number): number {
  const clamped = Math.max(-100, Math.min(100, value));
  return Math.round(clamped / 5) * 5;
}

/**
 * Roll an offline dramatic relationship tension between two entities,
 * matched to the active world's Setting Pack.
 */
export function generateTension(input: TensionInput): TensionResult {
  const packId = normalizeSettingPackId(input.packId);
  const rng = createGeneratorRng(input.seed);
  const pool = TENSIONS_BY_PACK[packId];
  const tpl = pickOne(pool, rng);

  const involvesFaction =
    input.entityAType === 'faction' || input.entityBType === 'faction';
  const category: TensionCategory =
    involvesFaction && (tpl.category === 'personal' || tpl.category === 'family')
      ? 'diplomacy'
      : tpl.category;

  const jitterA = randInt(-2, 2, rng) * 5;
  const jitterB = randInt(-2, 2, rng) * 5;
  const sourceToTargetScore = clampScore(tpl.aToB + jitterA);
  let targetToSourceScore = clampScore(tpl.bToA + jitterB);
  if (sourceToTargetScore === targetToSourceScore) {
    targetToSourceScore = clampScore(targetToSourceScore + (targetToSourceScore >= 0 ? -15 : 15));
  }

  const nameA = input.entityAName.trim() || 'Entry A';
  const nameB = input.entityBName.trim() || 'Entry B';
  const notes = tpl.notes.replace(/\{A\}/g, nameA).replace(/\{B\}/g, nameB);

  return {
    category,
    label: tpl.label,
    sourceToTargetScore,
    targetToSourceScore,
    notes,
  };
}
