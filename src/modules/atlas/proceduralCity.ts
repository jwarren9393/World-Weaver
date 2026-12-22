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
  /** @deprecated Legacy saved slider field ignored on generation (v0.10.3). */
  highways?: number; // 0..100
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
  kind: 'arterial' | 'street';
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

export interface CityLayout {
  width: number;
  height: number;
  template: CityTemplateId;
  waterPolygons: CityPolygon[];
  riverPaths: CityRiverPath[];
  districts: CityDistrictInfo[];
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
    description: 'Dense inland arterial and street-grid metropolis',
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
      return { scaleValue: 20, scaleUnits: 'mi' };
    case 'river-city':
      return { scaleValue: 15, scaleUnits: 'mi' };
    case 'coastal-city':
      return { scaleValue: 12, scaleUnits: 'mi' };
    case 'island-city':
      return { scaleValue: 10, scaleUnits: 'mi' };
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
    // At high regularity: crisp orthogonal grid (strictly 0 deg at gridRegularity = 100)
    const maxDelta = regularity >= 0.99
      ? 0
      : regularity >= 0.7
        ? (1 - regularity) * 0.35
        : 0.18 + (1 - regularity) * 0.52;
    const angleDelta = maxDelta === 0 || (i === 0 && regularity >= 0.75 && rng() < 0.45)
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
): CityPolygon[] {
  if (poly.length < 3) return [];
  const area = polygonArea(poly);
  if (area < 0.00018) return [];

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
      if (rng() < 0.65) {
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
        buildings.push(lot);
      }
    }
    return buildings;
  }

  // Non-quad clipped edge block: inset cleanly
  const inset = shrinkPolygon(poly, 0.68);
  if (rng() < 0.55 + density * 0.25) {
    buildings.push(inset);
  }
  return buildings;
}

interface BridgeCandidate {
  seg: CityRoadSegment;
  midpoint: CityPoint;
  spanLength: number;
  priority: number; // higher = more important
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
  kind: 'arterial' | 'street',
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
      // Water run on arterial: valid bridge ONLY if BOTH sides touch confirmed land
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
        const maxSpan = 0.2;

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
            priority: 1,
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
  // Prioritize shorter, cleaner crossings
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

  const water = buildWaterModel(recipe.template, waterfront, recipe.seed, aspect);

  // Build 3–6 organic districts / neighborhoods
  const districtCount = clamp(Math.round(3 + (1 - regularity) * 2 + (density > 0.55 ? 1 : 0)), 3, 6);
  const districts = generateDistricts(districtCount, regularity, rng);

  const roads: CityRoadSegment[] = [];
  const bridgeCandidates: BridgeCandidate[] = [];

  // Park anchor (nudged out of open water)
  const landCenter = findSafeLandCentroid(water);
  const parkCenterX = clamp(landCenter.x + (rng() - 0.5) * 0.34, 0.18, 0.82);
  const parkCenterY = clamp(landCenter.y + (rng() - 0.5) * 0.34, 0.18, 0.82);
  const bigParkRadius = greenSpace > 0.18 ? 0.045 + greenSpace * 0.1 : 0;

  const blocks: CityBlock[] = [];
  const parks: CityPolygon[] = [];
  const warpAmp = regularity >= 0.99 ? 0 : (1 - regularity) * 0.016;

  // One unified, city-wide street grid (no clipping or shearing against Voronoi district seams).
  // Districts are assigned to each block afterward by centroid -> nearest district seed.
  const baseBlockStep = 0.082 - density * 0.036; // ~0.046..0.082
  const cityAngle = regularity >= 0.99 ? 0 : (rng() - 0.5) * (1 - regularity) * 0.32;
  const cosA = Math.cos(cityAngle);
  const sinA = Math.sin(cityAngle);
  const originX = 0.5;
  const originY = 0.5;
  const stepX = Math.max(0.036, baseBlockStep);
  const stepY = Math.max(0.036, baseBlockStep * (0.88 + rng() * 0.22));

  // Project the oversized city bounding box [-0.06, 1.06]^2 into grid-local (u, v) coordinates
  const frameCorners: CityPoint[] = [
    { x: -0.06, y: -0.06 },
    { x: 1.06, y: -0.06 },
    { x: 1.06, y: 1.06 },
    { x: -0.06, y: 1.06 },
  ];
  let minU = Infinity;
  let maxU = -Infinity;
  let minV = Infinity;
  let maxV = -Infinity;
  for (const p of frameCorners) {
    const dx = p.x - originX;
    const dy = p.y - originY;
    const u = dx * cosA + dy * sinA;
    const v = -dx * sinA + dy * cosA;
    if (u < minU) minU = u;
    if (u > maxU) maxU = u;
    if (v < minV) minV = v;
    if (v > maxV) maxV = v;
  }

  const toWorld = (u: number, v: number): CityPoint => {
    const wx = originX + u * cosA - v * sinA;
    const wy = originY + u * sinA + v * cosA;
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

  // Emit unified city-wide streets & arterials clipped only against water / waterways.
  // When warpAmp is zero (gridRegularity = 100), clip full straight lines so river crossings
  // are detected continuously across the entire city with zero diagonal seam breaks.
  const artEvery = 3;
  if (warpAmp < 1e-4 && uLines.length >= 2 && vLines.length >= 2) {
    const uMin = uLines[0]!;
    const uMax = uLines[uLines.length - 1]!;
    const vMin = vLines[0]!;
    const vMax = vLines[vLines.length - 1]!;
    for (let r = 0; r < vLines.length; r++) {
      const kind: 'arterial' | 'street' = r % artEvery === 0 ? 'arterial' : 'street';
      const v = vLines[r]!;
      splitSegmentByWater(toWorld(uMin, v), toWorld(uMax, v), kind, water, roads, bridgeCandidates);
    }
    for (let c = 0; c < uLines.length; c++) {
      const kind: 'arterial' | 'street' = c % artEvery === 0 ? 'arterial' : 'street';
      const u = uLines[c]!;
      splitSegmentByWater(toWorld(u, vMin), toWorld(u, vMax), kind, water, roads, bridgeCandidates);
    }
  } else {
    const collectBridgesAlongPolyline = (pts: CityPoint[], kind: 'arterial' | 'street') => {
      if (!water.hasWater || kind === 'street' || pts.length < 2) return;
      // Sample the whole continuous warped line so crossings wider than one block still form bridges
      const samplesPerSeg = 6;
      const flat: CityPoint[] = [];
      for (let i = 0; i < pts.length - 1; i++) {
        const a = pts[i]!;
        const b = pts[i + 1]!;
        for (let s = 0; s < samplesPerSeg; s++) {
          const t = s / samplesPerSeg;
          flat.push({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });
        }
      }
      flat.push(pts[pts.length - 1]!);
      const states = flat.map((p) => water.isWater(p.x, p.y));

      let runStart = 0;
      while (runStart < states.length) {
        if (!states[runStart]) {
          runStart++;
          continue;
        }
        let runEnd = runStart;
        while (runEnd + 1 < states.length && states[runEnd + 1]) {
          runEnd++;
        }
        const hasLandBefore = runStart > 0 && !states[runStart - 1];
        const hasLandAfter = runEnd + 1 < states.length && !states[runEnd + 1];
        if (hasLandBefore && hasLandAfter) {
          const leftA = flat[runStart - 1]!;
          const leftB = flat[runStart]!;
          const rightA = flat[runEnd + 1]!;
          const rightB = flat[runEnd]!;
          const leftRef = refineWaterBoundary(leftA, leftB, 0, 1, water);
          const rightRef = refineWaterBoundary(rightA, rightB, 0, 1, water);
          const x0 = leftA.x + (leftB.x - leftA.x) * leftRef.landT;
          const y0 = leftA.y + (leftB.y - leftA.y) * leftRef.landT;
          const x1 = rightA.x + (rightB.x - rightA.x) * rightRef.landT;
          const y1 = rightA.y + (rightB.y - rightA.y) * rightRef.landT;
          const mx = (x0 + x1) * 0.5;
          const my = (y0 + y1) * 0.5;
          const spanLength = Math.hypot((x1 - x0) * water.scaleX, (y1 - y0) * water.scaleY);
          const crossingAngleDeg = computeWaterCrossingAngleDeg(x0, y0, x1, y1, water);
          if (
            !water.isOpenOcean(mx, my) &&
            crossingAngleDeg >= 35 &&
            spanLength >= 0.012 &&
            spanLength <= 0.2 &&
            !water.isWater(x0, y0) &&
            !water.isWater(x1, y1) &&
            water.isWater(mx, my)
          ) {
            bridgeCandidates.push({
              seg: { x0, y0, x1, y1, kind, isBridge: true },
              midpoint: { x: mx, y: my },
              spanLength,
              priority: 1,
            });
          }
        }
        runStart = runEnd + 1;
      }
    };

    const dummyBridges: BridgeCandidate[] = [];
    for (let r = 0; r < vLines.length; r++) {
      const kind: 'arterial' | 'street' = r % artEvery === 0 ? 'arterial' : 'street';
      const v = vLines[r]!;
      const linePts: CityPoint[] = [];
      for (let c = 0; c < uLines.length; c++) {
        linePts.push(toWorld(uLines[c]!, v));
      }
      for (let c = 0; c < linePts.length - 1; c++) {
        splitSegmentByWater(linePts[c]!, linePts[c + 1]!, kind, water, roads, dummyBridges);
      }
      collectBridgesAlongPolyline(linePts, kind);
    }
    for (let c = 0; c < uLines.length; c++) {
      const kind: 'arterial' | 'street' = c % artEvery === 0 ? 'arterial' : 'street';
      const u = uLines[c]!;
      const linePts: CityPoint[] = [];
      for (let r = 0; r < vLines.length; r++) {
        linePts.push(toWorld(u, vLines[r]!));
      }
      for (let r = 0; r < linePts.length - 1; r++) {
        splitSegmentByWater(linePts[r]!, linePts[r + 1]!, kind, water, roads, dummyBridges);
      }
      collectBridgesAlongPolyline(linePts, kind);
    }
  }

  // Helper: assign each generated block to its owning district by nearest Voronoi seed
  const findNearestDistrict = (x: number, y: number): District => {
    let best = districts[0]!;
    let bestDistSq = Infinity;
    for (let i = 0; i < districts.length; i++) {
      const d = districts[i]!;
      const dx = d.cx - x;
      const dy = d.cy - y;
      const dSq = dx * dx + dy * dy;
      if (dSq < bestDistSq) {
        bestDistSq = dSq;
        best = d;
      }
    }
    return best;
  };

  // Emit clean rectangular city blocks on the unified grid (clipped only by water & perimeter)
  for (let r = 0; r < vLines.length - 1; r++) {
    for (let c = 0; c < uLines.length - 1; c++) {
      const rawQuad: CityPolygon = [
        toWorld(uLines[c]!, vLines[r]!),
        toWorld(uLines[c + 1]!, vLines[r]!),
        toWorld(uLines[c + 1]!, vLines[r + 1]!),
        toWorld(uLines[c]!, vLines[r + 1]!),
      ];

      const insetPoly = shrinkPolygon(rawQuad, 0.84);
      if (!isBlockDryAndClear(insetPoly, water)) continue;

      const center = polygonCenter(insetPoly);
      const ownerDistrict = findNearestDistrict(center.x, center.y);
      const localDensity = clamp01(density + ownerDistrict.densityBias);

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
        const buildings = buildBuildingsInsidePolygon(insetPoly, localDensity, rng);
        blocks.push({ polygon: insetPoly, isPark: false, buildings });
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
        bridgeDeck: '#e9e2d6',
        bridgeAbutment: '#8e8679',
      };
  }
}

let cityWaterScratchCanvas: HTMLCanvasElement | null = null;
let cityEdgeScratchCanvas: HTMLCanvasElement | null = null;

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
   * and unified seam-free water mask so arterials, streets & bridges render live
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
    if (!cityWaterScratchCanvas) {
      cityWaterScratchCanvas = document.createElement('canvas');
    }
    const waterCanvas = cityWaterScratchCanvas;
    if (waterCanvas.width !== w) waterCanvas.width = w;
    if (waterCanvas.height !== h) waterCanvas.height = h;
    const wCtx = waterCanvas.getContext('2d');

    if (wCtx) {
      wCtx.globalCompositeOperation = 'source-over';
      wCtx.clearRect(0, 0, w, h);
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
      if (!cityEdgeScratchCanvas) {
        cityEdgeScratchCanvas = document.createElement('canvas');
      }
      const edgeCanvas = cityEdgeScratchCanvas;
      if (edgeCanvas.width !== w) edgeCanvas.width = w;
      if (edgeCanvas.height !== h) edgeCanvas.height = h;
      const eCtx = edgeCanvas.getContext('2d');
      if (eCtx) {
        eCtx.globalCompositeOperation = 'source-over';
        eCtx.clearRect(0, 0, w, h);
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

    const streetW = Math.max(1.0, 2.0 * unit);
    const arterialW = Math.max(1.6, 3.9 * unit);

    // 5. Land road hierarchy (streets -> arterials)
    strokeLayer(streets, palette.streetCasing, palette.streetFill, streetW, Math.max(0.6, 1.1 * unit));
    strokeLayer(arterials, palette.arterialCasing, palette.arterialFill, arterialW, Math.max(0.9, 1.7 * unit));

    // 6. Bank-to-bank bridges with crisp angle-aligned decks & abutments
    if (layout.bridges.length > 0) {
      ctx.lineCap = 'butt';
      for (const b of layout.bridges) {
        const x0 = b.x0 * w;
        const y0 = b.y0 * h;
        const x1 = b.x1 * w;
        const y1 = b.y1 * h;
        const angle = Math.atan2(y1 - y0, x1 - x0);
        const deckW = arterialW + 1.8 * unit;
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

        ctx.strokeStyle = palette.arterialFill;
        ctx.lineWidth = arterialW * 0.85;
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
