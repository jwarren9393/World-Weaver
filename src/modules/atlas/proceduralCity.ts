/**
 * Deterministic Offline Procedural Modern City Grid Generator.
 * Pure TypeScript + native <canvas> — zero external dependencies, zero AI.
 */

import { createMulberry32, createSimplexNoise2D, hashSeedString } from './proceduralNoise';
import { getOrientationMeta, type TerrainOrientationId } from './proceduralTerrain';

export type CityTemplateId = 'coastal-city' | 'river-city' | 'grid-metro' | 'island-city';

export type CityStyleId = 'clean-roadmap' | 'dark-metro' | 'blueprint-urban';

export interface CitySliders {
  density: number; // 0..100
  gridRegularity: number; // 0..100
  waterfront: number; // 0..100
  greenSpace: number; // 0..100
  highways: number; // 0..100
}

export interface CityRecipe {
  version: 1;
  generatorKind: 'city';
  seed: string;
  template: CityTemplateId;
  orientation: TerrainOrientationId;
  style: CityStyleId;
  sliders: CitySliders;
}

export interface CityPoint {
  x: number; // normalized 0..1
  y: number; // normalized 0..1
}

export type CityPolygon = CityPoint[];

export interface CityRoadSegment {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  kind: 'highway' | 'arterial' | 'street';
  isBridge: boolean;
}

export interface CityBlock {
  polygon: CityPolygon;
  isPark: boolean;
  buildings: CityPolygon[];
}

export interface CityRiverPath {
  points: CityPoint[];
  halfWidth: number; // normalized width relative to min dimension
}

export interface CityDistrictInfo {
  id: string;
  index: number;
  cx: number;
  cy: number;
  angle: number;
  blockScale: number;
  polygon: CityPolygon; // clipped to [0, 1] x [0, 1]
  isCore: boolean;
}

export interface CityHighwayPath {
  id: string;
  points: CityPoint[]; // smooth Catmull-Rom spline points
  isLoop: boolean; // closed beltway loop
  isCShape: boolean; // coastal C-shaped beltway snapped to corridor junctions
}

export interface CityLayout {
  width: number;
  height: number;
  template: CityTemplateId;
  waterPolygons: CityPolygon[];
  riverPaths: CityRiverPath[];
  districts: CityDistrictInfo[];
  highwayPolylines: CityHighwayPath[];
  blocks: CityBlock[];
  parks: CityPolygon[];
  roads: CityRoadSegment[];
  bridges: CityRoadSegment[];
}

export interface CityTemplateMeta {
  id: CityTemplateId;
  label: string;
  description: string;
}

export const CITY_TEMPLATES: readonly CityTemplateMeta[] = [
  {
    id: 'coastal-city',
    label: 'Coastal City',
    description: 'Waterfront bay framing a dense harbor and inland grid',
  },
  {
    id: 'river-city',
    label: 'River City',
    description: 'Winding river splitting the metropolis with linked bridges',
  },
  {
    id: 'grid-metro',
    label: 'Grid Metro',
    description: 'Dense inland highway, arterial, and ring-road metropolis',
  },
  {
    id: 'island-city',
    label: 'Island City',
    description: 'Harbor and island districts connected by bridge spans',
  },
];

export interface CityStyleMeta {
  id: CityStyleId;
  label: string;
  description: string;
  swatch: readonly [string, string, string];
}

export const CITY_STYLES: readonly CityStyleMeta[] = [
  {
    id: 'clean-roadmap',
    label: 'Clean Roadmap',
    description: 'Pale ground, slate-blue water, soft parks & crisp vector roads',
    swatch: ['#f1ede4', '#9fc4dc', '#d8a64c'],
  },
  {
    id: 'dark-metro',
    label: 'Dark Metro',
    description: 'Charcoal blocks, midnight water & light-gray/amber arterials',
    swatch: ['#181b22', '#2d3544', '#e0a243'],
  },
  {
    id: 'blueprint-urban',
    label: 'Blueprint Urban',
    description: 'Clean cyan & slate architectural street grid',
    swatch: ['#0b192c', '#183a58', '#38bdf8'],
  },
];

export const DEFAULT_CITY_SLIDERS: CitySliders = {
  density: 58,
  gridRegularity: 72,
  waterfront: 50,
  greenSpace: 38,
  highways: 55,
};

export function createDefaultCityRecipe(overrides?: Partial<CityRecipe>): CityRecipe {
  return {
    version: 1,
    generatorKind: 'city',
    seed: overrides?.seed ?? '704218',
    template: overrides?.template ?? 'river-city',
    orientation: overrides?.orientation ?? 'landscape',
    style: overrides?.style ?? 'clean-roadmap',
    sliders: {
      ...DEFAULT_CITY_SLIDERS,
      ...(overrides?.sliders ?? {}),
    },
  };
}

export function getDefaultScaleForCityTemplate(template: CityTemplateId): {
  scaleValue: number;
  scaleUnits: string;
} {
  switch (template) {
    case 'grid-metro':
      return { scaleValue: 20, scaleUnits: 'km' };
    case 'river-city':
      return { scaleValue: 15, scaleUnits: 'km' };
    case 'coastal-city':
      return { scaleValue: 12, scaleUnits: 'km' };
    case 'island-city':
      return { scaleValue: 10, scaleUnits: 'km' };
  }
}

function clamp(v: number, min: number, max: number): number {
  return v < min ? min : v > max ? max : v;
}

function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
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

function distPointToSegment(
  px: number,
  py: number,
  ax: number,
  ay: number,
  bx: number,
  by: number,
): number {
  const vx = bx - ax;
  const vy = by - ay;
  const wx = px - ax;
  const wy = py - ay;
  const c1 = vx * wx + vy * wy;
  if (c1 <= 0) return Math.hypot(px - ax, py - ay);
  const c2 = vx * vx + vy * vy;
  if (c2 <= c1) return Math.hypot(px - bx, py - by);
  const t = c1 / c2;
  return Math.hypot(px - (ax + t * vx), py - (ay + t * vy));
}

function polygonCenter(poly: CityPolygon): CityPoint {
  let sx = 0;
  let sy = 0;
  const n = Math.max(1, poly.length);
  for (const p of poly) {
    sx += p.x;
    sy += p.y;
  }
  return { x: sx / n, y: sy / n };
}

function polygonArea(poly: CityPolygon): number {
  let sum = 0;
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i]!;
    const b = poly[(i + 1) % poly.length]!;
    sum += a.x * b.y - b.x * a.y;
  }
  return Math.abs(sum) * 0.5;
}

function shrinkPolygon(poly: CityPolygon, factor: number): CityPolygon {
  const c = polygonCenter(poly);
  return poly.map((p) => ({
    x: c.x + (p.x - c.x) * factor,
    y: c.y + (p.y - c.y) * factor,
  }));
}

/**
 * Sutherland-Hodgman convex polygon clipping against the half-plane:
 * (p - origin) · normal <= 0
 */
function clipPolygonHalfPlane(
  poly: CityPolygon,
  originX: number,
  originY: number,
  normalX: number,
  normalY: number,
): CityPolygon {
  if (poly.length === 0) return [];
  const out: CityPoint[] = [];
  for (let i = 0; i < poly.length; i++) {
    const curr = poly[i]!;
    const prev = poly[(i + poly.length - 1) % poly.length]!;
    const dCurr = (curr.x - originX) * normalX + (curr.y - originY) * normalY;
    const dPrev = (prev.x - originX) * normalX + (prev.y - originY) * normalY;
    const currIn = dCurr <= 1e-9;
    const prevIn = dPrev <= 1e-9;

    if (currIn !== prevIn) {
      const t = dPrev / (dPrev - dCurr + 1e-12);
      out.push({
        x: prev.x + t * (curr.x - prev.x),
        y: prev.y + t * (curr.y - prev.y),
      });
    }
    if (currIn) {
      out.push(curr);
    }
  }
  return out;
}

/**
 * Clip a single segment [a, b] against the half-plane (p - origin) · normal <= 0.
 */
function clipSegmentHalfPlane(
  a: CityPoint,
  b: CityPoint,
  originX: number,
  originY: number,
  normalX: number,
  normalY: number,
): [CityPoint, CityPoint] | null {
  const dA = (a.x - originX) * normalX + (a.y - originY) * normalY;
  const dB = (b.x - originX) * normalX + (b.y - originY) * normalY;
  if (dA > 0 && dB > 0) return null;
  if (dA <= 0 && dB <= 0) return [a, b];
  const t = dA / (dA - dB + 1e-12);
  const hit: CityPoint = {
    x: a.x + t * (b.x - a.x),
    y: a.y + t * (b.y - a.y),
  };
  return dA <= 0 ? [a, hit] : [hit, b];
}

interface WaterMaskSampler {
  hasWater: boolean;
  isWater(x: number, y: number): boolean;
  isOpenOcean(x: number, y: number): boolean;
  waterPolygons: CityPolygon[];
  riverPaths: CityRiverPath[];
  scaleX: number;
  scaleY: number;
}

function buildWaterModel(
  template: CityTemplateId,
  waterfrontSlider: number,
  seed: string,
  aspect: number,
): WaterMaskSampler {
  const noise = createSimplexNoise2D(`${seed}:city-water`);
  const rng = createMulberry32(hashSeedString(`${seed}:city-water-rng`));
  const wf = clamp01(waterfrontSlider / 100);

  // Aspect-normalized coordinates matching min(w, h) pixel rendering
  const scaleX = aspect >= 1 ? aspect : 1;
  const scaleY = aspect >= 1 ? 1 : 1 / Math.max(0.25, aspect);

  const waterPolygons: CityPolygon[] = [];
  const riverPaths: CityRiverPath[] = [];

  // waterfront === 0 always produces zero water across all templates
  if (wf <= 0.001) {
    return {
      hasWater: false,
      isWater: () => false,
      isOpenOcean: () => false,
      waterPolygons,
      riverPaths,
      scaleX,
      scaleY,
    };
  }

  if (template === 'coastal-city') {
    // Curving bay along bottom or right edge depending on seed
    const edgeSide = rng() < 0.5 ? 'bottom' : 'right';
    const baseDepth = 0.1 + wf * 0.28;
    const pts: CityPoint[] = [];
    const samples = 56;

    if (edgeSide === 'bottom') {
      pts.push({ x: -0.04, y: 1.06 });
      for (let i = 0; i <= samples; i++) {
        const u = i / samples;
        const bayCurve = Math.sin(u * Math.PI) * (0.03 + wf * 0.08);
        const wave = noise.fbm(u * 2.6, 1.7, 3) * (0.035 + wf * 0.045);
        const y = clamp(1 - baseDepth - bayCurve + wave, 0.42, 0.96);
        pts.push({ x: -0.04 + u * 1.08, y });
      }
      pts.push({ x: 1.04, y: 1.06 });
    } else {
      pts.push({ x: 1.06, y: -0.04 });
      for (let i = 0; i <= samples; i++) {
        const v = i / samples;
        const bayCurve = Math.sin(v * Math.PI) * (0.03 + wf * 0.07);
        const wave = noise.fbm(1.9, v * 2.6, 3) * (0.032 + wf * 0.04);
        const x = clamp(1 - baseDepth - bayCurve + wave, 0.44, 0.96);
        pts.push({ x, y: -0.04 + v * 1.08 });
      }
      pts.push({ x: 1.06, y: 1.04 });
    }
    waterPolygons.push(pts);
  } else if (template === 'river-city') {
    const horizontal = rng() < 0.55;
    const halfWidth = 0.012 + wf * 0.044;
    const points: CityPoint[] = [];
    const steps = 48;
    const phase = rng() * Math.PI * 2;
    const amp = 0.065 + rng() * 0.075;
    const freq = 1.45 + rng() * 1.05;

    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      if (horizontal) {
        const x = -0.06 + t * 1.12;
        const n = noise.fbm(t * 2.4, 3.1, 2) * 0.045;
        const y = clamp(0.5 + Math.sin(t * Math.PI * freq + phase) * amp + n, 0.24, 0.76);
        points.push({ x, y });
      } else {
        const y = -0.06 + t * 1.12;
        const n = noise.fbm(3.7, t * 2.4, 2) * 0.045;
        const x = clamp(0.5 + Math.sin(t * Math.PI * freq + phase) * amp + n, 0.24, 0.76);
        points.push({ x, y });
      }
    }
    riverPaths.push({ points, halfWidth });

    // Optional smaller tributary when waterfront is prominent
    if (wf > 0.52) {
      const tribPts: CityPoint[] = [];
      const joinIdx = Math.floor(points.length * (0.28 + rng() * 0.44));
      const join = points[joinIdx]!;
      const dir = rng() < 0.5 ? -1 : 1;
      for (let i = 0; i <= 20; i++) {
        const t = i / 20;
        if (horizontal) {
          const y = join.y + dir * t * 0.65;
          const x = join.x + Math.sin(t * 2.4 + phase) * 0.055;
          tribPts.push({ x, y });
        } else {
          const x = join.x + dir * t * 0.65;
          const y = join.y + Math.sin(t * 2.4 + phase) * 0.055;
          tribPts.push({ x, y });
        }
      }
      riverPaths.push({ points: tribPts, halfWidth: halfWidth * 0.56 });
    }
  } else if (template === 'island-city') {
    // Broad curving channels dividing central & outer island districts
    const chWidth = 0.015 + wf * 0.036;
    const phaseA = rng() * Math.PI * 2;
    const phaseB = rng() * Math.PI * 2;

    const chanA: CityPoint[] = [];
    const chanB: CityPoint[] = [];
    const steps = 46;
    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      chanA.push({
        x: clamp(
          0.35 + Math.sin(t * Math.PI * 1.35 + phaseA) * 0.08 + noise.fbm(t * 2.1, 0.5, 2) * 0.03,
          0.18,
          0.52,
        ),
        y: -0.06 + t * 1.12,
      });
      chanB.push({
        x: -0.06 + t * 1.12,
        y: clamp(
          0.6 + Math.cos(t * Math.PI * 1.2 + phaseB) * 0.075 + noise.fbm(0.8, t * 2.1, 2) * 0.03,
          0.42,
          0.82,
        ),
      });
    }
    riverPaths.push({ points: chanA, halfWidth: chWidth });
    riverPaths.push({ points: chanB, halfWidth: chWidth * 0.86 });

    // Outer harbor bay edge along the top-right corner when waterfront is noticeable
    if (wf > 0.14) {
      const bayR = 0.12 + wf * 0.16;
      const bayPts: CityPoint[] = [{ x: 1.05, y: -0.05 }];
      for (let i = 0; i <= 22; i++) {
        const ang = Math.PI * 0.5 + (i / 22) * (Math.PI * 0.5);
        const rMod = bayR + noise.fbm(Math.cos(ang) * 2.5, Math.sin(ang) * 2.5, 2) * 0.035;
        bayPts.push({
          x: clamp(1.0 + Math.cos(ang) * rMod * (1 / Math.max(0.7, aspect)), 0.58, 1.05),
          y: clamp(Math.sin(ang) * rMod, -0.03, 0.42),
        });
      }
      waterPolygons.push(bayPts);
    }
  } else if (template === 'grid-metro' && wf > 0.65) {
    // Small inland canal when user cranks Waterfront up in Grid Metro
    const halfWidth = 0.01 + (wf - 0.65) * 0.038;
    const points: CityPoint[] = [];
    const offset = 0.25 + rng() * 0.5;
    for (let i = 0; i <= 28; i++) {
      const t = i / 28;
      points.push({
        x: clamp(offset + Math.sin(t * Math.PI * 1.3) * 0.035, 0.15, 0.85),
        y: -0.06 + t * 1.12,
      });
    }
    riverPaths.push({ points, halfWidth });
  }

  const isOpenOcean = (x: number, y: number): boolean => {
    for (const poly of waterPolygons) {
      if (pointInPolygon(x, y, poly)) return true;
    }
    return false;
  };

  const isWater = (x: number, y: number): boolean => {
    if (isOpenOcean(x, y)) return true;
    const px = x * scaleX;
    const py = y * scaleY;
    for (const river of riverPaths) {
      const pts = river.points;
      const hw = river.halfWidth;
      for (let i = 0; i < pts.length - 1; i++) {
        const a = pts[i]!;
        const b = pts[i + 1]!;
        if (distPointToSegment(px, py, a.x * scaleX, a.y * scaleY, b.x * scaleX, b.y * scaleY) <= hw) {
          return true;
        }
      }
    }
    return false;
  };

  return {
    hasWater: waterPolygons.length > 0 || riverPaths.length > 0,
    isWater,
    isOpenOcean,
    waterPolygons,
    riverPaths,
    scaleX,
    scaleY,
  };
}

interface District {
  cx: number;
  cy: number;
  angle: number;
  blockScale: number;
  densityBias: number;
}

function generateDistricts(
  count: number,
  regularity: number,
  rng: () => number,
): District[] {
  const districts: District[] = [];
  // Place first district near the urban core
  const coreX = 0.42 + rng() * 0.16;
  const coreY = 0.42 + rng() * 0.16;
  const baseAngle = (rng() - 0.5) * (1 - regularity) * 0.42;

  districts.push({
    cx: coreX,
    cy: coreY,
    angle: baseAngle,
    blockScale: 0.78 + rng() * 0.12, // tighter historic core
    densityBias: 0.12,
  });

  const ringCount = Math.max(2, count - 1);
  const startTheta = rng() * Math.PI * 2;
  for (let i = 0; i < ringCount; i++) {
    const theta = startTheta + (i / ringCount) * Math.PI * 2 + (rng() - 0.5) * 0.55;
    const rad = 0.28 + rng() * 0.16;
    const cx = clamp(coreX + Math.cos(theta) * rad, 0.14, 0.86);
    const cy = clamp(coreY + Math.sin(theta) * rad, 0.14, 0.86);

    // At low regularity: strong distinct European/historic district angles (up to ~38 deg)
    // At high regularity: crisp North American grid with subtle breaks (0..9 deg)
    const maxDelta = regularity >= 0.7
      ? 0.04 + (1 - regularity) * 0.35
      : 0.18 + (1 - regularity) * 0.52;
    const angleDelta = (i === 0 && regularity >= 0.75 && rng() < 0.45)
      ? 0
      : (rng() - 0.5) * 2 * maxDelta;

    districts.push({
      cx,
      cy,
      angle: baseAngle + angleDelta,
      blockScale: 0.92 + rng() * 0.38, // wider suburban/industrial blocks toward edges
      densityBias: -0.06 + rng() * 0.14,
    });
  }

  return districts;
}

function buildDistrictVoronoiCell(districtIdx: number, districts: District[]): CityPolygon {
  // Start with a slightly oversized map bounding box
  let cell: CityPolygon = [
    { x: -0.08, y: -0.08 },
    { x: 1.08, y: -0.08 },
    { x: 1.08, y: 1.08 },
    { x: -0.08, y: 1.08 },
  ];
  const d = districts[districtIdx]!;
  for (let j = 0; j < districts.length; j++) {
    if (j === districtIdx) continue;
    const o = districts[j]!;
    const mx = (d.cx + o.cx) * 0.5;
    const my = (d.cy + o.cy) * 0.5;
    const nx = o.cx - d.cx;
    const ny = o.cy - d.cy;
    cell = clipPolygonHalfPlane(cell, mx, my, nx, ny);
    if (cell.length < 3) break;
  }
  return cell;
}

function buildBuildingsInsidePolygon(
  poly: CityPolygon,
  density: number,
  rng: () => number,
  highwaySegments: CityRoadSegment[],
): CityPolygon[] {
  if (poly.length < 3) return [];
  const area = polygonArea(poly);
  if (area < 0.00018) return [];

  const isNearHighway = (p: CityPoint, clearance: number): boolean => {
    for (const h of highwaySegments) {
      if (distPointToSegment(p.x, p.y, h.x0, h.y0, h.x1, h.y1) < clearance) {
        return true;
      }
    }
    return false;
  };

  const hwClearance = 0.011;
  const buildings: CityPolygon[] = [];

  if (poly.length === 4) {
    const p0 = poly[0]!;
    const p1 = poly[1]!;
    const p2 = poly[2]!;
    const p3 = poly[3]!;
    const bilerp = (u: number, v: number): CityPoint => ({
      x:
        p0.x * (1 - u) * (1 - v) +
        p1.x * u * (1 - v) +
        p2.x * u * v +
        p3.x * (1 - u) * v,
      y:
        p0.y * (1 - u) * (1 - v) +
        p1.y * u * (1 - v) +
        p2.y * u * v +
        p3.y * (1 - u) * v,
    });

    const blockW = Math.hypot(p1.x - p0.x, p1.y - p0.y);
    const blockH = Math.hypot(p3.x - p0.x, p3.y - p0.y);
    if (blockW < 0.012 || blockH < 0.012) {
      const b = shrinkPolygon(poly, 0.7);
      const c = polygonCenter(b);
      if (rng() < 0.65 && !isNearHighway(c, hwClearance)) {
        buildings.push(b);
      }
      return buildings;
    }

    const cols = density > 0.62 ? (blockW > 0.055 ? 3 : 2) : blockW > 0.065 ? 2 : 1;
    const rows = density > 0.62 ? (blockH > 0.055 ? 3 : 2) : blockH > 0.065 ? 2 : 1;
    const margin = 0.09 + (1 - density) * 0.08;

    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        if (rng() < 0.14 + (1 - density) * 0.2) continue;
        const u0 = c / cols + margin / cols;
        const u1 = (c + 1) / cols - margin / cols;
        const v0 = r / rows + margin / rows;
        const v1 = (r + 1) / rows - margin / rows;
        if (u1 - u0 < 0.045 || v1 - v0 < 0.045) continue;
        const lot: CityPolygon = [bilerp(u0, v0), bilerp(u1, v0), bilerp(u1, v1), bilerp(u0, v1)];
        const center = polygonCenter(lot);
        if (isNearHighway(center, hwClearance)) continue;
        if (lot.some((pt) => isNearHighway(pt, hwClearance * 0.55))) continue;
        buildings.push(lot);
      }
    }
    return buildings;
  }

  // Non-quad clipped edge block: inset cleanly if clear of highways
  const inset = shrinkPolygon(poly, 0.68);
  const c = polygonCenter(inset);
  if (rng() < 0.55 + density * 0.25 && !isNearHighway(c, hwClearance) && !inset.some((pt) => isNearHighway(pt, hwClearance * 0.55))) {
    buildings.push(inset);
  }
  return buildings;
}

interface BridgeCandidate {
  seg: CityRoadSegment;
  midpoint: CityPoint;
  spanLength: number;
  priority: number; // higher = more important (highway > arterial)
}

/**
 * Smooth uniform Catmull-Rom spline sampling (zero per-vertex zigzag noise).
 */
function sampleCatmullRom(
  controlPts: readonly CityPoint[],
  samplesPerSeg = 6,
  closed = false,
): CityPoint[] {
  const n = controlPts.length;
  if (n < 2) return [...controlPts];
  if (n === 2) return [controlPts[0]!, controlPts[1]!];

  const out: CityPoint[] = [];
  const segCount = closed ? n : n - 1;

  for (let i = 0; i < segCount; i++) {
    const p0 = closed ? controlPts[(i - 1 + n) % n]! : controlPts[Math.max(0, i - 1)]!;
    const p1 = controlPts[i]!;
    const p2 = closed ? controlPts[(i + 1) % n]! : controlPts[Math.min(n - 1, i + 1)]!;
    const p3 = closed ? controlPts[(i + 2) % n]! : controlPts[Math.min(n - 1, i + 2)]!;

    const steps = i === segCount - 1 && !closed ? samplesPerSeg : samplesPerSeg;
    for (let s = 0; s < steps; s++) {
      const t = s / samplesPerSeg;
      const t2 = t * t;
      const t3 = t2 * t;
      const x =
        0.5 *
        (2 * p1.x +
          (-p0.x + p2.x) * t +
          (2 * p0.x - 5 * p1.x + 4 * p2.x - p3.x) * t2 +
          (-p0.x + 3 * p1.x - 3 * p2.x + p3.x) * t3);
      const y =
        0.5 *
        (2 * p1.y +
          (-p0.y + p2.y) * t +
          (2 * p0.y - 5 * p1.y + 4 * p2.y - p3.y) * t2 +
          (-p0.y + 3 * p1.y - 3 * p2.y + p3.y) * t3);
      out.push({ x, y });
    }
  }

  if (closed && out.length > 0) {
    out.push({ x: out[0]!.x, y: out[0]!.y });
  } else {
    const last = controlPts[n - 1]!;
    out.push({ x: last.x, y: last.y });
  }
  return out;
}

/**
 * Segment-segment intersection test returning parameter t along [a, b] and point, or null.
 */
function intersectSegments(
  a: CityPoint,
  b: CityPoint,
  c: CityPoint,
  d: CityPoint,
): { t: number; u: number; point: CityPoint } | null {
  const rX = b.x - a.x;
  const rY = b.y - a.y;
  const sX = d.x - c.x;
  const sY = d.y - c.y;
  const denom = rX * sY - rY * sX;
  if (Math.abs(denom) < 1e-9) return null;
  const qpx = c.x - a.x;
  const qpy = c.y - a.y;
  const t = (qpx * sY - qpy * sX) / denom;
  const u = (qpx * rY - qpy * rX) / denom;
  if (t >= 0 && t <= 1 && u >= 0 && u <= 1) {
    return {
      t,
      u,
      point: { x: a.x + t * rX, y: a.y + t * rY },
    };
  }
  return null;
}

/**
 * Compute crossing angle (in degrees, 0..90) between segment [a, b] and nearest river path tangent.
 * Returns 90 if there are no river paths nearby (e.g. open channel polygon).
 */
function computeWaterCrossingAngleDeg(
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  water: WaterMaskSampler,
): number {
  const mx = (x0 + x1) * 0.5;
  const my = (y0 + y1) * 0.5;
  const dx = (x1 - x0) * water.scaleX;
  const dy = (y1 - y0) * water.scaleY;
  const len = Math.hypot(dx, dy);
  if (len < 1e-6) return 0;
  const rx = dx / len;
  const ry = dy / len;

  let bestDist = Infinity;
  let bestAngle = 90;
  for (const river of water.riverPaths) {
    const pts = river.points;
    for (let i = 0; i < pts.length - 1; i++) {
      const a = pts[i]!;
      const b = pts[i + 1]!;
      const d = distPointToSegment(
        mx * water.scaleX,
        my * water.scaleY,
        a.x * water.scaleX,
        a.y * water.scaleY,
        b.x * water.scaleX,
        b.y * water.scaleY,
      );
      if (d < bestDist) {
        bestDist = d;
        const tx = (b.x - a.x) * water.scaleX;
        const ty = (b.y - a.y) * water.scaleY;
        const tLen = Math.hypot(tx, ty);
        if (tLen > 1e-6) {
          const cosTheta = Math.abs((rx * tx + ry * ty) / tLen);
          const angleRad = Math.acos(clamp(cosTheta, 0, 1));
          bestAngle = (angleRad * 180) / Math.PI;
        }
      }
    }
  }
  return bestAngle;
}

function refineWaterBoundary(
  a: CityPoint,
  b: CityPoint,
  tLand: number,
  tWater: number,
  water: WaterMaskSampler,
): { landT: number; waterT: number } {
  let lo = tLand;
  let hi = tWater;
  for (let i = 0; i < 6; i++) {
    const mid = (lo + hi) * 0.5;
    const x = a.x + (b.x - a.x) * mid;
    const y = a.y + (b.y - a.y) * mid;
    if (water.isWater(x, y)) {
      hi = mid;
    } else {
      lo = mid;
    }
  }
  return { landT: lo, waterT: hi };
}

function splitSegmentByWater(
  p0: CityPoint,
  p1: CityPoint,
  kind: 'highway' | 'arterial' | 'street',
  water: WaterMaskSampler,
  landOut: CityRoadSegment[],
  bridgeCandidatesOut: BridgeCandidate[],
): void {
  if (!water.hasWater) {
    landOut.push({ x0: p0.x, y0: p0.y, x1: p1.x, y1: p1.y, kind, isBridge: false });
    return;
  }

  const segLen = Math.hypot((p1.x - p0.x) * water.scaleX, (p1.y - p0.y) * water.scaleY);
  if (segLen < 1e-4) return;

  const samples = Math.max(10, Math.ceil(segLen / 0.0045));
  const states: boolean[] = [];
  for (let i = 0; i <= samples; i++) {
    const t = i / samples;
    states.push(water.isWater(p0.x + (p1.x - p0.x) * t, p0.y + (p1.y - p0.y) * t));
  }

  // Group contiguous runs of land / water
  let runStart = 0;
  while (runStart <= samples) {
    const isW = states[runStart]!;
    let runEnd = runStart;
    while (runEnd + 1 <= samples && states[runEnd + 1] === isW) {
      runEnd++;
    }

    if (!isW) {
      // Land run: refine both edges to snap cleanly to the shoreline
      let tStart = runStart / samples;
      let tEnd = runEnd / samples;
      if (runStart > 0) {
        const refined = refineWaterBoundary(p0, p1, runStart / samples, (runStart - 1) / samples, water);
        tStart = refined.landT;
      }
      if (runEnd < samples) {
        const refined = refineWaterBoundary(p0, p1, runEnd / samples, (runEnd + 1) / samples, water);
        tEnd = refined.landT;
      }
      const x0 = p0.x + (p1.x - p0.x) * tStart;
      const y0 = p0.y + (p1.y - p0.y) * tStart;
      const x1 = p0.x + (p1.x - p0.x) * tEnd;
      const y1 = p0.y + (p1.y - p0.y) * tEnd;
      if (Math.hypot((x1 - x0) * water.scaleX, (y1 - y0) * water.scaleY) >= 0.003) {
        landOut.push({ x0, y0, x1, y1, kind, isBridge: false });
      }
    } else if (kind !== 'street') {
      // Water run on arterial/highway: valid bridge ONLY if BOTH sides touch confirmed land
      const hasLandBefore = runStart > 0 && states[runStart - 1] === false;
      const hasLandAfter = runEnd < samples && states[runEnd + 1] === false;
      if (hasLandBefore && hasLandAfter) {
        const leftRefined = refineWaterBoundary(
          p0,
          p1,
          (runStart - 1) / samples,
          runStart / samples,
          water,
        );
        const rightRefined = refineWaterBoundary(
          p0,
          p1,
          (runEnd + 1) / samples,
          runEnd / samples,
          water,
        );

        // Anchor bridge endpoints strictly onto confirmed land (tiny abutment setback)
        const x0 = p0.x + (p1.x - p0.x) * leftRefined.landT;
        const y0 = p0.y + (p1.y - p0.y) * leftRefined.landT;
        const x1 = p0.x + (p1.x - p0.x) * rightRefined.landT;
        const y1 = p0.y + (p1.y - p0.y) * rightRefined.landT;
        const mx = (x0 + x1) * 0.5;
        const my = (y0 + y1) * 0.5;
        const spanLength = Math.hypot((x1 - x0) * water.scaleX, (y1 - y0) * water.scaleY);
        const maxSpan = kind === 'highway' ? 0.25 : 0.2;

        const crossesOpenOcean = water.isOpenOcean(mx, my);
        const crossingAngleDeg = computeWaterCrossingAngleDeg(x0, y0, x1, y1, water);
        if (
          !crossesOpenOcean &&
          crossingAngleDeg >= 35 &&
          spanLength >= 0.012 &&
          spanLength <= maxSpan &&
          !water.isWater(x0, y0) &&
          !water.isWater(x1, y1) &&
          water.isWater(mx, my)
        ) {
          bridgeCandidatesOut.push({
            seg: { x0, y0, x1, y1, kind, isBridge: true },
            midpoint: { x: mx, y: my },
            spanLength,
            priority: kind === 'highway' ? 2 : 1,
          });
        }
      }
    }

    runStart = runEnd + 1;
  }
}

function selectWellSpacedBridges(
  candidates: BridgeCandidate[],
  maxBridges: number,
  minSpacing: number,
): CityRoadSegment[] {
  if (candidates.length === 0 || maxBridges <= 0) return [];
  // Prioritize highways first, then cleaner/shorter crossings
  const sorted = [...candidates].sort((a, b) => {
    if (b.priority !== a.priority) return b.priority - a.priority;
    return a.spanLength - b.spanLength;
  });

  const chosen: BridgeCandidate[] = [];
  for (const cand of sorted) {
    if (chosen.length >= maxBridges) break;
    // Keep bridge midpoints within visible map bounds
    if (
      cand.midpoint.x < 0.04 ||
      cand.midpoint.x > 0.96 ||
      cand.midpoint.y < 0.04 ||
      cand.midpoint.y > 0.96
    ) {
      continue;
    }
    const tooClose = chosen.some(
      (c) => Math.hypot(c.midpoint.x - cand.midpoint.x, c.midpoint.y - cand.midpoint.y) < minSpacing,
    );
    if (!tooClose) {
      chosen.push(cand);
    }
  }
  return chosen.map((c) => c.seg);
}

/**
 * Push a candidate point inland away from open ocean polygons until it rests on dry land
 * with a coastal setback, or return null if no safe land point is found.
 */
function nudgeOutOfOpenOcean(
  pt: CityPoint,
  targetLand: CityPoint,
  water: WaterMaskSampler,
  setbackSteps = 0.025,
): CityPoint | null {
  if (!water.isOpenOcean(pt.x, pt.y)) return pt;
  const maxSteps = 28;
  for (let i = 1; i <= maxSteps; i++) {
    const t = i / maxSteps;
    const x = pt.x + (targetLand.x - pt.x) * t;
    const y = pt.y + (targetLand.y - pt.y) * t;
    if (!water.isOpenOcean(x, y)) {
      // Nudge slightly further inland for a clean coastal boulevard setback
      const fx = x + (targetLand.x - pt.x) * setbackSteps;
      const fy = y + (targetLand.y - pt.y) * setbackSteps;
      if (!water.isOpenOcean(fx, fy)) {
        return { x: fx, y: fy };
      }
      return { x, y };
    }
  }
  return null;
}

function findSafeLandCentroid(water: WaterMaskSampler): CityPoint {
  let sx = 0;
  let sy = 0;
  let count = 0;
  for (let gy = 0.12; gy <= 0.88; gy += 0.08) {
    for (let gx = 0.12; gx <= 0.88; gx += 0.08) {
      if (!water.isOpenOcean(gx, gy) && !water.isWater(gx, gy)) {
        sx += gx;
        sy += gy;
        count++;
      }
    }
  }
  if (count === 0) return { x: 0.5, y: 0.5 };
  return { x: sx / count, y: sy / count };
}

/**
 * Clip a polyline to stay strictly within [0, 1] x [0, 1] while ensuring
 * endpoints sit squarely on the map boundary if they extend past it.
 */
function clipPolylineToUnitSquare(pts: readonly CityPoint[]): CityPoint[] {
  if (pts.length < 2) return [];
  const clipped: CityPoint[] = [];
  for (let i = 0; i < pts.length - 1; i++) {
    let a = pts[i]!;
    let b = pts[i + 1]!;
    const c1 = clipSegmentHalfPlane(a, b, 0, 0, -1, 0);
    if (!c1) continue;
    [a, b] = c1;
    const c2 = clipSegmentHalfPlane(a, b, 1, 0, 1, 0);
    if (!c2) continue;
    [a, b] = c2;
    const c3 = clipSegmentHalfPlane(a, b, 0, 0, 0, -1);
    if (!c3) continue;
    [a, b] = c3;
    const c4 = clipSegmentHalfPlane(a, b, 0, 1, 0, 1);
    if (!c4) continue;
    [a, b] = c4;

    if (
      clipped.length === 0 ||
      Math.hypot(a.x - clipped[clipped.length - 1]!.x, a.y - clipped[clipped.length - 1]!.y) > 1e-4
    ) {
      clipped.push({ x: clamp01(a.x), y: clamp01(a.y) });
    }
    if (
      Math.hypot(b.x - clipped[clipped.length - 1]!.x, b.y - clipped[clipped.length - 1]!.y) > 1e-4
    ) {
      clipped.push({ x: clamp01(b.x), y: clamp01(b.y) });
    }
  }
  return clipped;
}

/**
 * Find the earliest and latest intersections between a beltway polyline and existing
 * highway corridors, trimming the beltway cleanly so both ends terminate at real junctions.
 */
function trimBeltwayToJunctions(
  beltway: readonly CityPoint[],
  corridors: readonly CityHighwayPath[],
): CityPoint[] | null {
  if (beltway.length < 4 || corridors.length === 0) return null;
  const hits: Array<{ segIdx: number; t: number; point: CityPoint }> = [];

  for (let i = 0; i < beltway.length - 1; i++) {
    const a = beltway[i]!;
    const b = beltway[i + 1]!;
    for (const corr of corridors) {
      const cpts = corr.points;
      for (let j = 0; j < cpts.length - 1; j++) {
        const hit = intersectSegments(a, b, cpts[j]!, cpts[j + 1]!);
        if (hit) {
          hits.push({ segIdx: i, t: hit.t, point: hit.point });
        }
      }
    }
  }

  if (hits.length < 2) return null;
  hits.sort((x, y) => x.segIdx + x.t - (y.segIdx + y.t));
  const first = hits[0]!;
  const last = hits[hits.length - 1]!;
  if (last.segIdx + last.t - (first.segIdx + first.t) < 2) return null;

  const trimmed: CityPoint[] = [first.point];
  for (let i = first.segIdx + 1; i <= last.segIdx; i++) {
    const pt = beltway[i]!;
    if (Math.hypot(pt.x - trimmed[trimmed.length - 1]!.x, pt.y - trimmed[trimmed.length - 1]!.y) > 1e-4) {
      trimmed.push(pt);
    }
  }
  if (
    Math.hypot(
      last.point.x - trimmed[trimmed.length - 1]!.x,
      last.point.y - trimmed[trimmed.length - 1]!.y,
    ) > 1e-4
  ) {
    trimmed.push(last.point);
  }
  return trimmed.length >= 3 ? trimmed : null;
}

function buildOrganicHighways(
  template: CityTemplateId,
  highwaysSlider01: number,
  regularity: number,
  water: WaterMaskSampler,
  rng: () => number,
): CityHighwayPath[] {
  if (highwaysSlider01 < 0.08) return [];

  const paths: CityHighwayPath[] = [];
  const landCenter = findSafeLandCentroid(water);
  const isCoastal = template === 'coastal-city' && water.waterPolygons.length > 0;

  // Number of cross-town expressways scales smoothly across 0..100:
  // 8–27%: 1 edge-to-edge corridor
  // 28–77%: 2 edge-to-edge corridors (+ optional beltway at >= 42%)
  // 78–100%: 3 edge-to-edge corridors + beltway
  const corridorCount =
    highwaysSlider01 >= 0.78 ? 3 : highwaysSlider01 >= 0.28 ? 2 : 1;

  for (let i = 0; i < corridorCount; i++) {
    const vertical = i === 1 || (i === 0 && rng() < 0.45 && !isCoastal);
    const diag = i === 2;
    const curveAmp = 0.02 + (1 - regularity) * 0.036;
    const phase = rng() * Math.PI * 2;
    const anchorBase =
      i === 0
        ? clamp(landCenter.y + (rng() - 0.5) * 0.16, 0.24, 0.74)
        : clamp(landCenter.x + (rng() - 0.5) * 0.18, 0.24, 0.76);

    // Sparse macro control points -> Catmull-Rom spline (zero per-vertex zigzag)
    const ctrlPts: CityPoint[] = [];
    const ctrlCount = 6;
    for (let s = 0; s <= ctrlCount; s++) {
      const u = s / ctrlCount;
      const t = -0.05 + u * 1.1;
      const bend = Math.sin(u * Math.PI * 1.15 + phase) * curveAmp * Math.sin(u * Math.PI * 0.9 + 0.15);
      let p: CityPoint;
      if (diag) {
        p = {
          x: t,
          y: clamp(0.18 + t * 0.64 + bend, -0.05, 1.05),
        };
      } else if (vertical) {
        p = { x: anchorBase + bend, y: t };
      } else {
        p = { x: t, y: anchorBase + bend };
      }

      if (water.isOpenOcean(p.x, p.y)) {
        const nudged = nudgeOutOfOpenOcean(p, landCenter, water, 0.06);
        if (nudged) {
          // If it's a start or end control point, project straight out to the nearest land edge
          if (s === 0 || s === ctrlCount) {
            ctrlPts.push(nudged);
          } else {
            ctrlPts.push(nudged);
          }
        }
      } else {
        ctrlPts.push(p);
      }
    }

    if (ctrlPts.length >= 2) {
      const sampled = sampleCatmullRom(ctrlPts, 7, false);
      // Ensure coastal-pushed vertices stay cleanly out of open ocean
      const safeSampled = sampled.map((pt) => {
        if (!water.isOpenOcean(pt.x, pt.y)) return pt;
        return nudgeOutOfOpenOcean(pt, landCenter, water, 0.04) ?? pt;
      });
      const clipped = clipPolylineToUnitSquare(safeSampled);
      const isEdgePt = (p: CityPoint) =>
        p.x <= 0.005 || p.x >= 0.995 || p.y <= 0.005 || p.y >= 0.995;

      const projectToDryEdge = (p: CityPoint): CityPoint | null => {
        if (isEdgePt(p)) return p;
        const candidates: Array<{ pt: CityPoint; dist: number }> = [
          { pt: { x: 0, y: p.y }, dist: p.x },
          { pt: { x: 1, y: p.y }, dist: 1 - p.x },
          { pt: { x: p.x, y: 0 }, dist: p.y },
          { pt: { x: p.x, y: 1 }, dist: 1 - p.y },
        ].sort((a, b) => a.dist - b.dist);

        for (const cand of candidates) {
          // Verify straight ray to the edge never crosses open ocean
          let hitsOcean = false;
          for (let s = 1; s <= 10; s++) {
            const t = s / 10;
            if (
              water.isOpenOcean(
                p.x + (cand.pt.x - p.x) * t,
                p.y + (cand.pt.y - p.y) * t,
              )
            ) {
              hitsOcean = true;
              break;
            }
          }
          if (!hitsOcean) return cand.pt;
        }
        return null;
      };

      // Force endpoints to snap cleanly onto nearest unobstructed dry edge
      if (clipped.length >= 2) {
        const startEdge = projectToDryEdge(clipped[0]!);
        const endEdge = projectToDryEdge(clipped[clipped.length - 1]!);
        if (startEdge && endEdge) {
          if (!isEdgePt(clipped[0]!)) clipped.unshift(startEdge);
          if (!isEdgePt(clipped[clipped.length - 1]!)) clipped.push(endEdge);

          const midOceanHits = clipped.filter((p) => water.isOpenOcean(p.x, p.y)).length;
          if (midOceanHits === 0) {
            paths.push({
              id: `hw-corridor-${i + 1}`,
              points: clipped,
              isLoop: false,
              isCShape: false,
            });
          }
        }
      }
    }
  }

  // Varied secondary highway topology when highways >= 0.42:
  // Avoid stamping the same centered oval every seed — alternate between:
  // 0: offset bypass arc trimmed to corridor junctions
  // 1: angled diagonal bypass / expressway running edge-to-edge or junction-to-edge
  // 2: asymmetric offset ring road (only ~1/3 of inland seeds)
  if (highwaysSlider01 >= 0.42 && paths.length > 0) {
    const baseRadX = Math.min(0.38, 0.18 + highwaysSlider01 * 0.16);
    const baseRadY = Math.min(0.36, 0.16 + highwaysSlider01 * 0.14);
    const ctrlRing: CityPoint[] = [];
    const ringPhase = rng() * Math.PI * 2;
    const topologyRoll = rng();

    if (isCoastal) {
      // Coastal C-shaped bypass hugging dry land cleanly
      const oceanBottom = water.isOpenOcean(0.5, 0.94);
      const centerAngle = oceanBottom ? -Math.PI * 0.5 : Math.PI;
      const arcHalf = Math.PI * (0.58 + rng() * 0.18);
      const offsetX = (rng() - 0.5) * 0.1;
      const offsetY = (rng() - 0.5) * 0.08;
      for (let s = 0; s <= 7; s++) {
        const u = s / 7;
        const ang = centerAngle - arcHalf + u * (arcHalf * 2);
        const mod = 1 + Math.sin(ang * 2 + ringPhase) * 0.09;
        const rawPt: CityPoint = {
          x: clamp(landCenter.x + offsetX + Math.cos(ang) * baseRadX * mod, 0.04, 0.96),
          y: clamp(landCenter.y + offsetY + Math.sin(ang) * baseRadY * mod, 0.04, 0.96),
        };
        const safePt = nudgeOutOfOpenOcean(rawPt, landCenter, water, 0.06);
        if (safePt && !water.isOpenOcean(safePt.x, safePt.y)) {
          ctrlRing.push(safePt);
        }
      }

      if (ctrlRing.length >= 3) {
        const smoothC = sampleCatmullRom(ctrlRing, 6, false).map((pt) =>
          water.isOpenOcean(pt.x, pt.y)
            ? nudgeOutOfOpenOcean(pt, landCenter, water, 0.05) ?? pt
            : pt,
        );
        const trimmed = trimBeltwayToJunctions(
          smoothC.filter((p) => !water.isOpenOcean(p.x, p.y)),
          paths,
        );
        if (trimmed && trimmed.length >= 3) {
          paths.push({
            id: 'hw-beltway-1',
            points: trimmed,
            isLoop: false,
            isCShape: true,
          });
        }
      }
    } else if (topologyRoll < 0.42) {
      // Offset bypass arc on one flank (N/S/E/W) trimmed cleanly to existing highway junctions
      const flankAngles = [-Math.PI * 0.5, Math.PI * 0.5, 0, Math.PI];
      const flankCenter = flankAngles[Math.floor(rng() * flankAngles.length)] ?? -Math.PI * 0.5;
      const arcHalf = Math.PI * (0.52 + rng() * 0.2);
      const offX = (rng() - 0.5) * 0.14;
      const offY = (rng() - 0.5) * 0.14;
      const radX = baseRadX * (0.85 + rng() * 0.35);
      const radY = baseRadY * (0.8 + rng() * 0.35);
      for (let s = 0; s <= 7; s++) {
        const u = s / 7;
        const ang = flankCenter - arcHalf + u * (arcHalf * 2);
        const mod = 1 + Math.sin(ang * 2 + ringPhase) * 0.1;
        const rawPt: CityPoint = {
          x: clamp(landCenter.x + offX + Math.cos(ang) * radX * mod, 0.04, 0.96),
          y: clamp(landCenter.y + offY + Math.sin(ang) * radY * mod, 0.04, 0.96),
        };
        const safePt = nudgeOutOfOpenOcean(rawPt, landCenter, water, 0.05);
        if (safePt && !water.isOpenOcean(safePt.x, safePt.y)) {
          ctrlRing.push(safePt);
        }
      }
      if (ctrlRing.length >= 3) {
        const smoothArc = sampleCatmullRom(ctrlRing, 6, false).filter((p) => !water.isOpenOcean(p.x, p.y));
        const trimmed = trimBeltwayToJunctions(smoothArc, paths);
        if (trimmed && trimmed.length >= 3) {
          paths.push({
            id: 'hw-bypass-1',
            points: trimmed,
            isLoop: false,
            isCShape: true,
          });
        }
      }
    } else if (topologyRoll < 0.72) {
      // Diagonal / L-curved bypass expressway crossing edge-to-edge
      const flip = rng() < 0.5;
      const curveShift = (rng() - 0.5) * 0.16;
      const startY = flip ? 0.88 - rng() * 0.16 : 0.12 + rng() * 0.16;
      const endY = flip ? 0.12 + rng() * 0.16 : 0.88 - rng() * 0.16;
      const ctrlDiag: CityPoint[] = [
        { x: -0.04, y: startY },
        { x: 0.28, y: startY + (endY - startY) * 0.22 + curveShift * 0.6 },
        { x: 0.52, y: (startY + endY) * 0.5 + curveShift },
        { x: 0.76, y: startY + (endY - startY) * 0.78 + curveShift * 0.4 },
        { x: 1.04, y: endY },
      ];
      const sampled = sampleCatmullRom(ctrlDiag, 7, false);
      const clipped = clipPolylineToUnitSquare(sampled);
      if (clipped.length >= 3 && clipped.every((p) => !water.isOpenOcean(p.x, p.y))) {
        paths.push({
          id: 'hw-expressway-diag',
          points: clipped,
          isLoop: false,
          isCShape: false,
        });
      }
    } else {
      // Asymmetric offset ring road (varied center, aspect, and harmonic wobble)
      const ringCenterX = clamp(landCenter.x + (rng() - 0.5) * 0.14, 0.36, 0.64);
      const ringCenterY = clamp(landCenter.y + (rng() - 0.5) * 0.14, 0.36, 0.64);
      const radX = baseRadX * (0.78 + rng() * 0.38);
      const radY = baseRadY * (0.76 + rng() * 0.36);
      const wobbleFreq = rng() < 0.5 ? 2 : 3;
      const wobbleAmp = 0.08 + rng() * 0.08;
      const ctrlRingCount = 10;
      for (let s = 0; s < ctrlRingCount; s++) {
        const ang = (s / ctrlRingCount) * Math.PI * 2;
        const mod = 1 + Math.sin(ang * wobbleFreq + ringPhase) * wobbleAmp;
        const rawPt: CityPoint = {
          x: clamp(ringCenterX + Math.cos(ang) * radX * mod, 0.05, 0.95),
          y: clamp(ringCenterY + Math.sin(ang) * radY * mod, 0.05, 0.95),
        };
        const safePt = nudgeOutOfOpenOcean(rawPt, landCenter, water, 0.05);
        if (safePt) ctrlRing.push(safePt);
      }

      if (ctrlRing.length >= 4) {
        const closedLoop = sampleCatmullRom(ctrlRing, 5, true);
        const anyOcean = closedLoop.some((p) => water.isOpenOcean(p.x, p.y));
        if (!anyOcean) {
          paths.push({
            id: 'hw-beltway-1',
            points: closedLoop,
            isLoop: true,
            isCShape: false,
          });
        } else {
          const dryPts = closedLoop.filter((p) => !water.isOpenOcean(p.x, p.y));
          const trimmed = trimBeltwayToJunctions(dryPts, paths);
          if (trimmed && trimmed.length >= 3) {
            paths.push({
              id: 'hw-beltway-1',
              points: trimmed,
              isLoop: false,
              isCShape: true,
            });
          }
        }
      }
    }
  }

  return paths;
}

function isBlockDryAndClear(
  poly: CityPolygon,
  water: WaterMaskSampler,
): boolean {
  if (poly.length < 3) return false;
  const center = polygonCenter(poly);
  if (center.x < -0.06 || center.x > 1.06 || center.y < -0.06 || center.y > 1.06) {
    return false;
  }
  if (!water.hasWater) return true;
  if (water.isWater(center.x, center.y)) return false;
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i]!;
    const b = poly[(i + 1) % poly.length]!;
    if (water.isWater(a.x, a.y)) return false;
    if (water.isWater((a.x + b.x) * 0.5, (a.y + b.y) * 0.5)) return false;
  }
  return true;
}

export function generateCityLayout(recipe: CityRecipe): CityLayout {
  const orient = getOrientationMeta(recipe.orientation);
  const aspect = orient.gridWidth / Math.max(1, orient.gridHeight);
  const rng = createMulberry32(hashSeedString(`${recipe.seed}:city:${recipe.template}`));
  const warpNoise = createSimplexNoise2D(`${recipe.seed}:city-warp`);

  const density = clamp01(recipe.sliders.density / 100);
  const regularity = clamp01(recipe.sliders.gridRegularity / 100);
  const waterfront = clamp(recipe.sliders.waterfront, 0, 100);
  const greenSpace = clamp01(recipe.sliders.greenSpace / 100);
  const highwaysSlider = clamp01(recipe.sliders.highways / 100);

  const water = buildWaterModel(recipe.template, waterfront, recipe.seed, aspect);

  // Build 3–6 organic districts / neighborhoods
  const districtCount = clamp(Math.round(3 + (1 - regularity) * 2 + (density > 0.55 ? 1 : 0)), 3, 6);
  const districts = generateDistricts(districtCount, regularity, rng);

  // Build smooth Catmull-Rom highway polylines first so buildings can clip cleanly around them
  const highwayPolylines = buildOrganicHighways(
    recipe.template,
    highwaysSlider,
    regularity,
    water,
    rng,
  );

  const roads: CityRoadSegment[] = [];
  const bridgeCandidates: BridgeCandidate[] = [];
  const highwaySegmentsForClipping: CityRoadSegment[] = [];

  for (const hwPath of highwayPolylines) {
    const poly = hwPath.points;
    for (let s = 0; s < poly.length - 1; s++) {
      const a = poly[s]!;
      const b = poly[s + 1]!;
      // Final safety check: skip any highway edge whose midpoint is in open ocean
      const mx = (a.x + b.x) * 0.5;
      const my = (a.y + b.y) * 0.5;
      if (water.isOpenOcean(mx, my)) continue;
      const before = roads.length;
      splitSegmentByWater(a, b, 'highway', water, roads, bridgeCandidates);
      for (let k = before; k < roads.length; k++) {
        highwaySegmentsForClipping.push(roads[k]!);
      }
    }
  }

  // Park anchor (nudged out of open water)
  const landCenter = findSafeLandCentroid(water);
  const parkCenterX = clamp(landCenter.x + (rng() - 0.5) * 0.34, 0.18, 0.82);
  const parkCenterY = clamp(landCenter.y + (rng() - 0.5) * 0.34, 0.18, 0.82);
  const bigParkRadius = greenSpace > 0.18 ? 0.045 + greenSpace * 0.1 : 0;

  const blocks: CityBlock[] = [];
  const parks: CityPolygon[] = [];
  const warpAmp = (1 - regularity) * 0.016;

  // Track emitted district boundary arterials
  const addDistrictSeamBoulevards = () => {
    for (let i = 0; i < districts.length; i++) {
      const cell = buildDistrictVoronoiCell(i, districts);
      for (let k = 0; k < cell.length; k++) {
        const a = cell[k]!;
        const b = cell[(k + 1) % cell.length]!;
        // Only emit internal seams (skip outer frame edges)
        const onFrame =
          (a.x < -0.07 && b.x < -0.07) ||
          (a.x > 1.07 && b.x > 1.07) ||
          (a.y < -0.07 && b.y < -0.07) ||
          (a.y > 1.07 && b.y > 1.07);
        if (onFrame) continue;
        // Deduplicate shared edges by emitting only when a <= b lexicographically
        if (a.x < b.x - 1e-6 || (Math.abs(a.x - b.x) <= 1e-6 && a.y < b.y)) {
          splitSegmentByWater(a, b, 'arterial', water, roads, bridgeCandidates);
        }
      }
    }
  };
  addDistrictSeamBoulevards();

  // Optional diagonal boulevard in North American high-regularity mode for character
  if (regularity >= 0.72 && rng() < 0.65) {
    const dStart: CityPoint = { x: rng() * 0.35, y: 0.02 };
    const dEnd: CityPoint = { x: 0.65 + rng() * 0.35, y: 0.98 };
    splitSegmentByWater(dStart, dEnd, 'arterial', water, roads, bridgeCandidates);
  }

  // Generate oriented street lattices inside each district's Voronoi cell
  const baseBlockStep = 0.082 - density * 0.036; // ~0.046..0.082

  for (let dIdx = 0; dIdx < districts.length; dIdx++) {
    const dist = districts[dIdx]!;
    const cell = buildDistrictVoronoiCell(dIdx, districts);
    if (cell.length < 3) continue;

    const cosA = Math.cos(dist.angle);
    const sinA = Math.sin(dist.angle);
    const stepX = Math.max(0.034, baseBlockStep * dist.blockScale);
    const stepY = Math.max(0.034, baseBlockStep * dist.blockScale * (0.86 + rng() * 0.24));
    const localDensity = clamp01(density + dist.densityBias);

    // Compute cell extent in district-local coordinates
    let minU = Infinity;
    let maxU = -Infinity;
    let minV = Infinity;
    let maxV = -Infinity;
    for (const p of cell) {
      const dx = p.x - dist.cx;
      const dy = p.y - dist.cy;
      const u = dx * cosA + dy * sinA;
      const v = -dx * sinA + dy * cosA;
      if (u < minU) minU = u;
      if (u > maxU) maxU = u;
      if (v < minV) minV = v;
      if (v > maxV) maxV = v;
    }

    const toWorld = (u: number, v: number): CityPoint => {
      const wx = dist.cx + u * cosA - v * sinA;
      const wy = dist.cy + u * sinA + v * cosA;
      if (warpAmp < 1e-4) return { x: wx, y: wy };
      return {
        x: wx + warpNoise.fbm(wx * 3.1, wy * 3.1, 2) * warpAmp,
        y: wy + warpNoise.fbm(wx * 3.1 + 4.3, wy * 3.1 - 1.9, 2) * warpAmp,
      };
    };

    const uLines: number[] = [];
    for (let u = Math.floor(minU / stepX) * stepX; u <= maxU + stepX; u += stepX) {
      uLines.push(u);
    }
    const vLines: number[] = [];
    for (let v = Math.floor(minV / stepY) * stepY; v <= maxV + stepY; v += stepY) {
      vLines.push(v);
    }

    // Clip a segment to the district Voronoi cell
    const clipToCell = (a: CityPoint, b: CityPoint): [CityPoint, CityPoint] | null => {
      let p0 = a;
      let p1 = b;
      for (let j = 0; j < districts.length; j++) {
        if (j === dIdx) continue;
        const o = districts[j]!;
        const res = clipSegmentHalfPlane(
          p0,
          p1,
          (dist.cx + o.cx) * 0.5,
          (dist.cy + o.cy) * 0.5,
          o.cx - dist.cx,
          o.cy - dist.cy,
        );
        if (!res) return null;
        p0 = res[0];
        p1 = res[1];
      }
      return [p0, p1];
    };

    // Emit district streets clipped cleanly to Voronoi boundary & water
    const artEvery = Math.max(2, Math.round(4 - highwaysSlider * 1.4));
    for (let r = 0; r < vLines.length; r++) {
      const kind: 'arterial' | 'street' = r % artEvery === 0 ? 'arterial' : 'street';
      const v = vLines[r]!;
      for (let c = 0; c < uLines.length - 1; c++) {
        const clipped = clipToCell(toWorld(uLines[c]!, v), toWorld(uLines[c + 1]!, v));
        if (!clipped) continue;
        splitSegmentByWater(clipped[0], clipped[1], kind, water, roads, bridgeCandidates);
      }
    }
    for (let c = 0; c < uLines.length; c++) {
      const kind: 'arterial' | 'street' = c % artEvery === 0 ? 'arterial' : 'street';
      const u = uLines[c]!;
      for (let r = 0; r < vLines.length - 1; r++) {
        const clipped = clipToCell(toWorld(u, vLines[r]!), toWorld(u, vLines[r + 1]!));
        if (!clipped) continue;
        splitSegmentByWater(clipped[0], clipped[1], kind, water, roads, bridgeCandidates);
      }
    }

    // Emit blocks clipped cleanly to district cell & dry land
    for (let r = 0; r < vLines.length - 1; r++) {
      for (let c = 0; c < uLines.length - 1; c++) {
        const rawQuad: CityPolygon = [
          toWorld(uLines[c]!, vLines[r]!),
          toWorld(uLines[c + 1]!, vLines[r]!),
          toWorld(uLines[c + 1]!, vLines[r + 1]!),
          toWorld(uLines[c]!, vLines[r + 1]!),
        ];

        // Clip block against every neighboring district bisector
        let poly = rawQuad;
        for (let j = 0; j < districts.length; j++) {
          if (j === dIdx) continue;
          const o = districts[j]!;
          poly = clipPolygonHalfPlane(
            poly,
            (dist.cx + o.cx) * 0.5,
            (dist.cy + o.cy) * 0.5,
            o.cx - dist.cx,
            o.cy - dist.cy,
          );
          if (poly.length < 3) break;
        }
        if (poly.length < 3) continue;

        const insetPoly = shrinkPolygon(poly, 0.84);
        if (!isBlockDryAndClear(insetPoly, water)) continue;

        const center = polygonCenter(insetPoly);
        const distPark = Math.hypot(center.x - parkCenterX, center.y - parkCenterY);
        const noisePark = warpNoise.fbm(center.x * 5.2, center.y * 5.2, 2);
        const isCentralPark = distPark < bigParkRadius && greenSpace > 0.2;
        const isPocketPark =
          !isCentralPark &&
          (rng() < greenSpace * 0.34 || noisePark > 0.72 - greenSpace * 0.36);

        if (isCentralPark || isPocketPark) {
          parks.push(insetPoly);
          blocks.push({ polygon: insetPoly, isPark: true, buildings: [] });
        } else {
          const buildings = buildBuildingsInsidePolygon(
            insetPoly,
            localDensity,
            rng,
            highwaySegmentsForClipping,
          );
          blocks.push({ polygon: insetPoly, isPark: false, buildings });
        }
      }
    }
  }

  // Guarantee sparse edge-to-edge arterials even when density is very low (0..15)
  if (density < 0.2) {
    const spareY = clamp(landCenter.y + (rng() - 0.5) * 0.18, 0.25, 0.75);
    const spareX = clamp(landCenter.x + (rng() - 0.5) * 0.18, 0.25, 0.75);
    splitSegmentByWater({ x: 0, y: spareY }, { x: 1, y: spareY }, 'arterial', water, roads, bridgeCandidates);
    splitSegmentByWater({ x: spareX, y: 0 }, { x: spareX, y: 1 }, 'arterial', water, roads, bridgeCandidates);
  }

  // Build district metadata clipped cleanly to [0, 1] x [0, 1] for live vector overlay
  const districtInfos: CityDistrictInfo[] = districts.map((d, index) => {
    let clipped = buildDistrictVoronoiCell(index, districts);
    clipped = clipPolygonHalfPlane(clipped, 0, 0, -1, 0);
    clipped = clipPolygonHalfPlane(clipped, 1, 0, 1, 0);
    clipped = clipPolygonHalfPlane(clipped, 0, 0, 0, -1);
    clipped = clipPolygonHalfPlane(clipped, 0, 1, 0, 1);
    const safePoly = clipped.map((p) => ({ x: clamp01(p.x), y: clamp01(p.y) }));
    const center = safePoly.length >= 3 ? polygonCenter(safePoly) : { x: clamp01(d.cx), y: clamp01(d.cy) };
    return {
      id: `cdist-${index + 1}`,
      index,
      cx: clamp01(center.x),
      cy: clamp01(center.y),
      angle: d.angle,
      blockScale: d.blockScale,
      polygon: safePoly,
      isCore: index === 0,
    };
  });

  // Promote 3–7 well-spaced bank-to-bank crossings (slightly higher cap on island-city)
  const maxBridges = recipe.template === 'island-city' ? 8 : 6;
  const bridges = selectWellSpacedBridges(bridgeCandidates, maxBridges, 0.085);
  for (const b of bridges) {
    roads.push(b);
  }

  return {
    width: orient.gridWidth,
    height: orient.gridHeight,
    template: recipe.template,
    waterPolygons: water.waterPolygons,
    riverPaths: water.riverPaths,
    districts: districtInfos,
    highwayPolylines,
    blocks,
    parks,
    roads,
    bridges,
  };
}

interface CityPalette {
  ground: string;
  park: string;
  parkBorder: string;
  water: string;
  waterEdge: string;
  building: string;
  buildingStroke: string;
  streetCasing: string;
  streetFill: string;
  arterialCasing: string;
  arterialFill: string;
  highwayCasing: string;
  highwayFill: string;
  bridgeDeck: string;
  bridgeAbutment: string;
  gridTick?: string;
}

function getCityPalette(style: CityStyleId): CityPalette {
  switch (style) {
    case 'dark-metro':
      return {
        ground: '#181b22',
        park: '#1e3529',
        parkBorder: '#264736',
        water: '#0c1626',
        waterEdge: '#243c5e',
        building: '#222733',
        buildingStroke: '#2b3242',
        streetCasing: '#12151b',
        streetFill: '#3b4354',
        arterialCasing: '#11141a',
        arterialFill: '#6e7b91',
        highwayCasing: '#291e0f',
        highwayFill: '#d99a3b',
        bridgeDeck: '#4f5a70',
        bridgeAbutment: '#8592aa',
      };
    case 'blueprint-urban':
      return {
        ground: '#0a182b',
        park: '#0f2b3a',
        parkBorder: '#1f536e',
        water: '#060f1d',
        waterEdge: '#266994',
        building: '#0f2238',
        buildingStroke: '#1e466b',
        streetCasing: '#071221',
        streetFill: 'rgba(56, 189, 248, 0.34)',
        arterialCasing: '#081526',
        arterialFill: 'rgba(125, 211, 252, 0.62)',
        highwayCasing: '#0c2740',
        highwayFill: '#38bdf8',
        bridgeDeck: '#7dd3fc',
        bridgeAbutment: '#bae6fd',
        gridTick: 'rgba(56, 189, 248, 0.22)',
      };
    case 'clean-roadmap':
    default:
      return {
        ground: '#efeae0',
        park: '#cde2be',
        parkBorder: '#b2cca1',
        water: '#9ec5de',
        waterEdge: '#6e9cbd',
        building: '#e3dcd0',
        buildingStroke: '#d4ccbe',
        streetCasing: '#d3ccc0',
        streetFill: '#ffffff',
        arterialCasing: '#c7beae',
        arterialFill: '#fffdf7',
        highwayCasing: '#b6893b',
        highwayFill: '#f4c668',
        bridgeDeck: '#e9e2d6',
        bridgeAbutment: '#8e8679',
      };
  }
}

function drawPolygon(
  ctx: CanvasRenderingContext2D,
  poly: CityPolygon,
  w: number,
  h: number,
): void {
  if (poly.length < 3) return;
  ctx.beginPath();
  ctx.moveTo(poly[0]!.x * w, poly[0]!.y * h);
  for (let i = 1; i < poly.length; i++) {
    ctx.lineTo(poly[i]!.x * w, poly[i]!.y * h);
  }
  ctx.closePath();
}

function traceRiverPath(
  ctx: CanvasRenderingContext2D,
  river: CityRiverPath,
  w: number,
  h: number,
): void {
  if (river.points.length < 2) return;
  ctx.beginPath();
  ctx.moveTo(river.points[0]!.x * w, river.points[0]!.y * h);
  for (let i = 1; i < river.points.length; i++) {
    ctx.lineTo(river.points[i]!.x * w, river.points[i]!.y * h);
  }
}

export interface RenderCityOptions {
  /**
   * When true (Slice 2 default), renders ONLY the ground fill, parks, building footprints,
   * and unified seam-free water mask so highways, arterials, streets & bridges render live
   * as crisp zoom-independent SVG vectors.
   */
  backdropOnly?: boolean;
}

export function renderCityToCanvas(
  canvas: HTMLCanvasElement,
  layout: CityLayout,
  style: CityStyleId,
  _seed: string,
  options?: RenderCityOptions,
): void {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  const backdropOnly = options?.backdropOnly ?? false;
  const w = canvas.width;
  const h = canvas.height;
  const minDim = Math.min(w, h);
  const unit = minDim / 640;
  const palette = getCityPalette(style);

  ctx.save();

  // 1. Base ground
  ctx.fillStyle = palette.ground;
  ctx.fillRect(0, 0, w, h);

  // 2. Parks & green spaces
  ctx.fillStyle = palette.park;
  ctx.strokeStyle = palette.parkBorder;
  ctx.lineWidth = Math.max(0.6, 0.9 * unit);
  for (const park of layout.parks) {
    drawPolygon(ctx, park, w, h);
    ctx.fill();
    ctx.stroke();
  }

  // 3. Subtle building block footprints
  ctx.fillStyle = palette.building;
  ctx.strokeStyle = palette.buildingStroke;
  ctx.lineWidth = Math.max(0.4, 0.65 * unit);
  for (const block of layout.blocks) {
    if (block.isPark) continue;
    for (const bldg of block.buildings) {
      drawPolygon(ctx, bldg, w, h);
      ctx.fill();
      ctx.stroke();
    }
  }

  // 4. Unified seam-free water mask (single shoreline outline on true water-to-land edges ONLY)
  if (layout.waterPolygons.length > 0 || layout.riverPaths.length > 0) {
    const bankPx = Math.max(1.2, 2.2 * unit);
    const waterCanvas = document.createElement('canvas');
    waterCanvas.width = w;
    waterCanvas.height = h;
    const wCtx = waterCanvas.getContext('2d');

    if (wCtx) {
      wCtx.lineCap = 'round';
      wCtx.lineJoin = 'round';
      wCtx.fillStyle = '#ffffff';
      wCtx.strokeStyle = '#ffffff';
      for (const waterPoly of layout.waterPolygons) {
        drawPolygon(wCtx, waterPoly, w, h);
        wCtx.fill();
      }
      for (const river of layout.riverPaths) {
        traceRiverPath(wCtx, river, w, h);
        wCtx.lineWidth = river.halfWidth * 2 * minDim;
        wCtx.stroke();
      }

      // Single silhouette shoreline halo via offset tinted mask (zero internal river-intersection seams)
      const edgeCanvas = document.createElement('canvas');
      edgeCanvas.width = w;
      edgeCanvas.height = h;
      const eCtx = edgeCanvas.getContext('2d');
      if (eCtx) {
        const offsets = 12;
        for (let i = 0; i < offsets; i++) {
          const ang = (i / offsets) * Math.PI * 2;
          eCtx.drawImage(
            waterCanvas,
            Math.cos(ang) * bankPx,
            Math.sin(ang) * bankPx,
          );
        }
        eCtx.globalCompositeOperation = 'source-in';
        eCtx.fillStyle = palette.waterEdge;
        eCtx.fillRect(0, 0, w, h);
        ctx.drawImage(edgeCanvas, 0, 0);
      }

      // Interior unified water fill
      wCtx.globalCompositeOperation = 'source-in';
      wCtx.fillStyle = palette.water;
      wCtx.fillRect(0, 0, w, h);
      ctx.drawImage(waterCanvas, 0, 0);
    } else {
      // Fallback if 2D offscreen context unavailable
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.fillStyle = palette.water;
      ctx.strokeStyle = palette.water;
      for (const waterPoly of layout.waterPolygons) {
        drawPolygon(ctx, waterPoly, w, h);
        ctx.fill();
      }
      for (const river of layout.riverPaths) {
        traceRiverPath(ctx, river, w, h);
        ctx.lineWidth = river.halfWidth * 2 * minDim;
        ctx.stroke();
      }
    }
  }

  if (!backdropOnly) {
    // Helper to stroke road layers with casing
    const strokeLayer = (
      segments: CityRoadSegment[],
      casingColor: string,
      fillColor: string,
      fillWidth: number,
      casingExtra: number,
    ) => {
      if (segments.length === 0) return;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.beginPath();
      for (const s of segments) {
        ctx.moveTo(s.x0 * w, s.y0 * h);
        ctx.lineTo(s.x1 * w, s.y1 * h);
      }
      ctx.strokeStyle = casingColor;
      ctx.lineWidth = fillWidth + casingExtra;
      ctx.stroke();

      ctx.strokeStyle = fillColor;
      ctx.lineWidth = fillWidth;
      ctx.stroke();
    };

    const streets = layout.roads.filter((r) => r.kind === 'street' && !r.isBridge);
    const arterials = layout.roads.filter((r) => r.kind === 'arterial' && !r.isBridge);
    const highways = layout.roads.filter((r) => r.kind === 'highway' && !r.isBridge);

    const streetW = Math.max(1.0, 2.0 * unit);
    const arterialW = Math.max(1.6, 3.9 * unit);
    const highwayW = Math.max(2.2, 5.6 * unit);

    // 5. Land road hierarchy (streets -> arterials -> highways)
    strokeLayer(streets, palette.streetCasing, palette.streetFill, streetW, Math.max(0.6, 1.1 * unit));
    strokeLayer(arterials, palette.arterialCasing, palette.arterialFill, arterialW, Math.max(0.9, 1.7 * unit));
    strokeLayer(highways, palette.highwayCasing, palette.highwayFill, highwayW, Math.max(1.2, 2.4 * unit));

    // 6. Bank-to-bank bridges with crisp angle-aligned decks & abutments
    if (layout.bridges.length > 0) {
      ctx.lineCap = 'butt';
      for (const b of layout.bridges) {
        const x0 = b.x0 * w;
        const y0 = b.y0 * h;
        const x1 = b.x1 * w;
        const y1 = b.y1 * h;
        const angle = Math.atan2(y1 - y0, x1 - x0);
        const isHw = b.kind === 'highway';
        const deckW = isHw ? highwayW + 2.2 * unit : arterialW + 1.8 * unit;
        const railingW = deckW + Math.max(1.4, 2.4 * unit);

        ctx.beginPath();
        ctx.moveTo(x0, y0);
        ctx.lineTo(x1, y1);
        ctx.strokeStyle = palette.bridgeAbutment;
        ctx.lineWidth = railingW;
        ctx.stroke();

        ctx.strokeStyle = palette.bridgeDeck;
        ctx.lineWidth = deckW;
        ctx.stroke();

        ctx.strokeStyle = isHw ? palette.highwayFill : palette.arterialFill;
        ctx.lineWidth = isHw ? highwayW * 0.85 : arterialW * 0.85;
        ctx.stroke();

        const abutLen = railingW * 0.62;
        const abutThick = Math.max(1.5, 2.4 * unit);
        ctx.fillStyle = palette.bridgeAbutment;
        for (const [ax, ay] of [
          [x0, y0],
          [x1, y1],
        ] as const) {
          ctx.save();
          ctx.translate(ax, ay);
          ctx.rotate(angle);
          ctx.fillRect(-abutThick * 0.5, -abutLen, abutThick, abutLen * 2);
          ctx.restore();
        }
      }
    }
  }

  // 7. Subtle architectural border ticks in Blueprint style (no baked text!)
  if (palette.gridTick) {
    ctx.strokeStyle = palette.gridTick;
    ctx.lineWidth = Math.max(0.8, 1.1 * unit);
    const step = 64 * unit;
    for (let x = step; x < w; x += step) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, 9 * unit);
      ctx.moveTo(x, h);
      ctx.lineTo(x, h - 9 * unit);
      ctx.stroke();
    }
    for (let y = step; y < h; y += step) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(9 * unit, y);
      ctx.moveTo(w, y);
      ctx.lineTo(w - 9 * unit, y);
      ctx.stroke();
    }
  }

  ctx.restore();
}

export async function bakeCityToBlob(
  recipe: CityRecipe,
  options?: RenderCityOptions,
): Promise<{ blob: Blob; width: number; height: number; layout: CityLayout }> {
  const orient = getOrientationMeta(recipe.orientation);
  const layout = generateCityLayout(recipe);

  const canvas = document.createElement('canvas');
  canvas.width = orient.bakeWidth;
  canvas.height = orient.bakeHeight;
  renderCityToCanvas(canvas, layout, recipe.style, recipe.seed, options);

  const blob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(
      (b) => {
        if (b) resolve(b);
        else reject(new Error('Failed to bake city map canvas to PNG image.'));
      },
      'image/png',
    );
  });

  return {
    blob,
    width: orient.bakeWidth,
    height: orient.bakeHeight,
    layout,
  };
}
