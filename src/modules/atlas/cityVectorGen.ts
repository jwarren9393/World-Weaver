import {
  createMulberry32,
  generateNameFromCompiledProfile,
  getCachedCorporaNamesPack,
  getCachedPlacesCitiesPack,
  getCachedProfileCorpus,
  getCachedStreetsEnPack,
  getCachedTerrainFeaturesPack,
  hashSeedString,
  loadCorporaNamesPack,
  loadNameProfileCorpus,
  loadPlacesCitiesPack,
  loadStreetsEnPack,
  loadTerrainFeaturesPack,
  type NameProfileId,
} from '../generators';
import type {
  CityLayout,
  CityPoint,
  CityPolygon,
  CityRecipe,
  CityRoadSegment,
} from './proceduralCity';
import type {
  MapVectorData,
  VectorFeature,
  VectorNode,
  VectorNodeKind,
  VectorPoint,
  VectorRegion,
  VectorTier,
} from './vectorData';

export interface GenerateCityVectorOptions {
  /** Optional linguistic profile ID for city district/landmark flavor */
  profileId?: NameProfileId;
}

const DEFAULT_DISTRICT_COLORS: readonly string[] = [
  '#8c6239',
  '#4a6b5d',
  '#4d6580',
  '#9c6644',
  '#6b4c5e',
  '#5c6b4e',
];

const FALLBACK_DISTRICTS: readonly string[] = [
  'Old Harbor', 'Mercer Ward', 'Eastgate', 'Riverside', 'Northside',
  'Foundry Quarter', 'Highmarket', 'Parkview', 'Westbridge', 'Clocktower Hill',
  'Midtown', 'Docklands', 'Southport', 'Civic Row', 'Garden District',
];

const DISTRICT_SUFFIXES: readonly string[] = [
  'Ward', 'District', 'Quarter', 'Heights', 'Gate', 'Side', 'Park', 'Landing',
];

const FALLBACK_STREET_STEMS: readonly string[] = [
  'Mercer', 'Oak', 'Cedar', 'Pine', 'Maple', 'Harbor', 'River', 'Church',
  'Market', 'Station', 'Broad', 'High', 'Union', 'Liberty', 'Beacon',
  'Willow', 'Chestnut', 'Spruce', 'Elm', 'Canal', 'Bridge', 'King',
  'Queen', 'Park', 'Garden', 'Hill', 'Grove', 'Meadow', 'North', 'South',
];

const FALLBACK_STREET_TYPES: readonly string[] = [
  'Ave', 'St', 'Blvd', 'Rd', 'Ln', 'Way', 'Pkwy', 'Dr',
];

const FALLBACK_LANDMARKS: Readonly<Record<Extract<VectorNodeKind, 'station' | 'hospital' | 'dock' | 'plaza' | 'civic' | 'landmark'>, readonly string[]>> = {
  station: ['Central Station', 'Union Depot', 'Harbor Terminal', 'North Rail Hub', 'Eastgate Transit'],
  hospital: ['Mercy General', 'St. Jude Medical', 'City Infirmary', 'Riverbend Clinic', 'Harbor Hospital'],
  dock: ['Pier 7 Docks', 'Old Ferry Wharf', 'Harbor Freight Slip', 'North Marina', 'Cargo Quay'],
  plaza: ['Founders Plaza', 'Market Square', 'Clocktower Commons', 'Civic Green', 'Grand Esplanade'],
  civic: ['City Hall', 'High Courthouse', 'Public Library', 'Municipal Archive', 'Post Exchange'],
  landmark: ['Iron Bridge Tower', 'Old Lighthouse', 'Heritage Opera', 'Bell Foundry', 'Waterworks Arch'],
};

/**
 * Lazy-loads the compact offline geographic, street, corpora, and optional Markov seed packs
 * before generating city vector data. Gracefully ignores load failures.
 */
export async function preloadCityVectorPacks(profileId?: NameProfileId): Promise<void> {
  const tasks: Promise<unknown>[] = [
    loadPlacesCitiesPack(),
    loadStreetsEnPack(),
    loadTerrainFeaturesPack(),
    loadCorporaNamesPack(),
  ];
  if (profileId) {
    tasks.push(loadNameProfileCorpus(profileId));
  }
  await Promise.allSettled(tasks);
}

function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

function round4(v: number): number {
  return Math.round(v * 10000) / 10000;
}

function pointInPolygon(x: number, y: number, poly: CityPolygon): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const xi = poly[i]!.x;
    const yi = poly[i]!.y;
    const xj = poly[j]!.x;
    const yj = poly[j]!.y;
    const intersect = yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi + 1e-12) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

function distPointToSeg(px: number, py: number, a: CityPoint, b: CityPoint): number {
  const vx = b.x - a.x;
  const vy = b.y - a.y;
  const wx = px - a.x;
  const wy = py - a.y;
  const c1 = vx * wx + vy * wy;
  if (c1 <= 0) return Math.hypot(px - a.x, py - a.y);
  const c2 = vx * vx + vy * vy;
  if (c2 <= c1) return Math.hypot(px - b.x, py - b.y);
  const t = c1 / c2;
  return Math.hypot(px - (a.x + t * vx), py - (a.y + t * vy));
}

function isInCityWater(x: number, y: number, layout: CityLayout): boolean {
  for (const poly of layout.waterPolygons) {
    if (pointInPolygon(x, y, poly)) return true;
  }
  const aspect = layout.width / Math.max(1, layout.height);
  const sx = aspect >= 1 ? aspect : 1;
  const sy = aspect >= 1 ? 1 : 1 / Math.max(0.25, aspect);
  const px = x * sx;
  const py = y * sy;
  for (const river of layout.riverPaths) {
    for (let i = 0; i < river.points.length - 1; i++) {
      const a = river.points[i]!;
      const b = river.points[i + 1]!;
      if (
        distPointToSeg(px, py, { x: a.x * sx, y: a.y * sy }, { x: b.x * sx, y: b.y * sy }) <=
        river.halfWidth
      ) {
        return true;
      }
    }
  }
  return false;
}

function isNearCityWater(x: number, y: number, layout: CityLayout): boolean {
  if (layout.waterPolygons.length === 0 && layout.riverPaths.length === 0) return false;
  if (isInCityWater(x, y, layout)) return false;
  const r = 0.04;
  for (let i = 0; i < 8; i++) {
    const ang = (i / 8) * Math.PI * 2;
    if (isInCityWater(clamp01(x + Math.cos(ang) * r), clamp01(y + Math.sin(ang) * r), layout)) {
      return true;
    }
  }
  return false;
}

function makeCityNamePicker(rng: () => number, profileId?: NameProfileId) {
  const usedDistricts = new Set<string>();
  const usedStreets = new Set<string>();
  const usedLandmarks = new Set<string>();

  const claim = (set: Set<string>, raw: string): string | null => {
    const cleaned = raw.replace(/\s+/g, ' ').trim();
    if (!cleaned) return null;
    const key = cleaned.toLowerCase();
    if (set.has(key)) return null;
    set.add(key);
    return cleaned;
  };

  const pickDistrictName = (isCore: boolean, hasWater: boolean, index: number): string => {
    if (isCore && rng() < 0.45) {
      const coreOpts = hasWater
        ? ['Old Harbor', 'Downtown Core', 'Civic Center', 'Harbor Ward']
        : ['Downtown Core', 'Central Ward', 'Old Quarter', 'Civic Center'];
      for (const opt of coreOpts) {
        const claimed = claim(usedDistricts, opt);
        if (claimed) return claimed;
      }
    }

    const places = getCachedPlacesCitiesPack();
    const corpora = getCachedCorporaNamesPack();
    const profileCorpus = profileId ? getCachedProfileCorpus(profileId) : null;

    if (profileId && profileCorpus && rng() < 0.35) {
      for (let i = 0; i < 8; i++) {
        const base = generateNameFromCompiledProfile(profileId, profileCorpus, 'place', rng);
        const suffix = DISTRICT_SUFFIXES[Math.floor(rng() * DISTRICT_SUFFIXES.length)] ?? 'Ward';
        const claimed = claim(usedDistricts, `${base} ${suffix}`);
        if (claimed) return claimed;
      }
    }

    const stemPool: string[] = [];
    if (places?.english?.length) stemPool.push(...places.english.slice(0, 60));
    if (corpora?.englishTownsCities?.length) stemPool.push(...corpora.englishTownsCities.slice(0, 40));

    if (stemPool.length > 0 && rng() < 0.6) {
      for (let i = 0; i < 16; i++) {
        const base = stemPool[Math.floor(rng() * stemPool.length)] ?? '';
        const cleanBase = base.split(/\s+/)[0] ?? '';
        if (!cleanBase || cleanBase.length < 3) continue;
        const suffix = DISTRICT_SUFFIXES[Math.floor(rng() * DISTRICT_SUFFIXES.length)] ?? 'Ward';
        const claimed = claim(usedDistricts, `${cleanBase} ${suffix}`);
        if (claimed) return claimed;
      }
    }

    for (let i = 0; i < FALLBACK_DISTRICTS.length; i++) {
      const candidate = FALLBACK_DISTRICTS[(Math.floor(rng() * FALLBACK_DISTRICTS.length) + i) % FALLBACK_DISTRICTS.length]!;
      const claimed = claim(usedDistricts, candidate);
      if (claimed) return claimed;
    }

    const fallback = `Ward ${index + 1}`;
    usedDistricts.add(fallback.toLowerCase());
    return fallback;
  };

  const pickStreetName = (isArterial: boolean): string => {
    const pack = getCachedStreetsEnPack();
    const stems = pack && pack.stems.length > 0 ? pack.stems : FALLBACK_STREET_STEMS;
    const types = pack && pack.types.length > 0 ? pack.types : FALLBACK_STREET_TYPES;
    const artTypes = ['Ave', 'Blvd', 'Pkwy', 'Rd', 'Way'];

    for (let i = 0; i < 20; i++) {
      const rawStem = stems[Math.floor(rng() * stems.length)] ?? 'Mercer';
      const stem = rawStem.trim().split(/\s+/).slice(0, 2).join(' ');
      if (!stem) continue;
      const typePool = isArterial ? artTypes : types;
      const suffix = typePool[Math.floor(rng() * typePool.length)] ?? 'St';
      const candidate = `${stem} ${suffix}`;
      const claimed = claim(usedStreets, candidate);
      if (claimed) return claimed;
    }

    const num = usedStreets.size + 1;
    const fallback = `${num}th ${isArterial ? 'Ave' : 'St'}`;
    usedStreets.add(fallback.toLowerCase());
    return fallback;
  };

  const pickHighwayName = (isLoop: boolean, index: number): string => {
    const terrain = getCachedTerrainFeaturesPack();
    if (isLoop) {
      const opts = ['Beltway Loop', 'Ring Expressway', 'Metro Loop Hwy', 'Outer Loop Pkwy'];
      for (const o of opts) {
        const claimed = claim(usedStreets, o);
        if (claimed) return claimed;
      }
    }
    const routeNum = 10 + ((Math.floor(rng() * 88) + index * 17) % 85);
    const label = rng() < 0.55 ? `I-${routeNum}` : `Route ${routeNum}`;
    const claimed = claim(usedStreets, label);
    if (claimed) return claimed;

    const streamHint = terrain?.streams?.[0]?.split(' ')[0];
    if (streamHint) {
      const alt = `${streamHint} Expressway`;
      const claimedAlt = claim(usedStreets, alt);
      if (claimedAlt) return claimedAlt;
    }
    const fallback = `Expressway ${index + 1}`;
    usedStreets.add(fallback.toLowerCase());
    return fallback;
  };

  const pickLandmarkName = (
    kind: Extract<VectorNodeKind, 'station' | 'hospital' | 'dock' | 'plaza' | 'civic' | 'landmark'>,
    districtName?: string,
  ): string => {
    const pool = FALLBACK_LANDMARKS[kind];
    for (let i = 0; i < pool.length; i++) {
      const candidate = pool[(Math.floor(rng() * pool.length) + i) % pool.length]!;
      const claimed = claim(usedLandmarks, candidate);
      if (claimed) return claimed;
    }
    const baseLabel =
      kind === 'station'
        ? 'Station'
        : kind === 'hospital'
          ? 'Medical Center'
          : kind === 'dock'
            ? 'Wharf'
            : kind === 'plaza'
              ? 'Plaza'
              : kind === 'civic'
                ? 'Annex'
                : 'Monument';
    if (districtName) {
      const prefix = districtName.split(/\s+/)[0] ?? 'City';
      const named = `${prefix} ${baseLabel}`;
      const claimed = claim(usedLandmarks, named);
      if (claimed) return claimed;
    }
    const fallback = `${baseLabel} ${usedLandmarks.size + 1}`;
    usedLandmarks.add(fallback.toLowerCase());
    return fallback;
  };

  return {
    pickDistrictName,
    pickStreetName,
    pickHighwayName,
    pickLandmarkName,
  };
}

function clampSegmentToUnit(seg: CityRoadSegment): [VectorPoint, VectorPoint] | null {
  const x0 = clamp01(seg.x0);
  const y0 = clamp01(seg.y0);
  const x1 = clamp01(seg.x1);
  const y1 = clamp01(seg.y1);
  if (Math.hypot(x1 - x0, y1 - y0) < 0.004) return null;
  return [
    [round4(x0), round4(y0)],
    [round4(x1), round4(y1)],
  ];
}

/**
 * Generates an interactive, deterministic, resolution-independent `MapVectorData`
 * directly from a `CityLayout` and `CityRecipe`.
 */
export function generateCityVectorData(
  layout: CityLayout,
  recipe: CityRecipe,
  options?: GenerateCityVectorOptions,
): MapVectorData {
  const rng = createMulberry32(hashSeedString(`${recipe.seed}:city-vector:${recipe.template}`));
  const names = makeCityNamePicker(rng, options?.profileId);
  const hasWater = layout.waterPolygons.length > 0 || layout.riverPaths.length > 0;

  // 1. Districts / Neighborhoods (`regions`, kind: 'district')
  const regions: VectorRegion[] = [];
  for (let i = 0; i < layout.districts.length; i++) {
    const dist = layout.districts[i]!;
    const poly: VectorPoint[] = dist.polygon.map((p) => [round4(clamp01(p.x)), round4(clamp01(p.y))]);
    const tier: VectorTier = dist.isCore || i < 3 ? 1 : 2;
    regions.push({
      id: `vreg-dist-${i + 1}`,
      name: names.pickDistrictName(dist.isCore, hasWater, i),
      kind: 'district',
      centerX: round4(clamp01(dist.cx)),
      centerY: round4(clamp01(dist.cy)),
      ...(poly.length >= 3 ? { polygon: poly } : {}),
      color: DEFAULT_DISTRICT_COLORS[i % DEFAULT_DISTRICT_COLORS.length],
      tier,
    });
  }

  // Helper to resolve district regionId for a point
  const findDistrictId = (x: number, y: number): string | null => {
    let bestId: string | null = null;
    let bestDist = Infinity;
    for (const reg of regions) {
      const d = Math.hypot(reg.centerX - x, reg.centerY - y);
      if (d < bestDist) {
        bestDist = d;
        bestId = reg.id;
      }
    }
    return bestId;
  };

  // 2. Smooth Highways (`kind: 'highway'`, `tier: 1`)
  const features: VectorFeature[] = [];
  for (let i = 0; i < layout.highwayPolylines.length; i++) {
    const hw = layout.highwayPolylines[i]!;
    if (hw.points.length < 2) continue;
    const pts: VectorPoint[] = hw.points.map((p) => [round4(clamp01(p.x)), round4(clamp01(p.y))]);
    features.push({
      id: `vfeat-hw-${i + 1}`,
      name: names.pickHighwayName(hw.isLoop || hw.isCShape, i),
      kind: 'highway',
      points: pts,
      width: 5.2,
      tier: 1,
    });
  }

  // 3. Arterials (`kind: 'arterial'`, `tier: 2`)
  const arterialSegs = layout.roads.filter((r) => r.kind === 'arterial' && !r.isBridge);
  const maxArterials = 180;
  const artStep = Math.max(1, Math.ceil(arterialSegs.length / maxArterials));
  let artLabelCounter = 0;
  for (let i = 0; i < arterialSegs.length; i += artStep) {
    const seg = arterialSegs[i]!;
    const pts = clampSegmentToUnit(seg);
    if (!pts) continue;
    const len = Math.hypot(pts[1][0] - pts[0][0], pts[1][1] - pts[0][1]);
    const name = len >= 0.055 ? names.pickStreetName(true) : `Arterial ${++artLabelCounter}`;
    features.push({
      id: `vfeat-art-${features.length + 1}`,
      name,
      kind: 'arterial',
      points: pts,
      width: 3.1,
      tier: 2,
    });
  }

  // 4. Local Streets (`kind: 'street'`, `tier: 3`) — capped for snappy SVG zooming
  const streetSegs = layout.roads.filter((r) => r.kind === 'street' && !r.isBridge);
  const maxStreets = 320;
  const stStep = Math.max(1, Math.ceil(streetSegs.length / maxStreets));
  let stLabelCounter = 0;
  for (let i = 0; i < streetSegs.length; i += stStep) {
    const seg = streetSegs[i]!;
    const pts = clampSegmentToUnit(seg);
    if (!pts) continue;
    const len = Math.hypot(pts[1][0] - pts[0][0], pts[1][1] - pts[0][1]);
    const name = len >= 0.045 ? names.pickStreetName(false) : `Street ${++stLabelCounter}`;
    features.push({
      id: `vfeat-st-${features.length + 1}`,
      name,
      kind: 'street',
      points: pts,
      width: 1.5,
      tier: 3,
    });
  }

  // 5. Real Bridges (`kind: 'bridge'`, matched width & centerline to parent road)
  for (let i = 0; i < layout.bridges.length; i++) {
    const b = layout.bridges[i]!;
    const pts = clampSegmentToUnit(b);
    if (!pts) continue;
    const isHw = b.kind === 'highway';
    const bridgeName = names.pickStreetName(true).replace(/\b(Ave|Blvd|Pkwy|Rd|Ln|Way|Dr|St)\b$/i, 'Bridge');
    features.push({
      id: `vfeat-br-${i + 1}`,
      name: /\bbridge\b/i.test(bridgeName) ? bridgeName : `${bridgeName} Bridge`,
      kind: 'bridge',
      points: pts,
      width: isHw ? 5.2 : 3.1,
      tier: isHw ? 1 : 2,
    });
  }

  // 6. Key Urban Landmarks (`nodes`, strictly on dry land)
  const nodes: VectorNode[] = [];
  const placed: Array<{ x: number; y: number }> = [];
  const isFar = (x: number, y: number, minD: number): boolean =>
    placed.every((p) => Math.hypot(p.x - x, p.y - y) >= minD);

  const tryPlaceLandmark = (
    kind: Extract<VectorNodeKind, 'station' | 'hospital' | 'dock' | 'plaza' | 'civic' | 'landmark'>,
    x: number,
    y: number,
    tier: VectorTier,
    minSpacing = 0.08,
  ): boolean => {
    const cx = clamp01(x);
    const cy = clamp01(y);
    if (cx < 0.05 || cx > 0.95 || cy < 0.06 || cy > 0.94) return false;
    if (isInCityWater(cx, cy, layout)) return false;
    if (!isFar(cx, cy, minSpacing)) return false;

    const regionId = findDistrictId(cx, cy);
    const region = regionId ? regions.find((r) => r.id === regionId) : undefined;
    nodes.push({
      id: `vnode-city-${nodes.length + 1}`,
      name: names.pickLandmarkName(kind, region?.name),
      kind,
      x: round4(cx),
      y: round4(cy),
      tier,
      ...(regionId ? { regionId } : {}),
    });
    placed.push({ x: cx, y: cy });
    return true;
  };

  // Place major civic/transit hubs inside each district
  const coreKinds: Array<Extract<VectorNodeKind, 'civic' | 'station' | 'plaza' | 'hospital' | 'landmark'>> = [
    'civic',
    'station',
    'plaza',
    'hospital',
    'landmark',
  ];

  for (let i = 0; i < layout.districts.length; i++) {
    const dist = layout.districts[i]!;
    const kind = coreKinds[i % coreKinds.length]!;
    const tier: VectorTier = i < 3 ? 2 : 3;
    const placedOk = tryPlaceLandmark(kind, dist.cx + (rng() - 0.5) * 0.04, dist.cy + (rng() - 0.5) * 0.04, tier, 0.075);
    if (!placedOk) {
      // Spiral search for nearby dry spot inside district
      for (let r = 0.03; r <= 0.14; r += 0.03) {
        let found = false;
        for (let a = 0; a < 8; a++) {
          const ang = (a / 8) * Math.PI * 2;
          if (tryPlaceLandmark(kind, dist.cx + Math.cos(ang) * r, dist.cy + Math.sin(ang) * r, tier, 0.06)) {
            found = true;
            break;
          }
        }
        if (found) break;
      }
    }
  }

  // Place 1–2 waterfront docks when water is present
  if (hasWater) {
    let docksPlaced = 0;
    for (let attempt = 0; attempt < 90 && docksPlaced < 2; attempt++) {
      const rx = 0.08 + rng() * 0.84;
      const ry = 0.08 + rng() * 0.84;
      if (isNearCityWater(rx, ry, layout)) {
        if (tryPlaceLandmark('dock', rx, ry, docksPlaced === 0 ? 2 : 3, 0.12)) {
          docksPlaced++;
        }
      }
    }
  }

  // Add a couple extra minor landmarks for rich zoomed-in exploration
  const extraKinds: Array<Extract<VectorNodeKind, 'plaza' | 'landmark' | 'station'>> = [
    'plaza',
    'landmark',
    'station',
  ];
  for (let i = 0; i < 3; i++) {
    const kind = extraKinds[i % extraKinds.length]!;
    for (let attempt = 0; attempt < 40; attempt++) {
      const rx = 0.1 + rng() * 0.8;
      const ry = 0.1 + rng() * 0.8;
      if (tryPlaceLandmark(kind, rx, ry, 3, 0.09)) break;
    }
  }

  return {
    version: 1,
    generatorKind: 'city',
    seed: recipe.seed,
    styleHint: recipe.style,
    regions,
    features,
    nodes,
  };
}
