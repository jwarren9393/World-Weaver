import { dbClient } from '../../core/db';
import { createMulberry32, createSimplexNoise2D, hashSeedString } from './proceduralNoise';
import type { CityRecipe, CityStyleId, CityTemplateId } from './proceduralCity';

export type MapGeneratorKind = 'terrain' | 'city';

export type ProceduralMapRecipe = TerrainRecipe | CityRecipe;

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

export type SculptBrushEdge = 'soft' | 'hard';

export interface TerrainRegionBounds {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

export const DEFAULT_REGION_BOUNDS: Readonly<TerrainRegionBounds> = {
  x0: 0,
  y0: 0,
  x1: 1,
  y1: 1,
};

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
  generatorKind?: 'terrain';
  seed: string;
  template: TerrainTemplateId;
  orientation: TerrainOrientationId;
  style: TerrainStyleId;
  sliders: TerrainSliders;
  sculptMask?: SerializedSculptMask | null;
  regionBounds?: TerrainRegionBounds;
  parentMapId?: string | null;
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
  previewWidth: number;
  previewHeight: number;
  bakeWidth: number;
  bakeHeight: number;
}

export const TERRAIN_ORIENTATIONS: readonly TerrainOrientationMeta[] = [
  {
    id: 'landscape',
    label: 'Landscape',
    gridWidth: 256,
    gridHeight: 160,
    previewWidth: 1024,
    previewHeight: 640,
    bakeWidth: 2048,
    bakeHeight: 1280,
  },
  {
    id: 'square',
    label: 'Square',
    gridWidth: 224,
    gridHeight: 224,
    previewWidth: 896,
    previewHeight: 896,
    bakeWidth: 2048,
    bakeHeight: 2048,
  },
  {
    id: 'portrait',
    label: 'Portrait',
    gridWidth: 192,
    gridHeight: 256,
    previewWidth: 768,
    previewHeight: 1024,
    bakeWidth: 1536,
    bakeHeight: 2048,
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
    generatorKind: 'terrain',
    seed: overrides?.seed ?? '421907',
    template: overrides?.template ?? 'continents',
    orientation: overrides?.orientation ?? 'landscape',
    style: overrides?.style ?? 'parchment-ink',
    sliders: {
      ...DEFAULT_TERRAIN_SLIDERS,
      ...(overrides?.sliders ?? {}),
    },
    sculptMask: overrides?.sculptMask ?? null,
    ...(overrides?.regionBounds ? { regionBounds: normalizeRegionBounds(overrides.regionBounds) } : {}),
    ...(overrides?.parentMapId !== undefined ? { parentMapId: overrides.parentMapId } : {}),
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

function clampFinite(raw: unknown, min: number, max: number, fallback: number): number {
  if (typeof raw !== 'number' && typeof raw !== 'string') return fallback;
  if (typeof raw === 'string' && raw.trim() === '') return fallback;
  const n = Number(raw);
  return Number.isFinite(n) ? clamp(n, min, max) : fallback;
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = clamp01((x - edge0) / (edge1 - edge0));
  return t * t * (3 - 2 * t);
}

// --- Region Bounds & Scale Helpers ---

export function normalizeRegionBounds(
  bounds?: Partial<TerrainRegionBounds> | null,
): TerrainRegionBounds {
  if (!bounds) return { ...DEFAULT_REGION_BOUNDS };
  const rawX0 = typeof bounds.x0 === 'number' && Number.isFinite(bounds.x0) ? bounds.x0 : 0;
  const rawY0 = typeof bounds.y0 === 'number' && Number.isFinite(bounds.y0) ? bounds.y0 : 0;
  const rawX1 = typeof bounds.x1 === 'number' && Number.isFinite(bounds.x1) ? bounds.x1 : 1;
  const rawY1 = typeof bounds.y1 === 'number' && Number.isFinite(bounds.y1) ? bounds.y1 : 1;

  const x0 = clamp01(Math.min(rawX0, rawX1));
  const y0 = clamp01(Math.min(rawY0, rawY1));
  const x1 = clamp01(Math.max(rawX0, rawX1));
  const y1 = clamp01(Math.max(rawY0, rawY1));

  if (x1 - x0 < 0.005 || y1 - y0 < 0.005) {
    return { ...DEFAULT_REGION_BOUNDS };
  }
  return { x0, y0, x1, y1 };
}

export function composeRegionBounds(
  parentBounds: TerrainRegionBounds | null | undefined,
  cropRect: TerrainRegionBounds,
): TerrainRegionBounds {
  const p = normalizeRegionBounds(parentBounds);
  const c = normalizeRegionBounds(cropRect);
  const pw = p.x1 - p.x0;
  const ph = p.y1 - p.y0;
  return normalizeRegionBounds({
    x0: p.x0 + c.x0 * pw,
    y0: p.y0 + c.y0 * ph,
    x1: p.x0 + c.x1 * pw,
    y1: p.y0 + c.y1 * ph,
  });
}

export function isFullRegionBounds(bounds?: TerrainRegionBounds | null): boolean {
  if (!bounds) return true;
  const n = normalizeRegionBounds(bounds);
  return (
    Math.abs(n.x0) < 1e-4 &&
    Math.abs(n.y0) < 1e-4 &&
    Math.abs(n.x1 - 1) < 1e-4 &&
    Math.abs(n.y1 - 1) < 1e-4
  );
}

export function getDefaultScaleForTemplate(template: TerrainTemplateId): {
  scaleValue: number;
  scaleUnits: string;
} {
  switch (template) {
    case 'continents':
    case 'twin-continents':
    case 'inland-sea':
      return { scaleValue: 2000, scaleUnits: 'mi' };
    case 'peninsula':
      return { scaleValue: 1000, scaleUnits: 'mi' };
    case 'archipelago':
      return { scaleValue: 600, scaleUnits: 'mi' };
    case 'island':
    case 'volcano-island':
      return { scaleValue: 400, scaleUnits: 'mi' };
  }
}

/**
 * Non-linear quadratic brush size curve: maps slider [0..100] to [1.2..36] grid cells,
 * giving fine-grained precision in the lower half for small bays, straits & lone peaks.
 */
export function brushSliderToGridCells(sliderVal: number): number {
  const t = clamp01(sliderVal / 100);
  return Number((1.2 + t * t * 34.8).toFixed(2));
}

export function brushCellsToRadiusNorm(cells: number, gridMinDim = 160): number {
  return Math.max(1.0, cells) / Math.max(1, gridMinDim);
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
 * Mutates the sculpt mask in-place with a smooth or hard radial brush.
 * Coordinates `normX`, `normY` are in [0, 1]; `radiusNorm` is relative to min(width, height).
 */
export function applySculptBrush(
  mask: TerrainSculptMask,
  normX: number,
  normY: number,
  brush: SculptBrushId,
  radiusNorm: number,
  strength = 0.24,
  edge: SculptBrushEdge = 'soft',
): void {
  const cx = clamp01(normX) * (mask.width - 1);
  const cy = clamp01(normY) * (mask.height - 1);
  const radiusPx = Math.max(1.0, radiusNorm * Math.min(mask.width, mask.height));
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
      const falloff =
        edge === 'hard'
          ? distRatio <= 0.72
            ? 1
            : 1 - smoothstep(0.72, 1.0, distRatio)
          : (1 - distRatio * distRatio) ** 2;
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
        const sharpFalloff =
          edge === 'hard'
            ? distRatio <= 0.45
              ? 1
              : (1 - (distRatio - 0.45) / 0.55) ** 1.4
            : (1 - distRatio) ** 2.2;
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

export function sampleSculptMaskBilinear(
  mask: TerrainSculptMask,
  localU: number,
  localV: number,
): { elevDelta: number; forestBoost: number } {
  const w = mask.width;
  const h = mask.height;
  if (w <= 0 || h <= 0) return { elevDelta: 0, forestBoost: 0 };

  const fx = clamp01(localU) * (w - 1);
  const fy = clamp01(localV) * (h - 1);
  const x0 = Math.floor(fx);
  const y0 = Math.floor(fy);
  const x1 = Math.min(w - 1, x0 + 1);
  const y1 = Math.min(h - 1, y0 + 1);
  const tx = fx - x0;
  const ty = fy - y0;

  const i00 = y0 * w + x0;
  const i10 = y0 * w + x1;
  const i01 = y1 * w + x0;
  const i11 = y1 * w + x1;

  const e0 = mask.elevation[i00]! * (1 - tx) + mask.elevation[i10]! * tx;
  const e1 = mask.elevation[i01]! * (1 - tx) + mask.elevation[i11]! * tx;
  const f0 = mask.forest[i00]! * (1 - tx) + mask.forest[i10]! * tx;
  const f1 = mask.forest[i01]! * (1 - tx) + mask.forest[i11]! * tx;

  return {
    elevDelta: e0 * (1 - ty) + e1 * ty,
    forestBoost: f0 * (1 - ty) + f1 * ty,
  };
}

export function cropSculptMask(
  mask: TerrainSculptMask | null | undefined,
  cropRect: TerrainRegionBounds,
  targetWidth: number,
  targetHeight: number,
): TerrainSculptMask {
  const safeW = Number.isFinite(targetWidth) ? Math.max(1, Math.min(4096, Math.round(targetWidth))) : 1;
  const safeH = Number.isFinite(targetHeight) ? Math.max(1, Math.min(4096, Math.round(targetHeight))) : 1;
  const out = createEmptySculptMask(safeW, safeH);
  if (
    !mask ||
    mask.width <= 0 ||
    mask.height <= 0 ||
    mask.elevation.length < mask.width * mask.height ||
    mask.forest.length < mask.width * mask.height ||
    !hasSculptMaskEdits(mask)
  ) {
    return out;
  }
  const c = normalizeRegionBounds(cropRect);
  const spanX = c.x1 - c.x0;
  const spanY = c.y1 - c.y0;
  if (!Number.isFinite(spanX) || !Number.isFinite(spanY) || spanX <= 0 || spanY <= 0) {
    return out;
  }
  for (let y = 0; y < safeH; y++) {
    const v = c.y0 + (y / Math.max(1, safeH - 1)) * spanY;
    const row = y * safeW;
    for (let x = 0; x < safeW; x++) {
      const u = c.x0 + (x / Math.max(1, safeW - 1)) * spanX;
      const sample = sampleSculptMaskBilinear(mask, u, v);
      out.elevation[row + x] = Number.isFinite(sample.elevDelta) ? sample.elevDelta : 0;
      out.forest[row + x] = Number.isFinite(sample.forestBoost) ? sample.forestBoost : 0;
    }
  }
  return out;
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
  const nx = (u - 0.5) * 2 + warpX * 0.16;
  const ny = (v - 0.5) * 2 + warpY * 0.16;
  const r = Math.sqrt(nx * nx + ny * ny);

  switch (template) {
    case 'island': {
      // Clear single central landmass with generous open ocean margin
      const falloff = 1 - smoothstep(0.26, 0.78, r);
      return { bias: falloff * 0.86 - 0.24, ridgeBoost: falloff * 0.45 };
    }
    case 'volcano-island': {
      // Unmistakable circular/oval island with one dramatic central peak/caldera
      const ovR = Math.sqrt((nx * 0.94) ** 2 + (ny * 1.06) ** 2);
      const baseIsland = 1 - smoothstep(0.24, 0.68, ovR);
      const cone = Math.exp(-ovR * ovR * 9.5);
      const caldera = Math.exp(-ovR * ovR * 115) * 0.28;
      const volcanoShape = baseIsland * 0.68 + cone * 0.58 - caldera;
      return { bias: volcanoShape - 0.22, ridgeBoost: cone * 0.85 + baseIsland * 0.15 };
    }
    case 'continents': {
      // 3 distinct separated continental masses framed by broad oceans
      const nw = 1 - smoothstep(0.18, 0.58, Math.hypot((nx + 0.58) * 1.0, (ny + 0.24) * 1.15));
      const ne = 1 - smoothstep(0.16, 0.52, Math.hypot((nx - 0.62) * 1.05, (ny + 0.28) * 1.2));
      const south = 1 - smoothstep(0.18, 0.56, Math.hypot((nx - 0.08) * 0.92, (ny - 0.56) * 1.3));
      const mass = Math.max(nw, ne, south);
      return { bias: mass * 0.84 - 0.26, ridgeBoost: mass * 0.5 };
    }
    case 'archipelago': {
      // Crisp scattered island chain across broad open ocean
      const chain1 = Math.exp(-((ny + 0.34 * Math.sin(nx * 2.8)) ** 2) * 7.5);
      const chain2 = Math.exp(-((nx - 0.22 * Math.cos(ny * 2.5)) ** 2) * 9.5) * 0.55;
      const margin = 1 - smoothstep(0.56, 0.98, r);
      const clusters = Math.max(chain1, chain2) * margin;
      return { bias: clusters * 0.56 - 0.28, ridgeBoost: clusters * 0.32 };
    }
    case 'peninsula': {
      // Clear mainland anchoring the west/left edge jutting into open water on the east
      const mainland = 1 - smoothstep(0.08, 0.54, u + warpX * 0.06);
      const armDist = Math.abs(v - 0.48 + Math.sin(u * 3.1) * 0.08 + warpY * 0.07);
      const armWidth = 1 - smoothstep(0.1, 0.34, armDist);
      const armReach = 1 - smoothstep(0.58, 0.82, u);
      const headland = 1 - smoothstep(0.08, 0.28, Math.hypot((u - 0.66) * 1.4, (v - 0.47) * 1.7));
      const shape = Math.max(mainland * 0.96, armWidth * armReach * 0.86, headland * 0.82);
      return { bias: shape * 0.84 - 0.24, ridgeBoost: shape * 0.42 };
    }
    case 'inland-sea': {
      // Unmistakable ring of surrounding land enclosing a clear central sea/basin
      const outer = 1 - smoothstep(0.76, 1.06, Math.max(Math.abs(nx), Math.abs(ny)));
      const innerSea = 1 - smoothstep(0.24, 0.54, Math.hypot(nx * 0.95, ny * 1.08));
      // Narrow southern strait opening out to the bottom edge
      const strait =
        v > 0.55
          ? Math.exp(-((u - 0.5 + warpX * 0.07) ** 2) * 58) * smoothstep(0.54, 0.72, v)
          : 0;
      const ring = outer * 0.88 - innerSea * 0.98 - strait * 0.72;
      return { bias: ring - 0.08, ridgeBoost: Math.max(0, ring) * 0.52 };
    }
    case 'twin-continents': {
      // Two large landmasses clearly split down the center by a wide navigable strait
      const westDist = Math.hypot((nx + 0.62) * 1.08, ny * 0.86);
      const eastDist = Math.hypot((nx - 0.62) * 1.08, ny * 0.86);
      const west = 1 - smoothstep(0.2, 0.62, westDist);
      const east = 1 - smoothstep(0.2, 0.62, eastDist);
      const strait = Math.exp(-((nx + warpY * 0.1) ** 2) * 18) * 0.62;
      const combined = Math.max(west, east) * 0.9 - strait;
      return { bias: combined - 0.22, ridgeBoost: Math.max(west, east) * 0.48 };
    }
    default: {
      // Safe fallback matching 'island' for unknown template IDs
      const falloff = 1 - smoothstep(0.26, 0.78, r);
      return { bias: falloff * 0.86 - 0.24, ridgeBoost: falloff * 0.45 };
    }
  }
}

// --- Downhill River Tracing ---

function computeDistanceToWater(
  width: number,
  height: number,
  waterMask: Uint8Array,
): Uint16Array {
  const size = width * height;
  const dist = new Uint16Array(size);
  dist.fill(65535);
  const queue = new Int32Array(size);
  let head = 0;
  let tail = 0;

  for (let i = 0; i < size; i++) {
    if (waterMask[i] === 1) {
      dist[i] = 0;
      queue[tail++] = i;
    }
  }

  while (head < tail) {
    const idx = queue[head++]!;
    const d = dist[idx]!;
    const x = idx % width;
    const y = (idx - x) / width;

    if (x > 0 && dist[idx - 1]! > d + 1) {
      dist[idx - 1] = d + 1;
      queue[tail++] = idx - 1;
    }
    if (x < width - 1 && dist[idx + 1]! > d + 1) {
      dist[idx + 1] = d + 1;
      queue[tail++] = idx + 1;
    }
    if (y > 0 && dist[idx - width]! > d + 1) {
      dist[idx - width] = d + 1;
      queue[tail++] = idx - width;
    }
    if (y < height - 1 && dist[idx + width]! > d + 1) {
      dist[idx + width] = d + 1;
      queue[tail++] = idx + width;
    }
  }

  return dist;
}

function chaikinSmoothPoints(
  pts: Array<{ x: number; y: number }>,
  iterations = 2,
): Array<{ x: number; y: number }> {
  let current = pts;
  for (let iter = 0; iter < iterations; iter++) {
    if (current.length < 3) break;
    const next: Array<{ x: number; y: number }> = [current[0]!];
    for (let i = 0; i < current.length - 1; i++) {
      const p0 = current[i]!;
      const p1 = current[i + 1]!;
      next.push({ x: p0.x * 0.75 + p1.x * 0.25, y: p0.y * 0.75 + p1.y * 0.25 });
      next.push({ x: p0.x * 0.25 + p1.x * 0.75, y: p0.y * 0.25 + p1.y * 0.75 });
    }
    next.push(current[current.length - 1]!);
    current = next;
  }
  return current;
}

function traceRivers(
  width: number,
  height: number,
  elevation: Float32Array,
  waterMask: Uint8Array,
  seaLevelNorm: number,
  riverSlider: number,
  seed: string,
): RiverPath[] {
  if (riverSlider <= 2) return [];
  const rng = createMulberry32(hashSeedString(`${seed}:rivers`));
  const tieNoise = createSimplexNoise2D(`${seed}:river-tie`);
  const distToWater = computeDistanceToWater(width, height, waterMask);

  // Target river count scales from 1 to 12 based on slider
  const targetRivers = Math.max(1, Math.round((riverSlider / 100) * 12));
  const minSourceElev = seaLevelNorm + (1 - seaLevelNorm) * 0.44;

  // Collect high-elevation candidate source cells
  const candidates: Array<{ x: number; y: number; e: number }> = [];
  const step = 3;
  for (let y = 4; y < height - 4; y += step) {
    for (let x = 4; x < width - 4; x += step) {
      const idx = y * width + x;
      if (waterMask[idx] === 1) continue;
      const e = elevation[idx]!;
      if (e >= minSourceElev && distToWater[idx]! >= 8) {
        candidates.push({ x, y, e });
      }
    }
  }

  if (candidates.length === 0) return [];

  // Sort highest first, with deterministic precomputed jitter so sources spread naturally
  const scoredCandidates = candidates.map((c) => ({
    c,
    score: c.e + (rng() - 0.5) * 0.09,
  }));
  scoredCandidates.sort((a, b) => b.score - a.score);
  candidates.length = 0;
  for (const item of scoredCandidates) {
    candidates.push(item.c);
  }

  const minSourceSpacing = Math.max(14, Math.min(width, height) * 0.13);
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

  // Tiny deterministic elevation tie-breaker + coastal distance bias so rivers follow valleys downhill
  const effectiveElev = (x: number, y: number): number => {
    const idx = y * width + x;
    const e = elevation[idx]!;
    const tie = tieNoise.noise2D(x * 0.085, y * 0.085) * 0.0022;
    const coastBias = distToWater[idx]! * 0.0024;
    return e + tie + coastBias;
  };

  for (const cand of candidates) {
    if (rivers.length >= targetRivers) break;
    const tooClose = chosenSources.some(
      (s) => Math.hypot(s.x - cand.x, s.y - cand.y) < minSourceSpacing,
    );
    if (tooClose) continue;

    let cx = cand.x;
    let cy = cand.y;
    let prevDx = 0;
    let prevDy = 0;
    const visited = new Set<number>();
    const rawPts: Array<{ x: number; y: number }> = [{ x: cx, y: cy }];
    visited.add(cy * width + cx);

    let reachedWaterOrJoin = false;
    const maxSteps = Math.round((width + height) * 0.72);

    for (let s = 0; s < maxSteps; s++) {
      const curIdx = cy * width + cx;
      const curElev = elevation[curIdx]!;
      if (waterMask[curIdx] === 1 || curElev <= seaLevelNorm) {
        reachedWaterOrJoin = true;
        break;
      }

      const curEff = effectiveElev(cx, cy);
      let bestX = -1;
      let bestY = -1;
      let bestScore = Infinity;

      for (const [dx, dy] of dirs) {
        const nx = cx + dx;
        const ny = cy + dy;
        if (nx < 1 || nx >= width - 1 || ny < 1 || ny >= height - 1) continue;
        const nIdx = ny * width + nx;
        if (visited.has(nIdx)) continue;

        const nextElev = elevation[nIdx]!;
        const isTerminal = waterMask[nIdx] === 1 || riverOccupancy[nIdx] === 1;

        // Strictly non-increasing actual elevation prevents rivers from climbing uphill and curling into loops
        if (!isTerminal && nextElev > curElev + 0.0001) continue;

        // Forward-direction momentum tie-breaking (discourages sharp reversals)
        let momentumBias = 0;
        if (prevDx !== 0 || prevDy !== 0) {
          const prevLen = Math.hypot(prevDx, prevDy);
          const nextLen = Math.hypot(dx, dy);
          const dot = (prevDx * dx + prevDy * dy) / (prevLen * nextLen);
          if (dot < -0.5) continue;
          momentumBias = -dot * 0.0028;
        }

        const score = isTerminal
          ? -10 + momentumBias
          : effectiveElev(nx, ny) + momentumBias;

        if (score < bestScore && (isTerminal || score < curEff + 0.003)) {
          bestScore = score;
          bestX = nx;
          bestY = ny;
        }
      }

      // Cleanly terminate at basin edge / local minimum instead of wandering flat plateaus
      if (bestX === -1) break;

      prevDx = bestX - cx;
      prevDy = bestY - cy;
      cx = bestX;
      cy = bestY;
      const nextIdx = cy * width + cx;
      visited.add(nextIdx);
      rawPts.push({ x: cx, y: cy });

      if (riverOccupancy[nextIdx] === 1 || waterMask[nextIdx] === 1 || elevation[nextIdx]! <= seaLevelNorm) {
        reachedWaterOrJoin = true;
        break;
      }
    }

    // Discard short, stuck, or overly curled stub rivers so orphan lines never clutter the map
    const netDisp = Math.hypot(
      rawPts[rawPts.length - 1]!.x - rawPts[0]!.x,
      rawPts[rawPts.length - 1]!.y - rawPts[0]!.y,
    );
    const straightnessRatio = netDisp / Math.max(1, rawPts.length - 1);
    if (rawPts.length >= 10 && reachedWaterOrJoin && straightnessRatio >= 0.28) {
      chosenSources.push({ x: cand.x, y: cand.y });
      for (const pt of rawPts) {
        riverOccupancy[pt.y * width + pt.x] = 1;
      }

      // Gentle organic perpendicular meandering in flat lowlands (zero hairpin loops)
      const smoothBase = chaikinSmoothPoints(
        rawPts.map((pt) => ({ x: pt.x + 0.5, y: pt.y + 0.5 })),
        2,
      );
      const meanderPhase = rng() * Math.PI * 2;
      const meandered = smoothBase.map((pt, idx) => {
        if (idx === 0 || idx === smoothBase.length - 1) return pt;
        const progress = idx / Math.max(1, smoothBase.length - 1);
        const prev = smoothBase[idx - 1]!;
        const next = smoothBase[idx + 1]!;
        const tx = next.x - prev.x;
        const ty = next.y - prev.y;
        const tLen = Math.hypot(tx, ty);
        if (tLen < 1e-4) return pt;

        // Perpendicular unit vector
        const nx = -ty / tLen;
        const ny = tx / tLen;

        // Dampen meander near source & mouth, amplify gently across flat lowlands
        const gx = Math.max(0, Math.min(width - 1, Math.round(pt.x)));
        const gy = Math.max(0, Math.min(height - 1, Math.round(pt.y)));
        const elev = elevation[gy * width + gx] ?? seaLevelNorm;
        const landRel = clamp01((elev - seaLevelNorm) / Math.max(0.08, 1 - seaLevelNorm));
        const flatness = clamp01(1 - landRel * 1.45);
        const endFade = Math.sin(progress * Math.PI);
        const amp = (0.35 + flatness * 1.25) * endFade;

        const wave = Math.sin(progress * Math.PI * 3.5 + meanderPhase) * 0.55;
        const nVal = tieNoise.noise2D(pt.x * 0.14 + 5.1, pt.y * 0.14 - 3.4) * 0.45;
        const offset = (wave + nVal) * amp;
        return {
          x: Math.max(0.5, Math.min(width - 0.5, pt.x + nx * offset)),
          y: Math.max(0.5, Math.min(height - 0.5, pt.y + ny * offset)),
        };
      });

      const rawSmoothPts = chaikinSmoothPoints(meandered, 2);
      // Deduplicate consecutive near-identical points (e.g. near clamped map edges)
      const smoothPts: Array<{ x: number; y: number }> = [];
      for (const pt of rawSmoothPts) {
        const prev = smoothPts[smoothPts.length - 1];
        if (!prev || Math.hypot(pt.x - prev.x, pt.y - prev.y) > 0.05) {
          smoothPts.push(pt);
        }
      }
      const total = smoothPts.length;
      const points: RiverPoint[] = smoothPts.map((pt, idx) => {
        const progress = idx / Math.max(1, total - 1);
        // Smooth eased taper: narrow headwaters -> wider river mouth/delta
        const eased = Math.pow(progress, 1.32);
        return {
          x: clamp01(pt.x / width),
          y: clamp01(pt.y / height),
          width: 0.36 + eased * 1.98,
        };
      });
      rivers.push({ points });
    }
  }

  return rivers;
}

// --- Core Terrain Generator ---

export interface GenerateTerrainOptions {
  /** Skip expensive river tracing during active sculpt brush drags */
  skipRivers?: boolean;
  /** Override output grid width for crisp preview or high-res bake */
  targetWidth?: number;
  /** Override output grid height for crisp preview or high-res bake */
  targetHeight?: number;
  /** Normalized [0..1] world-space sub-region bounds to sample */
  regionBounds?: TerrainRegionBounds;
  /** Reuse precomputed base-grid river paths when evaluating high-res fields */
  precomputedRivers?: RiverPath[];
}

export function generateTerrainField(
  recipe: TerrainRecipe,
  sculptMask?: TerrainSculptMask | null,
  options?: GenerateTerrainOptions,
): TerrainField {
  const orient = getOrientationMeta(recipe.orientation);
  const width = Math.max(8, Math.round(options?.targetWidth ?? orient.gridWidth));
  const height = Math.max(8, Math.round(options?.targetHeight ?? orient.gridHeight));
  const size = width * height;
  const bounds = normalizeRegionBounds(options?.regionBounds ?? recipe.regionBounds);
  const spanU = bounds.x1 - bounds.x0;
  const spanV = bounds.y1 - bounds.y0;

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

  const aspect = orient.gridWidth / orient.gridHeight;
  const exactMaskMatch =
    Boolean(sculptMask) && sculptMask!.width === width && sculptMask!.height === height;

  for (let y = 0; y < height; y++) {
    const localV = y / Math.max(1, height - 1);
    const v = bounds.y0 + localV * spanV;
    const rowOffset = y * width;
    for (let x = 0; x < width; x++) {
      const localU = x / Math.max(1, width - 1);
      const u = bounds.x0 + localU * spanU;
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

      // Combine template + base fractal so interior land sits in rolling plains, not pegged at 1.0
      const rawMacro = baseElev * 0.42 + templateShape.bias * 0.62 + 0.2;
      let e = rawMacro;

      // Compress high interior landmass gently above sea level so plains have breathing room
      if (e > seaLevelNorm) {
        const above = e - seaLevelNorm;
        e = seaLevelNorm + Math.pow(above, 1.32) * 0.72;
      }

      // High-frequency coastline FBM octave for crisp coves, barrier islets & jagged peninsulas
      const coastBand = Math.exp(-Math.pow((e - seaLevelNorm) / 0.11, 2));
      if (coastBand > 0.02) {
        const detail = baseNoise.coastDetail(sx * 6.5 + 19.7, sy * 6.5 - 13.4);
        e += detail * coastBand * (0.022 + roughnessNorm * 0.032);
      }

      // Apply mountains as distinct narrow spines/ranges above the plains
      const mountainRidge = Math.pow(clamp01(ridgeVal), 1.9);
      const mountainWeight = mountainsNorm * (0.28 + templateShape.ridgeBoost * 0.48);
      const landFactor = smoothstep(seaLevelNorm - 0.02, seaLevelNorm + 0.14, e);
      e += mountainRidge * mountainWeight * (0.1 + landFactor * 0.9);

      // Blend user sculpt mask if provided (direct at base grid, bilinear at high-res)
      let forestBoost = 0;
      if (sculptMask) {
        let elevDelta = 0;
        if (exactMaskMatch) {
          const idx = rowOffset + x;
          elevDelta = sculptMask.elevation[idx]!;
          forestBoost = sculptMask.forest[idx]!;
        } else {
          const sampled = sampleSculptMaskBilinear(sculptMask, localU, localV);
          elevDelta = sampled.elevDelta;
          forestBoost = sampled.forestBoost;
        }
        if (Math.abs(elevDelta) > 0.001) {
          // Modulate sculpt delta gently with fractal detail so carved/raised coasts stay organic
          const coastDetail = baseNoise.fbm(sx * 3.1, sy * 3.1, 3, 2.1, 0.55) * 0.09;
          e += elevDelta * 0.65 + coastDetail * Math.sign(elevDelta) * Math.abs(elevDelta);
        }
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

  const rivers = options?.precomputedRivers
    ? options.precomputedRivers
    : options?.skipRivers
      ? []
      : traceRivers(
          width,
          height,
          elevation,
          waterMask,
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
  coastBandUnit = 1,
): Rgb {
  const isWater = elev <= sea;
  const landRel = isWater ? 0 : clamp01((elev - sea) / Math.max(0.05, 1 - sea));
  const waterRel = isWater ? clamp01(elev / Math.max(0.05, sea)) : 1;
  const r2 = 2 * coastBandUnit;
  const r3 = 3 * coastBandUnit;
  const r4 = 4 * coastBandUnit;
  const r5 = 5 * coastBandUnit;
  const r6 = 6 * coastBandUnit;

  switch (style) {
    case 'parchment-ink': {
      if (isCoastEdge) return [61, 43, 31]; // crisp sepia coastline
      if (isWater) {
        const baseWater: Rgb = [212, 198, 172];
        const shallowWater: Rgb = [225, 214, 191];
        let col = lerpRgb(baseWater, shallowWater, waterRel * 0.75);
        // Subtle coastal ripple lines scaled to resolution
        if (coastDist === r2 || coastDist === r5) {
          col = lerpRgb(col, [120, 96, 72], coastDist === r2 ? 0.32 : 0.16);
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
        if (coastDist === r2 || coastDist === r4 || coastDist === r6) {
          return coastDist === r2 ? [115, 110, 104] : [188, 184, 178];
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
        if (coastDist === r3) {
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

    default: {
      // Safe fallback matching parchment-ink for unknown style IDs
      if (isCoastEdge) return [61, 43, 31];
      if (isWater) return [212, 198, 172];
      const shadeShift = (hillShade - 0.5) * 26 + grain;
      return [
        clamp(Math.round(228 + shadeShift), 0, 255),
        clamp(Math.round(213 + shadeShift), 0, 255),
        clamp(Math.round(184 + shadeShift), 0, 255),
      ];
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
  const resScale = Math.max(1, width / 256);
  const coastBandUnit = Math.max(1, Math.round(resScale));
  const coastDist = computeCoastalDistance(
    width,
    height,
    waterMask,
    Math.min(48, Math.max(7, Math.round(7 * resScale))),
  );

  const outW = targetCanvas.width;
  const outH = targetCanvas.height;
  const directRaster = width === outW && height === outH;

  const offscreen = directRaster
    ? targetCanvas
    : (options?.scratchCanvas ?? document.createElement('canvas'));
  if (!directRaster) {
    if (offscreen.width !== width) offscreen.width = width;
    if (offscreen.height !== height) offscreen.height = height;
  }
  const rasterCtx = directRaster ? ctx : offscreen.getContext('2d');
  if (!rasterCtx) return;

  const imgData = rasterCtx.createImageData(width, height);
  const data = imgData.data;
  const grainRng = createMulberry32(hashSeedString(`${seed}:grain`));
  const slopeGain = 4.5 * resScale;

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

      // Directional NW hillshade (scaled to resolution so high-res bakes stay crisp)
      const eL = elevation[row + Math.max(0, x - 1)]!;
      const eR = elevation[row + Math.min(width - 1, x + 1)]!;
      const eU = elevation[Math.max(0, y - 1) * width + x]!;
      const eD = elevation[Math.min(height - 1, y + 1) * width + x]!;
      const slopeX = (eR - eL) * slopeGain;
      const slopeY = (eD - eU) * slopeGain;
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
        coastBandUnit,
      );

      const p = idx * 4;
      data[p] = rgb[0];
      data[p + 1] = rgb[1];
      data[p + 2] = rgb[2];
      data[p + 3] = 255;
    }
  }

  rasterCtx.putImageData(imgData, 0, 0);

  ctx.save();
  if (!directRaster) {
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.clearRect(0, 0, outW, outH);
    ctx.drawImage(offscreen, 0, 0, outW, outH);
  }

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

  // 2. Smooth Sub-Pixel Vector Coastline Contour (marching-squares segments)
  const coastColor =
    style === 'parchment-ink'
      ? 'rgba(56, 40, 28, 0.82)'
      : style === 'biome-atlas'
        ? 'rgba(34, 64, 80, 0.78)'
        : style === 'bw-line-art'
          ? 'rgba(24, 22, 20, 0.92)'
          : style === 'topographic'
            ? 'rgba(34, 54, 66, 0.82)'
            : 'rgba(125, 211, 252, 0.9)';
  ctx.strokeStyle = coastColor;
  ctx.lineWidth = Math.max(1.0, 1.45 * scaleUnit);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.beginPath();

  const interpEdge = (e0: number, e1: number): number => {
    const denom = e1 - e0;
    if (Math.abs(denom) < 1e-6) return 0.5;
    return clamp01((seaLevelNorm - e0) / denom);
  };
  const cellScaleX = outW / width;
  const cellScaleY = outH / height;

  for (let y = 0; y < height - 1; y++) {
    const row0 = y * width;
    const row1 = (y + 1) * width;
    for (let x = 0; x < width - 1; x++) {
      const eTL = elevation[row0 + x]!;
      const eTR = elevation[row0 + x + 1]!;
      const eBR = elevation[row1 + x + 1]!;
      const eBL = elevation[row1 + x]!;
      const bTL = eTL > seaLevelNorm ? 8 : 0;
      const bTR = eTR > seaLevelNorm ? 4 : 0;
      const bBR = eBR > seaLevelNorm ? 2 : 0;
      const bBL = eBL > seaLevelNorm ? 1 : 0;
      const code = bTL | bTR | bBR | bBL;
      if (code === 0 || code === 15) continue;

      const top = [x + 0.5 + interpEdge(eTL, eTR), y + 0.5] as const;
      const right = [x + 1.5, y + 0.5 + interpEdge(eTR, eBR)] as const;
      const bottom = [x + 0.5 + interpEdge(eBL, eBR), y + 1.5] as const;
      const left = [x + 0.5, y + 0.5 + interpEdge(eTL, eBL)] as const;

      const seg = (a: readonly [number, number], b: readonly [number, number]) => {
        ctx.moveTo(a[0] * cellScaleX, a[1] * cellScaleY);
        ctx.lineTo(b[0] * cellScaleX, b[1] * cellScaleY);
      };

      switch (code) {
        case 1:
        case 14:
          seg(left, bottom);
          break;
        case 2:
        case 13:
          seg(bottom, right);
          break;
        case 3:
        case 12:
          seg(left, right);
          break;
        case 4:
        case 11:
          seg(top, right);
          break;
        case 5:
          seg(left, top);
          seg(bottom, right);
          break;
        case 6:
        case 9:
          seg(top, bottom);
          break;
        case 7:
        case 8:
          seg(left, top);
          break;
        case 10:
          seg(top, right);
          seg(left, bottom);
          break;
      }
    }
  }
  ctx.stroke();

  // 3. Smooth Quadratic-Bézier Tapered Vector Rivers
  if (rivers.length > 0) {
    const riverColor =
      style === 'parchment-ink'
        ? 'rgba(91, 118, 136, 0.78)' // muted slate-blue #5b7688
        : style === 'biome-atlas'
          ? 'rgba(42, 116, 162, 0.9)'
          : style === 'bw-line-art'
            ? 'rgba(30, 28, 26, 0.85)'
            : style === 'topographic'
              ? 'rgba(42, 114, 158, 0.88)'
              : 'rgba(56, 189, 248, 0.86)';

    ctx.strokeStyle = riverColor;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    for (const river of rivers) {
      const pts = river.points;
      if (pts.length < 3) continue;
      for (let i = 1; i < pts.length - 1; i++) {
        const pPrev = pts[i - 1]!;
        const pCurr = pts[i]!;
        const pNext = pts[i + 1]!;
        const sx = ((pPrev.x + pCurr.x) * 0.5) * outW;
        const sy = ((pPrev.y + pCurr.y) * 0.5) * outH;
        const ex = ((pCurr.x + pNext.x) * 0.5) * outW;
        const ey = ((pCurr.y + pNext.y) * 0.5) * outH;
        ctx.beginPath();
        ctx.lineWidth = Math.max(0.85, pCurr.width * 1.65 * scaleUnit);
        ctx.moveTo(sx, sy);
        ctx.quadraticCurveTo(pCurr.x * outW, pCurr.y * outH, ex, ey);
        ctx.stroke();
      }
    }
  }

  // 4. Jittered Poisson-Style Illustrated Mountain Spines & Forest Clusters
  if (style === 'parchment-ink' || style === 'bw-line-art' || style === 'biome-atlas') {
    const symbolRng = createMulberry32(hashSeedString(`${seed}:symbols`));
    const mtnStroke =
      style === 'parchment-ink'
        ? 'rgba(66, 46, 32, 0.8)'
        : style === 'bw-line-art'
          ? 'rgba(28, 25, 23, 0.9)'
          : 'rgba(58, 54, 48, 0.36)';
    const mtnShade =
      style === 'parchment-ink'
        ? 'rgba(92, 68, 46, 0.24)'
        : style === 'bw-line-art'
          ? 'rgba(28, 25, 23, 0.18)'
          : 'rgba(255, 255, 255, 0.22)';
    const treeStroke =
      style === 'parchment-ink'
        ? 'rgba(72, 86, 52, 0.54)'
        : style === 'bw-line-art'
          ? 'rgba(38, 35, 32, 0.58)'
          : 'rgba(38, 76, 44, 0.3)';

    const mtnPlaced: Array<{ x: number; y: number }> = [];
    const treePlaced: Array<{ x: number; y: number }> = [];
    const mtnMinSpacing = Math.max(14, 24 * scaleUnit);
    const treeMinSpacing = Math.max(12, 20 * scaleUnit);

    // Collect land candidates and shuffle deterministically so placement never looks like a grid
    const mtnCandidates: Array<{ x: number; y: number; landRel: number }> = [];
    const treeCandidates: Array<{ x: number; y: number; moist: number }> = [];

    const symStep = Math.max(2, Math.round(2 * resScale));
    for (let y = symStep; y < height - symStep; y += symStep) {
      for (let x = symStep; x < width - symStep; x += symStep) {
        const idx = y * width + x;
        if (waterMask[idx] === 1) continue;
        const landRel = (elevation[idx]! - seaLevelNorm) / Math.max(0.05, 1 - seaLevelNorm);
        const moist = moisture[idx]!;
        const jx = ((x + 0.5 + (symbolRng() - 0.5) * 1.8) / width) * outW;
        const jy = ((y + 0.5 + (symbolRng() - 0.5) * 1.8) / height) * outH;
        // Raised threshold leaves generous plains & coastal valleys open for borders/pins
        if (landRel > 0.6) {
          mtnCandidates.push({ x: jx, y: jy, landRel });
        } else if (landRel > 0.08 && landRel < 0.46 && moist > 0.6) {
          treeCandidates.push({ x: jx, y: jy, moist });
        }
      }
    }

    // Draw highest peaks first (natural overlapping cartography order)
    mtnCandidates.sort((a, b) => a.y - b.y);
    for (const c of mtnCandidates) {
      const tooClose = mtnPlaced.some(
        (p) => Math.hypot(p.x - c.x, p.y - c.y) < mtnMinSpacing * (0.8 + symbolRng() * 0.3),
      );
      if (tooClose) continue;
      mtnPlaced.push({ x: c.x, y: c.y });

      const variant = Math.floor(symbolRng() * 4);
      const scale = (8.5 + (c.landRel - 0.6) * 20) * scaleUnit * (0.85 + symbolRng() * 0.32);
      const widthMult = variant === 0 ? 1.15 : variant === 1 ? 0.92 : variant === 2 ? 1.32 : 1.04;
      const apexOffset = (variant === 0 ? -0.14 : variant === 1 ? 0.16 : variant === 2 ? -0.06 : 0.09) * scale;
      const w = scale * widthMult;
      const h = scale * (0.72 + (variant % 2) * 0.18);
      const apexX = c.x + apexOffset;
      const apexY = c.y - h;
      const baseY = c.y + h * 0.52;

      // Right-slope shadow fill
      ctx.beginPath();
      ctx.moveTo(apexX, apexY);
      ctx.lineTo(apexX + w * 0.14, baseY);
      ctx.lineTo(c.x + w, baseY);
      ctx.closePath();
      ctx.fillStyle = mtnShade;
      ctx.fill();

      // Asymmetric hand-drawn ridge silhouette
      ctx.beginPath();
      ctx.moveTo(c.x - w, baseY);
      ctx.quadraticCurveTo(apexX - w * 0.35, c.y + h * 0.02, apexX, apexY);
      ctx.quadraticCurveTo(apexX + w * 0.38, c.y + h * 0.05, c.x + w, baseY);
      ctx.strokeStyle = mtnStroke;
      ctx.lineWidth = Math.max(1, 1.35 * scaleUnit);
      ctx.stroke();

      // Subtle central ridge & shadow hatching strokes
      ctx.beginPath();
      ctx.moveTo(apexX, apexY);
      ctx.lineTo(apexX - w * 0.06, c.y - h * 0.08);
      ctx.lineTo(apexX + w * 0.14, baseY - h * 0.02);
      ctx.lineWidth = Math.max(0.7, 0.9 * scaleUnit);
      ctx.stroke();

      if (style === 'parchment-ink' || style === 'bw-line-art') {
        ctx.beginPath();
        ctx.moveTo(apexX + w * 0.22, apexY + h * 0.58);
        ctx.lineTo(apexX + w * 0.52, baseY - h * 0.08);
        ctx.moveTo(apexX + w * 0.42, apexY + h * 0.85);
        ctx.lineTo(apexX + w * 0.72, baseY - h * 0.05);
        ctx.lineWidth = Math.max(0.6, 0.7 * scaleUnit);
        ctx.stroke();
      }
    }

    // Shuffle tree candidates for natural woodland pockets
    for (let i = treeCandidates.length - 1; i > 0; i--) {
      const j = Math.floor(symbolRng() * (i + 1));
      const tmp = treeCandidates[i]!;
      treeCandidates[i] = treeCandidates[j]!;
      treeCandidates[j] = tmp;
    }

    for (const c of treeCandidates) {
      if (symbolRng() > 0.62) continue;
      const tooClose = treePlaced.some(
        (p) => Math.hypot(p.x - c.x, p.y - c.y) < treeMinSpacing * (0.85 + symbolRng() * 0.3),
      );
      if (tooClose) continue;
      treePlaced.push({ x: c.x, y: c.y });

      const count = 2 + Math.floor(symbolRng() * 2);
      ctx.strokeStyle = treeStroke;
      ctx.lineWidth = Math.max(0.85, 1.05 * scaleUnit);
      for (let t = 0; t < count; t++) {
        const ox = (t === 0 ? 0 : (symbolRng() - 0.5) * 9) * scaleUnit;
        const oy = (t === 0 ? 0 : (symbolRng() - 0.5) * 5) * scaleUnit;
        const r = (2.8 + symbolRng() * 2.1) * scaleUnit;
        ctx.beginPath();
        ctx.arc(c.x + ox, c.y + oy, r, Math.PI * 0.92, Math.PI * 2.08);
        ctx.stroke();
      }
    }
  }

  ctx.restore();
}

export async function bakeTerrainToBlob(
  recipe: TerrainRecipe,
  sculptMask?: TerrainSculptMask | null,
  options?: { precomputedRivers?: RiverPath[] },
): Promise<{ blob: Blob; width: number; height: number }> {
  const orient = getOrientationMeta(recipe.orientation);
  // Trace rivers on the lightweight base grid, then evaluate crisp per-pixel noise at full bake resolution
  const baseRivers =
    options?.precomputedRivers ??
    (recipe.sliders.rivers > 2 ? generateTerrainField(recipe, sculptMask).rivers : []);
  const field = generateTerrainField(recipe, sculptMask, {
    targetWidth: orient.bakeWidth,
    targetHeight: orient.bakeHeight,
    precomputedRivers: baseRivers,
  });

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

export async function saveProceduralMapRecipe(
  mapId: string,
  recipe: ProceduralMapRecipe,
): Promise<void> {
  const payload = JSON.stringify(recipe);
  await dbClient.exec(
    `INSERT INTO app_kv (key, value, updated_at)
     VALUES (?, ?, ?)
     ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at;`,
    [terrainRecipeKvKey(mapId), payload, Date.now()],
  );
}

export async function saveMapTerrainRecipe(mapId: string, recipe: TerrainRecipe): Promise<void> {
  return saveProceduralMapRecipe(mapId, recipe);
}

export function getRecipeGeneratorKind(
  recipe: ProceduralMapRecipe | null | undefined,
): MapGeneratorKind {
  if (!recipe) return 'terrain';
  if (recipe.generatorKind === 'city') return 'city';
  return 'terrain';
}

export function parseProceduralMapRecipe(raw: string): ProceduralMapRecipe | null {
  try {
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    if (
      parsed['version'] !== 1 ||
      typeof parsed['seed'] !== 'string' ||
      typeof parsed['template'] !== 'string' ||
      typeof parsed['style'] !== 'string' ||
      typeof parsed['orientation'] !== 'string' ||
      !parsed['sliders'] ||
      typeof parsed['sliders'] !== 'object'
    ) {
      return null;
    }

    const sliders = parsed['sliders'] as Record<string, unknown>;
    const kind = parsed['generatorKind'];
    const rawOrientation = parsed['orientation'] as string;
    const validOrientation = TERRAIN_ORIENTATIONS.some((o) => o.id === rawOrientation)
      ? (rawOrientation as TerrainOrientationId)
      : 'landscape';

    if (kind === 'city') {
      const validCityTemplates: readonly CityTemplateId[] = [
        'coastal-city',
        'river-city',
        'grid-metro',
        'island-city',
      ];
      const validCityStyles: readonly CityStyleId[] = [
        'clean-roadmap',
        'dark-metro',
        'blueprint-urban',
      ];
      const rawTemplate = parsed['template'] as string;
      const rawStyle = parsed['style'] as string;
      const validCityTemplate: CityTemplateId = validCityTemplates.includes(
        rawTemplate as CityTemplateId,
      )
        ? (rawTemplate as CityTemplateId)
        : validCityTemplates[0]!;
      const validCityStyle: CityStyleId = validCityStyles.includes(rawStyle as CityStyleId)
        ? (rawStyle as CityStyleId)
        : validCityStyles[0]!;
      const rawHighway = sliders['highways'];
      return {
        version: 1,
        generatorKind: 'city',
        seed: parsed['seed'],
        template: validCityTemplate,
        orientation: validOrientation,
        style: validCityStyle,
        sliders: {
          density: clampFinite(sliders['density'], 0, 100, 58),
          gridRegularity: clampFinite(sliders['gridRegularity'], 0, 100, 72),
          waterfront: clampFinite(sliders['waterfront'], 0, 100, 50),
          greenSpace: clampFinite(sliders['greenSpace'], 0, 100, 38),
          ...(rawHighway !== undefined && Number.isFinite(Number(rawHighway))
            ? { highways: clampFinite(rawHighway, 0, 100, 50) }
            : {}),
        },
      };
    }

    if (kind !== undefined && kind !== 'terrain') {
      // Unknown generatorKind (including legacy 'sector' removed in v0.10.4) -> degrade gracefully.
      return null;
    }

    const rawTemplate = parsed['template'] as string;
    const rawStyle = parsed['style'] as string;
    const validTerrainTemplate = TERRAIN_TEMPLATES.some((t) => t.id === rawTemplate)
      ? (rawTemplate as TerrainTemplateId)
      : TERRAIN_TEMPLATES[0]!.id;
    const validTerrainStyle = TERRAIN_STYLES.some((s) => s.id === rawStyle)
      ? (rawStyle as TerrainStyleId)
      : TERRAIN_STYLES[0]!.id;

    // Legacy v0.8.x recipes omit generatorKind -> default to 'terrain'
    return {
      version: 1,
      generatorKind: 'terrain',
      seed: parsed['seed'],
      template: validTerrainTemplate,
      orientation: validOrientation,
      style: validTerrainStyle,
      sliders: {
        seaLevel: clampFinite(sliders['seaLevel'], 0, 100, 48),
        roughness: clampFinite(sliders['roughness'], 0, 100, 55),
        mountains: clampFinite(sliders['mountains'], 0, 100, 50),
        moisture: clampFinite(sliders['moisture'], 0, 100, 55),
        rivers: clampFinite(sliders['rivers'], 0, 100, 50),
      },
      sculptMask: (parsed['sculptMask'] as SerializedSculptMask | null | undefined) ?? null,
      ...(parsed['regionBounds']
        ? { regionBounds: normalizeRegionBounds(parsed['regionBounds'] as Partial<TerrainRegionBounds>) }
        : {}),
      ...(typeof parsed['parentMapId'] === 'string' || parsed['parentMapId'] === null
        ? { parentMapId: parsed['parentMapId'] }
        : {}),
    };
  } catch {
    return null;
  }
}

export async function loadProceduralMapRecipe(mapId: string): Promise<ProceduralMapRecipe | null> {
  const rows = await dbClient.query(
    'SELECT value FROM app_kv WHERE key = ? LIMIT 1;',
    [terrainRecipeKvKey(mapId)],
  );
  const raw = rows[0]?.['value'];
  if (typeof raw !== 'string' || !raw.trim()) return null;
  return parseProceduralMapRecipe(raw);
}

export async function loadMapTerrainRecipe(mapId: string): Promise<TerrainRecipe | null> {
  const recipe = await loadProceduralMapRecipe(mapId);
  if (!recipe || getRecipeGeneratorKind(recipe) !== 'terrain') return null;
  return recipe as TerrainRecipe;
}

export async function deleteMapTerrainRecipe(mapId: string): Promise<void> {
  await dbClient.exec('DELETE FROM app_kv WHERE key = ?;', [terrainRecipeKvKey(mapId)]);
}
