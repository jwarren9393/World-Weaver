import { describe, expect, it } from 'vitest';
import {
  entityTypeToNameCategory,
  expandGrammar,
  generateName,
  generateNameBatch,
  generateSpark,
  generateTension,
  NAME_CATEGORIES,
  nameCategoryToEntityType,
  SPARK_CATEGORIES,
} from '../src/modules/generators';
import { SETTING_PACK_IDS } from '../src/modules/worlds';

const VALID_TENSION_CATEGORIES = new Set(['diplomacy', 'family', 'org', 'personal']);

describe('Offline Procedural Worldbuilding Kit', () => {
  describe('Genre-Aware Name Generator', () => {
    it('returns non-empty distinct names across all 3 Setting Packs × 4 categories with zero leaks', () => {
      for (const packId of SETTING_PACK_IDS) {
        for (const category of NAME_CATEGORIES) {
          const batch = generateNameBatch(packId, category, 5, `seed-${packId}-${category}`);
          expect(batch.length).toBe(5);

          const lowerSet = new Set<string>();
          for (const name of batch) {
            expect(name.trim().length).toBeGreaterThan(1);
            expect(name).not.toContain('undefined');
            expect(name).not.toContain('null');
            expect(name).not.toMatch(/#[^#]+#/);
            lowerSet.add(name.toLowerCase());
          }
          expect(lowerSet.size).toBe(5);
        }
      }
    });

    it('is deterministic for a given seed and maps Wiki entity types cleanly', () => {
      const a = generateName('fantasy', 'person', 'tavern-42');
      const b = generateName('fantasy', 'person', 'tavern-42');
      expect(a).toBe(b);

      expect(entityTypeToNameCategory('character')).toBe('person');
      expect(entityTypeToNameCategory('persona')).toBe('person');
      expect(entityTypeToNameCategory('location')).toBe('place');
      expect(entityTypeToNameCategory('faction')).toBe('faction');
      expect(entityTypeToNameCategory('item')).toBe('vesselOrItem');

      expect(nameCategoryToEntityType('person')).toBe('character');
      expect(nameCategoryToEntityType('place')).toBe('location');
      expect(nameCategoryToEntityType('faction')).toBe('faction');
      expect(nameCategoryToEntityType('vesselOrItem')).toBe('item');
    });
  });

  describe('Offline Spark Oracle (Tracery-Style Grammar)', () => {
    it('expands nested grammar rules and modifiers cleanly', () => {
      const grammar = {
        adj: ['ancient'],
        noun: ['archivist'],
        plural: ['spy'],
        origin: ['#adj.a.capitalize# #noun# met two #plural.s#.'],
      } as const;

      const out = expandGrammar('#origin#', grammar, () => 0);
      expect(out).toBe('An ancient archivist met two spies.');
      expect(out).not.toMatch(/#[^#]+#/);
    });

    it('expands cleanly across all 3 Setting Packs × 4 hook types with zero unresolved tokens', () => {
      for (const packId of SETTING_PACK_IDS) {
        for (const category of SPARK_CATEGORIES) {
          for (let i = 0; i < 6; i++) {
            const spark = generateSpark(packId, category, `spark-${packId}-${category}-${i}`);
            expect(spark.packId).toBe(packId);
            expect(spark.category).toBe(category);
            expect(spark.title.trim().length).toBeGreaterThan(2);
            expect(spark.body.trim().length).toBeGreaterThan(15);
            expect(spark.body).not.toMatch(/#[^#]+#/);
            expect(spark.body).not.toContain('undefined');
            expect(spark.title).not.toMatch(/#[^#]+#/);
          }
        }
      }
    });
  });

  describe('Gap-Spotter Roll a Tension', () => {
    it('returns valid category, label, interpolated notes, and clamped asymmetric scores for all 3 packs', () => {
      for (const packId of SETTING_PACK_IDS) {
        for (let i = 0; i < 6; i++) {
          const tension = generateTension({
            packId,
            entityAName: 'Mara Sato',
            entityBName: 'House Vaelen',
            entityAType: 'character',
            entityBType: 'character',
            seed: `tension-${packId}-${i}`,
          });

          expect(VALID_TENSION_CATEGORIES.has(tension.category)).toBe(true);
          expect(tension.label.trim().length).toBeGreaterThan(2);
          expect(tension.notes).toContain('Mara Sato');
          expect(tension.notes).toContain('House Vaelen');
          expect(tension.notes).not.toContain('{A}');
          expect(tension.notes).not.toContain('{B}');
          expect(tension.sourceToTargetScore).toBeGreaterThanOrEqual(-100);
          expect(tension.sourceToTargetScore).toBeLessThanOrEqual(100);
          expect(tension.targetToSourceScore).toBeGreaterThanOrEqual(-100);
          expect(tension.targetToSourceScore).toBeLessThanOrEqual(100);
          expect(tension.sourceToTargetScore).not.toBe(tension.targetToSourceScore);
        }
      }
    });

    it('elevates personal/family tension templates to diplomacy when a faction is involved', () => {
      for (let i = 0; i < 10; i++) {
        const tension = generateTension({
          packId: 'fantasy',
          entityAName: 'The Iron Guild',
          entityBName: 'Ser Kael',
          entityAType: 'faction',
          entityBType: 'character',
          seed: `faction-tension-${i}`,
        });
        expect(['diplomacy', 'org']).toContain(tension.category);
      }
    });
  });
});
