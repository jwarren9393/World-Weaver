import { embedPngTextChunk, extractPngTextChunk, isPngBytes } from './pngChunks';
import type {
  CardExportSource,
  CardImportResult,
  CharacterCardV2,
  CharacterCardV2Data,
} from './types';

function encodeBase64Utf8(text: string): string {
  const bytes = new TextEncoder().encode(text);
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i] ?? 0);
  }
  return btoa(binary);
}

function decodeBase64Utf8(b64: string): string {
  const binary = atob(b64.trim());
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new TextDecoder('utf-8').decode(bytes);
}

function asString(val: unknown): string {
  return typeof val === 'string' ? val : '';
}

function asStringArray(val: unknown): string[] {
  if (!Array.isArray(val)) return [];
  return val.filter((item): item is string => typeof item === 'string');
}

export function normalizeCardData(raw: unknown): CharacterCardV2 {
  if (!raw || typeof raw !== 'object') {
    throw new Error('Invalid character card JSON.');
  }
  const obj = raw as Record<string, unknown>;
  const src =
    (obj['spec'] === 'chara_card_v2' || obj['spec'] === 'chara_card_v3') &&
    obj['data'] &&
    typeof obj['data'] === 'object'
      ? (obj['data'] as Record<string, unknown>)
      : obj;

  const name = asString(src['name']).trim();
  if (!name) {
    throw new Error('Character card is missing a name.');
  }

  const data: CharacterCardV2Data = {
    name,
    description: asString(src['description']),
    personality: asString(src['personality']),
    scenario: asString(src['scenario']),
    first_mes: asString(src['first_mes']),
    mes_example: asString(src['mes_example']),
    creator_notes: asString(src['creator_notes']),
    system_prompt: asString(src['system_prompt']),
    post_history_instructions: asString(src['post_history_instructions']),
    alternate_greetings: asStringArray(src['alternate_greetings']),
    tags: asStringArray(src['tags']),
    creator: asString(src['creator']),
    character_version: asString(src['character_version']) || '1.0',
    extensions:
      src['extensions'] && typeof src['extensions'] === 'object' && !Array.isArray(src['extensions'])
        ? (src['extensions'] as Record<string, unknown>)
        : {},
  };

  return {
    spec: 'chara_card_v2',
    spec_version: '2.0',
    data,
  };
}

export function parseCardJson(rawText: string): CardImportResult {
  const parsed = JSON.parse(rawText) as unknown;
  const card = normalizeCardData(parsed);
  const extType = card.data.extensions['world_weaver_entity_type'];
  const isPersona =
    extType === 'persona' ||
    card.data.tags.some((t) => t.toLowerCase() === 'persona');

  return {
    card,
    entityType: isPersona ? 'persona' : 'character',
    imageBlob: null,
  };
}

export async function importCardFile(file: Blob): Promise<CardImportResult> {
  const buffer = await file.arrayBuffer();
  const bytes = new Uint8Array(buffer);

  if (isPngBytes(bytes)) {
    const encoded = extractPngTextChunk(bytes, 'ccv3') ?? extractPngTextChunk(bytes, 'chara');
    if (!encoded) {
      throw new Error(
        'PNG does not contain embedded SillyTavern/Anima character data (ccv3/chara chunk).',
      );
    }
    const jsonText = decodeBase64Utf8(encoded);
    const result = parseCardJson(jsonText);
    return {
      ...result,
      imageBlob: new Blob([bytes], { type: 'image/png' }),
    };
  }

  const text = new TextDecoder('utf-8').decode(bytes);
  return parseCardJson(text);
}

export function buildCardV2FromEntity(source: CardExportSource): CharacterCardV2 {
  const summary = source.summary.trim();
  const body = source.body.trim();
  const summaryTrimmed = summary.endsWith('…') ? summary.slice(0, -1).trimEnd() : summary;
  const description = !summary
    ? body
    : !body
      ? summary
      : body.startsWith(summary) || (summaryTrimmed.length >= 20 && body.startsWith(summaryTrimmed))
        ? body
        : `${summary}\n\n${body}`;
  const tags = [...source.tags];
  if (source.entityType === 'persona' && !tags.some((t) => t.toLowerCase() === 'persona')) {
    tags.push('persona');
  }

  return {
    spec: 'chara_card_v2',
    spec_version: '2.0',
    data: {
      name: source.name,
      description,
      personality: source.fields['personality'] ?? source.fields['mannerisms'] ?? '',
      scenario: source.fields['backstory'] ?? source.fields['background'] ?? '',
      first_mes: source.fields['first_mes'] ?? '',
      mes_example: source.fields['voice'] ?? '',
      creator_notes: source.fields['goals'] ?? '',
      system_prompt: '',
      post_history_instructions: '',
      alternate_greetings: [],
      tags,
      creator: 'World Weaver',
      character_version: '1.0',
      extensions: {
        world_weaver_entity_type: source.entityType,
        world_weaver_fields: source.fields,
      },
    },
  };
}

export function exportEntityAsCardJson(source: CardExportSource): string {
  return JSON.stringify(buildCardV2FromEntity(source), null, 2);
}

export function exportEntityAsCardPng(
  source: CardExportSource,
  sourcePngBytes?: Uint8Array | null,
): Blob {
  const jsonText = exportEntityAsCardJson(source);
  const encoded = encodeBase64Utf8(jsonText);
  const pngBytes = embedPngTextChunk(sourcePngBytes ?? null, 'chara', encoded, ['ccv3']);
  return new Blob([pngBytes.buffer as ArrayBuffer], { type: 'image/png' });
}
