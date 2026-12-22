import { dbClient } from '../../core/db';

export type ZoomTier = 'always' | 'world' | 'region' | 'local';

export const ZOOM_TIERS: readonly ZoomTier[] = ['always', 'world', 'region', 'local'];

export const ZOOM_TIER_LABELS: Readonly<Record<ZoomTier, string>> = {
  always: 'Always',
  world: 'Overview',
  region: 'Mid Zoom',
  local: 'Close Zoom',
};

export const ZOOM_TIER_THRESHOLDS = {
  region: 1.25,
  local: 2.2,
} as const;

export type StampKind =
  | 'mountain'
  | 'peaks'
  | 'volcano'
  | 'forest-pine'
  | 'forest-deciduous'
  | 'city-walled'
  | 'town'
  | 'castle'
  | 'ruins'
  | 'port'
  | 'compass-rose'
  | 'danger'
  | 'building'
  | 'transit'
  | 'airport'
  | 'park'
  | 'industrial'
  | 'hospital';

export type StampSize = 's' | 'm' | 'l';

export type LabelPreset = 'ocean' | 'region' | 'settlement';

export interface PinOverlayMeta {
  zoomTier?: ZoomTier;
}

export interface StrokeOverlayMeta {
  zoomTier?: ZoomTier;
  /** Optional Wiki entity ID linked to a Region (polygon) stroke */
  entityId?: string | null;
  /** Marks a single-point stroke as a pure vector stamp or cartographic text label */
  kind?: 'stamp' | 'label';
  stampKind?: StampKind;
  stampSize?: StampSize;
  labelPreset?: LabelPreset;
  labelSize?: StampSize;
  /** Optional rotation in degrees (-90..90) for map labels */
  labelRotation?: number;
}

export interface MapOverlayMetadata {
  version: 1;
  pins: Record<string, PinOverlayMeta>;
  strokes: Record<string, StrokeOverlayMeta>;
}

const VALID_ZOOM_TIERS = new Set<string>(ZOOM_TIERS);
const VALID_SIZES = new Set<string>(['s', 'm', 'l']);
const VALID_LABEL_PRESETS = new Set<string>(['ocean', 'region', 'settlement']);
const VALID_STAMP_KINDS = new Set<string>([
  'mountain',
  'peaks',
  'volcano',
  'forest-pine',
  'forest-deciduous',
  'city-walled',
  'town',
  'castle',
  'ruins',
  'port',
  'compass-rose',
  'danger',
  'building',
  'transit',
  'airport',
  'park',
  'industrial',
  'hospital',
]);

export function overlayMetaKvKey(mapId: string): string {
  return `map_overlay_meta:${mapId}`;
}

export function createEmptyOverlayMeta(): MapOverlayMetadata {
  return { version: 1, pins: {}, strokes: {} };
}

export function isZoomTierVisible(
  tier: ZoomTier | undefined,
  scale: number,
  showAllTiers: boolean,
  fitScale = 1,
): boolean {
  if (showAllTiers) return true;
  if (!tier || tier === 'always' || tier === 'world') return true;
  const safeScale = Number.isFinite(scale) && scale > 0 ? scale : 1;
  const safeFit = Number.isFinite(fitScale) && fitScale > 0 ? fitScale : 1;
  const relativeZoom = safeScale / safeFit;
  if (tier === 'region') return relativeZoom >= ZOOM_TIER_THRESHOLDS.region;
  return relativeZoom >= ZOOM_TIER_THRESHOLDS.local;
}

function sanitizePinMeta(raw: unknown): PinOverlayMeta | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  const out: PinOverlayMeta = {};
  if (typeof obj['zoomTier'] === 'string' && VALID_ZOOM_TIERS.has(obj['zoomTier'])) {
    out.zoomTier = obj['zoomTier'] as ZoomTier;
  }
  return Object.keys(out).length > 0 ? out : null;
}

function sanitizeStrokeMeta(raw: unknown): StrokeOverlayMeta | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  const out: StrokeOverlayMeta = {};
  if (typeof obj['zoomTier'] === 'string' && VALID_ZOOM_TIERS.has(obj['zoomTier'])) {
    out.zoomTier = obj['zoomTier'] as ZoomTier;
  }
  if (typeof obj['entityId'] === 'string' && obj['entityId'].trim()) {
    out.entityId = obj['entityId'].trim();
  } else if (obj['entityId'] === null) {
    out.entityId = null;
  }
  if (obj['kind'] === 'stamp' || obj['kind'] === 'label') {
    out.kind = obj['kind'];
  }
  if (typeof obj['stampKind'] === 'string' && VALID_STAMP_KINDS.has(obj['stampKind'])) {
    out.stampKind = obj['stampKind'] as StampKind;
  }
  if (typeof obj['stampSize'] === 'string' && VALID_SIZES.has(obj['stampSize'])) {
    out.stampSize = obj['stampSize'] as StampSize;
  }
  if (typeof obj['labelPreset'] === 'string' && VALID_LABEL_PRESETS.has(obj['labelPreset'])) {
    out.labelPreset = obj['labelPreset'] as LabelPreset;
  }
  if (typeof obj['labelSize'] === 'string' && VALID_SIZES.has(obj['labelSize'])) {
    out.labelSize = obj['labelSize'] as StampSize;
  }
  if (typeof obj['labelRotation'] === 'number' && Number.isFinite(obj['labelRotation'])) {
    out.labelRotation = Math.max(-90, Math.min(90, Math.round(obj['labelRotation'])));
  }
  return Object.keys(out).length > 0 ? out : null;
}

export function parseOverlayMeta(raw: unknown): MapOverlayMetadata {
  let parsed: unknown = raw;
  if (typeof raw === 'string') {
    if (!raw.trim()) return createEmptyOverlayMeta();
    try {
      parsed = JSON.parse(raw) as unknown;
    } catch {
      return createEmptyOverlayMeta();
    }
  }
  if (!parsed || typeof parsed !== 'object') {
    return createEmptyOverlayMeta();
  }
  const obj = parsed as Record<string, unknown>;
  const pins: Record<string, PinOverlayMeta> = {};
  const strokes: Record<string, StrokeOverlayMeta> = {};

  const rawPins = obj['pins'];
  if (rawPins && typeof rawPins === 'object') {
    for (const [key, value] of Object.entries(rawPins as Record<string, unknown>)) {
      if (!key) continue;
      const sanitized = sanitizePinMeta(value);
      if (sanitized) pins[key] = sanitized;
    }
  }

  const rawStrokes = obj['strokes'];
  if (rawStrokes && typeof rawStrokes === 'object') {
    for (const [key, value] of Object.entries(rawStrokes as Record<string, unknown>)) {
      if (!key) continue;
      const sanitized = sanitizeStrokeMeta(value);
      if (sanitized) strokes[key] = sanitized;
    }
  }

  return { version: 1, pins, strokes };
}

export function getPinMeta(
  meta: MapOverlayMetadata | undefined,
  pinId: string,
  overridesPinId?: string | null,
): PinOverlayMeta | undefined {
  if (!meta) return undefined;
  return meta.pins[pinId] ?? (overridesPinId ? meta.pins[overridesPinId] : undefined);
}

export function getStrokeMeta(
  meta: MapOverlayMetadata | undefined,
  strokeId: string,
  overridesStrokeId?: string | null,
): StrokeOverlayMeta | undefined {
  if (!meta) return undefined;
  return meta.strokes[strokeId] ?? (overridesStrokeId ? meta.strokes[overridesStrokeId] : undefined);
}

export function setPinMeta(
  meta: MapOverlayMetadata,
  pinId: string,
  patch: PinOverlayMeta,
  hasParentOverride = false,
): MapOverlayMetadata {
  const prev = meta.pins[pinId] ?? {};
  const nextEntry = sanitizePinMeta({ ...prev, ...patch });
  const nextPins = { ...meta.pins };
  if (
    nextEntry &&
    (hasParentOverride || !(Object.keys(nextEntry).length === 1 && nextEntry.zoomTier === 'always'))
  ) {
    nextPins[pinId] = nextEntry;
  } else {
    delete nextPins[pinId];
  }
  return { ...meta, pins: nextPins };
}

export function removePinMeta(meta: MapOverlayMetadata, pinId: string): MapOverlayMetadata {
  if (!(pinId in meta.pins)) return meta;
  const nextPins = { ...meta.pins };
  delete nextPins[pinId];
  return { ...meta, pins: nextPins };
}

export function setStrokeMeta(
  meta: MapOverlayMetadata,
  strokeId: string,
  patch: StrokeOverlayMeta,
  overridesStrokeId?: string | null,
): MapOverlayMetadata {
  const prev = getStrokeMeta(meta, strokeId, overridesStrokeId) ?? {};
  const nextEntry = sanitizeStrokeMeta({ ...prev, ...patch });
  const nextStrokes = { ...meta.strokes };
  if (nextEntry) {
    // Strip empty/redundant zoomTier='always' only if nothing else is stored and not overriding a parent stroke
    const keys = Object.keys(nextEntry);
    if (!overridesStrokeId && keys.length === 1 && nextEntry.zoomTier === 'always') {
      delete nextStrokes[strokeId];
    } else {
      nextStrokes[strokeId] = nextEntry;
    }
  } else {
    delete nextStrokes[strokeId];
  }
  return { ...meta, strokes: nextStrokes };
}

export function removeStrokeMeta(meta: MapOverlayMetadata, strokeId: string): MapOverlayMetadata {
  if (!(strokeId in meta.strokes)) return meta;
  const nextStrokes = { ...meta.strokes };
  delete nextStrokes[strokeId];
  return { ...meta, strokes: nextStrokes };
}

/**
 * Only clear shared `overlayMeta` entries when deleting a row owned by the active branch.
 * Deleting an inherited ancestor row writes a CoW tombstone on the active branch and must
 * preserve the ancestor row's metadata for Main Canon / sibling branches.
 */
export function isOverlayRowOwnedByBranch(
  row: { branchId: string } | undefined,
  activeBranchId: string | undefined,
): boolean {
  return Boolean(row && activeBranchId && row.branchId === activeBranchId);
}

/**
 * Extracts a concise 2-sentence Index Card summary for hover tooltips and Region Cards.
 */
export function formatEntitySummary(
  entity: { summary: string; body: string } | null | undefined,
): string {
  if (!entity) return '';
  const cleanSummary = entity.summary.trim();
  if (cleanSummary) return cleanSummary;
  const cleanBody = entity.body.replace(/\s+/g, ' ').trim();
  if (!cleanBody) return '';
  const sentences = cleanBody.match(/[^.!?]+[.!?]+|[^.!?]+$/g);
  if (!sentences || sentences.length === 0) return cleanBody.slice(0, 180);
  const picked = sentences
    .slice(0, 2)
    .map((s) => s.trim())
    .filter(Boolean)
    .join(' ');
  return picked.length > 220 ? `${picked.slice(0, 217).trimEnd()}…` : picked;
}

// --- app_kv Persistence (Zero Schema Migration) ---

export async function loadMapOverlayMeta(mapId: string): Promise<MapOverlayMetadata> {
  const rows = await dbClient.query(
    'SELECT value FROM app_kv WHERE key = ? LIMIT 1;',
    [overlayMetaKvKey(mapId)],
  );
  const raw = rows[0]?.['value'];
  return parseOverlayMeta(raw);
}

export async function saveMapOverlayMeta(
  mapId: string,
  meta: MapOverlayMetadata,
): Promise<void> {
  const payload = JSON.stringify(meta);
  await dbClient.exec(
    `INSERT INTO app_kv (key, value, updated_at)
     VALUES (?, ?, ?)
     ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at;`,
    [overlayMetaKvKey(mapId), payload, Date.now()],
  );
}

export async function deleteMapOverlayMeta(mapId: string): Promise<void> {
  await dbClient.exec('DELETE FROM app_kv WHERE key = ?;', [overlayMetaKvKey(mapId)]);
}
