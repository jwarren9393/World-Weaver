import { dbClient } from '../../core/db';
import { createMulberry32, hashSeedString } from './prng';

export const ORACLE_BAG_KV_PREFIX = 'oracle_bag_state:';

/**
 * Builds the `app_kv` key for a world's shuffle-bag oracle state.
 * Intentionally has NO `ww_secret_` prefix so it syncs cleanly via Lane 1 R2 and `.ww-backup`.
 */
export function oracleBagKvKey(worldId: string | null | undefined): string {
  const safe = (worldId ?? '').trim() || 'global';
  return `${ORACLE_BAG_KV_PREFIX}${safe}`;
}

export interface DeckState {
  order: number[];
  cursor: number;
  cycle: number;
  deckSize: number;
}

export interface OracleBagState {
  version: 1;
  decks: Record<string, DeckState>;
  updatedAt: number;
}

export interface ShuffleBagDrawResult {
  index: number;
  nextState: OracleBagState;
  reshuffled: boolean;
  remaining: number;
  cycle: number;
}

/** Injectable KV adapter for zero-DB unit testing. */
export interface ShuffleBagKvAdapter {
  getKv(key: string): Promise<string | null>;
  setKv(key: string, value: string): Promise<void>;
  deleteKv?(key: string): Promise<void>;
}

const defaultKvAdapter: ShuffleBagKvAdapter = {
  getKv: (key) => dbClient.getKv(key),
  setKv: (key, value) => dbClient.setKv(key, value),
  deleteKv: async (key) => {
    if (dbClient.getState().status !== 'ready') return;
    await dbClient.exec('DELETE FROM app_kv WHERE key = ?;', [key]);
  },
};

export function createEmptyOracleBagState(): OracleBagState {
  return {
    version: 1,
    decks: {},
    updatedAt: Date.now(),
  };
}

/** Build a deck key from SettingPack + category/sub-deck name. */
export function makeDeckKey(packId: string, category: string): string {
  return `${packId}:${category}`;
}

function deterministicShuffle(size: number, seed: string): number[] {
  const arr = Array.from({ length: size }, (_, i) => i);
  const rng = createMulberry32(hashSeedString(seed));
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    const tmp = arr[i]!;
    arr[i] = arr[j]!;
    arr[j] = tmp;
  }
  return arr;
}

function isValidDeckOrder(order: unknown, deckSize: number): order is number[] {
  if (!Array.isArray(order) || order.length !== deckSize) return false;
  const seen = new Set<number>();
  for (const val of order) {
    if (typeof val !== 'number' || !Number.isInteger(val) || val < 0 || val >= deckSize) {
      return false;
    }
    if (seen.has(val)) return false;
    seen.add(val);
  }
  return seen.size === deckSize;
}

export function parseOracleBagState(raw: string | null | undefined): OracleBagState {
  if (!raw) return createEmptyOracleBagState();
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object') return createEmptyOracleBagState();
    const obj = parsed as Record<string, unknown>;
    const rawDecks = obj['decks'];
    const decks: Record<string, DeckState> = {};

    if (rawDecks && typeof rawDecks === 'object') {
      for (const [key, value] of Object.entries(rawDecks as Record<string, unknown>)) {
        if (!value || typeof value !== 'object') continue;
        const d = value as Record<string, unknown>;
        const deckSize = typeof d['deckSize'] === 'number' ? Math.floor(d['deckSize']) : 0;
        const cursor = typeof d['cursor'] === 'number' ? Math.floor(d['cursor']) : 0;
        const cycle = typeof d['cycle'] === 'number' ? Math.floor(d['cycle']) : 0;
        if (deckSize <= 0 || !isValidDeckOrder(d['order'], deckSize)) continue;
        decks[key] = {
          order: d['order'],
          cursor: Math.max(0, Math.min(deckSize, cursor)),
          cycle: Math.max(0, cycle),
          deckSize,
        };
      }
    }

    return {
      version: 1,
      decks,
      updatedAt:
        typeof obj['updatedAt'] === 'number' && Number.isFinite(obj['updatedAt'])
          ? obj['updatedAt']
          : Date.now(),
    };
  } catch {
    return createEmptyOracleBagState();
  }
}

/**
 * Draw the next index from a deterministic shuffle bag.
 * Guarantees every index `0..deckSize-1` is drawn exactly once before reshuffling.
 */
export function drawFromShuffleBag(
  state: OracleBagState,
  deckKey: string,
  deckSize: number,
  seed: string | number = 'oracle',
): ShuffleBagDrawResult {
  if (deckSize <= 0) {
    throw new Error(`Shuffle bag deck "${deckKey}" must have at least 1 item.`);
  }

  const existing = state.decks[deckKey];
  let order: number[];
  let cursor: number;
  let cycle: number;
  let reshuffled = false;

  if (!existing || existing.deckSize !== deckSize || !isValidDeckOrder(existing.order, deckSize)) {
    cycle = existing ? existing.cycle + 1 : 1;
    order = deterministicShuffle(deckSize, `${deckKey}:${cycle}:${seed}`);
    cursor = 0;
    reshuffled = true;
  } else if (existing.cursor >= deckSize) {
    cycle = existing.cycle + 1;
    order = deterministicShuffle(deckSize, `${deckKey}:${cycle}:${seed}`);
    // Avoid immediate back-to-back repeat across reshuffle boundary when possible
    const lastDrawn = existing.order[deckSize - 1];
    if (deckSize > 1 && order[0] === lastDrawn) {
      const swapIdx = 1 + (hashSeedString(`${deckKey}:boundary:${cycle}`) % (deckSize - 1));
      const tmp = order[0]!;
      order[0] = order[swapIdx]!;
      order[swapIdx] = tmp;
    }
    cursor = 0;
    reshuffled = true;
  } else {
    order = existing.order;
    cursor = existing.cursor;
    cycle = existing.cycle;
  }

  const index = order[cursor]!;
  const nextCursor = cursor + 1;
  const nextState: OracleBagState = {
    version: 1,
    decks: {
      ...state.decks,
      [deckKey]: {
        order,
        cursor: nextCursor,
        cycle,
        deckSize,
      },
    },
    updatedAt: Date.now(),
  };

  return {
    index,
    nextState,
    reshuffled,
    remaining: Math.max(0, deckSize - nextCursor),
    cycle,
  };
}

/** Return how many undrawn cards remain in a deck before the next reshuffle. */
export function getDeckRemaining(
  state: OracleBagState,
  deckKey: string,
  deckSize: number,
): number {
  const existing = state.decks[deckKey];
  if (!existing || existing.deckSize !== deckSize) return deckSize;
  return Math.max(0, deckSize - existing.cursor);
}

/** Reset a single deck inside an OracleBagState (returns a new state object). */
export function resetDeckInState(state: OracleBagState, deckKey: string): OracleBagState {
  if (!(deckKey in state.decks)) return state;
  const nextDecks = { ...state.decks };
  delete nextDecks[deckKey];
  return {
    version: 1,
    decks: nextDecks,
    updatedAt: Date.now(),
  };
}

/** Reset one or more decks matching a prefix (e.g. `fantasy:`) inside an OracleBagState. */
export function resetDecksByPrefixInState(state: OracleBagState, prefix: string): OracleBagState {
  const nextDecks: Record<string, DeckState> = {};
  for (const [key, value] of Object.entries(state.decks)) {
    if (!key.startsWith(prefix)) {
      nextDecks[key] = value;
    }
  }
  return {
    version: 1,
    decks: nextDecks,
    updatedAt: Date.now(),
  };
}

export async function loadOracleBagState(
  worldId: string | null | undefined,
  adapter: ShuffleBagKvAdapter = defaultKvAdapter,
): Promise<OracleBagState> {
  try {
    const raw = await adapter.getKv(oracleBagKvKey(worldId));
    return parseOracleBagState(raw);
  } catch {
    return createEmptyOracleBagState();
  }
}

export async function saveOracleBagState(
  worldId: string | null | undefined,
  state: OracleBagState,
  adapter: ShuffleBagKvAdapter = defaultKvAdapter,
): Promise<void> {
  await adapter.setKv(oracleBagKvKey(worldId), JSON.stringify(state));
}

export async function resetOracleDeck(
  worldId: string | null | undefined,
  deckKey?: string,
  adapter: ShuffleBagKvAdapter = defaultKvAdapter,
): Promise<OracleBagState> {
  const current = await loadOracleBagState(worldId, adapter);
  const next = deckKey ? resetDeckInState(current, deckKey) : createEmptyOracleBagState();
  await saveOracleBagState(worldId, next, adapter);
  return next;
}

export async function resetOracleDecksByPrefix(
  worldId: string | null | undefined,
  prefix: string,
  adapter: ShuffleBagKvAdapter = defaultKvAdapter,
): Promise<OracleBagState> {
  const current = await loadOracleBagState(worldId, adapter);
  const next = resetDecksByPrefixInState(current, prefix);
  await saveOracleBagState(worldId, next, adapter);
  return next;
}

export async function drawPersistedFromDeck(
  worldId: string | null | undefined,
  deckKey: string,
  deckSize: number,
  seed: string | number = 'oracle',
  adapter: ShuffleBagKvAdapter = defaultKvAdapter,
): Promise<ShuffleBagDrawResult> {
  const current = await loadOracleBagState(worldId, adapter);
  const draw = drawFromShuffleBag(current, deckKey, deckSize, seed);
  try {
    await saveOracleBagState(worldId, draw.nextState, adapter);
  } catch {
    // Non-fatal in offline/preview contexts without ready DB
  }
  return draw;
}
