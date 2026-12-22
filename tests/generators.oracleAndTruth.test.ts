import { describe, expect, it } from 'vitest';
import type { BranchQueryFn } from '../src/core/db';
import {
  createEmptyOracleBagState,
  drawFromShuffleBag,
  drawPersistedFromDeck,
  generateCompetingTruthProposals,
  generatePersistedSpark,
  generateSpark,
  getDeckRemaining,
  loadBranchCanonEntities,
  loadOracleBagState,
  makeDeckKey,
  ORACLE_BAG_KV_PREFIX,
  ORACLE_PAIR_DECKS,
  ORACLE_PAIR_KINDS,
  oracleBagKvKey,
  resetOracleDeck,
  resetOracleDecksByPrefix,
  rollOraclePair,
  rollPersistedOraclePair,
  SPARK_CATEGORIES,
  type CanonEntityRef,
  type ShuffleBagKvAdapter,
} from '../src/modules/generators';
import { SETTING_PACK_IDS } from '../src/modules/worlds';

function createMemoryKvAdapter(): ShuffleBagKvAdapter & { store: Map<string, string> } {
  const store = new Map<string, string>();
  return {
    store,
    getKv: async (key) => store.get(key) ?? null,
    setKv: async (key, value) => {
      store.set(key, value);
    },
    deleteKv: async (key) => {
      store.delete(key);
    },
  };
}

const SAMPLE_CANON_ENTITIES: CanonEntityRef[] = [
  { id: 'c1', name: 'Mara Voss', entityType: 'character', summary: 'Harbor surveyor', aliases: [] },
  { id: 'f1', name: 'Iron Synod', entityType: 'faction', summary: 'Clerical guild', aliases: [] },
  { id: 'l1', name: 'Sunken Reach', entityType: 'location', summary: 'Flooded bay', aliases: [] },
  { id: 'i1', name: 'Tidebell Key', entityType: 'item', summary: 'Brass relic', aliases: [] },
];

describe('Shuffle-Bag Oracle & Competing Truth Generator', () => {
  describe('Shuffle-Bag Deck Exhaustion & Persistence', () => {
    it('uses oracle_bag_state:<worldId> key with no ww_secret_ prefix', () => {
      const key = oracleBagKvKey('world-alpha');
      expect(key).toBe(`${ORACLE_BAG_KV_PREFIX}world-alpha`);
      expect(key.startsWith('ww_secret_')).toBe(false);
    });

    it('never repeats an item until every card in the deck is exhausted, then reshuffles cleanly', () => {
      const deckSize = 6;
      const deckKey = makeDeckKey('fantasy', 'characterHook');
      let state = createEmptyOracleBagState();

      const firstCycle: number[] = [];
      for (let i = 0; i < deckSize; i++) {
        const draw = drawFromShuffleBag(state, deckKey, deckSize, 'seed-1');
        firstCycle.push(draw.index);
        state = draw.nextState;
        expect(draw.remaining).toBe(deckSize - (i + 1));
      }

      // Every index 0..5 drawn exactly once
      expect(new Set(firstCycle).size).toBe(deckSize);
      expect(getDeckRemaining(state, deckKey, deckSize)).toBe(0);

      // Next draw triggers reshuffle and avoids immediate repeat across boundary
      const nextDraw = drawFromShuffleBag(state, deckKey, deckSize, 'seed-1');
      expect(nextDraw.reshuffled).toBe(true);
      expect(nextDraw.cycle).toBe(2);
      expect(nextDraw.index).not.toBe(firstCycle[firstCycle.length - 1]);
      expect(nextDraw.remaining).toBe(deckSize - 1);
    });

    it('persists deck cursor across reloads and supports Reset Deck', async () => {
      const kv = createMemoryKvAdapter();
      const deckKey = makeDeckKey('modern', 'conflictHook');

      const d1 = await drawPersistedFromDeck('w1', deckKey, 5, 's1', kv);
      const d2 = await drawPersistedFromDeck('w1', deckKey, 5, 's1', kv);
      expect(d1.index).not.toBe(d2.index);
      expect(kv.store.has('oracle_bag_state:w1')).toBe(true);

      const loaded = await loadOracleBagState('w1', kv);
      expect(getDeckRemaining(loaded, deckKey, 5)).toBe(3);

      await resetOracleDeck('w1', deckKey, kv);
      const afterReset = await loadOracleBagState('w1', kv);
      expect(getDeckRemaining(afterReset, deckKey, 5)).toBe(5);

      await drawPersistedFromDeck('w1', makeDeckKey('modern', 'locationHook'), 4, 's1', kv);
      await resetOracleDecksByPrefix('w1', 'modern:', kv);
      const afterPrefixReset = await loadOracleBagState('w1', kv);
      expect(Object.keys(afterPrefixReset.decks)).toHaveLength(0);
    });
  });

  describe('Live SQLite-Bound Spark Oracle & Abstract Oracle Pairs', () => {
    it('expands standalone blank-world sparks across all packs and categories with zero #token# leaks', () => {
      for (const packId of SETTING_PACK_IDS) {
        for (const category of SPARK_CATEGORIES) {
          const spark = generateSpark(packId, category, `standalone-${packId}-${category}`);
          expect(spark.body.length).toBeGreaterThan(10);
          expect(spark.body).not.toMatch(/#[^#]+#/);
          expect(spark.body).not.toContain('undefined');
          expect(spark.boundToCanon).toBe(false);
        }
      }
    });

    it('injects real [[Entity Name]] wikilinks when bound to canon entities and falls back cleanly when sparse', async () => {
      const kv = createMemoryKvAdapter();
      const spark = await generatePersistedSpark({
        packId: 'fantasy',
        category: 'characterHook',
        seed: 'canon-1',
        worldId: 'w-canon',
        bindToCanon: true,
        canonEntities: SAMPLE_CANON_ENTITIES,
        adapter: kv,
      });

      expect(spark.boundToCanon).toBe(true);
      expect(spark.body).toMatch(/\[\[(Mara Voss|Iron Synod|Sunken Reach|Tidebell Key)\]\]/);
      expect(spark.body).not.toMatch(/#[^#]+#/);
      expect(spark.injectedEntities?.length ?? 0).toBeGreaterThan(0);

      // Sparse world fallback (only 1 character, missing faction/location/item)
      const sparseSpark = generateSpark('modern', 'artifactOrLead', 'sparse-1', {
        bindToCanon: true,
        canonEntities: [
          { id: 'c1', name: 'Kestrel Seven', entityType: 'character', summary: '', aliases: [] },
        ],
      });
      expect(sparseSpark.body).not.toMatch(/#[^#]+#/);
      expect(sparseSpark.body).not.toContain('undefined');
    });

    it('respects the Branch Query Rule when loading canon entities (no cross-branch or tombstoned leaks)', async () => {
      const fakeQuery: BranchQueryFn = async (sql) => {
        if (sql.includes('FROM timeline_branches')) {
          return [
            { id: 'main', parent_branch_id: null, fork_date_order: 0, sort_order: 0 },
            { id: 'alt', parent_branch_id: 'main', fork_date_order: 10, sort_order: 1 },
          ];
        }
        return [
          {
            id: 'e-main-live',
            branch_id: 'main',
            overrides_entity_id: null,
            is_deleted: 0,
            entity_type: 'character',
            name: 'Alive On Main',
            summary: '',
            aliases_json: '[]',
          },
          {
            id: 'e-main-tomb',
            branch_id: 'main',
            overrides_entity_id: null,
            is_deleted: 0,
            entity_type: 'character',
            name: 'Deleted On Alt',
            summary: '',
            aliases_json: '[]',
          },
          {
            id: 'e-alt-tomb-override',
            branch_id: 'alt',
            overrides_entity_id: 'e-main-tomb',
            is_deleted: 1,
            entity_type: 'character',
            name: 'Deleted On Alt',
            summary: '',
            aliases_json: '[]',
          },
          {
            id: 'e-alt-only',
            branch_id: 'alt',
            overrides_entity_id: null,
            is_deleted: 0,
            entity_type: 'faction',
            name: 'Alt Only Guild',
            summary: '',
            aliases_json: '[]',
          },
          {
            id: 'e-other-branch',
            branch_id: 'unrelated',
            overrides_entity_id: null,
            is_deleted: 0,
            entity_type: 'location',
            name: 'Should Leak Never',
            summary: '',
            aliases_json: '[]',
          },
        ];
      };

      const entities = await loadBranchCanonEntities('w1', 'alt', fakeQuery);
      const names = entities.map((e) => e.name);
      expect(names).toContain('Alive On Main');
      expect(names).toContain('Alt Only Guild');
      expect(names).not.toContain('Deleted On Alt');
      expect(names).not.toContain('Should Leak Never');
    });

    it('rolls tuned Abstract Oracle Pairs across all Setting Packs using shuffle-bag persistence', async () => {
      const kv = createMemoryKvAdapter();
      for (const packId of SETTING_PACK_IDS) {
        expect(ORACLE_PAIR_DECKS[packId].actions.length).toBeGreaterThanOrEqual(60);
        expect(ORACLE_PAIR_DECKS[packId].themes.length).toBeGreaterThanOrEqual(60);
        expect(ORACLE_PAIR_DECKS[packId].descriptors.length).toBeGreaterThanOrEqual(60);
        expect(ORACLE_PAIR_DECKS[packId].focuses.length).toBeGreaterThanOrEqual(60);

        for (const kind of ORACLE_PAIR_KINDS) {
          const pair = await rollPersistedOraclePair('w-pairs', { packId, kind, adapter: kv });
          expect(pair.pairText).toBe(`${pair.first} / ${pair.second}`);
          expect(pair.first.length).toBeGreaterThan(1);
          expect(pair.second.length).toBeGreaterThan(1);
        }
      }

      // Deterministic check
      const a = rollOraclePair({ packId: 'modern', kind: 'actionTheme', seed: 'relay-77' }).result;
      const b = rollOraclePair({ packId: 'modern', kind: 'actionTheme', seed: 'relay-77' }).result;
      expect(a.pairText).toBe(b.pairText);
    });
  });

  describe('Competing Truth Perspectives Generator', () => {
    it('generates deterministic multi-perspective ProposalItem rows for entities and events', () => {
      const entityProposals = generateCompetingTruthProposals({
        subject: { id: 'l1', name: 'Sunken Reach', kind: 'entity', entityType: 'location' },
        packId: 'fantasy',
        holders: SAMPLE_CANON_ENTITIES,
        count: 4,
        seed: 'truth-1',
      });

      expect(entityProposals).toHaveLength(4);
      expect(entityProposals.every((p) => p.proposalKind === 'create_perspective')).toBe(true);
      expect(entityProposals.every((p) => p.status === 'pending')).toBe(true);
      expect(entityProposals.some((p) => p.perspectivePayload?.perspectiveKind === 'objective')).toBe(true);
      expect(entityProposals.some((p) => p.perspectivePayload?.holderEntityId === 'f1')).toBe(true);

      const eventProposals = generateCompetingTruthProposals({
        subject: { id: 'ev-9', name: 'Treaty of Ash', kind: 'event' },
        packId: 'modern',
        holders: SAMPLE_CANON_ENTITIES,
        count: 4,
        seed: 'truth-2',
      });
      expect(eventProposals).toHaveLength(4);
      expect(eventProposals.every((p) => p.targetEventId === 'ev-9')).toBe(true);
      expect(
        eventProposals.every((p) => p.perspectivePayload?.subjectEventId === 'ev-9'),
      ).toBe(true);
    });
  });
});
