import {
  createMulberry32,
  generateNameFromCompiledProfile,
  getCachedProfileCorpus,
  getCachedTerrainFeaturesPack,
  hashSeedString,
  loadNameProfileCorpus,
  loadTerrainFeaturesPack,
  type NameProfileId,
} from '../generators';
import type { TerrainField, TerrainRecipe } from './proceduralTerrain';
import type {
  MapVectorData,
  VectorFeature,
  VectorNode,
  VectorPoint,
  VectorRegion,
  VectorTier,
} from './vectorData';

export interface GenerateTerrainVectorOptions {
  /** Optional linguistic profile ID for settlement/realm names */
  profileId?: NameProfileId;
  /** Optional override for realm palette */
  realmColors?: readonly string[];
}

const DEFAULT_REALM_COLORS: readonly string[] = [
  '#8c6239', // Ochre sepia
  '#4a6b5d', // Sage pine
  '#6b4c5e', // Dusty plum
  '#4d6580', // Slate blue
  '#9c6644', // Terracotta
  '#5c6b4e', // Moss olive
];

// --- Curated Offline Fallback Arrays (used when lazy seed packs are not yet loaded) ---

const FALLBACK_SETTLEMENTS: readonly string[] = [
  'Alderhaven', 'Bramblewick', 'Cairnwatch', 'Dunhollow', 'Emberford',
  'Frostmere', 'Garrick', 'Highbridge', 'Ironvale', 'Kestrel',
  'Larkspur', 'Moorgate', 'Northreach', 'Oakhaven', 'Pinecrest',
  'Queensport', 'Redcliff', 'Stonehearth', 'Thornwell', 'Umberford',
  'Valewood', 'Westmarch', 'Ashford', 'Briarwood', 'Coldwater',
  'Dawnspire', 'Eastwatch', 'Fairwind', 'Greyharbor', 'Hallowell',
  'Ironside', 'Juniper', 'Kingsford', 'Lockhaven', 'Mistwood',
  'Newhaven', 'Oakridge', 'Portvale', 'Ravenwood', 'Silverbrook',
  'Tidewater', 'Uplands', 'Vanguard', 'Whitehall', 'Yewbridge',
  'Amberhold', 'Belmont', 'Cedarvale', 'Driftwood', 'Elmwood',
];

const TOPO_PREFIXES: readonly string[] = [
  'Oak', 'Iron', 'High', 'Alder', 'Briar', 'Stone', 'Silver', 'Frost',
  'Storm', 'Red', 'Grey', 'Dawn', 'Dusk', 'River', 'Wind', 'Crown',
  'Sun', 'Moon', 'Ash', 'Pine', 'Cedar', 'Vale', 'West', 'East',
  'North', 'South', 'Green', 'Cold', 'Black', 'White', 'Gold', 'Amber',
  'Mist', 'Thorn', 'Elm', 'Fern', 'Hawk', 'Raven', 'Wolf', 'Hart',
];

const TOPO_SUFFIXES: readonly string[] = [
  'haven', 'ford', 'watch', 'keep', 'bridge', 'well', 'crest', 'vale',
  'wick', 'mere', 'gate', 'hold', 'port', 'brook', 'fall', 'ridge',
  'shire', 'hall', 'hollow', 'field', 'wood', 'cliff', 'march', 'reach',
  'stead', 'glen', 'burn', 'mark', 'hearth', 'spire',
];

const FALLBACK_REALM_ROOTS: readonly string[] = [
  'Aurelia', 'Valen', 'Corinth', 'Dorn', 'Eldoria', 'Faeland',
  'Galdor', 'Harrow', 'Iveria', 'Kaldor', 'Lorian', 'Maris',
  'Norland', 'Oakhart', 'Pelagia', 'Riven', 'Solara', 'Talar',
  'Vesper', 'Wester', 'Zara', 'Beloria', 'Calder', 'Draken',
];

const FALLBACK_REALM_SUFFIXES: readonly string[] = [
  'Reach', 'March', 'Crown', 'Dominion', 'Vale', 'Highlands',
  'Coast', 'Realm', 'Duchy', 'Kingdom', 'Hold', 'League',
];

const FALLBACK_RIVERS: readonly string[] = [
  'Silverrun', 'Oakhurst', 'Coldbrook', 'Redwater', 'Ironflow',
  'Ashburn', 'Deepwater', 'Swiftmere', 'Willowbeck', 'Goldstream',
  'Mistspring', 'Stoneford', 'Brightwater', 'Darkmere', 'Greendell',
];

const FALLBACK_PEAKS: readonly string[] = [
  'Mount Cairn', 'Ironspike', 'Greyhorn', 'Frostcrown', 'Redspire',
  'Stormpeak', 'Highwatch', 'Stonefang', 'Embercrest', 'Skyreach',
  'Cloudridge', 'Whitehorn', 'Blackcrag', 'Sunspire',
];

const FALLBACK_SEAS: readonly string[] = [
  'The Grey Sea', 'Sapphire Bay', 'Stormwatch Deep', 'Sunlit Reach',
  'Mirrormere', 'Western Sea', 'Amber Gulf', 'Outer Main',
];

const FALLBACK_RANGES: readonly string[] = [
  'Ironspine Range', 'Greycrest Peaks', 'Frostwall Mountains',
  'Ashen Ridge', 'Highcrown Alps', 'Stormtooth Range',
];

const FALLBACK_WOODS: readonly string[] = [
  'Elderwood', 'Greenhollow', 'Whispering Pines', 'Mossvale Forest',
  'Darkbough', 'Silverleaf Woods', 'Briarwild',
];

const FALLBACK_VALLEYS: readonly string[] = [
  'Amber Vale', 'Hearthglen', 'Riverbend', 'Sunmeadow',
  'Greenhollow', 'Mistvalley', 'Golden Vale',
];

const FALLBACK_RUINS: readonly string[] = [
  'Old Cairn', 'Shattered Keep', 'Sunken Vault', 'Hollow Spire',
  'Ashfall Abbey', 'Broken Gate', 'Dustwatch', 'Rusted Bastion',
  'Silent Barrow', 'Lost Citadel',
];

/**
 * Lazy-loads the compact offline geographic terrain feature pack and optional Markov name seed pack
 * before generating vector world data. Gracefully ignores load failures (falls back to built-in arrays).
 */
export async function preloadTerrainVectorPacks(profileId?: NameProfileId): Promise<void> {
  const tasks: Promise<unknown>[] = [loadTerrainFeaturesPack()];
  if (profileId) {
    tasks.push(loadNameProfileCorpus(profileId));
  }
  await Promise.allSettled(tasks);
}

// --- Deterministic Helpers ---

function clamp(value: number, min: number, max: number): number {
  return value < min ? min : value > max ? max : value;
}

function round4(value: number): number {
  return Math.round(value * 10000) / 10000;
}

function makeUniqueNamePicker(rng: () => number, profileId?: NameProfileId) {
  const used = new Set<string>();

  const claim = (raw: string): string | null => {
    const cleaned = raw.replace(/\s+/g, ' ').trim();
    if (!cleaned) return null;
    const key = cleaned.toLowerCase();
    if (used.has(key)) return null;
    used.add(key);
    return cleaned;
  };

  const pickFromPool = (pool: readonly string[], fallbackPrefix: string): string => {
    if (pool.length > 0) {
      const tries = Math.min(24, pool.length * 2);
      for (let i = 0; i < tries; i++) {
        const candidate = pool[Math.floor(rng() * pool.length)] ?? '';
        const claimed = claim(candidate);
        if (claimed) return claimed;
      }
      // Deterministic linear sweep if random draws collided
      const offset = Math.floor(rng() * pool.length);
      for (let i = 0; i < pool.length; i++) {
        const candidate = pool[(offset + i) % pool.length] ?? '';
        const claimed = claim(candidate);
        if (claimed) return claimed;
      }
    }
    let counter = 1;
    while (counter < 999) {
      const numbered = `${fallbackPrefix} ${counter}`;
      const claimed = claim(numbered);
      if (claimed) return claimed;
      counter++;
    }
    return `${fallbackPrefix} ${used.size + 1}`;
  };

  const pickSettlementName = (isCapitalOrCity: boolean): string => {
    const profileCorpus = profileId ? getCachedProfileCorpus(profileId) : null;

    // Prefer Markov profile names when cached for cohesive linguistic world flavor
    if (profileId && profileCorpus && rng() < (isCapitalOrCity ? 0.58 : 0.62)) {
      for (let i = 0; i < 16; i++) {
        const generated = generateNameFromCompiledProfile(profileId, profileCorpus, 'place', rng);
        const claimed = claim(generated);
        if (claimed) return claimed;
      }
    }

    // Build topographic compounds (e.g. Oak + haven, Iron + ford, High + watch)
    for (let i = 0; i < 24; i++) {
      const prefix = TOPO_PREFIXES[Math.floor(rng() * TOPO_PREFIXES.length)] ?? 'Oak';
      const suffix = TOPO_SUFFIXES[Math.floor(rng() * TOPO_SUFFIXES.length)] ?? 'haven';
      if (prefix.toLowerCase() === suffix.toLowerCase()) continue;
      const compound = `${prefix}${suffix}`;
      const claimed = claim(compound);
      if (claimed) return claimed;
    }

    return pickFromPool(FALLBACK_SETTLEMENTS, 'Haven');
  };

  const pickRealmName = (): string => {
    const profileCorpus = profileId ? getCachedProfileCorpus(profileId) : null;
    if (profileId && profileCorpus && rng() < 0.55) {
      for (let i = 0; i < 12; i++) {
        const base = generateNameFromCompiledProfile(profileId, profileCorpus, 'place', rng);
        const useSuffix = rng() < 0.55;
        const suffix = FALLBACK_REALM_SUFFIXES[Math.floor(rng() * FALLBACK_REALM_SUFFIXES.length)] ?? 'Reach';
        const candidate = useSuffix && !base.includes(' ') ? `${base} ${suffix}` : base;
        const claimed = claim(candidate);
        if (claimed) return claimed;
      }
    }

    for (let i = 0; i < 18; i++) {
      const root = FALLBACK_REALM_ROOTS[Math.floor(rng() * FALLBACK_REALM_ROOTS.length)] ?? 'Valen';
      const suffix = FALLBACK_REALM_SUFFIXES[Math.floor(rng() * FALLBACK_REALM_SUFFIXES.length)] ?? 'Reach';
      const candidate = rng() < 0.72 ? `${root} ${suffix}` : root;
      const claimed = claim(candidate);
      if (claimed) return claimed;
    }

    return pickFromPool(FALLBACK_REALM_ROOTS, 'Realm');
  };

  const pickRiverName = (): string => {
    const terrain = getCachedTerrainFeaturesPack();
    const pool = terrain && terrain.streams.length > 0 ? terrain.streams : FALLBACK_RIVERS;
    const raw = pickFromPool(pool, 'River');
    return /\b(river|run|brook|burn|beck|stream|water|creek)\b/i.test(raw)
      ? raw
      : `${raw} River`;
  };

  const pickPeakName = (): string => {
    const terrain = getCachedTerrainFeaturesPack();
    const pool = terrain && terrain.peaks.length > 0 ? terrain.peaks : FALLBACK_PEAKS;
    return pickFromPool(pool, 'Peak');
  };

  const pickSeaName = (): string => {
    const terrain = getCachedTerrainFeaturesPack();
    const pool = terrain && terrain.coast.length > 0 ? terrain.coast : FALLBACK_SEAS;
    return pickFromPool(pool, 'Sea');
  };

  const pickRangeName = (): string => {
    const terrain = getCachedTerrainFeaturesPack();
    const pool = terrain && terrain.peaks.length > 0 ? terrain.peaks : FALLBACK_RANGES;
    const raw = pickFromPool(pool, 'Range');
    return /\b(range|mountains|peaks|ridge|alps|hills)\b/i.test(raw)
      ? raw
      : `${raw} Range`;
  };

  const pickWoodsName = (): string => {
    const terrain = getCachedTerrainFeaturesPack();
    const pool = terrain && terrain.woods.length > 0 ? terrain.woods : FALLBACK_WOODS;
    return pickFromPool(pool, 'Woods');
  };

  const pickValleyName = (): string => {
    const terrain = getCachedTerrainFeaturesPack();
    const pool = terrain && terrain.valleys.length > 0 ? terrain.valleys : FALLBACK_VALLEYS;
    return pickFromPool(pool, 'Vale');
  };

  const pickRuinName = (): string => {
    const base = pickFromPool(FALLBACK_RUINS, 'Ruin');
    return base;
  };

  return {
    pickSettlementName,
    pickRealmName,
    pickRiverName,
    pickPeakName,
    pickSeaName,
    pickRangeName,
    pickWoodsName,
    pickValleyName,
    pickRuinName,
  };
}

// --- Geometry & Spatial Scoring Helpers ---

function isLand(field: TerrainField, gx: number, gy: number): boolean {
  if (gx < 0 || gx >= field.width || gy < 0 || gy >= field.height) return false;
  return field.waterMask[gy * field.width + gx] === 0;
}

function isCoastalLand(field: TerrainField, gx: number, gy: number): boolean {
  if (!isLand(field, gx, gy)) return false;
  const dirs: ReadonlyArray<readonly [number, number]> = [
    [-1, 0], [1, 0], [0, -1], [0, 1],
    [-2, 0], [2, 0], [0, -2], [0, 2],
  ];
  for (const [dx, dy] of dirs) {
    const nx = gx + dx;
    const ny = gy + dy;
    if (nx >= 0 && nx < field.width && ny >= 0 && ny < field.height) {
      if (field.waterMask[ny * field.width + nx] === 1) return true;
    }
  }
  return false;
}

function minDistanceToRiver(
  rivers: TerrainField['rivers'],
  xNorm: number,
  yNorm: number,
): number {
  let best = Infinity;
  for (const river of rivers) {
    for (let i = 0; i < river.points.length; i += 2) {
      const pt = river.points[i];
      if (!pt) continue;
      const d = Math.hypot(pt.x - xNorm, pt.y - yNorm);
      if (d < best) best = d;
    }
  }
  return best;
}

function simplifyPolyline(pts: VectorPoint[], maxPoints = 18): VectorPoint[] {
  if (pts.length <= maxPoints) return pts.map(([x, y]) => [round4(x), round4(y)]);
  const out: VectorPoint[] = [pts[0]!];
  const step = (pts.length - 1) / (maxPoints - 1);
  for (let i = 1; i < maxPoints - 1; i++) {
    const idx = Math.round(i * step);
    const p = pts[idx];
    if (p) out.push([round4(p[0]), round4(p[1])]);
  }
  const last = pts[pts.length - 1]!;
  out.push([round4(last[0]), round4(last[1])]);
  return out;
}

function chaikinClosed(pts: VectorPoint[], iterations = 1): VectorPoint[] {
  let current = pts;
  for (let iter = 0; iter < iterations; iter++) {
    if (current.length < 3) break;
    const next: VectorPoint[] = [];
    for (let i = 0; i < current.length; i++) {
      const p0 = current[i]!;
      const p1 = current[(i + 1) % current.length]!;
      next.push([
        round4(p0[0] * 0.75 + p1[0] * 0.25),
        round4(p0[1] * 0.75 + p1[1] * 0.25),
      ]);
      next.push([
        round4(p0[0] * 0.25 + p1[0] * 0.75),
        round4(p0[1] * 0.25 + p1[1] * 0.75),
      ]);
    }
    current = next;
  }
  return current;
}

/**
 * Generates a subtle curved road polyline between two settlements, gently nudging intermediate
 * control points toward nearby land if the straight line crosses shallow water.
 */
function buildRoadPath(
  field: TerrainField,
  a: { x: number; y: number },
  b: { x: number; y: number },
  rng: () => number,
): VectorPoint[] {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const dist = Math.hypot(dx, dy);
  if (dist < 0.005) {
    return [
      [round4(a.x), round4(a.y)],
      [round4(b.x), round4(b.y)],
    ];
  }

  const segments = clamp(Math.round(dist / 0.045), 4, 14);
  const nx = -dy / dist;
  const ny = dx / dist;
  const bend = (rng() - 0.5) * Math.min(0.06, dist * 0.22);

  const pts: VectorPoint[] = [[round4(a.x), round4(a.y)]];
  for (let i = 1; i < segments; i++) {
    const t = i / segments;
    const arch = Math.sin(t * Math.PI);
    let px = clamp(a.x + dx * t + nx * bend * arch, 0.01, 0.99);
    let py = clamp(a.y + dy * t + ny * bend * arch, 0.01, 0.99);

    // Gently nudge off water if a nearby land cell exists
    const gx = clamp(Math.round(px * (field.width - 1)), 0, field.width - 1);
    const gy = clamp(Math.round(py * (field.height - 1)), 0, field.height - 1);
    if (!isLand(field, gx, gy)) {
      let foundLand = false;
      for (let r = 1; r <= 6 && !foundLand; r++) {
        for (const sign of [1, -1]) {
          const candX = clamp(px + nx * r * 0.012 * sign, 0.01, 0.99);
          const candY = clamp(py + ny * r * 0.012 * sign, 0.01, 0.99);
          const cgx = clamp(Math.round(candX * (field.width - 1)), 0, field.width - 1);
          const cgy = clamp(Math.round(candY * (field.height - 1)), 0, field.height - 1);
          if (isLand(field, cgx, cgy)) {
            px = candX;
            py = candY;
            foundLand = true;
            break;
          }
        }
      }
    }
    pts.push([round4(px), round4(py)]);
  }
  pts.push([round4(b.x), round4(b.y)]);
  return pts;
}

/**
 * Counts how many water cells sit along the segment between two settlements.
 */
function countWaterCrossings(
  field: TerrainField,
  a: { x: number; y: number },
  b: { x: number; y: number },
): number {
  const steps = 12;
  let water = 0;
  for (let i = 1; i < steps; i++) {
    const t = i / steps;
    const gx = clamp(Math.round((a.x + (b.x - a.x) * t) * (field.width - 1)), 0, field.width - 1);
    const gy = clamp(Math.round((a.y + (b.y - a.y) * t) * (field.height - 1)), 0, field.height - 1);
    if (!isLand(field, gx, gy)) water++;
  }
  return water;
}

/**
 * Generates an interactive, deterministic, resolution-independent vector world layer
 * directly from a `TerrainField` without modifying `field` or drifting terrain RNG.
 */
export function generateTerrainVectorData(
  field: TerrainField,
  recipe: TerrainRecipe,
  options?: GenerateTerrainVectorOptions,
): MapVectorData {
  const rng = createMulberry32(hashSeedString(`${recipe.seed}:vector`));
  const names = makeUniqueNamePicker(rng, options?.profileId);
  const realmPalette = options?.realmColors ?? DEFAULT_REALM_COLORS;

  const { width, height, elevation, moisture, waterMask, seaLevelNorm, rivers } = field;

  // 1. Sample confirmed land candidate cells
  interface LandCandidate {
    gx: number;
    gy: number;
    x: number;
    y: number;
    elev: number;
    moist: number;
    coastal: boolean;
    riverDist: number;
  }

  const landCandidates: LandCandidate[] = [];
  const waterCells: Array<{ x: number; y: number; elev: number }> = [];
  let totalLandCells = 0;

  const sampleStep = Math.max(2, Math.round(Math.min(width, height) / 42));
  for (let gy = 0; gy < height; gy += sampleStep) {
    for (let gx = 0; gx < width; gx += sampleStep) {
      const idx = gy * width + gx;
      const e = elevation[idx] ?? 0;
      const x = gx / Math.max(1, width - 1);
      const y = gy / Math.max(1, height - 1);
      if (waterMask[idx] === 1) {
        waterCells.push({ x, y, elev: e });
        continue;
      }
      totalLandCells++;
      // Keep settlements slightly inside the canvas frame
      if (x < 0.04 || x > 0.96 || y < 0.05 || y > 0.95) continue;
      landCandidates.push({
        gx,
        gy,
        x,
        y,
        elev: e,
        moist: moisture[idx] ?? 0.5,
        coastal: isCoastalLand(field, gx, gy),
        riverDist: minDistanceToRiver(rivers, x, y),
      });
    }
  }

  // Emergency fallback scan with step 1 if very tiny islands exist
  if (landCandidates.length < 6) {
    landCandidates.length = 0;
    for (let gy = 2; gy < height - 2; gy++) {
      for (let gx = 2; gx < width - 2; gx++) {
        const idx = gy * width + gx;
        if (waterMask[idx] === 0) {
          const x = gx / Math.max(1, width - 1);
          const y = gy / Math.max(1, height - 1);
          landCandidates.push({
            gx,
            gy,
            x,
            y,
            elev: elevation[idx] ?? 0.5,
            moist: moisture[idx] ?? 0.5,
            coastal: isCoastalLand(field, gx, gy),
            riverDist: minDistanceToRiver(rivers, x, y),
          });
        }
      }
    }
  }

  const sampledTotal = Math.max(1, totalLandCells + waterCells.length);
  const landFraction = totalLandCells / sampledTotal;

  // Target counts scaled naturally by landmass size
  const capitalTarget = landFraction < 0.14 ? 1 : landFraction < 0.3 ? 2 : 3;
  const cityTarget = clamp(Math.round(4 + landFraction * 8), 4, 8);
  const minorTarget = clamp(Math.round(10 + landFraction * 24), 10, 24);

  const nodes: VectorNode[] = [];
  const placedPositions: Array<{ x: number; y: number }> = [];

  const isFarEnough = (x: number, y: number, minDist: number): boolean => {
    for (const p of placedPositions) {
      if (Math.hypot(p.x - x, p.y - y) < minDist) return false;
    }
    return true;
  };

  // Helper to score prime habitable lowland sites
  const landRel = (e: number): number =>
    clamp((e - seaLevelNorm) / Math.max(0.05, 1 - seaLevelNorm), 0, 1);

  const scorePrimeSite = (c: LandCandidate): number => {
    const rel = landRel(c.elev);
    // Sweet spot: gentle lowlands (0.06..0.38 above sea level)
    const elevScore = 1 - Math.abs(rel - 0.18) * 2.2;
    const coastBonus = c.coastal ? 0.32 : 0;
    const riverBonus = c.riverDist < 0.08 ? 0.38 : c.riverDist < 0.15 ? 0.18 : 0;
    const moistBonus = 1 - Math.abs(c.moist - 0.52);
    return elevScore + coastBonus + riverBonus + moistBonus * 0.35 + (rng() - 0.5) * 0.25;
  };

  const sortByPrimeScore = (candidates: readonly LandCandidate[]): LandCandidate[] =>
    candidates
      .map((c) => ({ c, score: scorePrimeSite(c) }))
      .sort((a, b) => b.score - a.score)
      .map((entry) => entry.c);

  // 2. Place Capitals (tier: 1)
  const sortedForCapitals = sortByPrimeScore(landCandidates);
  const capitalNodes: VectorNode[] = [];
  for (const cand of sortedForCapitals) {
    if (capitalNodes.length >= capitalTarget) break;
    if (!isFarEnough(cand.x, cand.y, 0.22)) continue;
    const node: VectorNode = {
      id: `vnode-cap-${capitalNodes.length + 1}`,
      name: names.pickSettlementName(true),
      kind: 'capital',
      x: round4(cand.x),
      y: round4(cand.y),
      tier: 1,
    };
    capitalNodes.push(node);
    nodes.push(node);
    placedPositions.push({ x: node.x, y: node.y });
  }

  // Relax spacing once if fewer than 1 capital was placed
  if (capitalNodes.length === 0 && sortedForCapitals[0]) {
    const c = sortedForCapitals[0];
    const node: VectorNode = {
      id: 'vnode-cap-1',
      name: names.pickSettlementName(true),
      kind: 'capital',
      x: round4(c.x),
      y: round4(c.y),
      tier: 1,
    };
    capitalNodes.push(node);
    nodes.push(node);
    placedPositions.push({ x: node.x, y: node.y });
  }

  // 3. Place Cities & Coastal Ports (tier: 1–2)
  const majorNodes: VectorNode[] = [...capitalNodes];
  const coastalCandidates = sortByPrimeScore(
    landCandidates.filter((c) => c.coastal && landRel(c.elev) < 0.45),
  );
  const inlandCityCandidates = sortByPrimeScore(
    landCandidates.filter((c) => !c.coastal && landRel(c.elev) < 0.5),
  );

  const targetPorts = Math.min(Math.ceil(cityTarget / 2), Math.max(2, Math.floor(coastalCandidates.length / 2)));
  let placedCitiesAndPorts = 0;

  for (const cand of coastalCandidates) {
    if (placedCitiesAndPorts >= targetPorts) break;
    if (!isFarEnough(cand.x, cand.y, 0.12)) continue;
    const node: VectorNode = {
      id: `vnode-port-${placedCitiesAndPorts + 1}`,
      name: names.pickSettlementName(true),
      kind: 'port',
      x: round4(cand.x),
      y: round4(cand.y),
      tier: placedCitiesAndPorts === 0 ? 1 : 2,
    };
    placedCitiesAndPorts++;
    majorNodes.push(node);
    nodes.push(node);
    placedPositions.push({ x: node.x, y: node.y });
  }

  const cityPool = [...inlandCityCandidates, ...coastalCandidates];
  for (const cand of cityPool) {
    if (placedCitiesAndPorts >= cityTarget) break;
    if (!isFarEnough(cand.x, cand.y, 0.11)) continue;
    const kind = cand.coastal ? 'port' : 'city';
    const node: VectorNode = {
      id: `vnode-${kind}-${placedCitiesAndPorts + 1}`,
      name: names.pickSettlementName(true),
      kind,
      x: round4(cand.x),
      y: round4(cand.y),
      tier: placedCitiesAndPorts < 2 ? 1 : 2,
    };
    placedCitiesAndPorts++;
    majorNodes.push(node);
    nodes.push(node);
    placedPositions.push({ x: node.x, y: node.y });
  }

  // 4. Place Towns, Villages & Ruins (tier: 2–3) via deterministic Fisher-Yates shuffle
  const shuffledLand = [...landCandidates];
  for (let i = shuffledLand.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    const tmp = shuffledLand[i]!;
    shuffledLand[i] = shuffledLand[j]!;
    shuffledLand[j] = tmp;
  }
  let minorCount = 0;
  for (const cand of shuffledLand) {
    if (minorCount >= minorTarget) break;
    if (!isFarEnough(cand.x, cand.y, 0.065)) continue;
    const rel = landRel(cand.elev);
    let kind: VectorNode['kind'] = 'village';
    let tier: VectorTier = 3;
    let name: string;

    const roll = rng();
    if (rel > 0.52 && roll < 0.55) {
      kind = 'ruin';
      tier = 3;
      name = names.pickRuinName();
    } else if (minorCount < Math.ceil(minorTarget * 0.42) && rel < 0.48) {
      kind = 'town';
      tier = 2;
      name = names.pickSettlementName(false);
    } else if (roll < 0.14) {
      kind = 'ruin';
      tier = 3;
      name = names.pickRuinName();
    } else {
      kind = 'village';
      tier = 3;
      name = names.pickSettlementName(false);
    }

    const node: VectorNode = {
      id: `vnode-${kind}-${minorCount + 1}`,
      name,
      kind,
      x: round4(cand.x),
      y: round4(cand.y),
      tier,
    };
    minorCount++;
    nodes.push(node);
    placedPositions.push({ x: node.x, y: node.y });
  }

  // 5. Place Named Peaks (tier: 2) on high elevation land cells
  const highPeaks = landCandidates
    .filter((c) => landRel(c.elev) >= 0.58)
    .sort((a, b) => b.elev - a.elev);
  let peakCount = 0;
  const maxPeaks = Math.min(4, Math.max(1, Math.floor(highPeaks.length / 2)));
  for (const cand of highPeaks) {
    if (peakCount >= maxPeaks) break;
    if (!isFarEnough(cand.x, cand.y, 0.11)) continue;
    nodes.push({
      id: `vnode-peak-${peakCount + 1}`,
      name: names.pickPeakName(),
      kind: 'peak',
      x: round4(cand.x),
      y: round4(cand.y),
      tier: 2,
    });
    peakCount++;
    placedPositions.push({ x: cand.x, y: cand.y });
  }

  // 6. Partition Land into Realms (regions, kind: 'realm', tier: 1) via Nearest-Capital Voronoi
  const regions: VectorRegion[] = [];
  if (capitalNodes.length > 0) {
    const clusters: Array<Array<{ x: number; y: number }>> = capitalNodes.map(() => []);
    const coarseStep = Math.max(3, Math.round(Math.min(width, height) / 36));
    for (let gy = 0; gy < height; gy += coarseStep) {
      for (let gx = 0; gx < width; gx += coarseStep) {
        if (waterMask[gy * width + gx] !== 0) continue;
        const x = gx / Math.max(1, width - 1);
        const y = gy / Math.max(1, height - 1);
        let bestIdx = 0;
        let bestDist = Infinity;
        for (let i = 0; i < capitalNodes.length; i++) {
          const cap = capitalNodes[i]!;
          const d = Math.hypot(cap.x - x, cap.y - y);
          if (d < bestDist) {
            bestDist = d;
            bestIdx = i;
          }
        }
        clusters[bestIdx]?.push({ x, y });
      }
    }

    for (let i = 0; i < capitalNodes.length; i++) {
      const cells = clusters[i] ?? [];
      if (cells.length === 0) continue;

      let sumX = 0;
      let sumY = 0;
      for (const c of cells) {
        sumX += c.x;
        sumY += c.y;
      }
      const centerX = round4(clamp(sumX / cells.length, 0.05, 0.95));
      const centerY = round4(clamp(sumY / cells.length, 0.05, 0.95));

      // Lightweight radial envelope polygon (16 sectors -> smoothed to ~32 points)
      const sectors = 16;
      const maxRadii = new Array<number>(sectors).fill(0);
      for (const c of cells) {
        const dx = c.x - centerX;
        const dy = c.y - centerY;
        const dist = Math.hypot(dx, dy);
        let angle = Math.atan2(dy, dx);
        if (angle < 0) angle += Math.PI * 2;
        const sIdx = Math.min(sectors - 1, Math.floor((angle / (Math.PI * 2)) * sectors));
        if (dist > (maxRadii[sIdx] ?? 0)) {
          maxRadii[sIdx] = dist;
        }
      }

      const rawPoly: VectorPoint[] = [];
      for (let s = 0; s < sectors; s++) {
        const r = maxRadii[s] ?? 0;
        if (r < 0.015) continue;
        const angle = ((s + 0.5) / sectors) * Math.PI * 2;
        rawPoly.push([
          round4(clamp(centerX + Math.cos(angle) * r, 0.01, 0.99)),
          round4(clamp(centerY + Math.sin(angle) * r, 0.01, 0.99)),
        ]);
      }

      const polygon = rawPoly.length >= 3 ? chaikinClosed(rawPoly, 1) : undefined;
      const regionId = `vreg-realm-${i + 1}`;
      regions.push({
        id: regionId,
        name: names.pickRealmName(),
        kind: 'realm',
        centerX,
        centerY,
        ...(polygon ? { polygon } : {}),
        color: realmPalette[i % realmPalette.length],
        tier: 1,
      });
    }

    // Assign regionId on every settlement/peak node to its nearest realm
    for (const node of nodes) {
      let bestRegionId: string | null = null;
      let bestDist = Infinity;
      for (const reg of regions) {
        const d = Math.hypot(reg.centerX - node.x, reg.centerY - node.y);
        if (d < bestDist) {
          bestDist = d;
          bestRegionId = reg.id;
        }
      }
      if (bestRegionId) {
        node.regionId = bestRegionId;
      }
    }
  }

  // 7. Named Geographic Regions (Sea, Mountain Range, Woods, Valley)
  if (waterCells.length > 0) {
    // Pick a deep open-water cell away from edges for the main sea label
    const openWater = waterCells
      .filter((w) => w.x > 0.14 && w.x < 0.86 && w.y > 0.14 && w.y < 0.86)
      .sort((a, b) => a.elev - b.elev);
    const chosenSea = openWater[0] ?? waterCells[Math.floor(waterCells.length / 2)];
    if (chosenSea) {
      regions.push({
        id: 'vreg-sea-1',
        name: names.pickSeaName(),
        kind: 'sea',
        centerX: round4(chosenSea.x),
        centerY: round4(chosenSea.y),
        tier: 1,
      });
    }
  }

  if (highPeaks.length > 0) {
    const p = highPeaks[0]!;
    regions.push({
      id: 'vreg-range-1',
      name: names.pickRangeName(),
      kind: 'range',
      centerX: round4(p.x),
      centerY: round4(p.y),
      tier: 2,
    });
  }

  const lushCandidates = landCandidates
    .filter((c) => c.moist >= 0.56 && landRel(c.elev) > 0.05 && landRel(c.elev) < 0.55)
    .sort((a, b) => b.moist - a.moist);
  if (lushCandidates.length > 0) {
    const chosen = lushCandidates.find((c) => isFarEnough(c.x, c.y, 0.05)) ?? lushCandidates[0]!;
    regions.push({
      id: 'vreg-woods-1',
      name: names.pickWoodsName(),
      kind: 'woods',
      centerX: round4(chosen.x),
      centerY: round4(chosen.y),
      tier: 2,
    });
  }

  if (rivers.length > 0) {
    const mainRiver = rivers[0]!;
    const midPt = mainRiver.points[Math.floor(mainRiver.points.length * 0.5)];
    if (midPt) {
      regions.push({
        id: 'vreg-valley-1',
        name: names.pickValleyName(),
        kind: 'valley',
        centerX: round4(clamp(midPt.x, 0.06, 0.94)),
        centerY: round4(clamp(midPt.y, 0.06, 0.94)),
        tier: 2,
      });
    }
  }

  // 8. Named Rivers & Roads (`features`)
  const features: VectorFeature[] = [];

  const rankedRivers = rivers
    .map((r, idx) => ({ river: r, idx, len: r.points.length }))
    .sort((a, b) => b.len - a.len);

  rankedRivers.forEach((entry, rank) => {
    const simplified = simplifyPolyline(
      entry.river.points.map((p) => [p.x, p.y] as VectorPoint),
      28,
    );
    if (simplified.length < 2) return;
    features.push({
      id: `vfeat-river-${entry.idx + 1}`,
      name: names.pickRiverName(),
      kind: 'river',
      points: simplified,
      width: rank < 3 ? 2.1 : 1.35,
      tier: rank < 3 ? 1 : 2,
    });
  });

  // Connect each major node (city/port) to its nearest capital or closer major node
  const roadPairs = new Set<string>();
  const addRoad = (a: VectorNode, b: VectorNode, tier: VectorTier, name: string) => {
    const key = a.id < b.id ? `${a.id}|${b.id}` : `${b.id}|${a.id}`;
    if (roadPairs.has(key)) return;
    // Skip roads crossing vast open ocean
    const crossings = countWaterCrossings(field, a, b);
    if (crossings >= 5) return;
    roadPairs.add(key);
    const pts = buildRoadPath(field, a, b, rng);
    features.push({
      id: `vfeat-road-${features.length + 1}`,
      name,
      kind: 'road',
      points: pts,
      width: tier === 2 ? 1.5 : 1.0,
      tier,
      fromNodeId: a.id,
      toNodeId: b.id,
    });
  };

  for (let i = 0; i < majorNodes.length; i++) {
    const src = majorNodes[i]!;
    if (src.kind === 'capital') {
      // Connect capitals to each other if reasonably reachable
      for (let j = i + 1; j < capitalNodes.length; j++) {
        const dst = capitalNodes[j]!;
        addRoad(src, dst, 2, `Imperial Road`);
      }
      continue;
    }
    let nearest: VectorNode | null = null;
    let bestScore = Infinity;
    for (const candidate of majorNodes) {
      if (candidate.id === src.id) continue;
      const d = Math.hypot(candidate.x - src.x, candidate.y - src.y);
      const waterPenalty = countWaterCrossings(field, src, candidate) * 0.14;
      const capBonus = candidate.kind === 'capital' ? -0.05 : 0;
      const score = d + waterPenalty + capBonus;
      if (score < bestScore) {
        bestScore = score;
        nearest = candidate;
      }
    }
    if (nearest) {
      addRoad(src, nearest, 2, `${src.name} Road`);
    }
  }

  // Secondary roads connecting towns to nearest major node
  const towns = nodes.filter((n) => n.kind === 'town');
  for (const town of towns) {
    let nearest: VectorNode | null = null;
    let bestDist = Infinity;
    for (const m of majorNodes) {
      const d = Math.hypot(m.x - town.x, m.y - town.y);
      if (d < bestDist && d < 0.28) {
        bestDist = d;
        nearest = m;
      }
    }
    if (nearest) {
      addRoad(town, nearest, 3, `${town.name} Trail`);
    }
  }

  return {
    version: 1,
    generatorKind: 'terrain',
    seed: recipe.seed,
    regions,
    features,
    nodes,
  };
}
