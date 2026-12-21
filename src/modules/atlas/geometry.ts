import type {
  AtlasEraRecord,
  AtlasTool,
  MapLayerKind,
  MapLayerRecord,
  MapRecord,
  StrokePoint,
  ViewportState,
} from './types';

export function clampNorm(value: number): number {
  if (!Number.isFinite(value)) return 0;
  if (value < 0) return 0;
  if (value > 1) return 1;
  return value;
}

function roundTo(value: number, decimals: number): number {
  const factor = 10 ** decimals;
  return Math.round(value * factor) / factor;
}

export function parseStrokePoints(raw: unknown): StrokePoint[] {
  let parsed: unknown = raw;
  if (typeof raw === 'string') {
    if (!raw.trim()) return [];
    try {
      parsed = JSON.parse(raw) as unknown;
    } catch {
      return [];
    }
  }
  if (!Array.isArray(parsed)) return [];

  const points: StrokePoint[] = [];
  for (const item of parsed) {
    if (Array.isArray(item) && item.length >= 2) {
      const xRaw = Number(item[0]);
      const yRaw = Number(item[1]);
      if (!Number.isFinite(xRaw) || !Number.isFinite(yRaw)) continue;
      const pt: StrokePoint = {
        x: clampNorm(xRaw),
        y: clampNorm(yRaw),
      };
      if (item.length >= 3 && item[2] !== undefined && item[2] !== null) {
        const pRaw = Number(item[2]);
        if (Number.isFinite(pRaw)) {
          pt.p = clampNorm(pRaw);
        }
      }
      points.push(pt);
    } else if (item && typeof item === 'object') {
      const obj = item as Record<string, unknown>;
      const xRaw = Number(obj['x']);
      const yRaw = Number(obj['y']);
      if (!Number.isFinite(xRaw) || !Number.isFinite(yRaw)) continue;
      const pt: StrokePoint = {
        x: clampNorm(xRaw),
        y: clampNorm(yRaw),
      };
      if (obj['p'] !== undefined && obj['p'] !== null) {
        const pRaw = Number(obj['p']);
        if (Number.isFinite(pRaw)) {
          pt.p = clampNorm(pRaw);
        }
      }
      points.push(pt);
    }
  }
  return points;
}

export function serializeStrokePoints(points: readonly StrokePoint[]): string {
  const compact = points.map((pt) => {
    const x = roundTo(clampNorm(pt.x), 5);
    const y = roundTo(clampNorm(pt.y), 5);
    if (typeof pt.p === 'number' && Number.isFinite(pt.p)) {
      return [x, y, roundTo(clampNorm(pt.p), 3)];
    }
    return [x, y];
  });
  return JSON.stringify(compact);
}

function perpendicularDistance(
  point: StrokePoint,
  lineStart: StrokePoint,
  lineEnd: StrokePoint,
): number {
  const dx = lineEnd.x - lineStart.x;
  const dy = lineEnd.y - lineStart.y;
  const lengthSq = dx * dx + dy * dy;
  if (lengthSq === 0) {
    return Math.hypot(point.x - lineStart.x, point.y - lineStart.y);
  }
  const areaTwice = Math.abs(
    dy * point.x - dx * point.y + lineEnd.x * lineStart.y - lineEnd.y * lineStart.x,
  );
  return areaTwice / Math.sqrt(lengthSq);
}

export function simplifyStrokePoints(
  points: readonly StrokePoint[],
  epsilon: number,
): StrokePoint[] {
  if (points.length < 3 || epsilon <= 0) {
    return points.map((pt) => ({ ...pt }));
  }

  const first = points[0];
  const last = points[points.length - 1];
  if (!first || !last) return [];

  let maxDist = 0;
  let splitIndex = -1;
  for (let i = 1; i < points.length - 1; i += 1) {
    const candidate = points[i];
    if (!candidate) continue;
    const dist = perpendicularDistance(candidate, first, last);
    if (dist > maxDist) {
      maxDist = dist;
      splitIndex = i;
    }
  }

  if (maxDist > epsilon && splitIndex > 0) {
    const left = simplifyStrokePoints(points.slice(0, splitIndex + 1), epsilon);
    const right = simplifyStrokePoints(points.slice(splitIndex), epsilon);
    return [...left.slice(0, -1), ...right];
  }

  return [{ ...first }, { ...last }];
}

export function strokePointsToSvgPath(
  points: readonly StrokePoint[],
  width: number,
  height: number,
  options?: { closed?: boolean; smooth?: boolean },
): string {
  if (points.length === 0) return '';
  const first = points[0];
  if (!first) return '';

  const sx = (pt: StrokePoint) => roundTo(pt.x * width, 2);
  const sy = (pt: StrokePoint) => roundTo(pt.y * height, 2);

  if (points.length === 1) {
    const x = sx(first);
    const y = sy(first);
    return `M ${x} ${y} L ${x} ${y}`;
  }

  const smooth = Boolean(options?.smooth);
  const closed = Boolean(options?.closed);

  if (smooth && points.length >= 3) {
    const parts: string[] = [`M ${sx(first)} ${sy(first)}`];
    for (let i = 1; i < points.length - 1; i += 1) {
      const curr = points[i];
      const next = points[i + 1];
      if (!curr || !next) continue;
      const midX = roundTo(((curr.x + next.x) / 2) * width, 2);
      const midY = roundTo(((curr.y + next.y) / 2) * height, 2);
      parts.push(`Q ${sx(curr)} ${sy(curr)} ${midX} ${midY}`);
    }
    const last = points[points.length - 1];
    if (last) {
      parts.push(`L ${sx(last)} ${sy(last)}`);
    }
    if (closed) parts.push('Z');
    return parts.join(' ');
  }

  const parts: string[] = [`M ${sx(first)} ${sy(first)}`];
  for (let i = 1; i < points.length; i += 1) {
    const pt = points[i];
    if (!pt) continue;
    parts.push(`L ${sx(pt)} ${sy(pt)}`);
  }
  if (closed) parts.push('Z');
  return parts.join(' ');
}

export function computePathDistance(
  points: readonly StrokePoint[],
  mapWidth: number,
  mapHeight: number,
  scaleValue: number,
): number {
  if (points.length < 2 || !Number.isFinite(scaleValue) || scaleValue <= 0) {
    return 0;
  }
  const safeW = mapWidth > 0 ? mapWidth : 1;
  const safeH = mapHeight > 0 ? mapHeight : 1;
  const aspect = safeH / safeW;

  let total = 0;
  for (let i = 1; i < points.length; i += 1) {
    const a = points[i - 1];
    const b = points[i];
    if (!a || !b) continue;
    const dx = (b.x - a.x) * scaleValue;
    const dy = (b.y - a.y) * scaleValue * aspect;
    total += Math.hypot(dx, dy);
  }
  return total;
}

export function formatDistance(distance: number, units: string): string {
  const safeDist = Number.isFinite(distance) && distance >= 0 ? distance : 0;
  let formatted: string;
  if (safeDist >= 100) {
    formatted = String(Math.round(safeDist));
  } else if (safeDist >= 10) {
    formatted = safeDist.toFixed(1).replace(/\.0$/, '');
  } else {
    formatted = safeDist.toFixed(2).replace(/\.?0+$/, '');
  }
  return units.trim() ? `${formatted} ${units.trim()}` : formatted;
}

export function computeStrokeMidpoint(points: readonly StrokePoint[]): StrokePoint | null {
  if (points.length === 0) return null;
  if (points.length === 1) {
    const only = points[0];
    return only ? { ...only } : null;
  }

  let totalLen = 0;
  const segLens: number[] = [];
  for (let i = 1; i < points.length; i += 1) {
    const a = points[i - 1];
    const b = points[i];
    if (!a || !b) {
      segLens.push(0);
      continue;
    }
    const len = Math.hypot(b.x - a.x, b.y - a.y);
    segLens.push(len);
    totalLen += len;
  }

  if (totalLen === 0) {
    const first = points[0];
    return first ? { ...first } : null;
  }

  const half = totalLen / 2;
  let acc = 0;
  for (let i = 0; i < segLens.length; i += 1) {
    const segLen = segLens[i] ?? 0;
    if (acc + segLen >= half && segLen > 0) {
      const a = points[i];
      const b = points[i + 1];
      if (!a || !b) break;
      const t = (half - acc) / segLen;
      return {
        x: a.x + (b.x - a.x) * t,
        y: a.y + (b.y - a.y) * t,
      };
    }
    acc += segLen;
  }

  const mid = points[Math.floor(points.length / 2)];
  return mid ? { ...mid } : null;
}

export function buildMapBreadcrumbs<T extends Pick<MapRecord, 'id' | 'parentMapId' | 'title'>>(
  maps: readonly T[],
  currentMapId: string,
): T[] {
  const byId = new Map<string, T>();
  for (const m of maps) {
    byId.set(m.id, m);
  }

  const trail: T[] = [];
  const visited = new Set<string>();
  let cursor: string | null = currentMapId;

  while (cursor && !visited.has(cursor)) {
    visited.add(cursor);
    const current = byId.get(cursor);
    if (!current) break;
    trail.push(current);
    cursor = current.parentMapId;
  }

  return trail.reverse();
}

export function wouldCreateMapCycle(
  maps: readonly Pick<MapRecord, 'id' | 'parentMapId'>[],
  mapId: string,
  candidateParentId: string | null,
): boolean {
  if (!candidateParentId) return false;
  if (candidateParentId === mapId) return true;

  const byId = new Map<string, Pick<MapRecord, 'id' | 'parentMapId'>>();
  for (const m of maps) {
    byId.set(m.id, m);
  }

  const visited = new Set<string>();
  let cursor: string | null = candidateParentId;
  while (cursor && !visited.has(cursor)) {
    if (cursor === mapId) return true;
    visited.add(cursor);
    cursor = byId.get(cursor)?.parentMapId ?? null;
  }
  return false;
}

export function isRangeVisibleInEra(
  validFrom: number | null,
  validTo: number | null,
  era: Pick<AtlasEraRecord, 'startOrder' | 'endOrder'> | null,
): boolean {
  if (!era) return true;
  const itemStart = validFrom ?? Number.NEGATIVE_INFINITY;
  const itemEnd = validTo ?? Number.POSITIVE_INFINITY;
  const eraStart = era.startOrder;
  const eraEnd = era.endOrder ?? Number.POSITIVE_INFINITY;
  return itemStart <= eraEnd && eraStart <= itemEnd;
}

export function isRangeVisibleAtDate(
  validFrom: number | null,
  validTo: number | null,
  dateOrder: number | null,
): boolean {
  if (dateOrder === null) return true;
  const itemStart = validFrom ?? Number.NEGATIVE_INFINITY;
  const itemEnd = validTo ?? Number.POSITIVE_INFINITY;
  return itemStart <= dateOrder && dateOrder <= itemEnd;
}

export function isLayerVisible(
  layer: Pick<MapLayerRecord, 'id' | 'visibleDefault' | 'eraFilterId'>,
  overrides: Readonly<Record<string, boolean>>,
  activeEraId: string | null,
): boolean {
  const baseVisible = overrides[layer.id] ?? layer.visibleDefault;
  if (!baseVisible) return false;
  if (!activeEraId || layer.eraFilterId === null) return true;
  return layer.eraFilterId === activeEraId;
}

export function computeFitViewport(
  containerW: number,
  containerH: number,
  mapW: number,
  mapH: number,
  padding = 32,
): ViewportState {
  if (containerW <= 0 || containerH <= 0 || mapW <= 0 || mapH <= 0) {
    return { x: 0, y: 0, scale: 1 };
  }
  const availW = Math.max(80, containerW - padding * 2);
  const availH = Math.max(80, containerH - padding * 2);
  const rawScale = Math.min(availW / mapW, availH / mapH);
  const scale = Math.min(8, Math.max(0.25, rawScale));
  const x = (containerW - mapW * scale) / 2;
  const y = (containerH - mapH * scale) / 2;
  return { x, y, scale };
}

export function zoomViewportAroundPoint(
  viewport: ViewportState,
  factor: number,
  anchorX: number,
  anchorY: number,
  minScale = 0.25,
  maxScale = 8,
): ViewportState {
  const safeScale = viewport.scale > 0 ? viewport.scale : 1;
  const nextScale = Math.min(maxScale, Math.max(minScale, safeScale * factor));
  const ratio = nextScale / safeScale;
  return {
    x: anchorX - (anchorX - viewport.x) * ratio,
    y: anchorY - (anchorY - viewport.y) * ratio,
    scale: nextScale,
  };
}

export function defaultLayerKindForTool(tool: AtlasTool): MapLayerKind | null {
  switch (tool) {
    case 'pin':
      return 'pins';
    case 'polygon':
      return 'borders';
    case 'polyline':
    case 'ruler':
      return 'routes';
    case 'freehand':
    case 'stamp':
    case 'label':
      return 'annotations';
    case 'select':
    case 'eraser':
      return null;
  }
}
