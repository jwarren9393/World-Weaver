import { dbClient } from '../../core/db';

export type VectorGeneratorKind = 'terrain' | 'city';

export type VectorTier = 1 | 2 | 3;

export type VectorRegionKind =
  | 'province'
  | 'realm'
  | 'sea'
  | 'range'
  | 'woods'
  | 'valley'
  | 'district';

export type VectorFeatureKind =
  | 'river'
  | 'road'
  | 'border'
  | 'highway'
  | 'arterial'
  | 'street'
  | 'bridge';

export type VectorNodeKind =
  | 'capital'
  | 'city'
  | 'town'
  | 'village'
  | 'port'
  | 'peak'
  | 'ruin'
  | 'station'
  | 'hospital'
  | 'dock'
  | 'plaza'
  | 'civic'
  | 'landmark';

export type VectorStyleHint =
  | 'clean-roadmap'
  | 'dark-metro'
  | 'blueprint-urban';

/** Normalized map coordinate pair [x, y] in [0, 1]. */
export type VectorPoint = [number, number];

export interface VectorRegion {
  id: string;
  name: string;
  kind: VectorRegionKind;
  centerX: number;
  centerY: number;
  polygon?: VectorPoint[];
  color?: string;
  tier: VectorTier;
  summary?: string;
  entityId?: string | null;
}

export interface VectorFeature {
  id: string;
  name: string;
  kind: VectorFeatureKind;
  points: VectorPoint[];
  width: number;
  tier: VectorTier;
  fromNodeId?: string;
  toNodeId?: string;
  entityId?: string | null;
}

export interface VectorNode {
  id: string;
  name: string;
  kind: VectorNodeKind;
  x: number;
  y: number;
  tier: VectorTier;
  regionId?: string | null;
  summary?: string;
  entityId?: string | null;
}

export interface MapVectorData {
  version: 1;
  generatorKind: VectorGeneratorKind;
  seed: string;
  styleHint?: VectorStyleHint;
  regions: VectorRegion[];
  features: VectorFeature[];
  nodes: VectorNode[];
}

export interface VectorLayerVisibility {
  enabled: boolean;
  borders: boolean;
  waterwaysAndRoads: boolean;
  settlements: boolean;
  labels: boolean;
}

export const DEFAULT_VECTOR_LAYER_VISIBILITY: Readonly<VectorLayerVisibility> = {
  enabled: true,
  borders: true,
  waterwaysAndRoads: true,
  settlements: true,
  labels: true,
};

export const VECTOR_LOD_THRESHOLDS = {
  mid: 1.25,
  high: 2.2,
} as const;

export const MAP_VECTOR_DATA_KV_PREFIX = 'map_vector_data:';

export function vectorDataKvKey(mapId: string): string {
  return `${MAP_VECTOR_DATA_KV_PREFIX}${mapId}`;
}

export function computeRelativeZoom(scale: number, fitScale = 1): number {
  const safeScale = Number.isFinite(scale) && scale > 0 ? scale : 1;
  const safeFit = Number.isFinite(fitScale) && fitScale > 0 ? fitScale : 1;
  return safeScale / safeFit;
}

export function getMaxVisibleVectorTier(
  scale: number,
  showAllTiers = false,
  fitScale = 1,
): VectorTier {
  if (showAllTiers) return 3;
  const relativeZoom = computeRelativeZoom(scale, fitScale);
  if (relativeZoom >= VECTOR_LOD_THRESHOLDS.high) return 3;
  if (relativeZoom >= VECTOR_LOD_THRESHOLDS.mid) return 2;
  return 1;
}

export function isVectorTierVisible(
  tier: VectorTier,
  scale: number,
  showAllTiers = false,
  fitScale = 1,
): boolean {
  return tier <= getMaxVisibleVectorTier(scale, showAllTiers, fitScale);
}

const VALID_REGION_KINDS = new Set<string>([
  'province',
  'realm',
  'sea',
  'range',
  'woods',
  'valley',
  'district',
]);

const VALID_FEATURE_KINDS = new Set<string>([
  'river',
  'road',
  'border',
  'highway',
  'arterial',
  'street',
  'bridge',
]);

const VALID_NODE_KINDS = new Set<string>([
  'capital',
  'city',
  'town',
  'village',
  'port',
  'peak',
  'ruin',
  'station',
  'hospital',
  'dock',
  'plaza',
  'civic',
  'landmark',
]);

const VALID_STYLE_HINTS = new Set<string>([
  'clean-roadmap',
  'dark-metro',
  'blueprint-urban',
]);

function clamp01(value: number): number {
  if (!Number.isFinite(value)) return 0.5;
  return value < 0 ? 0 : value > 1 ? 1 : value;
}

function sanitizeTier(raw: unknown): VectorTier {
  if (raw === 1 || raw === 2 || raw === 3) return raw;
  return 2;
}

function sanitizePoints(raw: unknown): VectorPoint[] {
  if (!Array.isArray(raw)) return [];
  const out: VectorPoint[] = [];
  for (const item of raw) {
    if (!Array.isArray(item) || item.length < 2) continue;
    const x = Number(item[0]);
    const y = Number(item[1]);
    if (!Number.isFinite(x) || !Number.isFinite(y)) continue;
    out.push([clamp01(x), clamp01(y)]);
  }
  return out;
}

function sanitizeEntityId(raw: unknown): string | null | undefined {
  if (raw === null) return null;
  if (typeof raw === 'string' && raw.trim()) return raw.trim();
  return undefined;
}

export function parseMapVectorData(raw: unknown): MapVectorData | null {
  let parsed: unknown = raw;
  if (typeof raw === 'string') {
    if (!raw.trim()) return null;
    try {
      parsed = JSON.parse(raw) as unknown;
    } catch {
      return null;
    }
  }
  if (!parsed || typeof parsed !== 'object') return null;
  const obj = parsed as Record<string, unknown>;
  if (obj['version'] !== 1) return null;
  const generatorKind: VectorGeneratorKind =
    obj['generatorKind'] === 'city' ? 'city' : 'terrain';
  const seed = typeof obj['seed'] === 'string' ? obj['seed'] : '';

  const regions: VectorRegion[] = [];
  if (Array.isArray(obj['regions'])) {
    for (const item of obj['regions']) {
      if (!item || typeof item !== 'object') continue;
      const r = item as Record<string, unknown>;
      const id = typeof r['id'] === 'string' ? r['id'].trim() : '';
      const name = typeof r['name'] === 'string' ? r['name'].trim() : '';
      const kindRaw = typeof r['kind'] === 'string' ? r['kind'] : '';
      const cx = Number(r['centerX']);
      const cy = Number(r['centerY']);
      if (!id || !name || !VALID_REGION_KINDS.has(kindRaw)) continue;
      if (!Number.isFinite(cx) || !Number.isFinite(cy)) continue;
      const polygon = sanitizePoints(r['polygon']);
      const entityId = sanitizeEntityId(r['entityId']);
      regions.push({
        id,
        name,
        kind: kindRaw as VectorRegionKind,
        centerX: clamp01(cx),
        centerY: clamp01(cy),
        ...(polygon.length >= 3 ? { polygon } : {}),
        ...(typeof r['color'] === 'string' && r['color'].trim()
          ? { color: r['color'].trim() }
          : {}),
        tier: sanitizeTier(r['tier']),
        ...(typeof r['summary'] === 'string' && r['summary'].trim()
          ? { summary: r['summary'].trim() }
          : {}),
        ...(entityId !== undefined ? { entityId } : {}),
      });
    }
  }

  const features: VectorFeature[] = [];
  if (Array.isArray(obj['features'])) {
    for (const item of obj['features']) {
      if (!item || typeof item !== 'object') continue;
      const f = item as Record<string, unknown>;
      const id = typeof f['id'] === 'string' ? f['id'].trim() : '';
      const name = typeof f['name'] === 'string' ? f['name'].trim() : '';
      const kindRaw = typeof f['kind'] === 'string' ? f['kind'] : '';
      const width = Number(f['width']);
      if (!id || !VALID_FEATURE_KINDS.has(kindRaw)) continue;
      const points = sanitizePoints(f['points']);
      if (points.length < 2) continue;
      const entityId = sanitizeEntityId(f['entityId']);
      features.push({
        id,
        name: name || kindRaw,
        kind: kindRaw as VectorFeatureKind,
        points,
        width: Number.isFinite(width) && width > 0 ? width : 1.5,
        tier: sanitizeTier(f['tier']),
        ...(typeof f['fromNodeId'] === 'string' && f['fromNodeId'].trim()
          ? { fromNodeId: f['fromNodeId'].trim() }
          : {}),
        ...(typeof f['toNodeId'] === 'string' && f['toNodeId'].trim()
          ? { toNodeId: f['toNodeId'].trim() }
          : {}),
        ...(entityId !== undefined ? { entityId } : {}),
      });
    }
  }

  const nodes: VectorNode[] = [];
  if (Array.isArray(obj['nodes'])) {
    for (const item of obj['nodes']) {
      if (!item || typeof item !== 'object') continue;
      const n = item as Record<string, unknown>;
      const id = typeof n['id'] === 'string' ? n['id'].trim() : '';
      const name = typeof n['name'] === 'string' ? n['name'].trim() : '';
      const kindRaw = typeof n['kind'] === 'string' ? n['kind'] : '';
      const x = Number(n['x']);
      const y = Number(n['y']);
      if (!id || !name || !VALID_NODE_KINDS.has(kindRaw)) continue;
      if (!Number.isFinite(x) || !Number.isFinite(y)) continue;
      const entityId = sanitizeEntityId(n['entityId']);
      const regionId =
        typeof n['regionId'] === 'string' && n['regionId'].trim()
          ? n['regionId'].trim()
          : n['regionId'] === null
            ? null
            : undefined;
      nodes.push({
        id,
        name,
        kind: kindRaw as VectorNodeKind,
        x: clamp01(x),
        y: clamp01(y),
        tier: sanitizeTier(n['tier']),
        ...(regionId !== undefined ? { regionId } : {}),
        ...(typeof n['summary'] === 'string' && n['summary'].trim()
          ? { summary: n['summary'].trim() }
          : {}),
        ...(entityId !== undefined ? { entityId } : {}),
      });
    }
  }

  const styleHintRaw = typeof obj['styleHint'] === 'string' ? obj['styleHint'] : '';
  const styleHint = VALID_STYLE_HINTS.has(styleHintRaw)
    ? (styleHintRaw as VectorStyleHint)
    : undefined;

  return {
    version: 1,
    generatorKind,
    seed,
    ...(styleHint ? { styleHint } : {}),
    regions,
    features,
    nodes,
  };
}

// --- Immutable Edit Helpers ---

/** Coordinate tolerance (normalized 0..1 map units) for legacy road endpoint matching. */
export const ROAD_ENDPOINT_TOLERANCE = 0.015;

function makeLocalVectorId(prefix: string): string {
  const rand = Math.random().toString(36).slice(2, 8);
  return `${prefix}-${Date.now().toString(36)}-${rand}`;
}

export function isRoadAnchoredToNode(
  feature: VectorFeature,
  node: Pick<VectorNode, 'id' | 'x' | 'y'>,
  tolerance = ROAD_ENDPOINT_TOLERANCE,
): boolean {
  if (feature.kind !== 'road') return false;
  if (feature.fromNodeId === node.id || feature.toNodeId === node.id) return true;
  if (feature.points.length < 2) return false;
  const start = feature.points[0];
  const end = feature.points[feature.points.length - 1];
  if (start && Math.hypot(start[0] - node.x, start[1] - node.y) <= tolerance) {
    return true;
  }
  if (end && Math.hypot(end[0] - node.x, end[1] - node.y) <= tolerance) {
    return true;
  }
  return false;
}

export interface ConnectedRoadInfo {
  feature: VectorFeature;
  otherNode: VectorNode | null;
}

export function listRoadsForNode(
  data: MapVectorData,
  nodeId: string,
): ConnectedRoadInfo[] {
  const node = data.nodes.find((n) => n.id === nodeId);
  if (!node) return [];
  const results: ConnectedRoadInfo[] = [];

  for (const feat of data.features) {
    if (!isRoadAnchoredToNode(feat, node)) continue;
    let otherNode: VectorNode | null = null;
    if (feat.fromNodeId === node.id && feat.toNodeId) {
      otherNode = data.nodes.find((n) => n.id === feat.toNodeId) ?? null;
    } else if (feat.toNodeId === node.id && feat.fromNodeId) {
      otherNode = data.nodes.find((n) => n.id === feat.fromNodeId) ?? null;
    } else if (feat.points.length >= 2) {
      const start = feat.points[0]!;
      const end = feat.points[feat.points.length - 1]!;
      const distStart = Math.hypot(start[0] - node.x, start[1] - node.y);
      const distEnd = Math.hypot(end[0] - node.x, end[1] - node.y);
      const farPt = distStart <= distEnd ? end : start;
      let bestDist = ROAD_ENDPOINT_TOLERANCE;
      for (const candidate of data.nodes) {
        if (candidate.id === node.id) continue;
        const d = Math.hypot(candidate.x - farPt[0], candidate.y - farPt[1]);
        if (d <= bestDist) {
          bestDist = d;
          otherNode = candidate;
        }
      }
    }
    results.push({ feature: feat, otherNode });
  }
  return results;
}

export function addVectorNode(
  data: MapVectorData,
  input: {
    id?: string;
    name: string;
    kind: VectorNodeKind;
    x: number;
    y: number;
    tier?: VectorTier;
    regionId?: string | null;
    summary?: string;
  },
): { data: MapVectorData; node: VectorNode } {
  const node: VectorNode = {
    id: input.id?.trim() || makeLocalVectorId('vnode'),
    name: input.name.trim() || 'New Place',
    kind: input.kind,
    x: clamp01(input.x),
    y: clamp01(input.y),
    tier: input.tier ?? (input.kind === 'capital' || input.kind === 'city' ? 1 : input.kind === 'port' || input.kind === 'town' ? 2 : 3),
    ...(input.regionId !== undefined ? { regionId: input.regionId } : {}),
    ...(input.summary?.trim() ? { summary: input.summary.trim() } : {}),
  };
  return {
    data: {
      ...data,
      nodes: [...data.nodes, node],
    },
    node,
  };
}

export function connectVectorNodesWithRoad(
  data: MapVectorData,
  fromNodeId: string,
  toNodeId: string,
  customName?: string,
): { data: MapVectorData; feature: VectorFeature | null } {
  if (fromNodeId === toNodeId) return { data, feature: null };
  const fromNode = data.nodes.find((n) => n.id === fromNodeId);
  const toNode = data.nodes.find((n) => n.id === toNodeId);
  if (!fromNode || !toNode) return { data, feature: null };

  // Prevent duplicate road between the same pair of nodes
  const alreadyConnected = data.features.some(
    (f) =>
      f.kind === 'road' &&
      ((f.fromNodeId === fromNodeId && f.toNodeId === toNodeId) ||
        (f.fromNodeId === toNodeId && f.toNodeId === fromNodeId) ||
        (isRoadAnchoredToNode(f, fromNode) && isRoadAnchoredToNode(f, toNode))),
  );
  if (alreadyConnected) return { data, feature: null };

  const tier: VectorTier =
    fromNode.tier === 1 && toNode.tier === 1
      ? 1
      : fromNode.tier <= 2 && toNode.tier <= 2
        ? 2
        : 3;

  const feature: VectorFeature = {
    id: makeLocalVectorId('vfeat-road'),
    name: customName?.trim() || `${fromNode.name}–${toNode.name} Road`,
    kind: 'road',
    points: [
      [clamp01(fromNode.x), clamp01(fromNode.y)],
      [clamp01(toNode.x), clamp01(toNode.y)],
    ],
    width: tier === 1 ? 1.8 : tier === 2 ? 1.4 : 1.0,
    tier,
    fromNodeId: fromNode.id,
    toNodeId: toNode.id,
  };

  return {
    data: {
      ...data,
      features: [...data.features, feature],
    },
    feature,
  };
}

export function removeVectorFeature(
  data: MapVectorData,
  featureId: string,
): MapVectorData {
  return {
    ...data,
    features: data.features.filter((f) => f.id !== featureId),
  };
}

export function updateVectorNode(
  data: MapVectorData,
  nodeId: string,
  patch: Partial<
    Pick<VectorNode, 'name' | 'summary' | 'entityId' | 'tier' | 'kind' | 'regionId'>
  >,
): MapVectorData {
  return {
    ...data,
    nodes: data.nodes.map((node) => {
      if (node.id !== nodeId) return node;
      const nextName =
        patch.name !== undefined ? patch.name.trim() || node.name : node.name;
      const nextSummary =
        patch.summary !== undefined ? patch.summary.trim() : node.summary;
      return {
        ...node,
        ...patch,
        name: nextName,
        ...(nextSummary ? { summary: nextSummary } : { summary: undefined }),
      };
    }),
  };
}

export function removeVectorNode(
  data: MapVectorData,
  nodeId: string,
): MapVectorData {
  const target = data.nodes.find((n) => n.id === nodeId);
  return {
    ...data,
    nodes: data.nodes.filter((node) => node.id !== nodeId),
    features: target
      ? data.features.filter((feat) => !isRoadAnchoredToNode(feat, target))
      : data.features.filter(
          (feat) =>
            !(
              feat.kind === 'road' &&
              (feat.fromNodeId === nodeId || feat.toNodeId === nodeId)
            ),
        ),
  };
}

export const REGION_COLOR_PALETTE: readonly string[] = [
  '#9c3d3d', // crimson wax
  '#2d5a7b', // coastal navy
  '#3f6b4b', // forest sage
  '#8c6239', // parchment umber
  '#6a4b75', // royal plum
  '#b07d2b', // ochre gold
  '#4d6580', // slate blue
  '#7c4d3e', // terracotta
];

export function getDefaultRegionColor(idOrSeed: string, fallbackIndex = 0): string {
  if (!idOrSeed) {
    return REGION_COLOR_PALETTE[Math.abs(fallbackIndex) % REGION_COLOR_PALETTE.length]!;
  }
  let hash = 0;
  for (let i = 0; i < idOrSeed.length; i++) {
    hash = (hash * 31 + idOrSeed.charCodeAt(i)) | 0;
  }
  return REGION_COLOR_PALETTE[Math.abs(hash) % REGION_COLOR_PALETTE.length]!;
}

export function createEmptyMapVectorData(
  generatorKind: VectorGeneratorKind = 'terrain',
): MapVectorData {
  return {
    version: 1,
    generatorKind,
    seed: 'custom',
    regions: [],
    features: [],
    nodes: [],
  };
}

export function computePolygonCentroid(poly: readonly VectorPoint[]): VectorPoint {
  if (poly.length === 0) return [0.5, 0.5];
  let sx = 0;
  let sy = 0;
  for (const [x, y] of poly) {
    sx += x;
    sy += y;
  }
  return [clamp01(sx / poly.length), clamp01(sy / poly.length)];
}

export function computePolygonArea(poly: readonly VectorPoint[]): number {
  if (poly.length < 3) return 0;
  let sum = 0;
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i]!;
    const b = poly[(i + 1) % poly.length]!;
    sum += a[0] * b[1] - b[0] * a[1];
  }
  return Math.abs(sum) * 0.5;
}

export function pointInVectorPolygon(
  x: number,
  y: number,
  poly: readonly VectorPoint[],
): boolean {
  if (poly.length < 3) return false;
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const xi = poly[i]![0];
    const yi = poly[i]![1];
    const xj = poly[j]![0];
    const yj = poly[j]![1];
    const intersect = yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi + 1e-12) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

export function findVectorRegionAtPoint(
  data: MapVectorData,
  xNorm: number,
  yNorm: number,
  options?: {
    zoomScale?: number;
    fitScale?: number;
    showAllTiers?: boolean;
    selectedRegionId?: string | null;
  },
): VectorRegion | null {
  const zoomScale = options?.zoomScale ?? 1;
  const fitScale = options?.fitScale ?? 1;
  const showAllTiers = options?.showAllTiers ?? true;
  const selectedRegionId = options?.selectedRegionId ?? null;

  let best: VectorRegion | null = null;
  let bestArea = Infinity;

  for (const region of data.regions) {
    if (!region.polygon || region.polygon.length < 3) continue;
    const isSelected = selectedRegionId === region.id;
    if (!isSelected && !isVectorTierVisible(region.tier, zoomScale, showAllTiers, fitScale)) continue;
    if (!pointInVectorPolygon(xNorm, yNorm, region.polygon)) continue;
    const area = computePolygonArea(region.polygon);
    if (area < bestArea) {
      bestArea = area;
      best = region;
    }
  }
  return best;
}

export function addVectorRegion(
  data: MapVectorData,
  input: {
    id?: string;
    name?: string;
    kind?: VectorRegionKind;
    polygon: readonly VectorPoint[];
    color?: string;
    tier?: VectorTier;
    summary?: string;
    entityId?: string | null;
  },
): { data: MapVectorData; region: VectorRegion } {
  const sanitizedPoly: VectorPoint[] = input.polygon.map(([x, y]) => [clamp01(x), clamp01(y)]);
  const [centerX, centerY] = computePolygonCentroid(sanitizedPoly);
  const id = input.id?.trim() || makeLocalVectorId('vreg');
  const defaultKind: VectorRegionKind = data.generatorKind === 'city' ? 'district' : 'province';
  const region: VectorRegion = {
    id,
    name: input.name?.trim() || 'New Region',
    kind: input.kind ?? defaultKind,
    centerX,
    centerY,
    ...(sanitizedPoly.length >= 3 ? { polygon: sanitizedPoly } : {}),
    color: input.color?.trim() || getDefaultRegionColor(id, data.regions.length),
    tier: input.tier ?? 1,
    ...(input.summary?.trim() ? { summary: input.summary.trim() } : {}),
    ...(input.entityId !== undefined ? { entityId: input.entityId } : {}),
  };
  return {
    data: {
      ...data,
      regions: [...data.regions, region],
    },
    region,
  };
}

export function updateVectorRegion(
  data: MapVectorData,
  regionId: string,
  patch: Partial<
    Pick<
      VectorRegion,
      'name' | 'summary' | 'entityId' | 'tier' | 'color' | 'kind' | 'centerX' | 'centerY'
    > & { polygon?: readonly VectorPoint[] }
  >,
): MapVectorData {
  return {
    ...data,
    regions: data.regions.map((region) => {
      if (region.id !== regionId) return region;
      const nextName =
        patch.name !== undefined ? patch.name.trim() || region.name : region.name;
      const nextSummary =
        patch.summary !== undefined ? patch.summary.trim() : region.summary;
      const nextPoly = patch.polygon
        ? patch.polygon.map(([x, y]) => [clamp01(x), clamp01(y)] as VectorPoint)
        : region.polygon;
      let nextCenterX = patch.centerX !== undefined ? clamp01(patch.centerX) : region.centerX;
      let nextCenterY = patch.centerY !== undefined ? clamp01(patch.centerY) : region.centerY;
      if (patch.polygon && nextPoly && nextPoly.length >= 3 && patch.centerX === undefined && patch.centerY === undefined) {
        [nextCenterX, nextCenterY] = computePolygonCentroid(nextPoly);
      }
      const { polygon: _ignoredPolygon, ...restPatch } = patch;
      return {
        ...region,
        ...restPatch,
        name: nextName,
        centerX: nextCenterX,
        centerY: nextCenterY,
        ...(nextPoly && nextPoly.length >= 3 ? { polygon: nextPoly } : {}),
        ...(nextSummary ? { summary: nextSummary } : { summary: undefined }),
      };
    }),
  };
}

export function removeVectorRegion(
  data: MapVectorData,
  regionId: string,
): MapVectorData {
  return {
    ...data,
    regions: data.regions.filter((region) => region.id !== regionId),
    nodes: data.nodes.map((node) =>
      node.regionId === regionId ? { ...node, regionId: null } : node,
    ),
  };
}

// --- Immutable Vector Undo / Redo History (20-step capped stack) ---

export const VECTOR_HISTORY_LIMIT = 20;

/**
 * Append a vector entry to the unified Atlas undo history while capping total
 * `'vector'` entries at `limit` (dropping the oldest vector entries first so
 * pin/stroke entries stay intact in order).
 */
export function appendCappedVectorUndoEntry<T extends { kind: string }>(
  entries: readonly T[],
  entry: T,
  limit = VECTOR_HISTORY_LIMIT,
): T[] {
  const safeLimit = Math.max(1, Math.floor(limit));
  const next = [...entries, entry];
  let vectorCount = 0;
  for (const item of next) {
    if (item.kind === 'vector') vectorCount += 1;
  }
  if (vectorCount <= safeLimit) return next;
  let toDrop = vectorCount - safeLimit;
  return next.filter((item) => {
    if (toDrop > 0 && item.kind === 'vector') {
      toDrop -= 1;
      return false;
    }
    return true;
  });
}

export interface VectorHistoryState {
  past: MapVectorData[];
  future: MapVectorData[];
}

export function createVectorHistoryState(): VectorHistoryState {
  return { past: [], future: [] };
}

export function pushVectorHistory(
  history: VectorHistoryState,
  snapshot: MapVectorData,
  limit = VECTOR_HISTORY_LIMIT,
): VectorHistoryState {
  const safeLimit = Math.max(1, Math.floor(limit));
  return {
    past: [...history.past.slice(-(safeLimit - 1)), snapshot],
    // Any new edit clears the redo branch
    future: [],
  };
}

export function stepVectorUndo(
  history: VectorHistoryState,
  current: MapVectorData,
  limit = VECTOR_HISTORY_LIMIT,
): { next: MapVectorData | null; history: VectorHistoryState } {
  if (history.past.length === 0) {
    return { next: null, history };
  }
  const previous = history.past[history.past.length - 1]!;
  const safeLimit = Math.max(1, Math.floor(limit));
  return {
    next: previous,
    history: {
      past: history.past.slice(0, -1),
      future: [current, ...history.future].slice(0, safeLimit),
    },
  };
}

export function stepVectorRedo(
  history: VectorHistoryState,
  current: MapVectorData,
  limit = VECTOR_HISTORY_LIMIT,
): { next: MapVectorData | null; history: VectorHistoryState } {
  if (history.future.length === 0) {
    return { next: null, history };
  }
  const next = history.future[0]!;
  const safeLimit = Math.max(1, Math.floor(limit));
  return {
    next,
    history: {
      past: [...history.past.slice(-(safeLimit - 1)), current],
      future: history.future.slice(1),
    },
  };
}

// --- app_kv Persistence (Zero Schema Migration, Syncs via Lane 1 & .ww-backup) ---

export async function saveMapVectorData(
  mapId: string,
  data: MapVectorData,
): Promise<void> {
  const payload = JSON.stringify(data);
  await dbClient.exec(
    `INSERT INTO app_kv (key, value, updated_at)
     VALUES (?, ?, ?)
     ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at;`,
    [vectorDataKvKey(mapId), payload, Date.now()],
  );
}

export async function loadMapVectorData(
  mapId: string,
): Promise<MapVectorData | null> {
  const rows = await dbClient.query(
    'SELECT value FROM app_kv WHERE key = ? LIMIT 1;',
    [vectorDataKvKey(mapId)],
  );
  const raw = rows[0]?.['value'];
  return parseMapVectorData(raw);
}

export async function deleteMapVectorData(mapId: string): Promise<void> {
  await dbClient.exec('DELETE FROM app_kv WHERE key = ?;', [
    vectorDataKvKey(mapId),
  ]);
}
