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

export interface CityLayout {
  width: number;
  height: number;
  template: CityTemplateId;
  waterPolygons: CityPolygon[];
  riverPaths: CityRiverPath[];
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

function shrinkPolygon(poly: CityPolygon, factor: number): CityPolygon {
  const c = polygonCenter(poly);
  return poly.map((p) => ({
    x: c.x + (p.x - c.x) * factor,
    y: c.y + (p.y - c.y) * factor,
  }));
}

interface WaterMaskSampler {
  isWater(x: number, y: number): boolean;
  waterPolygons: CityPolygon[];
  riverPaths: CityRiverPath[];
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

  const waterPolygons: CityPolygon[] = [];
  const riverPaths: CityRiverPath[] = [];

  if (template === 'coastal-city') {
    // Curving bay along bottom or right edge depending on seed
    const edgeSide = rng() < 0.5 ? 'bottom' : 'right';
    const baseDepth = 0.16 + wf * 0.24;
    const pts: CityPoint[] = [];
    const samples = 48;

    if (edgeSide === 'bottom') {
      pts.push({ x: -0.02, y: 1.04 });
      for (let i = 0; i <= samples; i++) {
        const u = i / samples;
        const bayCurve = Math.sin(u * Math.PI) * (0.04 + wf * 0.08);
        const wave = noise.fbm(u * 2.8, 1.7, 3) * (0.05 + wf * 0.04);
        const y = clamp(1 - baseDepth - bayCurve + wave, 0.36, 0.94);
        pts.push({ x: u, y });
      }
      pts.push({ x: 1.02, y: 1.04 });
    } else {
      pts.push({ x: 1.04, y: -0.02 });
      for (let i = 0; i <= samples; i++) {
        const v = i / samples;
        const bayCurve = Math.sin(v * Math.PI) * (0.04 + wf * 0.07);
        const wave = noise.fbm(1.9, v * 2.8, 3) * (0.045 + wf * 0.035);
        const x = clamp(1 - baseDepth - bayCurve + wave, 0.38, 0.94);
        pts.push({ x, y: v });
      }
      pts.push({ x: 1.04, y: 1.02 });
    }
    waterPolygons.push(pts);
  } else if (template === 'river-city') {
    const horizontal = rng() < 0.55;
    const halfWidth = 0.022 + wf * 0.048;
    const points: CityPoint[] = [];
    const steps = 42;
    const phase = rng() * Math.PI * 2;
    const amp = 0.07 + rng() * 0.08;
    const freq = 1.6 + rng() * 1.1;

    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      if (horizontal) {
        const x = -0.04 + t * 1.08;
        const n = noise.fbm(t * 2.4, 3.1, 2) * 0.05;
        const y = clamp(0.5 + Math.sin(t * Math.PI * freq + phase) * amp + n, 0.22, 0.78);
        points.push({ x, y });
      } else {
        const y = -0.04 + t * 1.08;
        const n = noise.fbm(3.7, t * 2.4, 2) * 0.05;
        const x = clamp(0.5 + Math.sin(t * Math.PI * freq + phase) * amp + n, 0.22, 0.78);
        points.push({ x, y });
      }
    }
    riverPaths.push({ points, halfWidth });

    // Optional small tributary when waterfront is prominent
    if (wf > 0.55) {
      const tribPts: CityPoint[] = [];
      const joinIdx = Math.floor(points.length * (0.3 + rng() * 0.4));
      const join = points[joinIdx]!;
      const dir = rng() < 0.5 ? -1 : 1;
      for (let i = 0; i <= 18; i++) {
        const t = i / 18;
        if (horizontal) {
          const y = join.y + dir * t * 0.6;
          const x = join.x + Math.sin(t * 2.6 + phase) * 0.06 + (rng() - 0.5) * 0.002;
          tribPts.push({ x, y });
        } else {
          const x = join.x + dir * t * 0.6;
          const y = join.y + Math.sin(t * 2.6 + phase) * 0.06 + (rng() - 0.5) * 0.002;
          tribPts.push({ x, y });
        }
      }
      riverPaths.push({ points: tribPts, halfWidth: halfWidth * 0.58 });
    }
  } else if (template === 'island-city') {
    // Broad surrounding harbor with 2 curving channels dividing central & outer island districts
    const chWidth = 0.032 + wf * 0.042;
    const phaseA = rng() * Math.PI * 2;
    const phaseB = rng() * Math.PI * 2;

    const chanA: CityPoint[] = [];
    const chanB: CityPoint[] = [];
    const steps = 40;
    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      chanA.push({
        x: clamp(0.35 + Math.sin(t * Math.PI * 1.4 + phaseA) * 0.09 + noise.fbm(t * 2.2, 0.5, 2) * 0.035, 0.16, 0.52),
        y: -0.04 + t * 1.08,
      });
      chanB.push({
        x: -0.04 + t * 1.08,
        y: clamp(0.62 + Math.cos(t * Math.PI * 1.2 + phaseB) * 0.08 + noise.fbm(0.8, t * 2.2, 2) * 0.035, 0.42, 0.84),
      });
    }
    riverPaths.push({ points: chanA, halfWidth: chWidth });
    riverPaths.push({ points: chanB, halfWidth: chWidth * 0.88 });

    // Subtle outer harbor bay edge along the top-right corner
    const bayR = 0.18 + wf * 0.14;
    const bayPts: CityPoint[] = [{ x: 1.04, y: -0.04 }];
    for (let i = 0; i <= 18; i++) {
      const ang = (Math.PI * 0.5) + (i / 18) * (Math.PI * 0.5);
      const rMod = bayR + noise.fbm(Math.cos(ang) * 2.5, Math.sin(ang) * 2.5, 2) * 0.04;
      bayPts.push({
        x: clamp(1.0 + Math.cos(ang) * rMod * (1 / Math.max(0.7, aspect)), 0.55, 1.05),
        y: clamp(Math.sin(ang) * rMod, -0.02, 0.45),
      });
    }
    waterPolygons.push(bayPts);
  } else if (template === 'grid-metro' && wf > 0.65) {
    // Small inland canal when user cranks Waterfront up in Grid Metro
    const halfWidth = 0.012 + (wf - 0.65) * 0.04;
    const points: CityPoint[] = [];
    const offset = 0.25 + rng() * 0.5;
    for (let i = 0; i <= 24; i++) {
      const t = i / 24;
      points.push({
        x: clamp(offset + Math.sin(t * Math.PI * 1.3) * 0.035, 0.15, 0.85),
        y: -0.04 + t * 1.08,
      });
    }
    riverPaths.push({ points, halfWidth });
  }

  const isWater = (x: number, y: number): boolean => {
    for (const poly of waterPolygons) {
      if (pointInPolygon(x, y, poly)) return true;
    }
    for (const river of riverPaths) {
      const pts = river.points;
      const hw = river.halfWidth;
      for (let i = 0; i < pts.length - 1; i++) {
        const a = pts[i]!;
        const b = pts[i + 1]!;
        if (distPointToSegment(x, y, a.x, a.y, b.x, b.y) <= hw) {
          return true;
        }
      }
    }
    return false;
  };

  return { isWater, waterPolygons, riverPaths };
}

function buildBuildingsInsideBlock(
  poly: CityPolygon,
  density: number,
  rng: () => number,
): CityPolygon[] {
  if (poly.length < 4) return [];
  const buildings: CityPolygon[] = [];
  const p0 = poly[0]!;
  const p1 = poly[1]!;
  const p2 = poly[2]!;
  const p3 = poly[3]!;

  // Subdivide quad into a few crisp building footprints with clean setbacks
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
    if (rng() < 0.72) {
      buildings.push(shrinkPolygon(poly, 0.72));
    }
    return buildings;
  }

  const cols = density > 0.65 ? (blockW > 0.05 ? 3 : 2) : blockW > 0.06 ? 2 : 1;
  const rows = density > 0.65 ? (blockH > 0.05 ? 3 : 2) : blockH > 0.06 ? 2 : 1;
  const margin = 0.08 + (1 - density) * 0.08;

  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      // Skip occasional lot for visual breathing room
      if (rng() < 0.14 + (1 - density) * 0.18) continue;
      const u0 = c / cols + margin / cols;
      const u1 = (c + 1) / cols - margin / cols;
      const v0 = r / rows + margin / rows;
      const v1 = (r + 1) / rows - margin / rows;
      if (u1 - u0 < 0.05 || v1 - v0 < 0.05) continue;
      buildings.push([bilerp(u0, v0), bilerp(u1, v0), bilerp(u1, v1), bilerp(u0, v1)]);
    }
  }

  return buildings;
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
  const highways = clamp01(recipe.sliders.highways / 100);

  const water = buildWaterModel(recipe.template, waterfront, recipe.seed, aspect);

  // Determine grid subdivisions from density slider (bounded to keep rendering ultra fast)
  const baseCols = Math.round(9 + density * 15);
  const baseRows = Math.max(7, Math.round((baseCols / Math.max(0.7, aspect)) * 0.96));

  // Optional slight global grid rotation when regularity is lower
  const maxRot = (1 - regularity) * 0.22;
  const globalAngle = (rng() - 0.5) * 2 * maxRot;
  const cosA = Math.cos(globalAngle);
  const sinA = Math.sin(globalAngle);

  // Irregular spacing weights for street lines
  const colPositions: number[] = [];
  const rowPositions: number[] = [];
  let accX = 0;
  let accY = 0;
  const colWeights: number[] = [];
  const rowWeights: number[] = [];
  for (let i = 0; i < baseCols; i++) {
    const jitter = (1 - regularity) * 0.45 * (rng() - 0.5);
    colWeights.push(Math.max(0.55, 1 + jitter));
  }
  for (let i = 0; i < baseRows; i++) {
    const jitter = (1 - regularity) * 0.45 * (rng() - 0.5);
    rowWeights.push(Math.max(0.55, 1 + jitter));
  }
  const sumW = colWeights.reduce((a, b) => a + b, 0);
  const sumH = rowWeights.reduce((a, b) => a + b, 0);

  colPositions.push(-0.08);
  for (let i = 0; i < baseCols; i++) {
    accX += colWeights[i]! / sumW;
    colPositions.push(-0.08 + accX * 1.16);
  }
  rowPositions.push(-0.08);
  for (let i = 0; i < baseRows; i++) {
    accY += rowWeights[i]! / sumH;
    rowPositions.push(-0.08 + accY * 1.16);
  }

  // Generate warped lattice vertices
  const cols = colPositions.length;
  const rows = rowPositions.length;
  const warpAmp = (1 - regularity) * 0.042;
  const grid: CityPoint[][] = [];

  for (let r = 0; r < rows; r++) {
    const rowPts: CityPoint[] = [];
    const rawY = rowPositions[r]!;
    for (let c = 0; c < cols; c++) {
      const rawX = colPositions[c]!;
      // Rotate around center
      const dx = rawX - 0.5;
      const dy = rawY - 0.5;
      const rx = 0.5 + dx * cosA - dy * sinA;
      const ry = 0.5 + dx * sinA + dy * cosA;
      const wx = warpNoise.fbm(rx * 2.8, ry * 2.8, 2) * warpAmp;
      const wy = warpNoise.fbm(rx * 2.8 + 4.1, ry * 2.8 - 1.7, 2) * warpAmp;
      rowPts.push({ x: rx + wx, y: ry + wy });
    }
    grid.push(rowPts);
  }

  // Choose arterial grid indices
  const arterialStepCol = Math.max(2, Math.round(5 - highways * 2.2));
  const arterialStepRow = Math.max(2, Math.round(5 - highways * 2.2));
  const isArterialCol = (c: number) => c > 0 && c < cols - 1 && c % arterialStepCol === 0;
  const isArterialRow = (r: number) => r > 0 && r < rows - 1 && r % arterialStepRow === 0;

  // Choose a central park anchor for larger green space
  const parkCenterX = 0.3 + rng() * 0.4;
  const parkCenterY = 0.3 + rng() * 0.4;
  const bigParkRadius = greenSpace > 0.18 ? 0.04 + greenSpace * 0.11 : 0;

  const blocks: CityBlock[] = [];
  const parks: CityPolygon[] = [];
  const roads: CityRoadSegment[] = [];
  const bridges: CityRoadSegment[] = [];

  const classifyRoadEdge = (
    p0: CityPoint,
    p1: CityPoint,
    kind: 'highway' | 'arterial' | 'street',
  ) => {
    const midX = (p0.x + p1.x) * 0.5;
    const midY = (p0.y + p1.y) * 0.5;
    const w0 = water.isWater(p0.x, p0.y);
    const w1 = water.isWater(p1.x, p1.y);
    const wMid = water.isWater(midX, midY);

    // Skip local streets wholly submerged in water
    if (kind === 'street' && w0 && w1 && wMid) return;
    // Allow bridges primarily on arterials/highways, and occasional local bridges if crossing cleanly
    const isCrossing = wMid || (w0 !== w1);
    if (kind === 'street' && isCrossing && rng() > 0.25 + waterfront / 300) {
      return;
    }

    const seg: CityRoadSegment = {
      x0: p0.x,
      y0: p0.y,
      x1: p1.x,
      y1: p1.y,
      kind,
      isBridge: isCrossing,
    };
    roads.push(seg);
    if (isCrossing) {
      bridges.push(seg);
    }
  };

  // Horizontal & vertical grid roads
  for (let r = 0; r < rows; r++) {
    const kind: 'arterial' | 'street' = isArterialRow(r) ? 'arterial' : 'street';
    for (let c = 0; c < cols - 1; c++) {
      classifyRoadEdge(grid[r]![c]!, grid[r]![c + 1]!, kind);
    }
  }
  for (let c = 0; c < cols; c++) {
    const kind: 'arterial' | 'street' = isArterialCol(c) ? 'arterial' : 'street';
    for (let r = 0; r < rows - 1; r++) {
      classifyRoadEdge(grid[r]![c]!, grid[r + 1]![c]!, kind);
    }
  }

  // Blocks & parks
  for (let r = 0; r < rows - 1; r++) {
    for (let c = 0; c < cols - 1; c++) {
      const poly: CityPolygon = [
        grid[r]![c]!,
        grid[r]![c + 1]!,
        grid[r + 1]![c + 1]!,
        grid[r + 1]![c]!,
      ];
      const center = polygonCenter(poly);
      // Skip blocks outside visible bounds
      if (center.x < -0.1 || center.x > 1.1 || center.y < -0.1 || center.y > 1.1) {
        continue;
      }
      // Skip submerged blocks
      if (water.isWater(center.x, center.y)) continue;

      const insetPoly = shrinkPolygon(poly, 0.86);
      const distPark = Math.hypot(center.x - parkCenterX, center.y - parkCenterY);
      const noisePark = warpNoise.fbm(center.x * 5.2, center.y * 5.2, 2);
      const isCentralPark = distPark < bigParkRadius && greenSpace > 0.2;
      const isPocketPark =
        !isCentralPark &&
        (rng() < greenSpace * 0.34 || noisePark > 0.72 - greenSpace * 0.36);

      const isPark = isCentralPark || isPocketPark;
      if (isPark) {
        parks.push(insetPoly);
        blocks.push({ polygon: insetPoly, isPark: true, buildings: [] });
      } else {
        const buildings = buildBuildingsInsideBlock(insetPoly, density, rng);
        blocks.push({ polygon: insetPoly, isPark: false, buildings });
      }
    }
  }

  // Major highways / ring roads
  if (highways > 0.12) {
    const hwCount = highways > 0.68 ? 2 : 1;
    for (let i = 0; i < hwCount; i++) {
      const vertical = i === 1 || (i === 0 && rng() < 0.45);
      const anchor = i === 0 ? 0.32 + rng() * 0.36 : 0.28 + rng() * 0.44;
      const segments = 14;
      const pts: CityPoint[] = [];
      for (let s = 0; s <= segments; s++) {
        const t = -0.05 + (s / segments) * 1.1;
        const curve = Math.sin(t * Math.PI * 1.4 + i * 2.1) * (0.04 + (1 - regularity) * 0.05);
        if (vertical) {
          pts.push({ x: anchor + curve, y: t });
        } else {
          pts.push({ x: t, y: anchor + curve });
        }
      }
      for (let s = 0; s < pts.length - 1; s++) {
        classifyRoadEdge(pts[s]!, pts[s + 1]!, 'highway');
      }
    }

    // Ring road when highways slider is high
    if (highways >= 0.45) {
      const cx = 0.5 + (rng() - 0.5) * 0.08;
      const cy = 0.5 + (rng() - 0.5) * 0.08;
      const rx = 0.24 + highways * 0.14;
      const ry = 0.24 + highways * 0.14;
      const ringSteps = 28;
      for (let s = 0; s < ringSteps; s++) {
        const a0 = (s / ringSteps) * Math.PI * 2;
        const a1 = ((s + 1) / ringSteps) * Math.PI * 2;
        const p0 = { x: cx + Math.cos(a0) * rx, y: cy + Math.sin(a0) * ry };
        const p1 = { x: cx + Math.cos(a1) * rx, y: cy + Math.sin(a1) * ry };
        classifyRoadEdge(p0, p1, 'highway');
      }
    }
  }

  return {
    width: orient.gridWidth,
    height: orient.gridHeight,
    template: recipe.template,
    waterPolygons: water.waterPolygons,
    riverPaths: water.riverPaths,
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
        waterEdge: '#1c2f4a',
        building: '#222733',
        buildingStroke: '#2b3242',
        streetCasing: '#12151b',
        streetFill: '#3b4354',
        arterialCasing: '#11141a',
        arterialFill: '#6e7b91',
        highwayCasing: '#291e0f',
        highwayFill: '#d99a3b',
        bridgeDeck: '#4f5a70',
      };
    case 'blueprint-urban':
      return {
        ground: '#0a182b',
        park: '#0f2b3a',
        parkBorder: '#1f536e',
        water: '#060f1d',
        waterEdge: '#1a4968',
        building: '#0f2238',
        buildingStroke: '#1e466b',
        streetCasing: '#071221',
        streetFill: 'rgba(56, 189, 248, 0.34)',
        arterialCasing: '#081526',
        arterialFill: 'rgba(125, 211, 252, 0.62)',
        highwayCasing: '#0c2740',
        highwayFill: '#38bdf8',
        bridgeDeck: '#7dd3fc',
        gridTick: 'rgba(56, 189, 248, 0.22)',
      };
    case 'clean-roadmap':
    default:
      return {
        ground: '#efeae0',
        park: '#cde2be',
        parkBorder: '#b2cca1',
        water: '#9ec5de',
        waterEdge: '#7aa7c7',
        building: '#e3dcd0',
        buildingStroke: '#d4ccbe',
        streetCasing: '#d3ccc0',
        streetFill: '#ffffff',
        arterialCasing: '#c7beae',
        arterialFill: '#fffdf7',
        highwayCasing: '#b6893b',
        highwayFill: '#f4c668',
        bridgeDeck: '#e6dfd3',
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

export function renderCityToCanvas(
  canvas: HTMLCanvasElement,
  layout: CityLayout,
  style: CityStyleId,
  _seed: string,
): void {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  const w = canvas.width;
  const h = canvas.height;
  const unit = Math.min(w, h) / 640;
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

  // 4. Water polygons (coastal bays, harbor edges)
  for (const waterPoly of layout.waterPolygons) {
    drawPolygon(ctx, waterPoly, w, h);
    ctx.fillStyle = palette.water;
    ctx.fill();
    ctx.strokeStyle = palette.waterEdge;
    ctx.lineWidth = Math.max(1, 2.2 * unit);
    ctx.stroke();
  }

  // 5. Rivers & harbor channels
  const minDim = Math.min(w, h);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  for (const river of layout.riverPaths) {
    if (river.points.length < 2) continue;
    ctx.beginPath();
    ctx.moveTo(river.points[0]!.x * w, river.points[0]!.y * h);
    for (let i = 1; i < river.points.length; i++) {
      ctx.lineTo(river.points[i]!.x * w, river.points[i]!.y * h);
    }
    ctx.strokeStyle = palette.waterEdge;
    ctx.lineWidth = river.halfWidth * 2 * minDim + Math.max(1.5, 3.2 * unit);
    ctx.stroke();

    ctx.strokeStyle = palette.water;
    ctx.lineWidth = river.halfWidth * 2 * minDim;
    ctx.stroke();
  }

  // Helper to stroke road layers with casing
  const strokeLayer = (
    segments: CityRoadSegment[],
    casingColor: string,
    fillColor: string,
    fillWidth: number,
    casingExtra: number,
  ) => {
    if (segments.length === 0) return;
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

  const streets = layout.roads.filter((r) => r.kind === 'street');
  const arterials = layout.roads.filter((r) => r.kind === 'arterial');
  const highways = layout.roads.filter((r) => r.kind === 'highway');

  // 6. Road hierarchy (streets -> arterials -> highways)
  strokeLayer(streets, palette.streetCasing, palette.streetFill, Math.max(1.0, 2.1 * unit), Math.max(0.6, 1.2 * unit));
  strokeLayer(arterials, palette.arterialCasing, palette.arterialFill, Math.max(1.6, 4.2 * unit), Math.max(0.9, 1.8 * unit));

  // Highlight bridge decks cleanly over water
  if (layout.bridges.length > 0) {
    ctx.beginPath();
    for (const b of layout.bridges) {
      ctx.moveTo(b.x0 * w, b.y0 * h);
      ctx.lineTo(b.x1 * w, b.y1 * h);
    }
    ctx.strokeStyle = palette.waterEdge;
    ctx.lineWidth = Math.max(2.8, 7.6 * unit);
    ctx.stroke();
    ctx.strokeStyle = palette.bridgeDeck;
    ctx.lineWidth = Math.max(2.0, 5.2 * unit);
    ctx.stroke();
  }

  strokeLayer(highways, palette.highwayCasing, palette.highwayFill, Math.max(2.2, 6.0 * unit), Math.max(1.2, 2.4 * unit));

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
): Promise<{ blob: Blob; width: number; height: number }> {
  const orient = getOrientationMeta(recipe.orientation);
  const layout = generateCityLayout(recipe);

  const canvas = document.createElement('canvas');
  canvas.width = orient.bakeWidth;
  canvas.height = orient.bakeHeight;
  renderCityToCanvas(canvas, layout, recipe.style, recipe.seed);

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
  };
}
