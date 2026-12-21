import { dbClient } from '../../core/db';
import {
  parseNameSamples,
  trainMarkovModel,
  validateMarkovModel,
  type MarkovModel,
} from './markov';
import { isNameProfileId, type NameProfileId } from './nameProfiles';

export const CUSTOM_NAME_PROFILE_PREFIX = 'custom_name_profile:';

/**
 * Builds the `app_kv` key for an entity's saved Name Style / Culture profile.
 * Intentionally has NO `ww_secret_` prefix so it syncs via Lane 1 R2 and `.ww-backup`.
 */
export function customNameProfileKvKey(entityId: string): string {
  return `${CUSTOM_NAME_PROFILE_PREFIX}${entityId}`;
}

export interface CustomNameProfileRecord {
  entityId: string;
  entityName: string;
  baseProfileId: NameProfileId | null;
  rawSamples: string[];
  model: MarkovModel | null;
  updatedAt: number;
}

/** Injectable KV storage adapter for zero-DB unit testing. */
export interface NameProfileKvAdapter {
  getKv(key: string): Promise<string | null>;
  setKv(key: string, value: string): Promise<void>;
  deleteKv(key: string): Promise<void>;
  listByPrefix(prefix: string): Promise<Array<{ key: string; value: string }>>;
}

const defaultAdapter: NameProfileKvAdapter = {
  getKv: (key) => dbClient.getKv(key),
  setKv: (key, value) => dbClient.setKv(key, value),
  deleteKv: async (key) => {
    if (dbClient.getState().status !== 'ready') return;
    await dbClient.exec('DELETE FROM app_kv WHERE key = ?;', [key]);
  },
  listByPrefix: async (prefix) => {
    if (dbClient.getState().status !== 'ready') return [];
    const rows = await dbClient.query<{ key: string; value: string }>(
      'SELECT key, value FROM app_kv WHERE key LIKE ?;',
      [`${prefix}%`],
    );
    return rows;
  },
};

export function parseCustomNameProfileRecord(
  raw: string | null | undefined,
): CustomNameProfileRecord | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object') return null;
    const obj = parsed as Record<string, unknown>;
    const entityId = typeof obj['entityId'] === 'string' ? obj['entityId'].trim() : '';
    if (!entityId) return null;
    const entityName =
      typeof obj['entityName'] === 'string' ? obj['entityName'].trim() : 'Custom Culture';
    const baseProfileId = isNameProfileId(obj['baseProfileId']) ? obj['baseProfileId'] : null;
    const rawSamples = Array.isArray(obj['rawSamples'])
      ? obj['rawSamples'].filter((s): s is string => typeof s === 'string' && s.trim().length > 0)
      : [];
    const model = obj['model'] ? validateMarkovModel(obj['model']) : null;
    const updatedAt =
      typeof obj['updatedAt'] === 'number' && Number.isFinite(obj['updatedAt'])
        ? obj['updatedAt']
        : Date.now();
    return { entityId, entityName, baseProfileId, rawSamples, model, updatedAt };
  } catch {
    return null;
  }
}

/** Compile a user's pasted example names into a saveable custom profile record. */
export function buildCustomNameProfileRecord(input: {
  entityId: string;
  entityName: string;
  baseProfileId: NameProfileId | null;
  rawSamplesText?: string;
  samples?: string[];
}): CustomNameProfileRecord {
  const samples = input.samples
    ? parseNameSamples(input.samples.join('\n'))
    : parseNameSamples(input.rawSamplesText ?? '');
  const model = samples.length >= 3 ? trainMarkovModel(samples, 2) : null;
  return {
    entityId: input.entityId,
    entityName: input.entityName.trim() || 'Custom Culture',
    baseProfileId: input.baseProfileId,
    rawSamples: samples,
    model,
    updatedAt: Date.now(),
  };
}

export async function loadCustomNameProfile(
  entityId: string,
  adapter: NameProfileKvAdapter = defaultAdapter,
): Promise<CustomNameProfileRecord | null> {
  if (!entityId) return null;
  const raw = await adapter.getKv(customNameProfileKvKey(entityId));
  return parseCustomNameProfileRecord(raw);
}

export async function saveCustomNameProfile(
  record: CustomNameProfileRecord,
  adapter: NameProfileKvAdapter = defaultAdapter,
): Promise<void> {
  await adapter.setKv(customNameProfileKvKey(record.entityId), JSON.stringify(record));
}

export async function deleteCustomNameProfile(
  entityId: string,
  adapter: NameProfileKvAdapter = defaultAdapter,
): Promise<void> {
  if (!entityId) return;
  await adapter.deleteKv(customNameProfileKvKey(entityId));
}

export async function listCustomNameProfiles(
  adapter: NameProfileKvAdapter = defaultAdapter,
): Promise<CustomNameProfileRecord[]> {
  const rows = await adapter.listByPrefix(CUSTOM_NAME_PROFILE_PREFIX);
  const results: CustomNameProfileRecord[] = [];
  for (const row of rows) {
    const parsed = parseCustomNameProfileRecord(row.value);
    if (parsed) results.push(parsed);
  }
  results.sort((a, b) => a.entityName.localeCompare(b.entityName));
  return results;
}

/**
 * Resolve the best saved culture profile for an entity:
 * checks the entity itself first, then any linked Factions/Locations/related entity IDs.
 */
export async function resolveEntityCultureProfile(
  entityId: string,
  linkedEntityIds: readonly string[] = [],
  adapter: NameProfileKvAdapter = defaultAdapter,
): Promise<CustomNameProfileRecord | null> {
  const candidates = [entityId, ...linkedEntityIds].filter(Boolean);
  const seen = new Set<string>();
  for (const cid of candidates) {
    if (seen.has(cid)) continue;
    seen.add(cid);
    const found = await loadCustomNameProfile(cid, adapter);
    if (found && (found.model || found.baseProfileId)) {
      return found;
    }
  }
  return null;
}
