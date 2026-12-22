export interface PlacesCitiesPack {
  global: string[];
  english: string[];
  european: string[];
  other: string[];
}

export interface StreetsEnPack {
  streets: string[];
  stems: string[];
  types: string[];
}

export interface TerrainFeaturesPack {
  streams: string[];
  lakes: string[];
  peaks: string[];
  valleys: string[];
  coast: string[];
  woods: string[];
}

const EMPTY_PLACES_PACK: PlacesCitiesPack = {
  global: [],
  english: [],
  european: [],
  other: [],
};

const EMPTY_STREETS_PACK: StreetsEnPack = {
  streets: [],
  stems: [],
  types: [],
};

const EMPTY_TERRAIN_PACK: TerrainFeaturesPack = {
  streams: [],
  lakes: [],
  peaks: [],
  valleys: [],
  coast: [],
  woods: [],
};

let placesPromise: Promise<PlacesCitiesPack> | null = null;
let streetsPromise: Promise<StreetsEnPack> | null = null;
let terrainPromise: Promise<TerrainFeaturesPack> | null = null;

let cachedPlaces: PlacesCitiesPack | null = null;
let cachedStreets: StreetsEnPack | null = null;
let cachedTerrain: TerrainFeaturesPack | null = null;

/** Lazy-load the cleaned GeoNames cities pack (`places-cities.json`, CC BY 4.0). */
export function loadPlacesCitiesPack(): Promise<PlacesCitiesPack> {
  if (!placesPromise) {
    placesPromise = import('./data/places-cities.json')
      .then((mod) => {
        const pack = (mod.default as PlacesCitiesPack) ?? EMPTY_PLACES_PACK;
        cachedPlaces = pack;
        return pack;
      })
      .catch(() => {
        placesPromise = null;
        return EMPTY_PLACES_PACK;
      });
  }
  return placesPromise;
}

/** Lazy-load the cleaned street names & stems pack (`streets-en.json`). */
export function loadStreetsEnPack(): Promise<StreetsEnPack> {
  if (!streetsPromise) {
    streetsPromise = import('./data/streets-en.json')
      .then((mod) => {
        const pack = (mod.default as StreetsEnPack) ?? EMPTY_STREETS_PACK;
        cachedStreets = pack;
        return pack;
      })
      .catch(() => {
        streetsPromise = null;
        return EMPTY_STREETS_PACK;
      });
  }
  return streetsPromise;
}

/** Lazy-load the cleaned USGS GNIS terrain features pack (`terrain-features.json`). */
export function loadTerrainFeaturesPack(): Promise<TerrainFeaturesPack> {
  if (!terrainPromise) {
    terrainPromise = import('./data/terrain-features.json')
      .then((mod) => {
        const pack = (mod.default as TerrainFeaturesPack) ?? EMPTY_TERRAIN_PACK;
        cachedTerrain = pack;
        return pack;
      })
      .catch(() => {
        terrainPromise = null;
        return EMPTY_TERRAIN_PACK;
      });
  }
  return terrainPromise;
}

/** Preload all three geographic/street/terrain seed packs in parallel (100% offline, lazy chunks). */
export async function preloadAllGeoPacks(): Promise<void> {
  await Promise.all([
    loadPlacesCitiesPack(),
    loadStreetsEnPack(),
    loadTerrainFeaturesPack(),
  ]);
}

export function getCachedPlacesCitiesPack(): PlacesCitiesPack | null {
  return cachedPlaces;
}

export function getCachedStreetsEnPack(): StreetsEnPack | null {
  return cachedStreets;
}

export function getCachedTerrainFeaturesPack(): TerrainFeaturesPack | null {
  return cachedTerrain;
}
