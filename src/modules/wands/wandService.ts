import { nanoGptClient, type ChatMessagePayload } from '../../core/ai';
import type { ProposalEntityPayload, ProposalItem } from '../../shared';
import type { WandGenerateParams } from './types';

export function buildWandMessages(params: WandGenerateParams): ChatMessagePayload[] {
  const systemPrompt = [
    'You are the World Weaver Creative Assistant.',
    `World: ${params.worldName}`,
    params.branchName ? `Active Timeline Branch: ${params.branchName}` : '',
    params.branchSummary ? `Branch Premise: ${params.branchSummary}` : '',
    params.genreTone ? `Genre & Tone: ${params.genreTone}` : '',
    params.worldSpine ? `World Spine:\n${params.worldSpine}` : '',
    '',
    'Respond ONLY with valid JSON (no markdown commentary outside JSON).',
    'Return either a single JSON object or a JSON array of objects with this exact shape:',
    '{',
    '  "name": "Entry Name",',
    '  "summary": "2-sentence Index Card summary",',
    '  "body": "Rich lore prose. Use [[Entity Name]] wikilinks for notable people, places, or factions.",',
    `  "fields": { ${params.targetFieldKeys.map((k) => `"${k}": "..."`).join(', ')} },`,
    '  "tags": ["tag1", "tag2"],',
    '  "aliases": ["Optional Alias"]',
    '}',
  ]
    .filter(Boolean)
    .join('\n');

  const lines: string[] = [];
  if (params.mode === 'create') {
    lines.push(`Task: Create a new "${params.targetEntityType}" Wiki entry.`);
  } else if (params.mode === 'edit' && params.sourceEntity) {
    lines.push(`Task: Revise and enrich the existing "${params.sourceEntity.entityType}" entry "${params.sourceEntity.name}".`);
    lines.push(`Current Entry JSON:\n${JSON.stringify(params.sourceEntity, null, 2)}`);
  } else if (params.mode === 'base_on' && params.sourceEntity) {
    lines.push(
      `Task: Create a NEW "${params.targetEntityType}" Wiki entry inspired by or connected to "${params.sourceEntity.name}" (${params.sourceEntity.entityType}).`,
    );
    lines.push(`Reference Entry JSON:\n${JSON.stringify(params.sourceEntity, null, 2)}`);
  }

  lines.push(`User Instruction: ${params.instruction.trim()}`);

  return [
    { role: 'system', content: systemPrompt },
    { role: 'user', content: lines.join('\n\n') },
  ];
}

function extractJsonBlock(rawText: string): string {
  const trimmed = rawText.trim();
  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fenced?.[1]) {
    return fenced[1].trim();
  }
  const firstBrace = trimmed.indexOf('{');
  const firstBracket = trimmed.indexOf('[');
  if (firstBracket >= 0 && (firstBrace < 0 || firstBracket < firstBrace)) {
    const lastBracket = trimmed.lastIndexOf(']');
    if (lastBracket > firstBracket) return trimmed.slice(firstBracket, lastBracket + 1);
  }
  if (firstBrace >= 0) {
    const lastBrace = trimmed.lastIndexOf('}');
    if (lastBrace > firstBrace) return trimmed.slice(firstBrace, lastBrace + 1);
  }
  return trimmed;
}

function normalizeStringRecord(val: unknown): Record<string, string> {
  if (!val || typeof val !== 'object' || Array.isArray(val)) return {};
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(val as Record<string, unknown>)) {
    if (typeof v === 'string') out[k] = v;
  }
  return out;
}

function normalizeStringList(val: unknown): string[] {
  if (!Array.isArray(val)) return [];
  return val.filter((x): x is string => typeof x === 'string').map((s) => s.trim()).filter(Boolean);
}

export function parseWandResponseToProposals(
  rawText: string,
  params: Pick<WandGenerateParams, 'mode' | 'targetEntityType' | 'sourceEntity'>,
): ProposalItem[] {
  const jsonText = extractJsonBlock(rawText);
  const parsed = JSON.parse(jsonText) as unknown;
  const arr = Array.isArray(parsed) ? parsed : [parsed];

  const items: ProposalItem[] = [];
  for (const entry of arr) {
    if (!entry || typeof entry !== 'object') continue;
    const obj = entry as Record<string, unknown>;
    const name =
      typeof obj['name'] === 'string' && obj['name'].trim()
        ? obj['name'].trim()
        : params.sourceEntity?.name ?? 'AI Draft';

    const isEdit = params.mode === 'edit' && Boolean(params.sourceEntity);
    const src = isEdit ? params.sourceEntity : undefined;
    const parsedFields = normalizeStringRecord(obj['fields']);
    const payload: ProposalEntityPayload = {
      name,
      entityType: src ? src.entityType : params.targetEntityType,
      status: 'draft',
      summary:
        typeof obj['summary'] === 'string'
          ? obj['summary'].trim()
          : (src?.summary ?? ''),
      body: typeof obj['body'] === 'string' ? obj['body'].trim() : (src?.body ?? ''),
      fields: src ? { ...src.fields, ...parsedFields } : parsedFields,
      tags: obj['tags'] !== undefined ? normalizeStringList(obj['tags']) : (src?.tags ?? []),
      aliases:
        obj['aliases'] !== undefined ? normalizeStringList(obj['aliases']) : (src?.aliases ?? []),
    };

    items.push({
      id: crypto.randomUUID(),
      proposalKind: params.mode === 'edit' ? 'edit_entity' : 'create_entity',
      title: name,
      summary:
        params.mode === 'edit'
          ? `Proposed edits to ${name}`
          : `New ${payload.entityType} entry: ${name}`,
      targetEntityId: params.mode === 'edit' ? params.sourceEntity?.id : undefined,
      entityPayload: payload,
      status: 'pending',
    });
  }

  if (items.length === 0) {
    throw new Error('The AI response did not contain any valid entry proposals.');
  }

  return items;
}

export async function generateWandProposals(
  params: WandGenerateParams,
  onStreamText?: (accumulated: string) => void,
): Promise<ProposalItem[]> {
  const messages = buildWandMessages(params);
  let accumulated = '';
  const fullText = await nanoGptClient.streamCompletion(
    { messages },
    {
      onDelta: (chunk) => {
        accumulated += chunk;
        onStreamText?.(accumulated);
      },
    },
  );
  return parseWandResponseToProposals(fullText, params);
}
