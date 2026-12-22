import { hasActiveTextAiConfig, nanoGptClient } from '../../core/ai';
import { listEntities, searchEntitiesFts } from '../entities';
import { toEntityDossier } from './scoping';
import type { EntityDossier } from './types';

const STOP_WORDS = new Set([
  'the',
  'and',
  'for',
  'with',
  'that',
  'this',
  'from',
  'into',
  'about',
  'what',
  'where',
  'when',
  'who',
  'how',
  'why',
  'are',
  'was',
  'were',
  'will',
  'would',
  'could',
  'should',
  'have',
  'has',
  'had',
  'you',
  'your',
  'they',
  'them',
  'their',
  'she',
  'her',
  'him',
  'his',
  'there',
  'here',
  'then',
  'than',
]);

export function parseLibrarianQueries(raw: string): string[] | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;

  const fenceMatch = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fenceMatch?.[1]?.trim() ?? trimmed;

  try {
    const parsed: unknown = JSON.parse(candidate);
    if (Array.isArray(parsed)) {
      return parsed
        .filter((item): item is string => typeof item === 'string')
        .map((s) => s.trim())
        .filter(Boolean)
        .slice(0, 3);
    }
    if (
      parsed &&
      typeof parsed === 'object' &&
      Array.isArray((parsed as { queries?: unknown }).queries)
    ) {
      return (parsed as { queries: unknown[] }).queries
        .filter((item): item is string => typeof item === 'string')
        .map((s) => s.trim())
        .filter(Boolean)
        .slice(0, 3);
    }
  } catch {
    // Fall through to null so caller can fall back to keyword FTS
  }

  return null;
}

export function extractDeterministicKeywords(text: string, maxTerms = 3): string[] {
  const cleaned = text
    .replace(/[^\p{L}\p{N}\s-]/gu, ' ')
    .split(/\s+/)
    .map((w) => w.trim())
    .filter((w) => w.length >= 4 && !STOP_WORDS.has(w.toLowerCase()));

  const unique: string[] = [];
  const seen = new Set<string>();
  for (const word of cleaned) {
    const lower = word.toLowerCase();
    if (seen.has(lower)) continue;
    seen.add(lower);
    unique.push(word);
    if (unique.length >= maxTerms) break;
  }
  return unique;
}

export interface LibrarianInput {
  worldId: string;
  branchId: string;
  queryText: string;
  alreadyIncludedRootIds: ReadonlySet<string>;
  useAi?: boolean;
  model?: string;
}

export async function runLibrarianRetrieval(
  input: LibrarianInput,
): Promise<EntityDossier[]> {
  const trimmed = input.queryText.trim();
  if (!trimmed) return [];

  let queries: string[] | null = null;
  const hasApiKey = hasActiveTextAiConfig();

  if (input.useAi && hasApiKey) {
    try {
      const catalog = (await listEntities(input.worldId, input.branchId))
        .slice(0, 40)
        .map((e) => `${e.name} (${e.entityType})`)
        .join(', ');

      const raw = await nanoGptClient.complete({
        model: input.model,
        sampling: { temperature: 0.1, topP: 0.9, maxTokens: 120 },
        messages: [
          {
            role: 'system',
            content:
              'You are a lore librarian. Given a player prompt and a compact world index, return ONLY a JSON array of up to 3 short search terms (entity names or keywords) to look up in the wiki. Return [] if nothing extra is needed.',
          },
          {
            role: 'user',
            content: `Index: ${catalog || 'empty'}\n\nScene input: ${trimmed.slice(0, 500)}`,
          },
        ],
      });
      queries = parseLibrarianQueries(raw);
    } catch {
      queries = null;
    }
  }

  if (queries === null) {
    queries = extractDeterministicKeywords(trimmed, 3);
  }
  if (queries.length === 0) return [];

  const results: EntityDossier[] = [];
  const seenRootIds = new Set<string>(input.alreadyIncludedRootIds);

  for (const term of queries) {
    if (results.length >= 3) break;
    const hits = await searchEntitiesFts(input.worldId, input.branchId, term);
    for (const hit of hits) {
      const rootId = hit.overridesEntityId ?? hit.id;
      if (seenRootIds.has(rootId)) continue;
      seenRootIds.add(rootId);
      results.push(toEntityDossier(hit, 500));
      if (results.length >= 3) break;
    }
  }

  return results;
}
