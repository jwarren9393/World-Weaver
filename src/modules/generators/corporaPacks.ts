export interface CorporaNamesPack {
  spanishFirstNames: string[];
  spanishLastNames: string[];
  englishTownsCities: string[];
  norwegianCities: string[];
  englishHonorifics: string[];
  minorPlanets: string[];
  launchVehicles: string[];
  milOperations: string[];
  surveillanceProjects: string[];
}

export interface CorporaWorldPack {
  governmentForms: string[];
  familyRelations: string[];
  geographicFeatures: string[];
  rooms: string[];
  passages: string[];
  weatherConditions: string[];
  environmentalHazards: string[];
  monsters: string[];
  toxicChemicals: string[];
  elements: string[];
}

export interface CorporaItemsPack {
  objects: string[];
  containers: string[];
  clothing: string[];
  premodernWeapons: string[];
  metals: string[];
  gemstones: string[];
  naturalMaterials: string[];
  fictionalMaterials: string[];
  scents: string[];
}

export interface CorporaOraclePack {
  characterArchetypes: string[];
  artifactArchetypes: string[];
  eventArchetypes: string[];
  settingArchetypes: string[];
  tarotOmens: string[];
  hexagrams: string[];
  proverbs: string[];
  actionWords: string[];
  descriptions: string[];
  adjs: string[];
  nouns: string[];
}

let namesPromise: Promise<CorporaNamesPack | null> | null = null;
let worldPromise: Promise<CorporaWorldPack | null> | null = null;
let itemsPromise: Promise<CorporaItemsPack | null> | null = null;
let oraclePromise: Promise<CorporaOraclePack | null> | null = null;

let cachedNames: CorporaNamesPack | null = null;
let cachedWorld: CorporaWorldPack | null = null;
let cachedItems: CorporaItemsPack | null = null;
let cachedOracle: CorporaOraclePack | null = null;

/** Lazy-load the cleaned CC0 corpora names seed pack (`corpora-names.json`). */
export function loadCorporaNamesPack(): Promise<CorporaNamesPack | null> {
  if (!namesPromise) {
    namesPromise = import('./data/corpora-names.json')
      .then((mod) => {
        const pack = mod.default as CorporaNamesPack;
        cachedNames = pack;
        return pack;
      })
      .catch(() => {
        namesPromise = null;
        return null;
      });
  }
  return namesPromise;
}

/** Lazy-load the cleaned CC0 corpora world seed pack (`corpora-world.json`). */
export function loadCorporaWorldPack(): Promise<CorporaWorldPack | null> {
  if (!worldPromise) {
    worldPromise = import('./data/corpora-world.json')
      .then((mod) => {
        const pack = mod.default as CorporaWorldPack;
        cachedWorld = pack;
        return pack;
      })
      .catch(() => {
        worldPromise = null;
        return null;
      });
  }
  return worldPromise;
}

/** Lazy-load the cleaned CC0 corpora items seed pack (`corpora-items.json`). */
export function loadCorporaItemsPack(): Promise<CorporaItemsPack | null> {
  if (!itemsPromise) {
    itemsPromise = import('./data/corpora-items.json')
      .then((mod) => {
        const pack = mod.default as CorporaItemsPack;
        cachedItems = pack;
        return pack;
      })
      .catch(() => {
        itemsPromise = null;
        return null;
      });
  }
  return itemsPromise;
}

/** Lazy-load the cleaned CC0 corpora oracle seed pack (`corpora-oracle.json`). */
export function loadCorporaOraclePack(): Promise<CorporaOraclePack | null> {
  if (!oraclePromise) {
    oraclePromise = import('./data/corpora-oracle.json')
      .then((mod) => {
        const pack = mod.default as CorporaOraclePack;
        cachedOracle = pack;
        return pack;
      })
      .catch(() => {
        oraclePromise = null;
        return null;
      });
  }
  return oraclePromise;
}

/** Preload all four CC0 corpora seed packs in parallel (100% offline, lazy chunks). */
export async function preloadAllCorporaPacks(): Promise<void> {
  await Promise.all([
    loadCorporaNamesPack(),
    loadCorporaWorldPack(),
    loadCorporaItemsPack(),
    loadCorporaOraclePack(),
  ]);
}

export function getCachedCorporaNamesPack(): CorporaNamesPack | null {
  return cachedNames;
}

export function getCachedCorporaWorldPack(): CorporaWorldPack | null {
  return cachedWorld;
}

export function getCachedCorporaItemsPack(): CorporaItemsPack | null {
  return cachedItems;
}

export function getCachedCorporaOraclePack(): CorporaOraclePack | null {
  return cachedOracle;
}
