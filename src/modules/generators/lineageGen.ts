import type {
  ProposalEntityPayload,
  ProposalItem,
  ProposalRelationshipPayload,
} from '../../shared';
import { normalizeSettingPackId, type SettingPackId } from '../worlds';
import { getCachedCorporaWorldPack } from './corporaPacks';
import { clampSimScore, parseEntityLifespan } from './historySim';
import type { MarkovModel } from './markov';
import {
  generateNameFromCompiledProfile,
  generateNameFromCustomModel,
  getCachedProfileCorpus,
  isNameProfileId,
  type NameProfileId,
} from './nameProfiles';
import { generateName, type NameCategory } from './names';
import { createMulberry32, hashSeedString, randInt } from './prng';

export type LineageMode = 'family' | 'org';
export type DramaLevel = 'harmonious' | 'realistic' | 'cutthroat';

export interface LineageAnchorEntity {
  id: string;
  overridesEntityId?: string | null;
  name: string;
  entityType: string;
  fields?: Record<string, string>;
}

export interface LineageGenInput {
  mode: LineageMode;
  generations: number;
  size: number;
  dramaLevel: DramaLevel;
  packId: SettingPackId | string | null | undefined;
  anchorEntity?: LineageAnchorEntity | null;
  baseYear?: number;
  seed: string | number;
  cultureProfileId?: NameProfileId | null;
  customModel?: MarkovModel | null;
}

export interface LineageGenResult {
  proposals: ProposalItem[];
  entitiesCount: number;
  relationshipsCount: number;
  houseOrOrgName: string;
  seed: string;
}

interface DraftPerson {
  id: string;
  name: string;
  entityType: 'character' | 'faction';
  generation: number;
  birthOrder: number;
  deathOrder: number | null;
  isDeceased: boolean;
  isExisting: boolean;
  role: string;
}

const ORG_TITLES: Readonly<Record<SettingPackId, readonly (readonly string[])[]>> = {
  fantasy: [
    ['Sovereign', 'Guildmaster', 'Archon'],
    ['Warden', 'Lieutenant', 'Seneschal'],
    ['Captain', 'Envoy', 'Factor'],
    ['Initiate', 'Scout', 'Scribe'],
  ],
  modern: [
    ['CEO', 'Director', 'Boss'],
    ['VP', 'Underboss', 'Deputy'],
    ['Lead', 'Fixer', 'Counsel'],
    ['Analyst', 'Associate', 'Coordinator'],
  ],
  neutral: [
    ['Leader', 'Head', 'Chair'],
    ['Deputy', 'Marshal', 'Steward'],
    ['Specialist', 'Agent', 'Officer'],
    ['Apprentice', 'Runner', 'Clerk'],
  ],
};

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

function extractSurname(fullName: string): string {
  const parts = fullName.trim().split(/\s+/);
  if (parts.length >= 2) {
    const last = parts[parts.length - 1] ?? '';
    return last.replace(/^"+|"+$/g, '');
  }
  return fullName.trim();
}

function extractGivenName(fullName: string): string {
  const parts = fullName.trim().split(/\s+/);
  return parts[0] ?? fullName.trim();
}

function dramaScores(
  drama: DramaLevel,
  kind: 'spouse' | 'parent_child' | 'sibling' | 'org_report' | 'org_peer',
  rng: () => number,
): { s2t: number; t2s: number; note: string } {
  if (drama === 'harmonious') {
    const base = randInt(40, 85, rng);
    const rev = randInt(35, 85, rng);
    const notes = {
      spouse: 'Devoted partnership forged in mutual respect.',
      parent_child: 'Warm mentorship and trusted succession.',
      sibling: 'Close bond with little jealousy.',
      org_report: 'Steady loyalty and clear trust up the chain.',
      org_peer: 'Collaborative peers who cover each other’s flanks.',
    };
    return { s2t: base, t2s: rev, note: notes[kind] };
  }

  if (drama === 'cutthroat') {
    if (kind === 'spouse') {
      return {
        s2t: randInt(-25, 55, rng),
        t2s: randInt(-60, 35, rng),
        note: rng() < 0.5 ? 'A strategic union shadowed by quiet resentment.' : 'Spouse guards leverage behind polite smiles.',
      };
    }
    if (kind === 'sibling') {
      return {
        s2t: randInt(-85, -15, rng),
        t2s: randInt(-75, 20, rng),
        note: 'Bitter inheritance rivalry festering beneath family etiquette.',
      };
    }
    if (kind === 'org_peer') {
      return {
        s2t: randInt(-80, -10, rng),
        t2s: randInt(-70, 15, rng),
        note: 'Active sabotage for promotion and budget control.',
      };
    }
    return {
      s2t: randInt(-50, 30, rng),
      t2s: randInt(-70, 45, rng),
      note: 'Expects obedience while quietly bracing for betrayal.',
    };
  }

  // realistic
  if (kind === 'spouse') {
    return {
      s2t: randInt(20, 80, rng),
      t2s: randInt(15, 78, rng),
      note: 'Enduring alliance tested by ambition and duty.',
    };
  }
  if (kind === 'sibling') {
    const jealous = rng() < 0.45;
    return jealous
      ? {
          s2t: randInt(-45, -10, rng),
          t2s: randInt(5, 35, rng),
          note: 'Overlooked second child harbors quiet resentment toward the favored heir.',
        }
      : {
          s2t: randInt(15, 65, rng),
          t2s: randInt(15, 65, rng),
          note: 'Shared upbringing with occasional friction over family duties.',
        };
  }
  if (kind === 'org_report') {
    return {
      s2t: randInt(10, 65, rng),
      t2s: randInt(-10, 55, rng),
      note: 'Reliable reporting relationship balanced by personal ambition.',
    };
  }
  if (kind === 'org_peer') {
    return rng() < 0.4
      ? {
          s2t: randInt(-35, 0, rng),
          t2s: randInt(-20, 20, rng),
          note: 'Quietly competes for favor and resources.',
        }
      : {
          s2t: randInt(10, 50, rng),
          t2s: randInt(10, 50, rng),
          note: 'Pragmatic working relationship across departments.',
        };
  }
  return {
    s2t: randInt(10, 70, rng),
    t2s: randInt(-15, 65, rng),
    note: 'Hopes for a worthy successor, though expectations weigh heavily.',
  };
}

/**
 * Pure, deterministic, 100% offline Bloodline & Org Hierarchy Tree Generator.
 * Emits `ProposalItem[]` (new entities + typed relationships) for review in `ProposalSheet`.
 */
export function generateLineageTree(input: LineageGenInput): LineageGenResult {
  const packId = normalizeSettingPackId(input.packId);
  const seedStr = String(input.seed).trim() || '778899';
  const rng = createMulberry32(hashSeedString(seedStr));
  const generations = Math.max(2, Math.min(4, Math.round(input.generations)));
  const targetSize = Math.max(4, Math.min(16, Math.round(input.size)));
  const baseYear = Math.round(input.baseYear ?? 0);

  const usedNames = new Set<string>();
  const nameOpts = {
    customModel: input.customModel ?? null,
    cultureProfileId: input.cultureProfileId ?? null,
  };

  const proposals: ProposalItem[] = [];
  let entitiesCount = 0;
  let relationshipsCount = 0;

  if (input.mode === 'org') {
    return buildOrgTree({
      packId,
      seedStr,
      rng,
      generations,
      targetSize,
      baseYear,
      dramaLevel: input.dramaLevel,
      anchorEntity: input.anchorEntity ?? null,
      nameOpts,
      usedNames,
      proposals,
      entitiesCount,
      relationshipsCount,
    });
  }

  // -------------------------------------------------------------------------
  // BLOODLINE MODE (category: 'family')
  // -------------------------------------------------------------------------
  const currentEraHorizon = baseYear + generations * 25;
  const members: DraftPerson[] = [];

  const anchorIsChar =
    input.anchorEntity &&
    (input.anchorEntity.entityType === 'character' ||
      input.anchorEntity.entityType === 'persona');

  let houseSurname = '';
  let founder: DraftPerson;

  if (anchorIsChar && input.anchorEntity) {
    const cid = input.anchorEntity.overridesEntityId ?? input.anchorEntity.id;
    const life = parseEntityLifespan(input.anchorEntity.fields);
    const birthOrder = life.birthOrder ?? baseYear;
    const deathOrder = life.deathOrder;
    usedNames.add(input.anchorEntity.name.toLowerCase());
    houseSurname = extractSurname(input.anchorEntity.name);
    founder = {
      id: cid,
      name: input.anchorEntity.name,
      entityType: 'character',
      generation: 0,
      birthOrder,
      deathOrder,
      isDeceased: life.isDeceased,
      isExisting: true,
      role: 'Founder',
    };
  } else {
    const fullName = rollName(packId, 'person', rng, nameOpts, usedNames);
    houseSurname = extractSurname(fullName);
    const birthOrder = baseYear;
    const deathOrder =
      generations >= 3 ? birthOrder + randInt(52, 82, rng) : null;
    const isDeceased = deathOrder !== null && deathOrder <= currentEraHorizon;
    const id = `lineage-founder-${Math.floor(rng() * 1e6)}`;
    founder = {
      id,
      name: fullName,
      entityType: 'character',
      generation: 0,
      birthOrder,
      deathOrder,
      isDeceased,
      isExisting: false,
      role: 'Founder',
    };
    const payload: ProposalEntityPayload = {
      name: founder.name,
      entityType: 'character',
      status: founder.isDeceased ? 'retired' : 'draft',
      summary: `Founder of the ${houseSurname} line.`,
      body: `Born around ${founder.birthOrder}, ${founder.name} established the house line.`,
      fields: {
        birth_order: String(founder.birthOrder),
        is_deceased: founder.isDeceased ? 'true' : 'false',
        ...(founder.deathOrder !== null ? { death_order: String(founder.deathOrder) } : {}),
      },
      tags: ['lineage', `house-${houseSurname.toLowerCase()}`],
      aliases: [],
    };
    proposals.push({
      id: `lin-ent-${founder.id}`,
      proposalKind: 'create_entity',
      title: founder.name,
      summary: `Gen 1 · Founder (${houseSurname})`,
      entityPayload: payload,
      status: 'pending',
    });
    entitiesCount += 1;
  }
  members.push(founder);

  // Founder's spouse
  const spouseRaw = rollName(packId, 'person', rng, nameOpts, usedNames);
  const spouseBirth = founder.birthOrder + randInt(-4, 5, rng);
  const spouseDeath =
    generations >= 3 && rng() < 0.7 ? spouseBirth + randInt(50, 84, rng) : null;
  const spouseDeceased = spouseDeath !== null && spouseDeath <= currentEraHorizon;
  const spouse: DraftPerson = {
    id: `lineage-spouse-0-${Math.floor(rng() * 1e6)}`,
    name: spouseRaw,
    entityType: 'character',
    generation: 0,
    birthOrder: spouseBirth,
    deathOrder: spouseDeath,
    isDeceased: spouseDeceased,
    isExisting: false,
    role: 'Spouse of Founder',
  };
  members.push(spouse);
  proposals.push({
    id: `lin-ent-${spouse.id}`,
    proposalKind: 'create_entity',
    title: spouse.name,
    summary: `Gen 1 · Spouse`,
    entityPayload: {
      name: spouse.name,
      entityType: 'character',
      status: spouse.isDeceased ? 'retired' : 'draft',
      summary: `Partner to ${founder.name} in the ${houseSurname} line.`,
      body: `Joined the house through union with ${founder.name}.`,
      fields: {
        birth_order: String(spouse.birthOrder),
        is_deceased: spouse.isDeceased ? 'true' : 'false',
        ...(spouse.deathOrder !== null ? { death_order: String(spouse.deathOrder) } : {}),
      },
      tags: ['lineage', `house-${houseSurname.toLowerCase()}`],
      aliases: [],
    },
    status: 'pending',
  });
  entitiesCount += 1;

  const spScores = dramaScores(input.dramaLevel, 'spouse', rng);
  proposals.push({
    id: `lin-rel-spouse-${founder.id}-${spouse.id}`,
    proposalKind: 'create_relationship',
    title: `${founder.name} ↔ ${spouse.name}`,
    summary: 'Marriage / Union',
    relationshipPayload: {
      sourceName: founder.name,
      targetName: spouse.name,
      sourceEntityId: founder.isExisting ? founder.id : undefined,
      category: 'family',
      label: 'Spouse',
      sourceToTargetScore: clampSimScore(spScores.s2t),
      targetToSourceScore: clampSimScore(spScores.t2s),
      bloodlineFlag: 'spouse',
      validFromOrder: Math.max(founder.birthOrder, spouse.birthOrder) + 20,
      notes: spScores.note,
    },
    status: 'pending',
  });
  relationshipsCount += 1;

  // Build subsequent generations strictly respecting birth_order > parent.birth_order
  let previousGenParents: DraftPerson[] = [founder];
  for (let gen = 1; gen < generations && members.length < targetSize; gen++) {
    const remainingSlots = targetSize - members.length;
    const gensLeft = generations - gen;
    const genCount = Math.max(
      1,
      Math.min(remainingSlots, Math.ceil(remainingSlots / gensLeft) + (gen === 1 ? 1 : 0)),
    );
    const thisGen: DraftPerson[] = [];

    for (let i = 0; i < genCount && members.length < targetSize; i++) {
      const parent = previousGenParents[i % previousGenParents.length]!;
      const rawName = rollName(packId, 'person', rng, nameOpts, usedNames);
      const given = extractGivenName(rawName);
      const flagRoll = rng();
      const bloodlineFlag: 'bio' | 'half' | 'adopted' =
        gen === 1 && i === 0
          ? 'bio'
          : flagRoll < 0.72
            ? 'bio'
            : flagRoll < 0.88
              ? 'half'
              : 'adopted';

      let fullName =
        bloodlineFlag === 'bio' || bloodlineFlag === 'adopted'
          ? `${given} ${houseSurname}`
          : rawName;
      if (usedNames.has(fullName.toLowerCase())) {
        let disambiguated = '';
        for (let attempt = 0; attempt < 16; attempt++) {
          const altRaw = rollName(packId, 'person', rng, nameOpts, usedNames);
          const altGiven = extractGivenName(altRaw);
          const candidate =
            bloodlineFlag === 'bio' || bloodlineFlag === 'adopted'
              ? `${altGiven} ${houseSurname}`
              : altRaw;
          if (!usedNames.has(candidate.toLowerCase())) {
            disambiguated = candidate;
            break;
          }
        }
        if (!disambiguated) {
          let numeral = 2;
          while (usedNames.has(`${fullName} ${numeral}`.toLowerCase())) {
            numeral += 1;
          }
          disambiguated = `${fullName} ${numeral}`;
        }
        fullName = disambiguated;
      }
      usedNames.add(fullName.toLowerCase());

      // Strict temporal sanity: child MUST be born strictly after parent
      const childBirth = parent.birthOrder + randInt(19, 34, rng);
      const childDeath =
        gen < generations - 1 && rng() < 0.35
          ? childBirth + randInt(48, 82, rng)
          : null;
      const childDeceased = childDeath !== null && childDeath <= currentEraHorizon;

      const role =
        gen === 1 && i === 0
          ? 'Heir'
          : bloodlineFlag === 'adopted'
            ? 'Adopted Heir'
            : bloodlineFlag === 'half'
              ? 'Half-Blood Scion'
              : `Gen ${gen + 1} Descendant`;

      const child: DraftPerson = {
        id: `lineage-g${gen}-${i}-${Math.floor(rng() * 1e6)}`,
        name: fullName,
        entityType: 'character',
        generation: gen,
        birthOrder: childBirth,
        deathOrder: childDeath,
        isDeceased: childDeceased,
        isExisting: false,
        role,
      };
      members.push(child);
      thisGen.push(child);

      proposals.push({
        id: `lin-ent-${child.id}`,
        proposalKind: 'create_entity',
        title: child.name,
        summary: `Gen ${gen + 1} · ${role}`,
        entityPayload: {
          name: child.name,
          entityType: 'character',
          status: child.isDeceased ? 'retired' : 'draft',
          summary: `${role} of the ${houseSurname} line (parent: ${parent.name}).`,
          body: `Born around ${child.birthOrder}, ${child.name} continues the ${houseSurname} bloodline.`,
          fields: {
            birth_order: String(child.birthOrder),
            is_deceased: child.isDeceased ? 'true' : 'false',
            ...(child.deathOrder !== null ? { death_order: String(child.deathOrder) } : {}),
          },
          tags: ['lineage', `house-${houseSurname.toLowerCase()}`],
          aliases: [],
        },
        status: 'pending',
      });
      entitiesCount += 1;

      const pcScores = dramaScores(input.dramaLevel, 'parent_child', rng);
      const relPayload: ProposalRelationshipPayload = {
        sourceName: parent.name,
        targetName: child.name,
        sourceEntityId: parent.isExisting ? parent.id : undefined,
        category: 'family',
        label: role,
        sourceToTargetScore: clampSimScore(pcScores.s2t),
        targetToSourceScore: clampSimScore(pcScores.t2s),
        bloodlineFlag,
        validFromOrder: child.birthOrder,
        notes: pcScores.note,
      };
      proposals.push({
        id: `lin-rel-pc-${parent.id}-${child.id}`,
        proposalKind: 'create_relationship',
        title: `${parent.name} → ${child.name}`,
        summary: `Parent / ${bloodlineFlag}`,
        relationshipPayload: relPayload,
        status: 'pending',
      });
      relationshipsCount += 1;
    }

    // Sibling drama within the same generation
    for (let s = 0; s + 1 < thisGen.length; s++) {
      const a = thisGen[s]!;
      const b = thisGen[s + 1]!;
      const sibScores = dramaScores(input.dramaLevel, 'sibling', rng);
      const sibFlag: 'bio' | 'half' = rng() < 0.78 ? 'bio' : 'half';
      const worldPack = getCachedCorporaWorldPack();
      const extraKin =
        worldPack && worldPack.familyRelations.length > 0 && rng() < 0.2
          ? ` (extended kinship: ${worldPack.familyRelations[randInt(0, worldPack.familyRelations.length - 1, rng)]})`
          : '';
      proposals.push({
        id: `lin-rel-sib-${a.id}-${b.id}`,
        proposalKind: 'create_relationship',
        title: `${a.name} ↔ ${b.name}`,
        summary: `Sibling (${sibFlag})`,
        relationshipPayload: {
          sourceName: a.name,
          targetName: b.name,
          category: 'family',
          label: 'Sibling',
          sourceToTargetScore: clampSimScore(sibScores.s2t),
          targetToSourceScore: clampSimScore(sibScores.t2s),
          bloodlineFlag: sibFlag,
          validFromOrder: Math.max(a.birthOrder, b.birthOrder),
          notes: `${sibScores.note}${extraKin}`,
        },
        status: 'pending',
      });
      relationshipsCount += 1;
    }

    previousGenParents = thisGen.length > 0 ? thisGen : previousGenParents;
  }

  return {
    proposals,
    entitiesCount,
    relationshipsCount,
    houseOrOrgName: houseSurname,
    seed: seedStr,
  };
}

function buildOrgTree(ctx: {
  packId: SettingPackId;
  seedStr: string;
  rng: () => number;
  generations: number;
  targetSize: number;
  baseYear: number;
  dramaLevel: DramaLevel;
  anchorEntity: LineageAnchorEntity | null;
  nameOpts: { customModel?: MarkovModel | null; cultureProfileId?: NameProfileId | null };
  usedNames: Set<string>;
  proposals: ProposalItem[];
  entitiesCount: number;
  relationshipsCount: number;
}): LineageGenResult {
  const { packId, rng, generations, targetSize, baseYear, dramaLevel, proposals } = ctx;
  let { entitiesCount, relationshipsCount } = ctx;

  const titlesByTier = ORG_TITLES[packId];
  let orgId: string;
  let orgName: string;
  let orgIsExisting = false;

  if (ctx.anchorEntity && ctx.anchorEntity.entityType === 'faction') {
    orgId = ctx.anchorEntity.overridesEntityId ?? ctx.anchorEntity.id;
    orgName = ctx.anchorEntity.name;
    orgIsExisting = true;
    ctx.usedNames.add(orgName.toLowerCase());
  } else {
    orgName = rollName(packId, 'faction', rng, ctx.nameOpts, ctx.usedNames);
    orgId = `org-root-${Math.floor(rng() * 1e6)}`;
    proposals.push({
      id: `lin-org-${orgId}`,
      proposalKind: 'create_entity',
      title: orgName,
      summary: 'Root Faction / Organization',
      entityPayload: {
        name: orgName,
        entityType: 'faction',
        status: 'draft',
        summary: `Organized ${packId} hierarchy drafted offline.`,
        body: `${orgName} operates through ${generations} distinct command tiers.`,
        fields: {},
        tags: ['org-tree'],
        aliases: [],
      },
      status: 'pending',
    });
    entitiesCount += 1;
  }

  const tierMembers: DraftPerson[][] = [];
  let createdTotal = 0;

  for (let tier = 0; tier < generations && createdTotal < targetSize; tier++) {
    const tierTitles = titlesByTier[Math.min(tier, titlesByTier.length - 1)]!;
    const remaining = targetSize - createdTotal;
    const tiersLeft = generations - tier;
    const countThisTier =
      tier === 0 ? 1 : Math.max(1, Math.min(remaining, Math.ceil(remaining / tiersLeft)));
    const group: DraftPerson[] = [];

    for (let i = 0; i < countThisTier && createdTotal < targetSize; i++) {
      const name = rollName(packId, 'person', rng, ctx.nameOpts, ctx.usedNames);
      const role = tierTitles[i % tierTitles.length]!;
      const birthOrder = baseYear - (generations - tier) * 8 + randInt(-4, 4, rng);
      const id = `org-t${tier}-${i}-${Math.floor(rng() * 1e6)}`;
      const member: DraftPerson = {
        id,
        name,
        entityType: 'character',
        generation: tier,
        birthOrder,
        deathOrder: null,
        isDeceased: false,
        isExisting: false,
        role,
      };
      group.push(member);
      createdTotal += 1;

      proposals.push({
        id: `lin-ent-${member.id}`,
        proposalKind: 'create_entity',
        title: member.name,
        summary: `Tier ${tier + 1} · ${role} (${orgName})`,
        entityPayload: {
          name: member.name,
          entityType: 'character',
          status: 'draft',
          summary: `${role} within ${orgName}.`,
          body: `Serves in Tier ${tier + 1} of the ${orgName} leadership structure.`,
          fields: {
            birth_order: String(member.birthOrder),
            is_deceased: 'false',
            role,
          },
          tags: ['org-tree'],
          aliases: [],
        },
        status: 'pending',
      });
      entitiesCount += 1;

      // Tie member directly to the Faction
      const memberScores = dramaScores(dramaLevel, 'org_report', rng);
      proposals.push({
        id: `lin-rel-org-${member.id}-${orgId}`,
        proposalKind: 'create_relationship',
        title: `${member.name} → ${orgName}`,
        summary: `Member · ${role}`,
        relationshipPayload: {
          sourceName: member.name,
          targetName: orgName,
          targetEntityId: orgIsExisting ? orgId : undefined,
          category: 'org',
          label: role,
          sourceToTargetScore: clampSimScore(memberScores.s2t),
          targetToSourceScore: clampSimScore(memberScores.t2s),
          validFromOrder: baseYear,
          notes: memberScores.note,
        },
        status: 'pending',
      });
      relationshipsCount += 1;

      // Wire reporting edge to supervisor in previous tier
      if (tier > 0) {
        const supervisors = tierMembers[tier - 1] ?? [];
        const boss = supervisors[i % supervisors.length];
        if (boss) {
          const repScores = dramaScores(dramaLevel, 'org_report', rng);
          proposals.push({
            id: `lin-rel-rep-${member.id}-${boss.id}`,
            proposalKind: 'create_relationship',
            title: `${member.name} → ${boss.name}`,
            summary: `Reports to ${boss.role}`,
            relationshipPayload: {
              sourceName: member.name,
              targetName: boss.name,
              category: 'org',
              label: `Reports to ${boss.role}`,
              sourceToTargetScore: clampSimScore(repScores.s2t),
              targetToSourceScore: clampSimScore(repScores.t2s),
              validFromOrder: baseYear,
              notes: repScores.note,
            },
            status: 'pending',
          });
          relationshipsCount += 1;
        }
      }
    }

    // Add peer rivalry/cooperation links inside tier >= 1
    for (let p = 0; p + 1 < group.length; p++) {
      const a = group[p]!;
      const b = group[p + 1]!;
      const peerScores = dramaScores(dramaLevel, 'org_peer', rng);
      proposals.push({
        id: `lin-rel-peer-${a.id}-${b.id}`,
        proposalKind: 'create_relationship',
        title: `${a.name} ↔ ${b.name}`,
        summary: `Peer (${a.role} / ${b.role})`,
        relationshipPayload: {
          sourceName: a.name,
          targetName: b.name,
          category: 'org',
          label: 'Peer',
          sourceToTargetScore: clampSimScore(peerScores.s2t),
          targetToSourceScore: clampSimScore(peerScores.t2s),
          validFromOrder: baseYear,
          notes: peerScores.note,
        },
        status: 'pending',
      });
      relationshipsCount += 1;
    }

    tierMembers.push(group);
  }

  return {
    proposals,
    entitiesCount,
    relationshipsCount,
    houseOrOrgName: orgName,
    seed: ctx.seedStr,
  };
}
