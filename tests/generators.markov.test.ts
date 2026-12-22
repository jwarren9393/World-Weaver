import { describe, expect, it } from 'vitest';
import {
  buildCustomNameProfileRecord,
  createGeneratorRng,
  CUSTOM_NAME_PROFILE_PREFIX,
  customNameProfileKvKey,
  deleteCustomNameProfile,
  generateFromMarkovModel,
  generateProfileNameBatch,
  listCustomNameProfiles,
  loadCustomNameProfile,
  NAME_CATEGORIES,
  NAME_PROFILE_IDS,
  parseNameSamples,
  passesPhonotacticFilter,
  resolveEntityCultureProfile,
  saveCustomNameProfile,
  trainMarkovModel,
  validateMarkovModel,
  type NameProfileKvAdapter,
} from '../src/modules/generators';

function createMockKvAdapter(): NameProfileKvAdapter {
  const store = new Map<string, string>();
  return {
    getKv: async (key) => store.get(key) ?? null,
    setKv: async (key, value) => {
      store.set(key, value);
    },
    deleteKv: async (key) => {
      store.delete(key);
    },
    listByPrefix: async (prefix) => {
      const out: Array<{ key: string; value: string }> = [];
      for (const [key, value] of store.entries()) {
        if (key.startsWith(prefix)) out.push({ key, value });
      }
      return out;
    },
  };
}

describe('Order-2 Markov & Phonetic Conlang Name Engine', () => {
  it('exposes all 13 built-in profiles and generates deterministically for a seed', async () => {
    expect(NAME_PROFILE_IDS.length).toBe(13);

    const runA = await generateProfileNameBatch({
      profileId: 'nordic-harsh',
      category: 'person',
      count: 5,
      seed: 'skald-99',
    });
    const runB = await generateProfileNameBatch({
      profileId: 'nordic-harsh',
      category: 'person',
      count: 5,
      seed: 'skald-99',
    });

    expect(runA).toEqual(runB);
    expect(runA.length).toBe(5);
  });

  it('trains and generates valid names across all 13 profiles × 4 categories with zero leaks', async () => {
    for (const profileId of NAME_PROFILE_IDS) {
      for (const category of NAME_CATEGORIES) {
        const batch = await generateProfileNameBatch({
          profileId,
          category,
          count: 4,
          seed: `markov-${profileId}-${category}`,
        });
        expect(batch.length).toBeGreaterThanOrEqual(3);
        for (const name of batch) {
          expect(name.trim().length).toBeGreaterThan(1);
          expect(name).not.toContain('undefined');
          expect(name).not.toContain('null');
          expect(name).not.toContain('NaN');
          expect(name).not.toMatch(/\{root\}|\{adj\}/);
        }
      }
    }
  });

  it('handles tiny custom corpora (8–10 names) safely and round-trips through app_kv mock', async () => {
    const adapter = createMockKvAdapter();
    const rawText = [
      'Vaelen',
      'Kaelira',
      'Serin',
      'Torath',
      'Maren',
      'Oryn',
      'Talar',
      'Cyren',
      'Sorael',
    ].join('\n');

    const samples = parseNameSamples(rawText);
    expect(samples.length).toBe(9);

    const record = buildCustomNameProfileRecord({
      entityId: 'faction-ash-court',
      entityName: 'The Ash Court',
      baseProfileId: 'celtic-soft',
      rawSamplesText: rawText,
    });
    expect(record.model).not.toBeNull();
    // Tiny corpus (<10) cleanly falls back to order 1
    expect(record.model?.order).toBe(1);

    const key = customNameProfileKvKey('faction-ash-court');
    expect(key.startsWith(CUSTOM_NAME_PROFILE_PREFIX)).toBe(true);
    expect(key.startsWith('ww_secret_')).toBe(false);

    await saveCustomNameProfile(record, adapter);
    const loaded = await loadCustomNameProfile('faction-ash-court', adapter);
    expect(loaded).not.toBeNull();
    expect(loaded?.entityName).toBe('The Ash Court');
    expect(validateMarkovModel(loaded?.model)).not.toBeNull();

    const batch = await generateProfileNameBatch({
      customModel: loaded?.model ?? null,
      category: 'person',
      count: 5,
      seed: 'ash-seed',
    });
    expect(batch.length).toBe(5);
    for (const name of batch) {
      expect(name.trim().length).toBeGreaterThanOrEqual(2);
      expect(name).not.toContain('undefined');
      expect(name).not.toMatch(/(.)\1\1/i);
    }

    // Linked character automatically resolves the faction's trained culture
    const resolved = await resolveEntityCultureProfile(
      'char-member-1',
      ['faction-ash-court'],
      adapter,
    );
    expect(resolved?.entityId).toBe('faction-ash-court');

    const all = await listCustomNameProfiles(adapter);
    expect(all.length).toBe(1);

    await deleteCustomNameProfile('faction-ash-court', adapter);
    expect(await loadCustomNameProfile('faction-ash-court', adapter)).toBeNull();
  });

  it('rejects triple-repeated chars, excessive consonant runs, and respects minLen/maxLen', () => {
    const samples = [
      'Aurelia', 'Valeria', 'Cassia', 'Livia', 'Octavia',
      'Sabina', 'Flavia', 'Tullia', 'Drusilla', 'Cornelia',
      'Marcia', 'Portia', 'Julia', 'Maxima',
    ];
    const model = trainMarkovModel(samples, 2);
    expect(model.order).toBe(2);

    expect(passesPhonotacticFilter('Baaalen', model, 4, 12)).toBe(false);
    expect(passesPhonotacticFilter('Brxxxx', model, 4, 12)).toBe(false);
    expect(passesPhonotacticFilter('Li', model, 4, 12)).toBe(false);
    expect(passesPhonotacticFilter('Valerianusmaximus', model, 4, 12)).toBe(false);
    expect(passesPhonotacticFilter('Varela', model, 4, 12)).toBe(true);

    const rng = createGeneratorRng('bounds-check');
    for (let i = 0; i < 20; i++) {
      const name = generateFromMarkovModel(model, rng, {
        minLen: 5,
        maxLen: 9,
        allowExact: false,
      });
      expect(name.length).toBeGreaterThanOrEqual(5);
      expect(name.length).toBeLessThanOrEqual(9);
      expect(name).not.toMatch(/(.)\1\1/i);
    }
  });

  it('strips Markov sentinel chars (^/$) from user samples and guards walkChain with maxSteps (F-30)', () => {
    const samples = parseNameSamples('ka^b\nla^c\nma$d\n^$');
    expect(samples).toEqual(['kab', 'lac', 'mad']);

    const model = trainMarkovModel(['ka^b', 'la^c', 'ma^d', 'na^e'], 1);
    expect(model.samples.every((s) => !s.includes('^') && !s.includes('$'))).toBe(true);

    // Even a manually poisoned model whose only transition is '^' must terminate immediately
    const poisoned = {
      ...model,
      order: 1 as const,
      starts: { a: 1 },
      transitions1: { a: { '^': 1 } },
      transitions2: {},
    };
    const rng = createGeneratorRng('poison-guard');
    const result = generateFromMarkovModel(poisoned, rng, { minLen: 3, maxLen: 8 });
    expect(result.length).toBeGreaterThanOrEqual(1);
  });
});
