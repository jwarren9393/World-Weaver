import { getRecipeGeneratorKind, type ProceduralMapRecipe } from './proceduralTerrain';
import type { MapRecord } from './types';

export type MapTypeBadgeKind = 'terrain' | 'city' | 'sector' | 'uploaded' | 'blank';

export interface MapTypeBadgeInfo {
  kind: MapTypeBadgeKind;
  label: string;
}

export type MapHubFilterKind = 'all' | 'terrain' | 'city' | 'sector' | 'uploaded';

export interface MapHubCounts {
  pins: number;
  vectorPlaces: number;
  children: number;
}

export interface MapHubEntry {
  map: MapRecord;
  depth: number;
  parentTitle: string | null;
  typeBadge: MapTypeBadgeInfo;
  counts: MapHubCounts;
  scaleLabel: string;
  recipe: ProceduralMapRecipe | null;
}

export function deriveMapType(
  map: Pick<MapRecord, 'baseMediaId'>,
  recipe: ProceduralMapRecipe | null | undefined,
): MapTypeBadgeInfo {
  if (recipe) {
    const genKind = getRecipeGeneratorKind(recipe);
    if (genKind === 'city') return { kind: 'city', label: 'City' };
    if (genKind === 'sector') return { kind: 'sector', label: 'Sector' };
    return { kind: 'terrain', label: 'Terrain' };
  }
  if (map.baseMediaId) {
    return { kind: 'uploaded', label: 'Uploaded' };
  }
  return { kind: 'blank', label: 'Blank' };
}

export function formatMapScale(scaleValue: number, scaleUnits: string): string {
  const safeVal = Number.isFinite(scaleValue) && scaleValue > 0 ? scaleValue : 0;
  const formatted =
    safeVal >= 100
      ? Math.round(safeVal).toLocaleString('en-US')
      : Number(safeVal.toFixed(1)).toString();
  const unit = scaleUnits.trim() || 'km';
  return `${formatted} ${unit}`;
}

export function formatQuickCounts(counts: MapHubCounts): string[] {
  const parts: string[] = [];
  parts.push(`${counts.pins} ${counts.pins === 1 ? 'pin' : 'pins'}`);
  if (counts.vectorPlaces > 0) {
    parts.push(`${counts.vectorPlaces} ${counts.vectorPlaces === 1 ? 'place' : 'places'}`);
  }
  if (counts.children > 0) {
    parts.push(`${counts.children} ${counts.children === 1 ? 'child map' : 'child maps'}`);
  }
  return parts;
}

export function getMapParentLabel(
  map: Pick<MapRecord, 'parentMapId'>,
  mapsById: ReadonlyMap<string, Pick<MapRecord, 'title'>>,
): string | null {
  if (!map.parentMapId) return null;
  const parent = mapsById.get(map.parentMapId);
  return parent ? `Child of ${parent.title}` : null;
}

export function resolveInitialAtlasMapId(
  requestedMapId: string | null,
  maps: readonly Pick<MapRecord, 'id'>[],
): string | null {
  if (!requestedMapId) return null;
  return maps.some((m) => m.id === requestedMapId) ? requestedMapId : null;
}

export function buildMapHubEntries(
  maps: readonly MapRecord[],
  recipesByMapId: ReadonlyMap<string, ProceduralMapRecipe | null>,
  pinCountsByMapId: ReadonlyMap<string, number>,
  vectorPlaceCountsByMapId: ReadonlyMap<string, number>,
): MapHubEntry[] {
  const mapsById = new Map<string, MapRecord>();
  const childrenByParent = new Map<string | null, MapRecord[]>();
  const childCountByMapId = new Map<string, number>();

  for (const m of maps) {
    mapsById.set(m.id, m);
  }

  for (const m of maps) {
    const validParent = m.parentMapId && mapsById.has(m.parentMapId) && m.parentMapId !== m.id
      ? m.parentMapId
      : null;
    const list = childrenByParent.get(validParent) ?? [];
    list.push(m);
    childrenByParent.set(validParent, list);
    if (validParent) {
      childCountByMapId.set(validParent, (childCountByMapId.get(validParent) ?? 0) + 1);
    }
  }

  for (const list of childrenByParent.values()) {
    list.sort((a, b) => a.title.localeCompare(b.title, undefined, { sensitivity: 'base' }));
  }

  const ordered: MapHubEntry[] = [];
  const visited = new Set<string>();

  const walk = (parentId: string | null, depth: number) => {
    const list = childrenByParent.get(parentId) ?? [];
    for (const m of list) {
      if (visited.has(m.id)) continue;
      visited.add(m.id);
      const recipe = recipesByMapId.get(m.id) ?? null;
      const parentTitle =
        m.parentMapId && mapsById.has(m.parentMapId) && m.parentMapId !== m.id
          ? mapsById.get(m.parentMapId)?.title ?? null
          : null;
      ordered.push({
        map: m,
        depth,
        parentTitle,
        typeBadge: deriveMapType(m, recipe),
        counts: {
          pins: pinCountsByMapId.get(m.id) ?? 0,
          vectorPlaces: vectorPlaceCountsByMapId.get(m.id) ?? 0,
          children: childCountByMapId.get(m.id) ?? 0,
        },
        scaleLabel: formatMapScale(m.scaleValue, m.scaleUnits),
        recipe,
      });
      walk(m.id, depth + 1);
    }
  };

  walk(null, 0);

  // Safety fallback for any cyclic parent references
  for (const m of maps) {
    if (visited.has(m.id)) continue;
    visited.add(m.id);
    const recipe = recipesByMapId.get(m.id) ?? null;
    ordered.push({
      map: m,
      depth: 0,
      parentTitle: null,
      typeBadge: deriveMapType(m, recipe),
      counts: {
        pins: pinCountsByMapId.get(m.id) ?? 0,
        vectorPlaces: vectorPlaceCountsByMapId.get(m.id) ?? 0,
        children: childCountByMapId.get(m.id) ?? 0,
      },
      scaleLabel: formatMapScale(m.scaleValue, m.scaleUnits),
      recipe,
    });
  }

  return ordered;
}

export function matchesMapHubFilter(
  entry: MapHubEntry,
  filter: MapHubFilterKind,
  query: string,
): boolean {
  if (filter !== 'all') {
    if (filter === 'uploaded') {
      if (entry.typeBadge.kind !== 'uploaded' && entry.typeBadge.kind !== 'blank') {
        return false;
      }
    } else if (entry.typeBadge.kind !== filter) {
      return false;
    }
  }

  const trimmed = query.trim().toLowerCase();
  if (!trimmed) return true;
  if (entry.map.title.toLowerCase().includes(trimmed)) return true;
  if (entry.parentTitle && entry.parentTitle.toLowerCase().includes(trimmed)) return true;
  if (entry.typeBadge.label.toLowerCase().includes(trimmed)) return true;
  return false;
}
