import type { ProposalItem, ProposalPerspectivePayload } from '../../shared';
import { normalizeSettingPackId, type SettingPackId } from '../worlds';
import type { CanonEntityRef } from './oracleDecks';
import { createGeneratorRng, pickOne } from './prng';

export interface CompetingTruthSubject {
  id: string;
  name: string;
  kind: 'entity' | 'event';
  entityType?: string;
  summary?: string;
}

export interface GenerateCompetingTruthOptions {
  subject: CompetingTruthSubject;
  packId: SettingPackId | string | null | undefined;
  holders?: readonly CanonEntityRef[];
  count?: number;
  seed?: string | number;
}

type ConfidenceLevel = ProposalPerspectivePayload['confidence'];
type PerspectiveKind = ProposalPerspectivePayload['perspectiveKind'];

interface TruthTemplate {
  kind: PerspectiveKind;
  confidence: ConfidenceLevel;
  summaryTemplates: readonly string[];
  bodyTemplates: readonly string[];
}

const TRUTH_TEMPLATES: Readonly<Record<SettingPackId, readonly TruthTemplate[]>> = {
  neutral: [
    {
      kind: 'objective',
      confidence: 'fact',
      summaryTemplates: [
        'Official records leave key details about {subject} unverified.',
        'The clearest surviving account shows {subject} reshaped local loyalties overnight.',
      ],
      bodyTemplates: [
        'Independent testimony agrees on the outcome surrounding {subject}, though the earliest catalyst remains contested.',
        'Archive ledgers confirm the timing of {subject}, while omitting who authorized the final order.',
      ],
    },
    {
      kind: 'faction',
      confidence: 'propaganda',
      summaryTemplates: [
        '{holder} insists {subject} proved their rival could not be trusted.',
        '{holder} portrays {subject} as an unavoidable measure to keep the peace.',
      ],
      bodyTemplates: [
        'Public dispatches from {holder} emphasize danger and sacrifice while quietly sidestepping their own earlier concessions.',
        'By framing {subject} as a defensive necessity, {holder} consolidates support among wavering allies.',
      ],
    },
    {
      kind: 'region',
      confidence: 'rumor',
      summaryTemplates: [
        'Locals whisper that {subject} was arranged behind closed doors long before anyone knew.',
        'Street talk treats {subject} as the cover story for a far larger debt.',
      ],
      bodyTemplates: [
        'Merchants and travelers repeat slightly different versions of {subject}, each blaming a different courier or magistrate.',
        'Few locals claim firsthand proof, yet almost everyone agrees the official timeline leaves out a missing night.',
      ],
    },
    {
      kind: 'character',
      confidence: 'secret',
      summaryTemplates: [
        '{holder} privately believes {subject} hid a quiet betrayal by an ally.',
        '{holder} keeps silent proof that {subject} unfolded differently than recorded.',
      ],
      bodyTemplates: [
        'Speaking openly about {subject} would expose {holder} to retaliation or break an old confidence.',
        'Only a single private detail makes {holder} doubt the public account of {subject}.',
      ],
    },
  ],
  fantasy: [
    {
      kind: 'objective',
      confidence: 'fact',
      summaryTemplates: [
        'Beneath the legends, {subject} turned on a broken oath and a missing seal.',
        'Chroniclers agree {subject} altered the balance of power, whatever bards sing.',
      ],
      bodyTemplates: [
        'Cross-referenced abbey annals confirm the date of {subject}, stripping away later omens added by court scribes.',
        'The plain facts of {subject} are harsher and smaller than the epics carved above the gatehouse.',
      ],
    },
    {
      kind: 'faction',
      confidence: 'propaganda',
      summaryTemplates: [
        '{holder} proclaims {subject} as righteous judgment earned by their rivals’ pride.',
        '{holder} claims {subject} restored an ancient covenant only they are sworn to guard.',
      ],
      bodyTemplates: [
        'Heralds of {holder} retell {subject} in sermons and tavern ballads to silence questions about the cost in coin and blood.',
        'In {holder}’s version, every misstep during {subject} becomes a deliberate sacrifice for the realm.',
      ],
    },
    {
      kind: 'region',
      confidence: 'rumor',
      summaryTemplates: [
        'Pilgrims and ferrymen swear {subject} woke something older beneath the stone.',
        'Border folk say {subject} only succeeded because a lantern-keeper sold the password.',
      ],
      bodyTemplates: [
        'Around hearth fires, {subject} grows stranger with every telling, blending real names with half-remembered curses.',
        'Villagers still leave quiet offerings on the anniversary of {subject}, uncertain whom they are appeasing.',
      ],
    },
    {
      kind: 'character',
      confidence: 'secret',
      summaryTemplates: [
        '{holder} hides a signed letter proving {subject} was meant to fail.',
        '{holder} remembers a face at {subject} that appears in no chronicle.',
      ],
      bodyTemplates: [
        'If {holder} spoke the truth of {subject}, two noble houses would move to claim the debt before winter.',
        '{holder} keeps the secret bound to their conscience, waiting for someone worth trusting.',
      ],
    },
  ],
  modern: [
    {
      kind: 'objective',
      confidence: 'fact',
      summaryTemplates: [
        'Unredacted filings show {subject} moved faster than standard oversight allows.',
        'Timeline logs confirm {subject} coincided with an unscheduled change in authority.',
      ],
      bodyTemplates: [
        'Phone records and permit stamps agree on the sequence of {subject}, even if motive remains unproven.',
        'Auditors flagged {subject} as a procedural anomaly rather than an open violation.',
      ],
    },
    {
      kind: 'faction',
      confidence: 'propaganda',
      summaryTemplates: [
        '{holder} spins {subject} as a necessary correction to years of mismanagement.',
        '{holder} blames {subject} on outside agitators stalling local progress.',
      ],
      bodyTemplates: [
        'Talking points from {holder} stay disciplined and vague, steering reporters away from who signed off on {subject}.',
        '{holder} frames the fallout from {subject} as temporary friction already "under review."',
      ],
    },
    {
      kind: 'region',
      confidence: 'rumor',
      summaryTemplates: [
        'Neighborhood talk insists {subject} was settled over cash months before the vote.',
        'Commuters and clerks repeat that {subject} wiped a whistleblower off the docket.',
      ],
      bodyTemplates: [
        'Group chats and late-shift diners fill the gaps around {subject} with leaked screenshots and half-verified tips.',
        'Nobody trusts the press release on {subject}, though every resident suspects a different beneficiary.',
      ],
    },
    {
      kind: 'character',
      confidence: 'secret',
      summaryTemplates: [
        '{holder} archived a backup memo contradicting the official story of {subject}.',
        '{holder} knows {subject} only went through after a quiet midnight phone call.',
      ],
      bodyTemplates: [
        'Going on the record about {subject} would burn {holder}’s career and expose a fragile source.',
        '{holder} sits on the discrepancy, waiting to see who blinks first.',
      ],
    },
  ],
  scifi: [
    {
      kind: 'objective',
      confidence: 'fact',
      summaryTemplates: [
        'Raw telemetry confirms {subject} occurred during a forty-minute comms blackout.',
        'Flight-recorder hashes prove {subject} was logged manually, not by autopilot.',
      ],
      bodyTemplates: [
        'Independent relay timestamps verify {subject}, contradicting the compressed summary sent down-well.',
        'The engineering logs show {subject} followed an authorized override key whose holder remains masked.',
      ],
    },
    {
      kind: 'faction',
      confidence: 'propaganda',
      summaryTemplates: [
        '{holder} broadcasts {subject} as a textbook containment win for sector safety.',
        '{holder} accuses rival lanes of triggering {subject} through reckless negligence.',
      ],
      bodyTemplates: [
        'Official bulletins from {holder} smooth over the missing frames of {subject} to keep freight insurance intact.',
        '{holder} cites {subject} as justification for stricter docking tolls across the ring.',
      ],
    },
    {
      kind: 'region',
      confidence: 'rumor',
      summaryTemplates: [
        'Dock crews whisper {subject} was engineered to force an emergency charter buyout.',
        'Outer-belt pilots claim the ghost beacon tied to {subject} is still pinging.',
      ],
      bodyTemplates: [
        'Between shifts, crews swap patched audio clips of {subject} that vanish from station networks by morning.',
        'Everyone on the lower decks suspects {subject} cost more than the bulletin admits.',
      ],
    },
    {
      kind: 'character',
      confidence: 'secret',
      summaryTemplates: [
        '{holder} pulled an unindexed log off-sensor that rewrites {subject}.',
        '{holder} quietly realizes {subject} used a hull-code retired years ago.',
      ],
      bodyTemplates: [
        'Transmitting what {holder} knows about {subject} would flag their transponder across the whole sector.',
        '{holder} holds the data air-gapped until a trustworthy courier arrives.',
      ],
    },
  ],
};

function pickHolderForKind(
  kind: PerspectiveKind,
  holders: readonly CanonEntityRef[],
  subjectId: string,
  rng: () => number,
  usedHolderIds: Set<string>,
): CanonEntityRef | null {
  if (kind === 'objective') return null;
  const eligible = holders.filter((h) => h.id !== subjectId);
  if (eligible.length === 0) return null;

  const preferred = eligible.filter((h) => {
    const et = h.entityType.toLowerCase();
    if (kind === 'faction') return et === 'faction';
    if (kind === 'character') return et === 'character' || et === 'persona';
    if (kind === 'region') return et === 'location';
    return false;
  });

  const pool = preferred.length > 0 ? preferred : eligible;
  const unused = pool.filter((h) => !usedHolderIds.has(h.id));
  const picked = pickOne(unused.length > 0 ? unused : pool, rng);
  usedHolderIds.add(picked.id);
  return picked;
}

function defaultHolderLabel(kind: PerspectiveKind, packId: SettingPackId): string {
  switch (kind) {
    case 'faction':
      return packId === 'scifi'
        ? 'The Charter Council'
        : packId === 'modern'
          ? 'City Hall'
          : packId === 'fantasy'
            ? 'The High Guild'
            : 'The Ruling Council';
    case 'region':
      return packId === 'scifi'
        ? 'Outer-Ring Crews'
        : packId === 'modern'
          ? 'Local Residents'
          : 'Border Folk';
    case 'character':
      return 'An unnamed witness';
    case 'objective':
      return '';
  }
}

function interpolate(text: string, subjectName: string, holderLabel: string): string {
  return text
    .replaceAll('{subject}', subjectName)
    .replaceAll('{holder}', holderLabel)
    .replace(/\s{2,}/g, ' ')
    .trim();
}

/**
 * Generate offline, zero-AI "Competing Truth" perspective proposals for an Entity or Event.
 * All generated rows are returned as `ProposalItem[]` (`proposalKind: 'create_perspective'`)
 * so the user reviews, edits, accepts, or rejects each claim in `ProposalSheet` before commit.
 */
export function generateCompetingTruthProposals(
  options: GenerateCompetingTruthOptions,
): ProposalItem[] {
  const packId = normalizeSettingPackId(options.packId);
  const rng = createGeneratorRng(options.seed);
  const templates = TRUTH_TEMPLATES[packId];
  const holders = options.holders ?? [];
  const usedHolderIds = new Set<string>();
  const targetCount = Math.max(2, Math.min(templates.length, options.count ?? 4));

  const selected = templates.slice(0, targetCount);

  return selected.map((tpl, idx) => {
    const holder = pickHolderForKind(tpl.kind, holders, options.subject.id, rng, usedHolderIds);
    const holderLabel = holder?.name ?? defaultHolderLabel(tpl.kind, packId);
    const claimSummary = interpolate(
      pickOne(tpl.summaryTemplates, rng),
      options.subject.name,
      holderLabel,
    );
    const claimBody = interpolate(
      pickOne(tpl.bodyTemplates, rng),
      options.subject.name,
      holderLabel,
    );

    const payload: ProposalPerspectivePayload = {
      subjectName: options.subject.name,
      subjectEntityId: options.subject.kind === 'entity' ? options.subject.id : undefined,
      subjectEventId: options.subject.kind === 'event' ? options.subject.id : undefined,
      perspectiveKind: tpl.kind,
      holderName: holder ? holder.name : undefined,
      holderEntityId: holder ? holder.id : undefined,
      confidence: tpl.confidence,
      claimSummary,
      claimBody,
    };

    const label =
      tpl.kind === 'objective'
        ? 'Objective Fact'
        : holder
          ? `${tpl.kind}: ${holder.name}`
          : tpl.kind;

    return {
      id: `truth-${options.subject.kind}-${options.subject.id}-${idx}-${Math.floor(rng() * 1e6)}`,
      proposalKind: 'create_perspective',
      title: `${options.subject.name} — ${label}`,
      summary: `Offline competing truth (${tpl.confidence})`,
      targetEntityId: options.subject.kind === 'entity' ? options.subject.id : undefined,
      targetEventId: options.subject.kind === 'event' ? options.subject.id : undefined,
      perspectivePayload: payload,
      status: 'pending',
    };
  });
}
