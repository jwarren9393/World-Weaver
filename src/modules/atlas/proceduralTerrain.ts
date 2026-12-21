import { dbClient } from '../../core/db';
import { createMulberry32, createSimplexNoise2D, hashSeedString } from './proceduralNoise';

export type TerrainTemplateId =
  | 'island'
  | 'volcano-island'
  | 'continents'
  | 'archipelago'
  | 'peninsula'
  | 'inland-sea'
  | 'twin-continents';

export type TerrainStyleId =
  | 'parchment-ink'
  | 'biome-atlas'
  | 'bw-line-art'
  | 'topographic'
  | 'tactical-blueprint';

export type TerrainOrientationId = 'landscape' | 'square' | 'portrait';

export type SculptBrushId = 'raise-land' | 'carve-water' | 'raise-peak' | 'paint-forest';

export interface TerrainSliders {
  seaLevel: number; // 0..100
  roughness: number; // 0..100
  mountains: number; // 0..100
  moisture: number; // 0..100
  rivers: number; // 0..100
}

export interface SerializedSculptMask {
  width: number;
  height: number;
  elevationB64: string;
  forestB64: string;
}

export interface TerrainRecipe {
  version: 1;
  seed: string;
  template: TerrainTemplateId;
  orientation: TerrainOrientationId;
  style: TerrainStyleId;
  sliders: TerrainSliders;
  sculptMask?: SerializedSculptMask | null;
}

export interface TerrainSculptMask {
  width: number;
  height: number;
  /** Elevation delta in [-1, 1] */
  elevation: Float32Array;
  /** Forest/moisture boost in [0, 1] */
  forest: Float32Array;
}

export interface RiverPoint {
  x: number; // normalized 0..1
  y: number; // normalized 0..1
  width: number; // relative width 0.5..2.5
}

export interface RiverPath {
  points: RiverPoint[];
}

export interface TerrainField {
  width: number;
  height: number;
  seaLevelNorm: number;
  /** Normalized elevation in [0, 1] */
  elevation: Float32Array;
  /** Normalized moisture in [0, 1] */
  moisture: Float32Array;
  /** 1 = water, 0 = land */
  waterMask: Uint8Array;
  rivers: RiverPath[];
}

export interface TerrainTemplateMeta {
  id: TerrainTemplateId;
  label: string;
  description: string;
}

export const TERRAIN_TEMPLATES: readonly TerrainTemplateMeta[] = [
  {
    id: 'island',
    label: 'Island',
    description: 'Single organic island framed by open sea',
  },
  {
    id: 'volcano-island',
    label: 'Volcano Island',
    description: 'Dramatic volcanic island with an elevated central caldera',
  },
  {
    id: 'continents',
    label: 'Continents',
    description: 'Multiple broad continental landmasses with coastal seas',
  },
  {
    id: 'archipelago',
    label: 'Archipelago',
    description: 'Clustered island chains and sheltered straits',
  },
  {
    id: 'peninsula',
    label: 'Peninsula',
    description: 'Connected headland jutting from the edge into open ocean',
  },
  {
    id: 'inland-sea',
    label: 'Inland Sea',
    description: 'Ringed Mediterranean-style basin with a narrow sea passage',
  },
  {
    id: 'twin-continents',
    label: 'Twin Continents',
    description: 'Two major landmasses divided by a winding channel',
  },
];

export interface TerrainStyleMeta {
  id: TerrainStyleId;
  label: string;
  description: string;
  swatch: readonly [string, string, string];
}

export const TERRAIN_STYLES: readonly TerrainStyleMeta[] = [
  {
    id: 'parchment-ink',
    label: 'Parchment & Ink',
    description: 'Warm vellum, sepia coastlines, inked peaks & tree clusters',
    swatch: ['#efe4cd', '#c9b48c', '#3d2b1f'],
  },
  {
    id: 'biome-atlas',
    label: 'Biome Atlas',
    description: 'Ocean depth bands, beaches, plains, forests, highlands & snow',
    swatch: ['#2f6f8f', '#6b8e57', '#d9d4c7'],
  },
  {
    id: 'bw-line-art',
    label: 'B&W Line Art',
    description: 'Strict monochrome ink coastlines & coastal hatching',
    swatch: ['#faf8f4', '#a8a29e', '#1c1917'],
  },
  {
    id: 'topographic',
    label: 'Topographic',
    description: 'Clean hypsometric tints & crisp elevation contour lines',
    swatch: ['#3c6e85', '#9ab07a', '#6b4f3a'],
  },
  {
    id: 'tactical-blueprint',
    label: 'Tactical Blueprint',
    description: 'Deep slate & cyan vector contour grid aesthetic',
    swatch: ['#0f1b2b', '#1b3854', '#38bdf8'],
  },
];

export interface TerrainOrientationMeta {
  id: TerrainOrientationId;
  label: string;
  gridWidth: number;
  gridHeight: number;
  bakeWidth: number;
  bakeHeight: number;
}

export const TERRAIN_ORIENTATIONS: readonly TerrainOrientationMeta[] = [
  {
    id: 'landscape',
    label: 'Landscape',
    gridWidth: 256,
    gridHeight: 160,
    bakeWidth: 1600,
    bakeHeight: 1000,
  },
  {
    id: 'square',
    label: 'Square',
    gridWidth: 224,
    gridHeight: 224,
    bakeWidth: 2000,
    bakeHeight: 2000,
  },
  {
    id: 'portrait',
    label: 'Portrait',
    gridWidth: 192,
    gridHeight: 256,
    bakeWidth: 1200,
    bakeHeight: 1600,
  },
];

export const DEFAULT_TERRAIN_SLIDERS: TerrainSliders = {
  seaLevel: 48,
  roughness: 55,
  mountains: 50,
  moisture: 55,
  rivers: 50,
};

export function createDefaultTerrainRecipe(
  overrides?: Partial<TerrainRecipe>,
): TerrainRecipe {
  return {
    version: 1,
    seed: overrides?.seed ?? '421907',
    template: overrides?.template ?? 'continents',
    orientation: overrides?.orientation ?? 'landscape',
    style: overrides?.style ?? 'parchment-ink',
    sliders: {
      ...DEFAULT_TERRAIN_SLIDERS,
      ...(overrides?.sliders ?? {}),
    },
    sculptMask: overrides?.sculptMask ?? null,
  };
}

export function getOrientationMeta(id: TerrainOrientationId): TerrainOrientationMeta {
  return TERRAIN_ORIENTATIONS.find((o) => o.id === id) ?? TERRAIN_ORIENTATIONS[0]!;
}

export function detectOrientationFromDimensions(
  width: number,
  height: number,
): TerrainOrientationId {
  const ratio = width / Math.max(1, height);
  if (ratio > 1.2) return 'landscape';
  if (ratio < 0.85) return 'portrait';
  return 'square';
}

function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

function clamp(v: number, min: number, max: number): number {
  return v < min ? min : v > max ? max : v;
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = clamp01((x - edge0) / (edge1 - edge0));
  return t * t * (3 - 2 * t);
}

// --- Sculpt Mask Utilities ---

export function createEmptySculptMask(width: number, height: number): TerrainSculptMask {
  const size = Math.max(1, Math.round(width) * Math.round(height));
  return {
    width: Math.round(width),
    height: Math.round(height),
    elevation: new Float32Array(size),
    forest: new Float32Array(size),
  };
}

export function cloneSculptMask(mask: TerrainSculptMask): TerrainSculptMask {
  return {
    width: mask.width,
    height: mask.height,
    elevation: new Float32Array(mask.elevation),
    forest: new Float32Array(mask.forest),
  };
}

export function hasSculptMaskEdits(mask: TerrainSculptMask | null | undefined): boolean {
  if (!mask) return false;
  for (let i = 0; i < mask.elevation.length; i++) {
    if (Math.abs(mask.elevation[i]!) > 0.005) return true;
  }
  for (let i = 0; i < mask.forest.length; i++) {
    if (mask.forest[i]! > 0.005) return true;
  }
  return false;
}

/**
 * Mutates the sculpt mask in-place with a smooth radial brush.
 * Coordinates `normX`, `normY` are in [0, 1]; `radiusNorm` is relative to min(width, height).
 */
export function applySculptBrush(
  mask: TerrainSculptMask,
  normX: number,
  normY: number,
  brush: SculptBrushId,
  radiusNorm: number,
  strength = 0.24,
): void {
  const cx = clamp01(normX) * (mask.width - 1);
  const cy = clamp01(normY) * (mask.height - 1);
  const radiusPx = Math.max(1.5, radiusNorm * Math.min(mask.width, mask.height));
  const r2 = radiusPx * radiusPx;

  const minX = Math.max(0, Math.floor(cx - radiusPx));
  const maxX = Math.min(mask.width - 1, Math.ceil(cx + radiusPx));
  const minY = Math.max(0, Math.floor(cy - radiusPx));
  const maxY = Math.min(mask.height - 1, Math.ceil(cy + radiusPx));

  for (let y = minY; y <= maxY; y++) {
    const dy = y - cy;
    const rowOffset = y * mask.width;
    for (let x = minX; x <= maxX; x++) {
      const dx = x - cx;
      const d2 = dx * dx + dy * dy;
      if (d2 > r2) continue;

      const distRatio = Math.sqrt(d2) / radiusPx;
      // Smooth cubic falloff
      const falloff = (1 - distRatio * distRatio) ** 2;
      const idx = rowOffset + x;

      if (brush === 'raise-land') {
        const cur = mask.elevation[idx]!;
        const delta = strength * 0.85 * falloff;
        mask.elevation[idx] = clamp(cur + delta, -1, 0.72);
      } else if (brush === 'carve-water') {
        const cur = mask.elevation[idx]!;
        const delta = strength * 0.95 * falloff;
        mask.elevation[idx] = clamp(cur - delta, -1, 1);
        // Also clear forest where water is carved
        mask.forest[idx] = clamp01(mask.forest[idx]! - delta * 0.7);
      } else if (brush === 'raise-peak') {
        const cur = mask.elevation[idx]!;
        const sharpFalloff = (1 - distRatio) ** 2.2;
        const delta = strength * 1.15 * sharpFalloff;
        mask.elevation[idx] = clamp(cur + delta, -1, 1);
      } else if (brush === 'paint-forest') {
        const cur = mask.forest[idx]!;
        const delta = strength * 1.1 * falloff;
        mask.forest[idx] = clamp01(cur + delta);
      }
    }
  }
}

function uint8ToBase64(bytes: Uint8Array): string {
  if (typeof Buffer !== 'undefined') {
    return Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength).toString('base64');
  }
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const slice = bytes.subarray(i, Math.min(bytes.length, i + chunkSize));
    binary += String.fromCharCode(...slice);
  }
  return btoa(binary);
}

function base64ToUint8(b64: string): Uint8Array {
  if (typeof Buffer !== 'undefined') {
    const buf = Buffer.from(b64, 'base64');
    return new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength);
  }
  const binary = atob(b64);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    out[i] = binary.charCodeAt(i);
  }
  return out;
}

export function encodeSculptMask(mask: TerrainSculptMask | null): SerializedSculptMask | null {
  if (!mask || !hasSculptMaskEdits(mask)) return null;
  const len = mask.width * mask.height;
  const elevBytes = new Uint8Array(len);
  const forestBytes = new Uint8Array(len);
  for (let i = 0; i < len; i++) {
    // Map [-1, 1] -> [0, 254] with 127 = 0
    elevBytes[i] = Math.round(clamp(mask.elevation[i]!, -1, 1) * 127 + 127);
    forestBytes[i] = Math.round(clamp01(mask.forest[i]!) * 255);
  }
  return {
    width: mask.width,
    height: mask.height,
    elevationB64: uint8ToBase64(elevBytes),
    forestB64: uint8ToBase64(forestBytes),
  };
}

export function decodeSculptMask(
  serialized: SerializedSculptMask | null | undefined,
  targetWidth: number,
  targetHeight: number,
): TerrainSculptMask {
  const mask = createEmptySculptMask(targetWidth, targetHeight);
  if (!serialized) return mask;
  try {
    const elevBytes = base64ToUint8(serialized.elevationB64);
    const forestBytes = base64ToUint8(serialized.forestB64);
    const srcW = Math.max(1, serialized.width);
    const srcH = Math.max(1, serialized.height);

    for (let y = 0; y < targetHeight; y++) {
      const sy = Math.min(srcH - 1, Math.floor((y / Math.max(1, targetHeight)) * srcH));
      for (let x = 0; x < targetWidth; x++) {
        const sx = Math.min(srcW - 1, Math.floor((x / Math.max(1, targetWidth)) * srcW));
        const sIdx = sy * srcW + sx;
        const dIdx = y * targetWidth + x;
        if (sIdx < elevBytes.length) {
          mask.elevation[dIdx] = clamp((elevBytes[sIdx]! - 127) / 127, -1, 1);
        }
        if (sIdx < forestBytes.length) {
          mask.forest[dIdx] = clamp01(forestBytes[sIdx]! / 255);
        }
      }
    }
  } catch {
    return createEmptySculptMask(targetWidth, targetHeight);
  }
  return mask;
}

// --- Template Shaping Functions ---

/**
 * Returns an elevation shaping offset / base value for a given template at normalized (u, v) in [0, 1].
 */
function sampleTemplateMask(
  template: TerrainTemplateId,
  u: number,
  v: number,
  warpX: number,
  warpY: number,
): { bias: number; ridgeBoost: number } {
  const nx = (u - 0.5) * 2 + warpX * 0.22;
  const ny = (v - 0.5) * 2 + warpY * 0.22;
  const r = Math.sqrt(nx * nx + ny * ny);

  switch (template) {
    case 'island': {
      // Soft radial island falling off smoothly to deep sea at edges
      const falloff = 1 - smoothstep(0.28, 0.92, r);
      return { bias: falloff * 0.72 - 0.14, ridgeBoost: falloff * 0.45 };
    }
    case 'volcano-island': {
      const baseIsland = 1 - smoothstep(0.32, 0.9, r);
      const cone = Math.exp(-r * r * 7.5);
      // Small central caldera dip at the very apex
      const caldera = Math.exp(-r * r * 95) * 0.28;
      const volcanoShape = baseIsland * 0.55 + cone * 0.52 - caldera;
      return { bias: volcanoShape - 0.12, ridgeBoost: cone * 0.75 + baseIsland * 0.2 };
    }
    case 'continents': {
      // Gentle border margin so continents stay framed without awkward hard cuts
      const edgeDist = Math.min(u, 1 - u, v, 1 - v);
      const edgeFade = smoothstep(0.02, 0.14, edgeDist);
      return { bias: edgeFade * 0.28 - 0.08, ridgeBoost: edgeFade * 0.4 };
    }
    case 'archipelago': {
      // Soft wide vignette so islands cluster organically across the center
      const vignette = 1 - smoothstep(0.5, 1.08, r);
      // Diagonal arc chain preference
      const arc = Math.exp(-((ny + 0.35 * Math.sin(nx * 2.4)) ** 2) * 3.8);
      return { bias: vignette * 0.22 + arc * 0.16 - 0.18, ridgeBoost: 0.25 };
    }
    case 'peninsula': {
      // Landmass anchored along left/top-left edge jutting toward center-right
      const anchor = 1 - smoothstep(0.15, 0.95, u * 0.9 + Math.abs(v - 0.46) * 0.95 + warpX * 0.18);
      const neck = 1 - smoothstep(0.25, 0.8, Math.abs(v - 0.48 + warpY * 0.16));
      const rightFade = 1 - smoothstep(0.72, 0.96, u);
      const shape = Math.max(anchor, neck * rightFade * 0.78);
      return { bias: shape * 0.62 - 0.12, ridgeBoost: shape * 0.45 };
    }
    case 'inland-sea': {
      // Ringed landmass surrounding a central sea basin with a southern strait
      const outer = 1 - smoothstep(0.75, 1.08, Math.max(Math.abs(nx), Math.abs(ny)));
      const innerSea = 1 - smoothstep(0.2, 0.56, r);
      // Narrow strait opening toward bottom-left/south
      const strait =
        v > 0.5
          ? Math.exp(-((u - 0.5 + warpX * 0.12) ** 2) * 48) * smoothstep(0.45, 0.68, v)
          : 0;
      const ring = outer * 0.55 - innerSea * 0.62 - strait * 0.48;
      return { bias: ring + 0.1, ridgeBoost: Math.max(0, ring) * 0.55 };
    }
    case 'twin-continents': {
      // Two major landmasses left and right separated by a winding central ocean channel
      const westDist = Math.sqrt((nx + 0.56) ** 2 * 1.15 + ny ** 2 * 0.95);
      const eastDist = Math.sqrt((nx - 0.56) ** 2 * 1.15 + ny ** 2 * 0.95);
      const west = 1 - smoothstep(0.22, 0.68, westDist);
      const east = 1 - smoothstep(0.22, 0.68, eastDist);
      const strait = Math.exp(-((nx + warpY * 0.18) ** 2) * 14) * 0.28;
      const combined = Math.max(west, east) * 0.68 - strait;
      return { bias: combined - 0.1, ridgeBoost: Math.max(west, east) * 0.5 };
    }
  }
}

// --- Downhill River Tracing ---

function traceRivers(
  width: number,
  height: number,
  elevation: Float32Array,
  seaLevelNorm: number,
  riverSlider: number,
  seed: string,
): RiverPath[] {
  if (riverSlider <= 2) return [];
  const rng = createMulberry32(hashSeedString(`${seed}:rivers`));

  // Target river count scales from 1 to 14 based on slider
  const targetRivers = Math.max(1, Math.round((riverSlider / 100) * 14));
  const minSourceElev = seaLevelNorm + (1 - seaLevelNorm) * 0.42;

  // Collect high-elevation candidate source cells
  const candidates: Array<{ x: number; y: number; e: number }> = [];
  const step = 3;
  for (let y = 4; y < height - 4; y += step) {
    for (let x = 4; x < width - 4; x += step) {
      const e = elevation[y * width + x]!;
      if (e >= minSourceElev) {
        candidates.push({ x, y, e });
      }
    }
  }

  if (candidates.length === 0) return [];

  // Sort highest first, with subtle deterministic jitter so sources spread out
  candidates.sort((a, b) => b.e + (rng() - 0.5) * 0.08 - (a.e + (rng() - 0.5) * 0.08));

  const minSourceSpacing = Math.max(10, Math.min(width, height) * 0.11);
  const chosenSources: Array<{ x: number; y: number }> = [];
  const rivers: RiverPath[] = [];
  const riverOccupancy = new Uint8Array(width * height);

  const dirs: ReadonlyArray<readonly [number, number]> = [
    [-1, 0],
    [1, 0],
    [0, -1],
    [0, 1],
    [-1, -1],
    [1, -1],
    [-1, 1],
    [1, 1],
  ];

  for (const cand of candidates) {
    if (rivers.length >= targetRivers) break;
    const tooClose = chosenSources.some(
      (s) => Math.hypot(s.x - cand.x, s.y - cand.y) < minSourceSpacing,
    );
    if (tooClose) continue;

    let cx = cand.x;
    let cy = cand.y;
    const visited = new Set<number>();
    const rawPts: Array<{ x: number; y: number }> = [{ x: cx, y: cy }];
    visited.add(cy * width + cx);

    let reachedWaterOrJoin = false;
    const maxSteps = Math.round((width + height) * 0.8);

    for (let s = 0; s < maxSteps; s++) {
      const curIdx = cy * width + cx;
      const curE = elevation[curIdx]!;
      if (curE <= seaLevelNorm) {
        reachedWaterOrJoin = true;
        break;
      }

      let bestX = -1;
      let bestY = -1;
      let bestE = curE;

      for (const [dx, dy] of dirs) {
        const nx = cx + dx;
        const ny = cy + dy;
        if (nx < 1 || nx >= width - 1 || ny < 1 || ny >= height - 1) continue;
        const nIdx = ny * width + nx;
        if (visited.has(nIdx)) continue;
        const ne = elevation[nIdx]!;
        if (ne < bestE) {
          bestE = ne;
          bestX = nx;
          bestY = ny;
        }
      }

      // If stuck in a local basin, allow tiny gentle step toward lowest unvisited neighbor
      if (bestX === -1) {
        let lowestE = Infinity;
        for (const [dx, dy] of dirs) {
          const nx = cx + dx;
          const ny = cy + dy;
          if (nx < 1 || nx >= width - 1 || ny < 1 || ny >= height - 1) continue;
          const nIdx = ny * width + nx;
          if (visited.has(nIdx)) continue;
          const ne = elevation[nIdx]!;
          if (ne < lowestE) {
            lowestE = ne;
            bestX = nx;
            bestY = ny;
          }
        }
        if (bestX === -1 || lowestE > curE + 0.025) break;
      }

      cx = bestX;
      cy = bestY;
      const nextIdx = cy * width + cx;
      visited.add(nextIdx);
      rawPts.push({ x: cx, y: cy });

      if (riverOccupancy[nextIdx] === 1) {
        reachedWaterOrJoin = true;
        break;
      }
      if (elevation[nextIdx]! <= seaLevelNorm) {
        reachedWaterOrJoin = true;
        break;
      }
    }

    if (rawPts.length >= 6 && reachedWaterOrJoin) {
      chosenSources.push({ x: cand.x, y: cand.y });
      for (const pt of rawPts) {
        riverOccupancy[pt.y * width + pt.x] = 1;
      }
      // Smooth river points slightly with a 3-point moving average
      const total = rawPts.length;
      const smoothed: RiverPoint[] = rawPts.map((pt, idx) => {
        const prev = rawPts[Math.max(0, idx - 1)]!;
        const next = rawPts[Math.min(total - 1, idx + 1)]!;
        const sx = idx === 0 || idx === total - 1 ? pt.x : (prev.x + pt.x * 2 + next.x) * 0.25;
        const sy = idx === 0 || idx === total - 1 ? pt.y : (prev.y + pt.y * 2 + next.y) * 0.25;
        const progress = idx / Math.max(1, total - 1);
        return {
          x: (sx + 0.5) / width,
          y: (sy + 0.5) / height,
          width: 0.65 + progress * 1.65,
        };
      });
      rivers.push({ points: smoothed });
    }
  }

  return rivers;
}

// --- Core Terrain Generator ---

export function generateTerrainField(
  recipe: TerrainRecipe,
  sculptMask?: TerrainSculptMask | null,
): TerrainField {
  const orient = getOrientationMeta(recipe.orientation);
  const width = orient.gridWidth;
  const height = orient.gridHeight;
  const size = width * height;

  const baseNoise = createSimplexNoise2D(recipe.seed);
  const ridgeNoise = createSimplexNoise2D(`${recipe.seed}:ridges`);
  const moistureNoise = createSimplexNoise2D(`${recipe.seed}:moisture`);

  const roughnessNorm = clamp01(recipe.sliders.roughness / 100);
  const mountainsNorm = clamp01(recipe.sliders.mountains / 100);
  const moistureNorm = clamp01(recipe.sliders.moisture / 100);
  // Sea level maps 0..100 slider to ~0.22..0.72 elevation threshold
  const seaLevelNorm = 0.22 + clamp01(recipe.sliders.seaLevel / 100) * 0.5;

  const warpStrength = 0.25 + roughnessNorm * 0.85;
  const persistence = 0.42 + roughnessNorm * 0.24;
  const baseFreq =
    recipe.template === 'archipelago'
      ? 3.8
      : recipe.template === 'continents'
        ? 2.3
        : 2.7;

  const elevation = new Float32Array(size);
  const moisture = new Float32Array(size);
  const waterMask = new Uint8Array(size);

  const aspect = width / height;

  for (let y = 0; y < height; y++) {
    const v = y / Math.max(1, height - 1);
    const rowOffset = y * width;
    for (let x = 0; x < width; x++) {
      const u = x / Math.max(1, width - 1);
      const sx = (u - 0.5) * aspect * baseFreq;
      const sy = (v - 0.5) * baseFreq;

      // Domain warp offsets for template shaping
      const wx = baseNoise.fbm(sx * 0.7 + 3.1, sy * 0.7 + 1.4, 3, 2.0, 0.5);
      const wy = baseNoise.fbm(sx * 0.7 + 8.3, sy * 0.7 + 4.7, 3, 2.0, 0.5);

      const templateShape = sampleTemplateMask(recipe.template, u, v, wx, wy);

      // Base fractal landmass noise mapped to [0, 1]
      const fbmVal = baseNoise.warpedFbm(sx, sy, warpStrength, 5, 2.08, persistence);
      const baseElev = fbmVal * 0.5 + 0.5;

      // Ridged mountain chains
      const ridgeVal = ridgeNoise.ridged(sx * 1.45 + wx * 0.4, sy * 1.45 + wy * 0.4, 4, 2.15, 0.55);

      // Combine template + base fractal + mountains
      let e = baseElev * 0.62 + templateShape.bias + 0.16;

      // Apply mountains mostly where land or elevated regions exist
      const mountainWeight = mountainsNorm * (0.28 + templateShape.ridgeBoost * 0.55);
      const landFactor = smoothstep(seaLevelNorm - 0.08, seaLevelNorm + 0.18, e);
      e += ridgeVal * mountainWeight * (0.35 + landFactor * 0.85);

      // Blend user sculpt mask if provided
      let forestBoost = 0;
      if (sculptMask && sculptMask.width === width && sculptMask.height === height) {
        const idx = rowOffset + x;
        const elevDelta = sculptMask.elevation[idx]!;
        if (Math.abs(elevDelta) > 0.001) {
          // Modulate sculpt delta gently with fractal detail so carved/raised coasts stay organic
          const coastDetail = baseNoise.fbm(sx * 3.1, sy * 3.1, 3, 2.1, 0.55) * 0.09;
          e += elevDelta * 0.65 + coastDetail * Math.sign(elevDelta) * Math.abs(elevDelta);
        }
        forestBoost = sculptMask.forest[idx]!;
      }

      e = clamp01(e);
      const idx = rowOffset + x;
      elevation[idx] = e;
      waterMask[idx] = e <= seaLevelNorm ? 1 : 0;

      // Moisture field: fractal noise + slider bias + slight coastal humidity + sculpt forest boost
      const mNoise = moistureNoise.fbm(sx * 1.35 + 11.4, sy * 1.35 - 6.2, 4, 2.0, 0.52) * 0.5 + 0.5;
      const elevDryness = Math.max(0, e - 0.78) * 0.65;
      const m = clamp01(mNoise * 0.65 + (moistureNorm - 0.5) * 0.75 + 0.18 - elevDryness + forestBoost * 0.85);
      moisture[idx] = m;
    }
  }

  const rivers = traceRivers(
    width,
    height,
    elevation,
    seaLevelNorm,
    recipe.sliders.rivers,
    recipe.seed,
  );

  return {
    width,
    height,
    seaLevelNorm,
    elevation,
    moisture,
    waterMask,
    rivers,
  };
}

// --- Offline Cartography Renderer (5 Zero-AI Styles) ---

type Rgb = readonly [number, number, number];

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function lerpRgb(c1: Rgb, c2: Rgb, t: number): Rgb {
  const k = clamp01(t);
  return [
    Math.round(lerp(c1[0], c2[0], k)),
    Math.round(lerp(c1[1], c2[1], k)),
    Math.round(lerp(c1[2], c2[2], k)),
  ];
}

function computeCoastalDistance(
  width: number,
  height: number,
  waterMask: Uint8Array,
  maxSteps = 8,
): Uint8Array {
  const dist = new Uint8Array(width * height);
  dist.fill(255);
  const queue = new Int32Array(width * height);
  let head = 0;
  let tail = 0;

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const idx = y * width + x;
      if (waterMask[idx] === 0) {
        dist[idx] = 0;
        queue[tail++] = idx;
      }
    }
  }

  while (head < tail) {
    const idx = queue[head++]!;
    const d = dist[idx]!;
    if (d >= maxSteps) continue;
    const x = idx % width;
    const y = (idx - x) / width;

    const neighbors: Array<[number, number]> = [
      [x - 1, y],
      [x + 1, y],
      [x, y - 1],
      [x, y + 1],
    ];
    for (const [nx, ny] of neighbors) {
      if (nx < 0 || nx >= width || ny < 0 || ny >= height) continue;
      const nIdx = ny * width + nx;
      if (dist[nIdx]! > d + 1) {
        dist[nIdx] = d + 1;
        queue[tail++] = nIdx;
      }
    }
  }

  return dist;
}

function sampleStyleColor(
  style: TerrainStyleId,
  elev: number,
  sea: number,
  moist: number,
  hillShade: number,
  coastDist: number,
  isCoastEdge: boolean,
  grain: number,
): Rgb {
  const isWater = elev <= sea;
  const landRel = isWater ? 0 : clamp01((elev - sea) / Math.max(0.05, 1 - sea));
  const waterRel = isWater ? clamp01(elev / Math.max(0.05, sea)) : 1;

  switch (style) {
    case 'parchment-ink': {
      if (isCoastEdge) return [61, 43, 31]; // crisp sepia coastline
      if (isWater) {
        const baseWater: Rgb = [212, 198, 172];
        const shallowWater: Rgb = [225, 214, 191];
        let col = lerpRgb(baseWater, shallowWater, waterRel * 0.75);
        // Subtle coastal ripple lines at distance 2 and 5
        if (coastDist === 2 || coastDist === 5) {
          col = lerpRgb(col, [120, 96, 72], coastDist === 2 ? 0.32 : 0.16);
        }
        return [
          clamp(col[0] + grain, 0, 255),
          clamp(col[1] + grain, 0, 255),
          clamp(col[2] + grain, 0, 255),
        ];
      }
      const vellumLow: Rgb = [239, 228, 205];
      const vellumMid: Rgb = [228, 213, 184];
      const vellumHigh: Rgb = [208, 189, 158];
      let col =
        landRel < 0.55
          ? lerpRgb(vellumLow, vellumMid, landRel / 0.55)
          : lerpRgb(vellumMid, vellumHigh, (landRel - 0.55) / 0.45);
      // Soft sage tint for lush forests
      if (moist > 0.58 && landRel > 0.06 && landRel < 0.65) {
        col = lerpRgb(col, [196, 199, 165], (moist - 0.58) * 0.85);
      }
      const shadeShift = (hillShade - 0.5) * 26 + grain;
      return [
        clamp(Math.round(col[0] + shadeShift), 0, 255),
        clamp(Math.round(col[1] + shadeShift), 0, 255),
        clamp(Math.round(col[2] + shadeShift), 0, 255),
      ];
    }

    case 'biome-atlas': {
      if (isCoastEdge) return [42, 74, 92];
      if (isWater) {
        const abyss: Rgb = [24, 62, 92];
        const deep: Rgb = [42, 99, 134];
        const shelf: Rgb = [76, 145, 174];
        const shallows: Rgb = [129, 188, 204];
        if (waterRel < 0.45) return lerpRgb(abyss, deep, waterRel / 0.45);
        if (waterRel < 0.82) return lerpRgb(deep, shelf, (waterRel - 0.45) / 0.37);
        return lerpRgb(shelf, shallows, (waterRel - 0.82) / 0.18);
      }

      let col: Rgb;
      if (landRel < 0.055) {
        // Sandy beach
        col = [219, 204, 162];
      } else if (landRel > 0.78) {
        // Snow peaks
        col = lerpRgb([184, 188, 192], [244, 246, 248], (landRel - 0.78) / 0.22);
      } else if (landRel > 0.56) {
        // Highlands & rocky slopes
        col = lerpRgb([138, 132, 114], [156, 149, 140], (landRel - 0.56) / 0.22);
      } else {
        // Biome blend by moisture: arid desert -> plains -> forest -> deep forest
        if (moist < 0.3) {
          col = lerpRgb([208, 182, 132], [176, 174, 122], moist / 0.3);
        } else if (moist < 0.58) {
          col = lerpRgb([155, 177, 114], [105, 146, 86], (moist - 0.3) / 0.28);
        } else {
          col = lerpRgb([105, 146, 86], [62, 107, 68], (moist - 0.58) / 0.42);
        }
      }

      const shade = (hillShade - 0.5) * 44;
      return [
        clamp(Math.round(col[0] + shade), 0, 255),
        clamp(Math.round(col[1] + shade), 0, 255),
        clamp(Math.round(col[2] + shade), 0, 255),
      ];
    }

    case 'bw-line-art': {
      if (isCoastEdge) return [24, 22, 20];
      if (isWater) {
        // Clean paper white with coastal ink ripple hatching
        if (coastDist === 2 || coastDist === 4 || coastDist === 6) {
          return coastDist === 2 ? [115, 110, 104] : [188, 184, 178];
        }
        return [244, 242, 237];
      }
      // Strict monochrome paper with subtle contour shading
      const paper: Rgb = [252, 250, 246];
      const shade = (hillShade - 0.5) * 20;
      const v = clamp(Math.round(paper[0] + shade - landRel * 10), 210, 255);
      return [v, v - 1, v - 3];
    }

    case 'topographic': {
      if (isCoastEdge) return [36, 56, 68];
      if (isWater) {
        const band = Math.floor(waterRel * 5) / 5;
        const base = lerpRgb([41, 82, 108], [136, 184, 204], band);
        const isContour = Math.abs((waterRel * 5) % 1) < 0.08;
        return isContour ? lerpRgb(base, [28, 52, 68], 0.35) : base;
      }
      const steps = 8;
      const scaled = landRel * steps;
      const frac = scaled - Math.floor(scaled);
      const isContourLine = frac < 0.1;
      const hypsoLow: Rgb = [184, 204, 152];
      const hypsoMid: Rgb = [224, 214, 168];
      const hypsoHigh: Rgb = [176, 138, 106];
      const hypsoPeak: Rgb = [235, 228, 220];
      let col: Rgb;
      if (landRel < 0.35) col = lerpRgb(hypsoLow, hypsoMid, landRel / 0.35);
      else if (landRel < 0.78) col = lerpRgb(hypsoMid, hypsoHigh, (landRel - 0.35) / 0.43);
      else col = lerpRgb(hypsoHigh, hypsoPeak, (landRel - 0.78) / 0.22);

      if (isContourLine) {
        return lerpRgb(col, [64, 52, 42], 0.48);
      }
      const shade = (hillShade - 0.5) * 18;
      return [
        clamp(Math.round(col[0] + shade), 0, 255),
        clamp(Math.round(col[1] + shade), 0, 255),
        clamp(Math.round(col[2] + shade), 0, 255),
      ];
    }

    case 'tactical-blueprint': {
      if (isCoastEdge) return [125, 211, 252]; // crisp cyan coastline
      if (isWater) {
        const deep: Rgb = [13, 25, 42];
        const shallow: Rgb = [20, 42, 66];
        let col = lerpRgb(deep, shallow, waterRel);
        if (coastDist === 3) {
          col = lerpRgb(col, [56, 189, 248], 0.22);
        }
        return col;
      }
      const scaled = landRel * 6;
      const isContour = scaled - Math.floor(scaled) < 0.09;
      const landLow: Rgb = [23, 46, 70];
      const landHigh: Rgb = [42, 78, 108];
      const col = lerpRgb(landLow, landHigh, landRel);
      if (isContour) {
        return lerpRgb(col, [125, 211, 252], 0.42);
      }
      return col;
    }
  }
}

export interface RenderTerrainOptions {
  /** Reuse an offscreen grid canvas to avoid allocations during slider drags */
  scratchCanvas?: HTMLCanvasElement | null;
}

export function renderTerrainToCanvas(
  targetCanvas: HTMLCanvasElement,
  field: TerrainField,
  style: TerrainStyleId,
  seed: string,
  options?: RenderTerrainOptions,
): void {
  const ctx = targetCanvas.getContext('2d');
  if (!ctx) return;

  const { width, height, elevation, moisture, waterMask, seaLevelNorm, rivers } = field;
  const coastDist = computeCoastalDistance(width, height, waterMask, 7);

  const offscreen = options?.scratchCanvas ?? document.createElement('canvas');
  if (offscreen.width !== width) offscreen.width = width;
  if (offscreen.height !== height) offscreen.height = height;
  const offCtx = offscreen.getContext('2d');
  if (!offCtx) return;

  const imgData = offCtx.createImageData(width, height);
  const data = imgData.data;
  const grainRng = createMulberry32(hashSeedString(`${seed}:grain`));

  for (let y = 0; y < height; y++) {
    const row = y * width;
    for (let x = 0; x < width; x++) {
      const idx = row + x;
      const e = elevation[idx]!;
      const m = moisture[idx]!;
      const isWater = waterMask[idx] === 1;

      // Detect crisp coastline (land pixel touching water)
      let isCoastEdge = false;
      if (!isWater) {
        if (
          (x > 0 && waterMask[idx - 1] === 1) ||
          (x < width - 1 && waterMask[idx + 1] === 1) ||
          (y > 0 && waterMask[idx - width] === 1) ||
          (y < height - 1 && waterMask[idx + width] === 1)
        ) {
          isCoastEdge = true;
        }
      }

      // Directional NW hillshade
      const eL = elevation[row + Math.max(0, x - 1)]!;
      const eR = elevation[row + Math.min(width - 1, x + 1)]!;
      const eU = elevation[Math.max(0, y - 1) * width + x]!;
      const eD = elevation[Math.min(height - 1, y + 1) * width + x]!;
      const slopeX = (eR - eL) * 4.5;
      const slopeY = (eD - eU) * 4.5;
      const hillShade = clamp01(0.52 - slopeX * 0.55 - slopeY * 0.55);

      const grain = (grainRng() - 0.5) * 9;
      const rgb = sampleStyleColor(
        style,
        e,
        seaLevelNorm,
        m,
        hillShade,
        coastDist[idx]!,
        isCoastEdge,
        grain,
      );

      const p = idx * 4;
      data[p] = rgb[0];
      data[p + 1] = rgb[1];
      data[p + 2] = rgb[2];
      data[p + 3] = 255;
    }
  }

  offCtx.putImageData(imgData, 0, 0);

  const outW = targetCanvas.width;
  const outH = targetCanvas.height;
  ctx.save();
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.clearRect(0, 0, outW, outH);
  ctx.drawImage(offscreen, 0, 0, outW, outH);

  const scaleUnit = Math.min(outW, outH) / 1000;

  // 1. Tactical Blueprint Grid Overlay
  if (style === 'tactical-blueprint') {
    const gridSpacing = Math.max(32, Math.round(outW / 16));
    ctx.strokeStyle = 'rgba(56, 189, 248, 0.14)';
    ctx.lineWidth = Math.max(1, scaleUnit);
    ctx.beginPath();
    for (let gx = gridSpacing; gx < outW; gx += gridSpacing) {
      ctx.moveTo(gx, 0);
      ctx.lineTo(gx, outH);
    }
    for (let gy = gridSpacing; gy < outH; gy += gridSpacing) {
      ctx.moveTo(0, gy);
      ctx.lineTo(outW, gy);
    }
    ctx.stroke();
  }

  // 2. Smooth Vector Rivers
  if (rivers.length > 0) {
    const riverColor =
      style === 'parchment-ink'
        ? 'rgba(72, 92, 108, 0.72)'
        : style === 'biome-atlas'
          ? 'rgba(56, 134, 178, 0.88)'
          : style === 'bw-line-art'
            ? 'rgba(32, 30, 28, 0.85)'
            : style === 'topographic'
              ? 'rgba(42, 114, 158, 0.86)'
              : 'rgba(56, 189, 248, 0.85)';

    ctx.strokeStyle = riverColor;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    for (const river of rivers) {
      if (river.points.length < 2) continue;
      for (let i = 1; i < river.points.length; i++) {
        const p0 = river.points[i - 1]!;
        const p1 = river.points[i]!;
        ctx.beginPath();
        ctx.lineWidth = Math.max(1.1, p1.width * 1.9 * scaleUnit);
        ctx.moveTo(p0.x * outW, p0.y * outH);
        ctx.lineTo(p1.x * outW, p1.y * outH);
        ctx.stroke();
      }
    }
  }

  // 3. Illustrated Mountain Peaks & Forest Clusters (Parchment, B&W, subtle Biome)
  if (style === 'parchment-ink' || style === 'bw-line-art' || style === 'biome-atlas') {
    const symbolRng = createMulberry32(hashSeedString(`${seed}:symbols`));
    const mtnStroke =
      style === 'parchment-ink'
        ? 'rgba(66, 46, 32, 0.78)'
        : style === 'bw-line-art'
          ? 'rgba(28, 25, 23, 0.88)'
          : 'rgba(62, 58, 52, 0.34)';
    const mtnShade =
      style === 'parchment-ink'
        ? 'rgba(92, 68, 46, 0.22)'
        : style === 'bw-line-art'
          ? 'rgba(28, 25, 23, 0.16)'
          : 'rgba(255, 255, 255, 0.22)';
    const treeStroke =
      style === 'parchment-ink'
        ? 'rgba(78, 86, 56, 0.56)'
        : style === 'bw-line-art'
          ? 'rgba(38, 35, 32, 0.6)'
          : 'rgba(42, 78, 46, 0.3)';

    const stepX = Math.max(5, Math.round(width / 46));
    const stepY = Math.max(5, Math.round(height / 32));

    for (let gy = stepY; gy < height - stepY; gy += stepY) {
      for (let gx = stepX; gx < width - stepX; gx += stepX) {
        const jx = clamp(gx + Math.round((symbolRng() - 0.5) * stepX * 0.7), 1, width - 2);
        const jy = clamp(gy + Math.round((symbolRng() - 0.5) * stepY * 0.7), 1, height - 2);
        const idx = jy * width + jx;
        if (waterMask[idx] === 1) continue;

        const landRel = (elevation[idx]! - seaLevelNorm) / Math.max(0.05, 1 - seaLevelNorm);
        const moist = moisture[idx]!;
        const px = ((jx + 0.5) / width) * outW;
        const py = ((jy + 0.5) / height) * outH;

        if (landRel > 0.54) {
          // Draw crisp cartographic mountain chevron
          const size = (7 + (landRel - 0.54) * 18) * scaleUnit;
          ctx.beginPath();
          ctx.moveTo(px - size, py + size * 0.55);
          ctx.lineTo(px, py - size * 0.7);
          ctx.lineTo(px + size, py + size * 0.55);
          ctx.strokeStyle = mtnStroke;
          ctx.lineWidth = Math.max(1, 1.35 * scaleUnit);
          ctx.stroke();

          // Right-slope shadow fill
          ctx.beginPath();
          ctx.moveTo(px, py - size * 0.7);
          ctx.lineTo(px + size * 0.2, py + size * 0.55);
          ctx.lineTo(px + size, py + size * 0.55);
          ctx.closePath();
          ctx.fillStyle = mtnShade;
          ctx.fill();
        } else if (landRel > 0.08 && landRel < 0.48 && moist > 0.58 && symbolRng() > 0.25) {
          // Draw soft cartographic tree canopy arcs
          const r = (3.4 + symbolRng() * 2.2) * scaleUnit;
          ctx.strokeStyle = treeStroke;
          ctx.lineWidth = Math.max(0.9, 1.15 * scaleUnit);
          ctx.beginPath();
          ctx.arc(px, py, r, Math.PI * 0.9, Math.PI * 2.1);
          ctx.stroke();
          ctx.beginPath();
          ctx.arc(px + r * 0.9, py + r * 0.25, r * 0.82, Math.PI * 0.9, Math.PI * 2.1);
          ctx.stroke();
        }
      }
    }
  }

  ctx.restore();
}

export async function bakeTerrainToBlob(
  recipe: TerrainRecipe,
  sculptMask?: TerrainSculptMask | null,
): Promise<{ blob: Blob; width: number; height: number }> {
  const orient = getOrientationMeta(recipe.orientation);
  const field = generateTerrainField(recipe, sculptMask);

  const canvas = document.createElement('canvas');
  canvas.width = orient.bakeWidth;
  canvas.height = orient.bakeHeight;
  renderTerrainToCanvas(canvas, field, recipe.style, recipe.seed);

  const blob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(
      (b) => {
        if (b) resolve(b);
        else reject(new Error('Failed to bake terrain canvas to PNG image.'));
      },
      'image/png',
    );
  });

  return {
    blob,
    width: orient.bakeWidth,
    height: orient.bakeHeight,
  };
}

// --- app_kv Persistence for Terrain Recipes (Zero Schema Migration) ---

export function terrainRecipeKvKey(mapId: string): string {
  return `map_terrain_recipe:${mapId}`;
}

export async function saveMapTerrainRecipe(mapId: string, recipe: TerrainRecipe): Promise<void> {
  const payload = JSON.stringify(recipe);
  await dbClient.exec(
    `INSERT INTO app_kv (key, value, updated_at)
     VALUES (?, ?, ?)
     ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at;`,
    [terrainRecipeKvKey(mapId), payload, Date.now()],
  );
}

export async function loadMapTerrainRecipe(mapId: string): Promise<TerrainRecipe | null> {
  const rows = await dbClient.query(
    'SELECT value FROM app_kv WHERE key = ? LIMIT 1;',
    [terrainRecipeKvKey(mapId)],
  );
  const raw = rows[0]?.['value'];
  if (typeof raw !== 'string' || !raw.trim()) return null;
  try {
    const parsed = JSON.parse(raw) as Partial<TerrainRecipe>;
    if (
      parsed.version !== 1 ||
      typeof parsed.seed !== 'string' ||
      !parsed.template ||
      !parsed.style ||
      !parsed.orientation ||
      !parsed.sliders
    ) {
      return null;
    }
    return {
      version: 1,
      seed: parsed.seed,
      template: parsed.template,
      orientation: parsed.orientation,
      style: parsed.style,
      sliders: {
        seaLevel: clamp(Number(parsed.sliders.seaLevel ?? 48), 0, 100),
        roughness: clamp(Number(parsed.sliders.roughness ?? 55), 0, 100),
        mountains: clamp(Number(parsed.sliders.mountains ?? 50), 0, 100),
        moisture: clamp(Number(parsed.sliders.moisture ?? 55), 0, 100),
        rivers: clamp(Number(parsed.sliders.rivers ?? 50), 0, 100),
      },
      sculptMask: parsed.sculptMask ?? null,
    };
  } catch {
    return null;
  }
}

export async function deleteMapTerrainRecipe(mapId: string): Promise<void> {
  await dbClient.exec('DELETE FROM app_kv WHERE key = ?;', [terrainRecipeKvKey(mapId)]);
}
