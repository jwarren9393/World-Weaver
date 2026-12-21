import { dbClient } from '../../core/db';

export type VectorGeneratorKind = 'terrain' | 'city';

export type VectorTier = 1 | 2 | 3;

export type VectorRegionKind =
  | 'province'
  | 'realm'
  | 'sea'
  | 'range'
  | 'woods'
  | 'valley';

export type VectorFeatureKind = 'river' | 'road' | 'border';

export type VectorNodeKind =
  | 'capital'
  | 'city'
  | 'town'
  | 'village'
  | 'port'
  | 'peak'
  | 'ruin';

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
  entityId?: string | null;
}

export interface VectorFeature {
  id: string;
  name: string;
  kind: VectorFeatureKind;
  points: VectorPoint[];
  width: number;
  tier: VectorTier;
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
  mid: 0.9,
  high: 1.6,
} as const;

export const MAP_VECTOR_DATA_KV_PREFIX = 'map_vector_data:';

export function vectorDataKvKey(mapId: string): string {
  return `${MAP_VECTOR_DATA_KV_PREFIX}${mapId}`;
}

export function getMaxVisibleVectorTier(
  scale: number,
  showAllTiers = false,
): VectorTier {
  if (showAllTiers) return 3;
  const safeScale = Number.isFinite(scale) && scale > 0 ? scale : 1;
  if (safeScale >= VECTOR_LOD_THRESHOLDS.high) return 3;
  if (safeScale >= VECTOR_LOD_THRESHOLDS.mid) return 2;
  return 1;
}

export function isVectorTierVisible(
  tier: VectorTier,
  scale: number,
  showAllTiers = false,
): boolean {
  return tier <= getMaxVisibleVectorTier(scale, showAllTiers);
}

const VALID_REGION_KINDS = new Set<string>([
  'province',
  'realm',
  'sea',
  'range',
  'woods',
  'valley',
]);

const VALID_FEATURE_KINDS = new Set<string>(['river', 'road', 'border']);

const VALID_NODE_KINDS = new Set<string>([
  'capital',
  'city',
  'town',
  'village',
  'port',
  'peak',
  'ruin',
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

  return {
    version: 1,
    generatorKind,
    seed,
    regions,
    features,
    nodes,
  };
}

// --- Immutable Edit Helpers ---

export function updateVectorNode(
  data: MapVectorData,
  nodeId: string,
  patch: Partial<Pick<VectorNode, 'name' | 'summary' | 'entityId' | 'tier' | 'kind'>>,
): MapVectorData {
  return {
    ...data,
    nodes: data.nodes.map((node) => {
      if (node.id !== nodeId) return node;
      const nextName =
        patch.name !== undefined ? patch.name.trim() || node.name : node.name;
      return {
        ...node,
        ...patch,
        name: nextName,
      };
    }),
  };
}

export function removeVectorNode(
  data: MapVectorData,
  nodeId: string,
): MapVectorData {
  return {
    ...data,
    nodes: data.nodes.filter((node) => node.id !== nodeId),
  };
}

export function updateVectorRegion(
  data: MapVectorData,
  regionId: string,
  patch: Partial<Pick<VectorRegion, 'name' | 'entityId' | 'tier' | 'color'>>,
): MapVectorData {
  return {
    ...data,
    regions: data.regions.map((region) => {
      if (region.id !== regionId) return region;
      const nextName =
        patch.name !== undefined ? patch.name.trim() || region.name : region.name;
      return {
        ...region,
        ...patch,
        name: nextName,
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
