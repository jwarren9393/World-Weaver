import { describe, expect, it } from 'vitest';
import {
  generateProfileNameBatch,
  generateSpark,
  isNameProfileId,
  loadCensusSurnamesPack,
  loadCorporaItemsPack,
  loadCorporaNamesPack,
  loadCorporaOraclePack,
  loadCorporaWorldPack,
  loadNameProfileCorpus,
  loadSsaModernPack,
  loadSsaVintagePack,
  NAME_PROFILE_IDS,
  preloadAllCorporaPacks,
  rollOraclePair,
} from '../src/modules/generators';

function assertCleanUniqueList(items: readonly string[], label: string): void {
  expect(items.length, `${label} should be non-empty`).toBeGreaterThan(0);
  const seen = new Set<string>();
  for (const item of items) {
    expect(item, `${label} entry should be a non-empty string`).toBeTypeOf('string');
    expect(item.trim(), `${label} entry should not be blank or untrimmed`).toBe(item);
    expect(item.length, `${label} entry "${item}" too short`).toBeGreaterThanOrEqual(2);
    expect(item, `${label} entry "${item}" must be alpha-only`).toMatch(/^[A-Za-z]+$/);
    expect(item, `${label} entry "${item}" must not be ALL CAPS`).not.toMatch(/^[A-Z]{2,}$/);
    expect(item.toUpperCase(), `${label} must skip Census summary token`).not.toBe('ALL OTHER NAMES');
    expect(item.charAt(0), `${label} entry "${item}" should start uppercase`).toMatch(/[A-Z]/);

    const key = item.toLowerCase();
    expect(seen.has(key), `${label} contains duplicate "${item}"`).toBe(false);
    seen.add(key);
  }
}

describe('Offline SSA & 2010 Census Seed Packs', () => {
  it('loads ssa-vintage-en.json cleanly with no junk or duplicates', async () => {
    const pack = await loadSsaVintagePack();
    expect(pack).not.toBeNull();
    assertCleanUniqueList(pack!.firstMale, 'vintage firstMale');
    assertCleanUniqueList(pack!.firstFemale, 'vintage firstFemale');
    expect(pack!.firstMale.length).toBeGreaterThanOrEqual(300);
    expect(pack!.firstFemale.length).toBeGreaterThanOrEqual(300);
  });

  it('loads ssa-modern-en.json cleanly with no junk or duplicates', async () => {
    const pack = await loadSsaModernPack();
    expect(pack).not.toBeNull();
    assertCleanUniqueList(pack!.firstMale, 'modern firstMale');
    assertCleanUniqueList(pack!.firstFemale, 'modern firstFemale');
    expect(pack!.firstMale.length).toBeGreaterThanOrEqual(500);
    expect(pack!.firstFemale.length).toBeGreaterThanOrEqual(500);
  });

  it('loads census-surnames.json cleanly with Title Case and Mc- formatting', async () => {
    const pack = await loadCensusSurnamesPack();
    expect(pack).not.toBeNull();
    assertCleanUniqueList(pack!.surnames, 'census surnames');
    expect(pack!.surnames.length).toBeGreaterThanOrEqual(1500);
    expect(pack!.surnames).toContain('Smith');
    expect(pack!.surnames).toContain('McDonald');
    expect(pack!.surnames).not.toContain('SMITH');
  });

  it('wires seed packs into contemporary-en, vintage-en, corporate-clean, and street-gritty deterministically', async () => {
    expect(isNameProfileId('vintage-en')).toBe(true);
    expect(NAME_PROFILE_IDS.length).toBe(17);

    const contemporary = await loadNameProfileCorpus('contemporary-en');
    const vintage = await loadNameProfileCorpus('vintage-en');
    const corporate = await loadNameProfileCorpus('corporate-clean');
    const street = await loadNameProfileCorpus('street-gritty');

    expect(contemporary.raw.given.length).toBeGreaterThan(1000);
    expect(contemporary.raw.family.length).toBeGreaterThan(1500);
    expect(vintage.raw.given.length).toBeGreaterThan(500);
    expect(vintage.raw.family.length).toBeGreaterThan(1500);
    expect(corporate.raw.family.length).toBeGreaterThan(700);
    expect(street.raw.family.length).toBeGreaterThan(1500);

    const runA = await generateProfileNameBatch({
      profileId: 'vintage-en',
      category: 'person',
      count: 6,
      seed: 'gaslamp-1910',
    });
    const runB = await generateProfileNameBatch({
      profileId: 'vintage-en',
      category: 'person',
      count: 6,
      seed: 'gaslamp-1910',
    });
    expect(runA).toEqual(runB);
    expect(runA.length).toBe(6);
  });
});

function assertCleanCorporaList(items: readonly string[], label: string): void {
  expect(items.length, `${label} should be non-empty`).toBeGreaterThan(0);
  const seen = new Set<string>();
  for (const item of items) {
    expect(item, `${label} entry should be a string`).toBeTypeOf('string');
    expect(item.trim(), `${label} entry should be trimmed`).toBe(item);
    expect(item.length, `${label} entry "${item}" too short`).toBeGreaterThanOrEqual(2);
    expect(item, `${label} entry "${item}" must not contain # placeholders`).not.toMatch(/#/);
    expect(item, `${label} entry "${item}" must not be numeric-only`).not.toMatch(/^[\d\s.,:/\-+()]+$/);

    const key = item.toLowerCase();
    expect(seen.has(key), `${label} contains duplicate "${item}"`).toBe(false);
    seen.add(key);
  }
}

describe('Offline CC0 Corpora Seed Packs', () => {
  it('loads corpora-names.json cleanly with all 9 lists populated', async () => {
    const pack = await loadCorporaNamesPack();
    expect(pack).not.toBeNull();
    for (const [key, list] of Object.entries(pack!)) {
      assertCleanCorporaList(list, `corpora-names.${key}`);
    }
    expect(pack!.spanishFirstNames.length).toBeGreaterThanOrEqual(300);
    expect(pack!.spanishLastNames.length).toBeGreaterThanOrEqual(90);
    expect(pack!.englishTownsCities.length).toBeGreaterThanOrEqual(200);
    expect(pack!.norwegianCities.length).toBeGreaterThanOrEqual(80);
    expect(pack!.minorPlanets.length).toBeGreaterThanOrEqual(200);
    expect(pack!.minorPlanets.some((p) => /^\d+\s/.test(p))).toBe(false);
  });

  it('loads corpora-world.json cleanly with all 10 lists populated', async () => {
    const pack = await loadCorporaWorldPack();
    expect(pack).not.toBeNull();
    for (const [key, list] of Object.entries(pack!)) {
      assertCleanCorporaList(list, `corpora-world.${key}`);
    }
    expect(pack!.elements.length).toBe(118);
    expect(pack!.governmentForms.length).toBeGreaterThanOrEqual(20);
    expect(pack!.monsters.length).toBeGreaterThanOrEqual(60);
  });

  it('loads corpora-items.json cleanly with all 9 lists populated', async () => {
    const pack = await loadCorporaItemsPack();
    expect(pack).not.toBeNull();
    for (const [key, list] of Object.entries(pack!)) {
      assertCleanCorporaList(list, `corpora-items.${key}`);
    }
    expect(pack!.premodernWeapons.length).toBeGreaterThanOrEqual(35);
    expect(pack!.gemstones.length).toBeGreaterThanOrEqual(100);
    expect(pack!.scents.length).toBeGreaterThanOrEqual(100);
  });

  it('loads corpora-oracle.json cleanly with all 11 lists populated', async () => {
    const pack = await loadCorporaOraclePack();
    expect(pack).not.toBeNull();
    for (const [key, list] of Object.entries(pack!)) {
      assertCleanCorporaList(list, `corpora-oracle.${key}`);
    }
    expect(pack!.tarotOmens.length).toBe(78);
    expect(pack!.hexagrams.length).toBe(64);
    expect(pack!.proverbs.length).toBeGreaterThanOrEqual(100);
  });

  it('enriches profiles, sparks, and oracle pairs after preloadAllCorporaPacks()', async () => {
    await preloadAllCorporaPacks();

    const nordic = await loadNameProfileCorpus('nordic-harsh');
    const med = await loadNameProfileCorpus('mediterranean');
    const frontier = await loadNameProfileCorpus('colony-frontier');
    const orbital = await loadNameProfileCorpus('orbital-callsign');

    expect(nordic.raw.placePrefixes).toContain('Oslo');
    expect(med.raw.family).toContain('Aguilar');
    expect(frontier.raw.placePrefixes).toContain('Ceres');
    expect(orbital.raw.vesselNouns).toContain('Ariane 1');

    const spark = generateSpark('fantasy', 'artifactOrLead', 'corpora-spark-check');
    expect(spark.body.length).toBeGreaterThan(10);
    expect(spark.body).not.toMatch(/#[^#]+#/);

    const pair = rollOraclePair({
      packId: 'scifi',
      kind: 'descriptorFocus',
      seed: 'corpora-pair-check',
    }).result;
    expect(pair.first.length).toBeGreaterThan(1);
    expect(pair.second.length).toBeGreaterThan(1);
    expect(pair.pairText).not.toMatch(/#/);
  });
});
