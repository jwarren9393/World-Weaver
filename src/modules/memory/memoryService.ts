import { nanoGptClient } from '../../core/ai';
import type {
  ProposalEntityPayload,
  ProposalEventPayload,
  ProposalItem,
  ProposalKind,
  ProposalPerspectivePayload,
  ProposalRelationshipPayload,
} from '../../shared';
import { saveLivingMemoryState } from './repository';
import type {
  FoldableMessage,
  LivingMemoryEpisode,
  LivingMemoryRecord,
  LivingMemoryState,
} from './types';

export const RECENT_RAW_MESSAGES_KEEP = 8;
export const FOLD_TRIGGER_THRESHOLD = 6;

export function createEmptyLivingMemory(
  branchId: string,
  anchorDateOrder: number | null,
): LivingMemoryState {
  return {
    version: 2,
    scope: { branchId, anchorDateOrder },
    now: '',
    canon: [],
    episodes: [],
    openThreads: [],
    characterNotes: {},
  };
}

export function selectMessagesToFold(
  messages: readonly FoldableMessage[],
  coveredThroughMessageId: string | null,
  keepRecent = RECENT_RAW_MESSAGES_KEEP,
  minBatch = FOLD_TRIGGER_THRESHOLD,
  coveredThroughSortOrder?: number,
): FoldableMessage[] {
  const nonSystem = messages.filter((m) => m.role !== 'system');
  let startIndex = 0;

  if (coveredThroughMessageId) {
    const idx = nonSystem.findIndex((m) => m.id === coveredThroughMessageId);
    if (idx >= 0) {
      startIndex = idx + 1;
    } else if (typeof coveredThroughSortOrder === 'number') {
      const firstUncovered = nonSystem.findIndex((m) => m.sortOrder > coveredThroughSortOrder);
      startIndex = firstUncovered >= 0 ? firstUncovered : nonSystem.length;
    }
  } else if (typeof coveredThroughSortOrder === 'number') {
    const firstUncovered = nonSystem.findIndex((m) => m.sortOrder > coveredThroughSortOrder);
    startIndex = firstUncovered >= 0 ? firstUncovered : nonSystem.length;
  }

  const uncovered = nonSystem.slice(startIndex);
  if (uncovered.length <= keepRecent) return [];

  const foldable = uncovered.slice(0, uncovered.length - keepRecent);
  if (foldable.length < minBatch) return [];
  return foldable;
}

function stripJsonFence(raw: string): string {
  const trimmed = raw.trim();
  const fenceMatch = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fenceMatch?.[1]) return fenceMatch[1].trim();
  const objStart = trimmed.indexOf('{');
  const arrStart = trimmed.indexOf('[');
  if (objStart >= 0 && (arrStart < 0 || objStart < arrStart)) {
    const objEnd = trimmed.lastIndexOf('}');
    if (objEnd > objStart) return trimmed.slice(objStart, objEnd + 1);
  }
  if (arrStart >= 0) {
    const arrEnd = trimmed.lastIndexOf(']');
    if (arrEnd > arrStart) return trimmed.slice(arrStart, arrEnd + 1);
  }
  return trimmed;
}

function cleanStringList(value: unknown, limit: number): string[] {
  if (!Array.isArray(value)) return [];
  return value
    .filter((v): v is string => typeof v === 'string')
    .map((s) => s.trim())
    .filter(Boolean)
    .slice(0, limit);
}

export function parseLivingMemoryResponseStrict(
  raw: string,
  fallback: LivingMemoryState,
  messageRange: [number, number],
): LivingMemoryState | null {
  try {
    const parsed = JSON.parse(stripJsonFence(raw)) as Record<string, unknown>;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null;

    const now = typeof parsed['now'] === 'string' ? parsed['now'].trim() : fallback.now;
    const canon = cleanStringList(parsed['canon'], 15);
    const openThreads = cleanStringList(parsed['openThreads'], 8);

    const rawEpisodes = Array.isArray(parsed['episodes']) ? parsed['episodes'] : [];
    const episodes: LivingMemoryEpisode[] = [];
    for (const ep of rawEpisodes.slice(0, 10)) {
      if (!ep || typeof ep !== 'object') continue;
      const rec = ep as Record<string, unknown>;
      const title = typeof rec['title'] === 'string' ? rec['title'].trim() : '';
      const summary = typeof rec['summary'] === 'string' ? rec['summary'].trim() : '';
      if (!title && !summary) continue;
      const rangeRaw = Array.isArray(rec['messageRange']) ? rec['messageRange'] : null;
      const range: [number, number] =
        rangeRaw &&
        typeof rangeRaw[0] === 'number' &&
        typeof rangeRaw[1] === 'number'
          ? [rangeRaw[0], rangeRaw[1]]
          : messageRange;
      episodes.push({
        id: typeof rec['id'] === 'string' && rec['id'].trim() ? rec['id'].trim() : crypto.randomUUID(),
        title: title || 'Scene Beat',
        summary,
        messageRange: range,
      });
    }

    const characterNotes: Record<string, string> = {};
    const rawNotes = parsed['characterNotes'];
    if (rawNotes && typeof rawNotes === 'object' && !Array.isArray(rawNotes)) {
      let count = 0;
      for (const [k, v] of Object.entries(rawNotes as Record<string, unknown>)) {
        if (count >= 8) break;
        if (typeof v === 'string' && k.trim() && v.trim()) {
          characterNotes[k.trim()] = v.trim();
          count += 1;
        }
      }
    }

    return {
      version: 2,
      scope: { ...fallback.scope },
      now,
      canon: canon.length > 0 ? canon : fallback.canon,
      episodes: episodes.length > 0 ? episodes : fallback.episodes,
      openThreads,
      characterNotes:
        Object.keys(characterNotes).length > 0 ? characterNotes : fallback.characterNotes,
    };
  } catch {
    return null;
  }
}

export function parseLivingMemoryResponse(
  raw: string,
  fallback: LivingMemoryState,
  messageRange: [number, number],
): LivingMemoryState {
  return parseLivingMemoryResponseStrict(raw, fallback, messageRange) ?? fallback;
}

export function formatLivingMemoryForPrompt(state: LivingMemoryState): string {
  const parts: string[] = [];
  if (state.now) parts.push(`Now: ${state.now}`);
  if (state.canon.length > 0) {
    parts.push(`Established in Session:\n${state.canon.map((c) => `- ${c}`).join('\n')}`);
  }
  if (state.episodes.length > 0) {
    parts.push(
      `Past Episodes:\n${state.episodes
        .map((e) => `- ${e.title}: ${e.summary}`)
        .join('\n')}`,
    );
  }
  if (state.openThreads.length > 0) {
    parts.push(`Open Threads:\n${state.openThreads.map((t) => `- ${t}`).join('\n')}`);
  }
  const noteEntries = Object.entries(state.characterNotes);
  if (noteEntries.length > 0) {
    parts.push(
      `Cast Notes:\n${noteEntries.map(([name, note]) => `- ${name}: ${note}`).join('\n')}`,
    );
  }
  return parts.join('\n\n');
}

export async function foldLivingMemory(input: {
  sessionId: string;
  branchId: string;
  anchorDateOrder: number | null;
  messages: readonly FoldableMessage[];
  existing: LivingMemoryRecord | null;
  model?: string;
  force?: boolean;
}): Promise<LivingMemoryRecord | null> {
  const keepRecent = input.force ? 4 : RECENT_RAW_MESSAGES_KEEP;
  const minBatch = input.force ? 2 : FOLD_TRIGGER_THRESHOLD;
  const batch = selectMessagesToFold(
    input.messages,
    input.existing?.coveredThroughMessageId ?? null,
    keepRecent,
    minBatch,
    input.existing?.state.coveredThroughSortOrder,
  );

  if (batch.length === 0) return null;

  const baseState =
    input.existing?.state ?? createEmptyLivingMemory(input.branchId, input.anchorDateOrder);
  const firstOrder = batch[0]!.sortOrder;
  const lastMsg = batch[batch.length - 1]!;
  const lastOrder = lastMsg.sortOrder;

  const transcript = batch
    .map((m) => {
      const label = m.speakerName
        ? `${m.speakerName} (${m.role})`
        : m.role.toUpperCase();
      return `[#${m.sortOrder} ${label}]: ${m.content}`;
    })
    .join('\n\n');

  const raw = await nanoGptClient.complete({
    model: input.model,
    sampling: { temperature: 0.2, topP: 0.9, maxTokens: 900 },
    messages: [
      {
        role: 'system',
        content: `You are Living Memory v2 for an interactive story session.
Fold the new transcript beats into the existing memory state.
Rules:
- Stay strictly grounded in the provided transcript and existing memory. Never invent future facts or unstated secrets.
- Keep "canon" <= 15 concise bullets, "episodes" <= 10 items, "openThreads" <= 8 items, "characterNotes" <= 8 entries.
- Return ONLY valid JSON with keys: "now" (string), "canon" (string[]), "episodes" ([{ "title": string, "summary": string }]), "openThreads" (string[]), "characterNotes" ({ [name]: string }).`,
      },
      {
        role: 'user',
        content: `Existing Memory:\n${JSON.stringify(baseState)}\n\nNew Transcript Beats (#${firstOrder}..#${lastOrder}):\n${transcript}`,
      },
    ],
  });

  const nextState = parseLivingMemoryResponseStrict(raw, baseState, [firstOrder, lastOrder]);
  if (!nextState) {
    return null;
  }
  return saveLivingMemoryState({
    sessionId: input.sessionId,
    coveredThroughMessageId: lastMsg.id,
    state: {
      ...nextState,
      coveredThroughSortOrder: lastOrder,
    },
  });
}

const VALID_PROPOSAL_KINDS = new Set<ProposalKind>([
  'create_entity',
  'edit_entity',
  'create_event',
  'create_relationship',
  'update_relationship',
  'create_perspective',
]);

function asStr(v: unknown, fallback = ''): string {
  return typeof v === 'string' ? v.trim() : fallback;
}

function asNum(v: unknown, fallback = 0): number {
  return typeof v === 'number' && Number.isFinite(v) ? Math.round(v) : fallback;
}

function clampScore(v: number): number {
  return Math.max(-100, Math.min(100, Math.round(v)));
}

export function parseExtractedProposals(raw: string): ProposalItem[] {
  try {
    const parsed: unknown = JSON.parse(stripJsonFence(raw));
    const arr = Array.isArray(parsed)
      ? parsed
      : parsed && typeof parsed === 'object' && Array.isArray((parsed as { proposals?: unknown }).proposals)
        ? (parsed as { proposals: unknown[] }).proposals
        : [];

    const items: ProposalItem[] = [];
    for (const entry of arr) {
      if (!entry || typeof entry !== 'object') continue;
      const rec = entry as Record<string, unknown>;
      const kindRaw = asStr(rec['proposalKind']);
      if (!VALID_PROPOSAL_KINDS.has(kindRaw as ProposalKind)) continue;
      const proposalKind = kindRaw as ProposalKind;

      const title = asStr(rec['title'], 'Canon Update');
      const summary = asStr(rec['summary'], title);
      const rawPayload =
        rec['payload'] && typeof rec['payload'] === 'object'
          ? (rec['payload'] as Record<string, unknown>)
          : rec;

      const item: ProposalItem = {
        id: crypto.randomUUID(),
        proposalKind,
        title,
        summary,
        status: 'pending',
      };

      if (proposalKind === 'create_entity' || proposalKind === 'edit_entity') {
        const name = asStr(rawPayload['name'], title);
        if (!name) continue;
        const fieldsRaw = rawPayload['fields'];
        const fields: Record<string, string> = {};
        if (fieldsRaw && typeof fieldsRaw === 'object' && !Array.isArray(fieldsRaw)) {
          for (const [k, v] of Object.entries(fieldsRaw as Record<string, unknown>)) {
            if (typeof v === 'string') fields[k] = v;
          }
        }
        const entityPayload: ProposalEntityPayload = {
          name,
          entityType: asStr(rawPayload['entityType'], 'character'),
          status: asStr(rawPayload['status'], 'draft'),
          summary: asStr(rawPayload['summary'], summary),
          body: asStr(rawPayload['body']),
          fields,
          tags: cleanStringList(rawPayload['tags'], 10),
          aliases: cleanStringList(rawPayload['aliases'], 8),
        };
        item.entityPayload = entityPayload;
        if (typeof rec['targetEntityId'] === 'string') {
          item.targetEntityId = rec['targetEntityId'];
        }
      } else if (proposalKind === 'create_event') {
        const evTitle = asStr(rawPayload['title'], title);
        if (!evTitle) continue;
        const eventPayload: ProposalEventPayload = {
          title: evTitle,
          dateLabel: asStr(rawPayload['dateLabel']),
          sortOrder: asNum(rawPayload['sortOrder'], 0),
          track: asStr(rawPayload['track'], 'main'),
          summary: asStr(rawPayload['summary'], summary),
          body: asStr(rawPayload['body']),
          participantNames: cleanStringList(rawPayload['participantNames'], 10),
        };
        item.eventPayload = eventPayload;
      } else if (
        proposalKind === 'create_relationship' ||
        proposalKind === 'update_relationship'
      ) {
        const sourceName = asStr(rawPayload['sourceName']);
        const targetName = asStr(rawPayload['targetName']);
        if (!sourceName || !targetName) continue;
        const catRaw = asStr(rawPayload['category'], 'personal');
        const category: ProposalRelationshipPayload['category'] =
          catRaw === 'diplomacy' || catRaw === 'family' || catRaw === 'org' || catRaw === 'personal'
            ? catRaw
            : 'personal';
        item.relationshipPayload = {
          sourceName,
          targetName,
          category,
          label: asStr(rawPayload['label']),
          sourceToTargetScore: clampScore(asNum(rawPayload['sourceToTargetScore'], 0)),
          targetToSourceScore: clampScore(asNum(rawPayload['targetToSourceScore'], 0)),
          notes: asStr(rawPayload['notes']),
        };
      } else if (proposalKind === 'create_perspective') {
        const subjectName = asStr(rawPayload['subjectName']);
        const claimSummary = asStr(rawPayload['claimSummary'], summary);
        if (!subjectName || !claimSummary) continue;
        const pKindRaw = asStr(rawPayload['perspectiveKind'], 'character');
        const perspectiveKind: ProposalPerspectivePayload['perspectiveKind'] =
          pKindRaw === 'objective' ||
          pKindRaw === 'faction' ||
          pKindRaw === 'region' ||
          pKindRaw === 'character'
            ? pKindRaw
            : 'character';
        const confRaw = asStr(rawPayload['confidence'], 'belief');
        const confidence: ProposalPerspectivePayload['confidence'] =
          confRaw === 'fact' ||
          confRaw === 'belief' ||
          confRaw === 'rumor' ||
          confRaw === 'propaganda' ||
          confRaw === 'secret'
            ? confRaw
            : 'belief';
        item.perspectivePayload = {
          subjectName,
          perspectiveKind,
          holderName: asStr(rawPayload['holderName']) || undefined,
          confidence,
          claimSummary,
          claimBody: asStr(rawPayload['claimBody']),
        };
      }

      items.push(item);
    }
    return items;
  } catch {
    return [];
  }
}

export async function extractCanonProposalsFromSession(input: {
  worldName: string;
  branchName: string;
  anchorDateOrder: number | null;
  memory: LivingMemoryState | null;
  messages: readonly FoldableMessage[];
  existingEntities: ReadonlyArray<{ id: string; name: string; entityType: string }>;
  model?: string;
}): Promise<ProposalItem[]> {
  const recentTranscript = input.messages
    .filter((m) => m.role !== 'system')
    .slice(-16)
    .map((m) => `[${m.speakerName || m.role}]: ${m.content}`)
    .join('\n\n');

  const entityCatalog = input.existingEntities
    .slice(0, 50)
    .map((e) => `${e.name} (${e.entityType})`)
    .join(', ');

  const memoryBlock = input.memory ? formatLivingMemoryForPrompt(input.memory) : 'None yet.';
  const dateNote =
    input.anchorDateOrder !== null ? `Date Order: ${input.anchorDateOrder}` : 'Date Order: 0';

  const raw = await nanoGptClient.complete({
    model: input.model,
    sampling: { temperature: 0.25, topP: 0.9, maxTokens: 1400 },
    messages: [
      {
        role: 'system',
        content: `You extract reviewable canon updates from a roleplay session for "${input.worldName}" (Branch: "${input.branchName}", ${dateNote}).
Return ONLY a JSON array of 0 to 5 meaningful canon proposals (no trivial chatter).
Allowed proposalKind values:
- "create_entity" / "edit_entity": payload { name, entityType, status, summary, body, tags, aliases, fields }
- "create_event": payload { title, dateLabel, sortOrder, track, summary, body, participantNames }
- "create_relationship" / "update_relationship": payload { sourceName, targetName, category ("diplomacy"|"family"|"org"|"personal"), label, sourceToTargetScore (-100..100), targetToSourceScore (-100..100), notes }
- "create_perspective": payload { subjectName, perspectiveKind ("objective"|"faction"|"region"|"character"), holderName, confidence ("fact"|"belief"|"rumor"|"propaganda"|"secret"), claimSummary, claimBody }

Each element: { "proposalKind": "...", "title": "...", "summary": "...", "payload": { ... } }`,
      },
      {
        role: 'user',
        content: `Existing Wiki Entries: ${entityCatalog || 'none'}\n\nLiving Memory:\n${memoryBlock}\n\nRecent Scene:\n${recentTranscript}`,
      },
    ],
  });

  return parseExtractedProposals(raw);
}
