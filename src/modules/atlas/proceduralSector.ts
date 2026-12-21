/**
 * Deterministic Offline Procedural Sci-Fi Star-Sector Map Generator.
 * Pure TypeScript + native <canvas> — zero external dependencies, zero AI.
 */

import { createMulberry32, hashSeedString } from './proceduralNoise';
import { getOrientationMeta, type TerrainOrientationId } from './proceduralTerrain';

export type SectorTemplateId =
  | 'balanced-cluster'
  | 'spiral-arm'
  | 'rim-frontier'
  | 'nebula-corridor';

export type SectorStyleId = 'tactical-cyan' | 'amber-nav' | 'clean-atlas';

export interface SectorSliders {
  starCount: number; // 0..100 (~12 to ~80 star systems)
  laneConnectivity: number; // 0..100 (MST chokepoints -> dense web)
  nebulaIntensity: number; // 0..100
  sectorGrid: number; // 0..100
  hazards: number; // 0..100
}

export interface SectorRecipe {
  version: 1;
  generatorKind: 'sector';
  seed: string;
  template: SectorTemplateId;
  orientation: TerrainOrientationId;
  style: SectorStyleId;
  sliders: SectorSliders;
}

export interface StarNode {
  id: number;
  x: number; // normalized 0..1
  y: number; // normalized 0..1
  magnitude: number; // 0.5..1.5
  isHub: boolean;
  classIndex: number; // 0..3 spectral tint index
}

export interface JumpLane {
  from: number;
  to: number;
  isPrimary: boolean;
}

export interface NebulaCloud {
  x: number;
  y: number;
  rx: number;
  ry: number;
  rotation: number;
  hueShift: number; // 0..1
  alpha: number;
}

export interface SectorHazard {
  kind: 'asteroid-arc' | 'rift' | 'radiation-zone';
  x: number;
  y: number;
  radius: number;
  angleStart: number;
  angleEnd: number;
  rotation: number;
}

export interface SectorLayout {
  width: number;
  height: number;
  template: SectorTemplateId;
  stars: StarNode[];
  lanes: JumpLane[];
  nebulae: NebulaCloud[];
  hazards: SectorHazard[];
  gridOpacity: number;
}

export interface SectorTemplateMeta {
  id: SectorTemplateId;
  label: string;
  description: string;
}

export const SECTOR_TEMPLATES: readonly SectorTemplateMeta[] = [
  {
    id: 'balanced-cluster',
    label: 'Balanced Cluster',
    description: 'Evenly spread galactic sector with classic jump-lane chokepoints',
  },
  {
    id: 'spiral-arm',
    label: 'Spiral Arm',
    description: 'Diagonal band of dense core systems sweeping across deep void',
  },
  {
    id: 'rim-frontier',
    label: 'Rim Frontier',
    description: 'Dense civilized core tapering outward into sparse frontier systems',
  },
  {
    id: 'nebula-corridor',
    label: 'Nebula Corridor',
    description: 'Twin system clusters flanking a hazardous central rift corridor',
  },
];

export interface SectorStyleMeta {
  id: SectorStyleId;
  label: string;
  description: string;
  swatch: readonly [string, string, string];
}

export const SECTOR_STYLES: readonly SectorStyleMeta[] = [
  {
    id: 'tactical-cyan',
    label: 'Tactical Cyan',
    description: 'Deep slate void, subtle teal grid, crisp star nodes & jump lanes',
    swatch: ['#07111e', '#173e52', '#38bdf8'],
  },
  {
    id: 'amber-nav',
    label: 'Amber Nav',
    description: 'Obsidian void with warm retro-futurist amber & ochre chart lines',
    swatch: ['#100d0a', '#4a3518', '#f59e0b'],
  },
  {
    id: 'clean-atlas',
    label: 'Clean Atlas',
    description: 'High-contrast pale star chart suited for light & print themes',
    swatch: ['#f7f4ee', '#cbd5e1', '#1e3a5f'],
  },
];

export const DEFAULT_SECTOR_SLIDERS: SectorSliders = {
  starCount: 48,
  laneConnectivity: 36,
  nebulaIntensity: 55,
  sectorGrid: 48,
  hazards: 42,
};

export function createDefaultSectorRecipe(overrides?: Partial<SectorRecipe>): SectorRecipe {
  return {
    version: 1,
    generatorKind: 'sector',
    seed: overrides?.seed ?? '901482',
    template: overrides?.template ?? 'balanced-cluster',
    orientation: overrides?.orientation ?? 'landscape',
    style: overrides?.style ?? 'tactical-cyan',
    sliders: {
      ...DEFAULT_SECTOR_SLIDERS,
      ...(overrides?.sliders ?? {}),
    },
  };
}

export function getDefaultScaleForSectorTemplate(template: SectorTemplateId): {
  scaleValue: number;
  scaleUnits: string;
} {
  switch (template) {
    case 'spiral-arm':
      return { scaleValue: 400, scaleUnits: 'ly' };
    case 'rim-frontier':
      return { scaleValue: 250, scaleUnits: 'ly' };
    case 'nebula-corridor':
      return { scaleValue: 180, scaleUnits: 'ly' };
    case 'balanced-cluster':
      return { scaleValue: 120, scaleUnits: 'ly' };
  }
}

function clamp(v: number, min: number, max: number): number {
  return v < min ? min : v > max ? max : v;
}

function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

function sampleCandidatePoint(
  template: SectorTemplateId,
  rng: () => number,
): { x: number; y: number } {
  const pad = 0.07;
  const span = 1 - pad * 2;

  switch (template) {
    case 'spiral-arm': {
      const t = rng();
      const spread = (rng() + rng() - 1) * 0.24;
      const baseX = pad + t * span;
      const baseY = 0.86 - t * 0.72 + Math.sin(t * Math.PI * 1.2) * 0.08;
      // Perpendicular scatter
      return {
        x: clamp(baseX + spread * 0.68, pad, 1 - pad),
        y: clamp(baseY + spread * 0.88, pad, 1 - pad),
      };
    }
    case 'rim-frontier': {
      // Radial bias toward center-left civilized core
      const angle = rng() * Math.PI * 2;
      const r = Math.pow(rng(), 1.55) * 0.44;
      return {
        x: clamp(0.42 + Math.cos(angle) * r * 1.15, pad, 1 - pad),
        y: clamp(0.5 + Math.sin(angle) * r * 1.05, pad, 1 - pad),
      };
    }
    case 'nebula-corridor': {
      // Twin clusters flanking a diagonal central obstacle corridor
      const side = rng() < 0.5 ? -1 : 1;
      const t = rng();
      const offset = 0.14 + rng() * 0.26;
      const x = 0.5 + side * offset + (t - 0.5) * 0.28;
      const y = pad + t * span;
      return {
        x: clamp(x, pad, 1 - pad),
        y: clamp(y, pad, 1 - pad),
      };
    }
    case 'balanced-cluster':
    default:
      return {
        x: pad + rng() * span,
        y: pad + rng() * span,
      };
  }
}

export function generateSectorLayout(recipe: SectorRecipe): SectorLayout {
  const orient = getOrientationMeta(recipe.orientation);
  const rng = createMulberry32(hashSeedString(`${recipe.seed}:sector:${recipe.template}`));

  const starRatio = clamp01(recipe.sliders.starCount / 100);
  const connRatio = clamp01(recipe.sliders.laneConnectivity / 100);
  const nebulaRatio = clamp01(recipe.sliders.nebulaIntensity / 100);
  const gridRatio = clamp01(recipe.sliders.sectorGrid / 100);
  const hazardRatio = clamp01(recipe.sliders.hazards / 100);

  // Target star count scales from 12 to 80
  const targetStars = Math.round(12 + starRatio * 68);
  const minDistBase = Math.max(0.052, 0.16 - starRatio * 0.095);

  const stars: StarNode[] = [];
  let minSpacing = minDistBase;
  let attempts = 0;
  const maxAttempts = targetStars * 60;

  while (stars.length < targetStars && attempts < maxAttempts) {
    attempts++;
    // Relax spacing gently if dense templates struggle to place the last few stars
    if (attempts > targetStars * 32) {
      minSpacing = minDistBase * 0.72;
    } else if (attempts > targetStars * 46) {
      minSpacing = minDistBase * 0.55;
    }

    const pt = sampleCandidatePoint(recipe.template, rng);
    let tooClose = false;
    for (const existing of stars) {
      if (Math.hypot(pt.x - existing.x, pt.y - existing.y) < minSpacing) {
        tooClose = true;
        break;
      }
    }
    if (tooClose) continue;

    stars.push({
      id: stars.length,
      x: pt.x,
      y: pt.y,
      magnitude: 0.6 + rng() * 0.85,
      isHub: false,
      classIndex: Math.floor(rng() * 4),
    });
  }

  // Fallback guarantee: always at least 2 stars so MST is trivially valid
  if (stars.length < 2) {
    stars.push(
      { id: 0, x: 0.3, y: 0.5, magnitude: 1.1, isHub: true, classIndex: 0 },
      { id: 1, x: 0.7, y: 0.5, magnitude: 1.0, isHub: false, classIndex: 1 },
    );
  }

  // Build guaranteed-connected Minimum Spanning Tree (Prim's algorithm)
  const n = stars.length;
  const inTree = new Uint8Array(n);
  const minEdgeDist = new Float64Array(n).fill(Infinity);
  const parent = new Int32Array(n).fill(-1);
  minEdgeDist[0] = 0;

  const lanes: JumpLane[] = [];
  const edgeKeys = new Set<string>();
  const edgeKey = (a: number, b: number) => (a < b ? `${a}:${b}` : `${b}:${a}`);

  for (let step = 0; step < n; step++) {
    let u = -1;
    let best = Infinity;
    for (let i = 0; i < n; i++) {
      if (!inTree[i] && minEdgeDist[i]! < best) {
        best = minEdgeDist[i]!;
        u = i;
      }
    }
    if (u === -1) break;
    inTree[u] = 1;
    if (parent[u]! !== -1) {
      const a = parent[u]!;
      const b = u;
      lanes.push({ from: a, to: b, isPrimary: true });
      edgeKeys.add(edgeKey(a, b));
    }

    const su = stars[u]!;
    for (let v = 0; v < n; v++) {
      if (inTree[v]) continue;
      const sv = stars[v]!;
      const d = Math.hypot(su.x - sv.x, su.y - sv.y);
      if (d < minEdgeDist[v]!) {
        minEdgeDist[v] = d;
        parent[v] = u;
      }
    }
  }

  // Add shortcut / loop jump lanes proportional to laneConnectivity
  if (connRatio > 0.01 && n >= 3) {
    const candidates: Array<{ a: number; b: number; d: number }> = [];
    for (let i = 0; i < n; i++) {
      const si = stars[i]!;
      for (let j = i + 1; j < n; j++) {
        if (edgeKeys.has(edgeKey(i, j))) continue;
        const sj = stars[j]!;
        const d = Math.hypot(si.x - sj.x, si.y - sj.y);
        candidates.push({ a: i, b: j, d });
      }
    }
    candidates.sort((c1, c2) => c1.d - c2.d);

    const extraTarget = Math.round(connRatio * Math.min(candidates.length, n * 1.45));
    for (let i = 0; i < extraTarget && i < candidates.length; i++) {
      const c = candidates[i]!;
      lanes.push({ from: c.a, to: c.b, isPrimary: false });
      edgeKeys.add(edgeKey(c.a, c.b));
    }
  }

  // Mark major hub systems based on connectivity degree
  const degrees = new Uint16Array(n);
  for (const lane of lanes) {
    degrees[lane.from] = (degrees[lane.from] ?? 0) + 1;
    degrees[lane.to] = (degrees[lane.to] ?? 0) + 1;
  }
  const hubThreshold = Math.max(3, Math.ceil(2.5 + connRatio * 1.5));
  const maxHubs = Math.max(2, Math.round(n * 0.22));
  const rankedIndices = stars
    .map((s) => ({ id: s.id, score: (degrees[s.id] ?? 0) + s.magnitude * 0.6 }))
    .sort((a, b) => b.score - a.score);
  let hubCount = 0;
  for (const item of rankedIndices) {
    const star = stars[item.id]!;
    if (hubCount < maxHubs && ((degrees[item.id] ?? 0) >= hubThreshold || hubCount < 2)) {
      star.isHub = true;
      star.magnitude = Math.max(star.magnitude, 1.25);
      hubCount++;
    }
  }

  // Nebula clouds
  const nebulae: NebulaCloud[] = [];
  if (nebulaRatio > 0.04) {
    const cloudCount = Math.round(3 + nebulaRatio * 9);
    for (let i = 0; i < cloudCount; i++) {
      let cx = 0.1 + rng() * 0.8;
      let cy = 0.1 + rng() * 0.8;
      if (recipe.template === 'nebula-corridor') {
        cx = 0.5 + (rng() - 0.5) * 0.24;
        cy = 0.12 + rng() * 0.76;
      } else if (recipe.template === 'spiral-arm') {
        const t = rng();
        cx = clamp(0.15 + t * 0.7 + (rng() - 0.5) * 0.2, 0.08, 0.92);
        cy = clamp(0.82 - t * 0.64 + (rng() - 0.5) * 0.2, 0.08, 0.92);
      }
      nebulae.push({
        x: cx,
        y: cy,
        rx: 0.14 + rng() * 0.22,
        ry: 0.09 + rng() * 0.18,
        rotation: rng() * Math.PI,
        hueShift: rng(),
        alpha: (0.08 + rng() * 0.14) * nebulaRatio,
      });
    }
  }

  // Hazards: asteroid arcs, rifts, radiation zones
  const hazards: SectorHazard[] = [];
  if (hazardRatio > 0.05) {
    const hazardCount = Math.round(1 + hazardRatio * 6);
    for (let i = 0; i < hazardCount; i++) {
      const roll = rng();
      const kind: SectorHazard['kind'] =
        recipe.template === 'nebula-corridor' && i === 0
          ? 'rift'
          : roll < 0.42
            ? 'asteroid-arc'
            : roll < 0.72
              ? 'radiation-zone'
              : 'rift';
      const hx =
        recipe.template === 'nebula-corridor' && i === 0
          ? 0.5
          : 0.16 + rng() * 0.68;
      const hy =
        recipe.template === 'nebula-corridor' && i === 0
          ? 0.5
          : 0.16 + rng() * 0.68;
      const start = rng() * Math.PI * 2;
      hazards.push({
        kind,
        x: hx,
        y: hy,
        radius: 0.07 + rng() * 0.14,
        angleStart: start,
        angleEnd: start + 0.8 + rng() * 1.4,
        rotation: rng() * Math.PI,
      });
    }
  }

  return {
    width: orient.gridWidth,
    height: orient.gridHeight,
    template: recipe.template,
    stars,
    lanes,
    nebulae,
    hazards,
    gridOpacity: gridRatio,
  };
}

interface SectorPalette {
  bg: string;
  bgInner: string;
  nebulaA: string;
  nebulaB: string;
  grid: string;
  primaryLane: string;
  secondaryLane: string;
  hazardStroke: string;
  hazardFill: string;
  starColors: readonly [string, string, string, string];
  hubRing: string;
  dust: string;
}

function getSectorPalette(style: SectorStyleId): SectorPalette {
  switch (style) {
    case 'amber-nav':
      return {
        bg: '#0c0907',
        bgInner: '#1b130a',
        nebulaA: 'rgba(217, 119, 6, 0.9)',
        nebulaB: 'rgba(180, 83, 9, 0.75)',
        grid: 'rgba(245, 158, 11, 0.24)',
        primaryLane: 'rgba(251, 191, 36, 0.62)',
        secondaryLane: 'rgba(217, 119, 6, 0.28)',
        hazardStroke: 'rgba(234, 88, 12, 0.45)',
        hazardFill: 'rgba(154, 52, 18, 0.14)',
        starColors: ['#fef3c7', '#fcd34d', '#fdba74', '#f5f5f4'],
        hubRing: 'rgba(251, 191, 36, 0.85)',
        dust: 'rgba(254, 243, 199, 0.32)',
      };
    case 'clean-atlas':
      return {
        bg: '#f5f2eb',
        bgInner: '#fcfaf5',
        nebulaA: 'rgba(148, 163, 184, 0.5)',
        nebulaB: 'rgba(125, 160, 196, 0.45)',
        grid: 'rgba(30, 58, 95, 0.14)',
        primaryLane: 'rgba(30, 58, 95, 0.58)',
        secondaryLane: 'rgba(71, 85, 105, 0.26)',
        hazardStroke: 'rgba(180, 83, 9, 0.42)',
        hazardFill: 'rgba(180, 83, 9, 0.08)',
        starColors: ['#0f172a', '#1e3a5f', '#334155', '#0c4a6e'],
        hubRing: 'rgba(30, 58, 95, 0.78)',
        dust: 'rgba(71, 85, 105, 0.24)',
      };
    case 'tactical-cyan':
    default:
      return {
        bg: '#06101c',
        bgInner: '#0d2238',
        nebulaA: 'rgba(14, 165, 233, 0.85)',
        nebulaB: 'rgba(99, 102, 241, 0.7)',
        grid: 'rgba(56, 189, 248, 0.22)',
        primaryLane: 'rgba(125, 211, 252, 0.62)',
        secondaryLane: 'rgba(56, 189, 248, 0.26)',
        hazardStroke: 'rgba(244, 114, 182, 0.36)',
        hazardFill: 'rgba(236, 72, 153, 0.09)',
        starColors: ['#f8fafc', '#bae6fd', '#fde68a', '#e0f2fe'],
        hubRing: 'rgba(56, 189, 248, 0.88)',
        dust: 'rgba(226, 232, 240, 0.35)',
      };
  }
}

export function renderSectorToCanvas(
  canvas: HTMLCanvasElement,
  layout: SectorLayout,
  style: SectorStyleId,
  seed: string,
): void {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  const w = canvas.width;
  const h = canvas.height;
  const minDim = Math.min(w, h);
  const unit = minDim / 640;
  const palette = getSectorPalette(style);
  const dustRng = createMulberry32(hashSeedString(`${seed}:sector-dust`));

  ctx.save();
  // 1. Background radial void gradient
  const bgGrad = ctx.createRadialGradient(
    w * 0.5,
    h * 0.5,
    minDim * 0.05,
    w * 0.5,
    h * 0.5,
    Math.max(w, h) * 0.72,
  );
  bgGrad.addColorStop(0, palette.bgInner);
  bgGrad.addColorStop(1, palette.bg);
  ctx.fillStyle = bgGrad;
  ctx.fillRect(0, 0, w, h);

  // 2. Subtle nebula gas clouds
  for (const cloud of layout.nebulae) {
    ctx.save();
    ctx.translate(cloud.x * w, cloud.y * h);
    ctx.rotate(cloud.rotation);
    ctx.scale(cloud.rx * w, cloud.ry * h);
    const g = ctx.createRadialGradient(0, 0, 0.05, 0, 0, 1);
    ctx.globalAlpha = cloud.alpha;
    g.addColorStop(0, cloud.hueShift < 0.5 ? palette.nebulaA : palette.nebulaB);
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(0, 0, 1, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  // 3. Background starfield dust
  const dustCount = 180;
  ctx.fillStyle = palette.dust;
  for (let i = 0; i < dustCount; i++) {
    const dx = dustRng() * w;
    const dy = dustRng() * h;
    const r = (0.4 + dustRng() * 1.1) * unit;
    ctx.globalAlpha = 0.25 + dustRng() * 0.55;
    ctx.beginPath();
    ctx.arc(dx, dy, r, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalAlpha = 1;

  // 4. Tactical coordinate grid (square + subtle crosshairs)
  if (layout.gridOpacity > 0.02) {
    ctx.save();
    ctx.globalAlpha = layout.gridOpacity;
    ctx.strokeStyle = palette.grid;
    ctx.lineWidth = Math.max(0.7, 1.0 * unit);

    const gridStep = Math.round(minDim / 9);
    for (let x = gridStep; x < w; x += gridStep) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, h);
      ctx.stroke();
    }
    for (let y = gridStep; y < h; y += gridStep) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(w, y);
      ctx.stroke();
    }

    // Subtle concentric range rings from sector center
    ctx.setLineDash([4 * unit, 6 * unit]);
    ctx.beginPath();
    ctx.arc(w * 0.5, h * 0.5, minDim * 0.24, 0, Math.PI * 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(w * 0.5, h * 0.5, minDim * 0.42, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }

  // 5. Hazards (asteroid belt arcs, radiation zones, rifts)
  for (const hz of layout.hazards) {
    ctx.save();
    const cx = hz.x * w;
    const cy = hz.y * h;
    const rad = hz.radius * minDim;
    if (hz.kind === 'asteroid-arc') {
      ctx.strokeStyle = palette.hazardStroke;
      ctx.lineWidth = Math.max(1.2, 2.2 * unit);
      ctx.setLineDash([2.5 * unit, 5.5 * unit]);
      ctx.beginPath();
      ctx.arc(cx, cy, rad, hz.angleStart, hz.angleEnd);
      ctx.stroke();
    } else if (hz.kind === 'radiation-zone') {
      ctx.fillStyle = palette.hazardFill;
      ctx.strokeStyle = palette.hazardStroke;
      ctx.lineWidth = Math.max(0.8, 1.2 * unit);
      ctx.setLineDash([4 * unit, 4 * unit]);
      ctx.beginPath();
      ctx.arc(cx, cy, rad * 0.8, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    } else {
      // Rift slash
      ctx.translate(cx, cy);
      ctx.rotate(hz.rotation);
      ctx.strokeStyle = palette.hazardStroke;
      ctx.lineWidth = Math.max(1.4, 2.6 * unit);
      ctx.setLineDash([6 * unit, 4 * unit]);
      ctx.beginPath();
      ctx.moveTo(-rad * 1.1, 0);
      ctx.quadraticCurveTo(0, rad * 0.25, rad * 1.1, -rad * 0.12);
      ctx.stroke();
    }
    ctx.restore();
  }

  // 6. Jump lanes (secondary dashed/faint first, then primary MST backbone)
  ctx.lineCap = 'round';
  ctx.strokeStyle = palette.secondaryLane;
  ctx.lineWidth = Math.max(0.9, 1.3 * unit);
  ctx.beginPath();
  for (const lane of layout.lanes) {
    if (lane.isPrimary) continue;
    const a = layout.stars[lane.from]!;
    const b = layout.stars[lane.to]!;
    ctx.moveTo(a.x * w, a.y * h);
    ctx.lineTo(b.x * w, b.y * h);
  }
  ctx.stroke();

  ctx.strokeStyle = palette.primaryLane;
  ctx.lineWidth = Math.max(1.2, 2.1 * unit);
  ctx.beginPath();
  for (const lane of layout.lanes) {
    if (!lane.isPrimary) continue;
    const a = layout.stars[lane.from]!;
    const b = layout.stars[lane.to]!;
    ctx.moveTo(a.x * w, a.y * h);
    ctx.lineTo(b.x * w, b.y * h);
  }
  ctx.stroke();

  // 7. Star nodes & major hub ring markers (zero baked text!)
  for (const star of layout.stars) {
    const sx = star.x * w;
    const sy = star.y * h;
    const coreR = (2.6 + star.magnitude * 2.1) * unit;
    const color = palette.starColors[star.classIndex] ?? palette.starColors[0];

    // Subtle soft glow in dark themes
    if (style !== 'clean-atlas') {
      const glow = ctx.createRadialGradient(sx, sy, coreR * 0.2, sx, sy, coreR * 3.1);
      glow.addColorStop(0, color);
      glow.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.save();
      ctx.globalAlpha = 0.28;
      ctx.fillStyle = glow;
      ctx.beginPath();
      ctx.arc(sx, sy, coreR * 3.1, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    // Star core dot
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(sx, sy, coreR, 0, Math.PI * 2);
    ctx.fill();

    // Crisp outer ring for major hub systems
    if (star.isHub) {
      ctx.strokeStyle = palette.hubRing;
      ctx.lineWidth = Math.max(1.0, 1.45 * unit);
      ctx.beginPath();
      ctx.arc(sx, sy, coreR + 4.8 * unit, 0, Math.PI * 2);
      ctx.stroke();
    }
  }

  ctx.restore();
}

export async function bakeSectorToBlob(
  recipe: SectorRecipe,
): Promise<{ blob: Blob; width: number; height: number }> {
  const orient = getOrientationMeta(recipe.orientation);
  const layout = generateSectorLayout(recipe);

  const canvas = document.createElement('canvas');
  canvas.width = orient.bakeWidth;
  canvas.height = orient.bakeHeight;
  renderSectorToCanvas(canvas, layout, recipe.style, recipe.seed);

  const blob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(
      (b) => {
        if (b) resolve(b);
        else reject(new Error('Failed to bake star-sector canvas to PNG image.'));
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
