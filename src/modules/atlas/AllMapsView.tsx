import React, { useEffect, useMemo, useState } from 'react';
import {
  Building2,
  Compass,
  CornerDownRight,
  Image as ImageIcon,
  Map as MapIcon,
  Mountain,
  Plus,
  Search,
  Settings2,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import { mediaStore } from '../../core/media';
import { getMediaAsset } from '../entities';
import { Badge, Button, Card } from '../../shared';
import {
  buildMapHubEntries,
  formatQuickCounts,
  matchesMapHubFilter,
  type MapHubEntry,
  type MapHubFilterKind,
  type MapTypeBadgeKind,
} from './mapHub';
import { loadProceduralMapRecipe, type ProceduralMapRecipe } from './proceduralTerrain';
import { listPinCountsByMapForWorld } from './repository';
import { loadMapVectorData } from './vectorData';
import type { MapRecord } from './types';

export interface AllMapsViewProps {
  worldId: string;
  worldName: string;
  branchId: string;
  maps: readonly MapRecord[];
  activeDateOrder?: number | null;
  onClearDateFilter?: () => void;
  onOpenMap: (mapId: string) => void;
  onNewMap: () => void;
  onGenerateProcedural: () => void;
  onGenerateAiMap: () => void;
  onEditInStudio: (map: MapRecord, recipe: ProceduralMapRecipe) => void;
  onOpenSettings: (map: MapRecord) => void;
  onDeleteMap: (mapId: string) => Promise<void>;
}

const BADGE_ICON: Record<MapTypeBadgeKind, React.ComponentType<{ className?: string }>> = {
  terrain: Mountain,
  city: Building2,
  sector: Sparkles,
  uploaded: ImageIcon,
  blank: MapIcon,
};

const FILTER_TABS: ReadonlyArray<{ id: MapHubFilterKind; label: string }> = [
  { id: 'all', label: 'All' },
  { id: 'terrain', label: 'Terrain' },
  { id: 'city', label: 'City' },
  { id: 'sector', label: 'Sector' },
  { id: 'uploaded', label: 'Uploaded' },
];

export function AllMapsView({
  worldId,
  worldName,
  branchId,
  maps,
  activeDateOrder = null,
  onClearDateFilter,
  onOpenMap,
  onNewMap,
  onGenerateProcedural,
  onGenerateAiMap,
  onEditInStudio,
  onOpenSettings,
  onDeleteMap,
}: AllMapsViewProps): React.JSX.Element {
  const [recipesByMapId, setRecipesByMapId] = useState<Map<string, ProceduralMapRecipe | null>>(
    () => new Map(),
  );
  const [pinCountsByMapId, setPinCountsByMapId] = useState<Map<string, number>>(() => new Map());
  const [vectorPlaceCountsByMapId, setVectorPlaceCountsByMapId] = useState<Map<string, number>>(
    () => new Map(),
  );
  const [thumbUrls, setThumbUrls] = useState<Record<string, string>>({});
  const [filter, setFilter] = useState<MapHubFilterKind>('all');
  const [query, setQuery] = useState('');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  useEffect(() => {
    if (maps.length === 0) {
      setRecipesByMapId(new Map());
      setPinCountsByMapId(new Map());
      setVectorPlaceCountsByMapId(new Map());
      return;
    }

    let cancelled = false;
    const createdUrls: string[] = [];

    void Promise.all([
      listPinCountsByMapForWorld(worldId, branchId),
      Promise.all(
        maps.map(async (m) => {
          const [recipe, vector, media] = await Promise.all([
            loadProceduralMapRecipe(m.id),
            loadMapVectorData(m.id),
            m.baseMediaId ? getMediaAsset(m.baseMediaId) : Promise.resolve(null),
          ]);
          let thumbUrl: string | null = null;
          if (media) {
            const thumbAsset = media.thumbMediaId
              ? await getMediaAsset(media.thumbMediaId)
              : null;
            const path = thumbAsset?.opfsPath ?? media.opfsPath;
            thumbUrl = await mediaStore.getObjectUrl(path);
            if (thumbUrl) createdUrls.push(thumbUrl);
          }
          return {
            mapId: m.id,
            recipe,
            vectorPlaces: vector?.nodes.length ?? 0,
            thumbUrl,
          };
        }),
      ),
    ]).then(([pinCounts, perMap]) => {
      if (cancelled) {
        for (const u of createdUrls) URL.revokeObjectURL(u);
        return;
      }
      const nextRecipes = new Map<string, ProceduralMapRecipe | null>();
      const nextVectorCounts = new Map<string, number>();
      const nextThumbs: Record<string, string> = {};
      for (const item of perMap) {
        nextRecipes.set(item.mapId, item.recipe);
        nextVectorCounts.set(item.mapId, item.vectorPlaces);
        if (item.thumbUrl) {
          nextThumbs[item.mapId] = item.thumbUrl;
        }
      }
      setPinCountsByMapId(pinCounts);
      setRecipesByMapId(nextRecipes);
      setVectorPlaceCountsByMapId(nextVectorCounts);
      setThumbUrls(nextThumbs);
    });

    return () => {
      cancelled = true;
      for (const u of createdUrls) URL.revokeObjectURL(u);
    };
  }, [worldId, branchId, maps]);

  const entries = useMemo<MapHubEntry[]>(
    () => buildMapHubEntries(maps, recipesByMapId, pinCountsByMapId, vectorPlaceCountsByMapId),
    [maps, recipesByMapId, pinCountsByMapId, vectorPlaceCountsByMapId],
  );

  const visibleFilterTabs = useMemo(() => {
    const hasSector = entries.some((e) => e.typeBadge.kind === 'sector');
    return hasSector ? FILTER_TABS : FILTER_TABS.filter((t) => t.id !== 'sector');
  }, [entries]);

  const filteredEntries = useMemo(
    () => entries.filter((e) => matchesMapHubFilter(e, filter, query)),
    [entries, filter, query],
  );

  const handleConfirmDelete = async (mapId: string) => {
    if (deletingId) return;
    setDeletingId(mapId);
    try {
      await onDeleteMap(mapId);
      setConfirmDeleteId(null);
    } finally {
      setDeletingId(null);
    }
  };

  if (maps.length === 0) {
    return (
      <div className="mx-auto max-w-2xl py-8">
        <Card elevated className="space-y-4 text-center">
          <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-xl border border-[var(--ww-border)] bg-[var(--ww-bg)] text-[var(--ww-accent)]">
            <Compass className="h-5 w-5" />
          </div>
          <div className="space-y-1">
            <h2 className="font-literary text-xl font-semibold">No Maps in {worldName}</h2>
            <p className="text-sm text-[var(--ww-text-muted)]">
              Generate an instant procedural landmass offline (zero AI required), upload an existing map, or paint one with AI.
            </p>
          </div>
          <div className="flex flex-wrap justify-center gap-2">
            <Button variant="primary" onClick={onGenerateProcedural}>
              <Mountain className="h-4 w-4" /> Generate Procedural Map
            </Button>
            <Button variant="secondary" onClick={onNewMap}>
              <Plus className="h-4 w-4" /> Create / Upload Map
            </Button>
            <Button variant="secondary" onClick={onGenerateAiMap}>
              <Sparkles className="h-4 w-4 text-[var(--ww-accent)]" /> AI Map
            </Button>
          </div>
        </Card>
      </div>
    );
  }

  return (
    <div className="flex h-full min-h-0 flex-1 flex-col gap-4 overflow-y-auto px-1 pb-8">
      {/* Hub Header */}
      <div className="flex flex-col gap-3 rounded-2xl border border-[var(--ww-border)] bg-[var(--ww-surface)] px-4 py-3.5 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="font-literary text-xl font-semibold text-[var(--ww-text)]">All Maps</h1>
            <Badge tone="neutral">
              {maps.length} {maps.length === 1 ? 'map' : 'maps'}
            </Badge>
            {activeDateOrder !== null && onClearDateFilter && (
              <button
                type="button"
                onClick={onClearDateFilter}
                title="Clear Chronicle date filter"
                className="flex items-center gap-1 rounded-full border border-[var(--ww-accent)]/40 bg-[var(--ww-accent)]/12 px-2.5 py-0.5 text-[11px] font-medium text-[var(--ww-accent)] cursor-pointer"
              >
                <span>Date: {activeDateOrder}</span>
                <X className="h-3 w-3" />
              </button>
            )}
          </div>
          <p className="mt-0.5 text-xs text-[var(--ww-text-muted)]">
            {worldName} — pick a map to explore or manage its settings.
          </p>
        </div>

        <div className="flex shrink-0 flex-wrap items-center gap-2">
          <Button variant="secondary" size="sm" onClick={onGenerateProcedural}>
            <Mountain className="h-3.5 w-3.5 text-[var(--ww-accent)]" />
            Generate Procedural Map
          </Button>
          <Button variant="primary" size="sm" onClick={onNewMap}>
            <Plus className="h-3.5 w-3.5" />
            New Map
          </Button>
        </div>
      </div>

      {/* Lightweight Search & Filter Bar (only when multiple maps exist) */}
      {maps.length > 1 && (
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex flex-wrap items-center gap-1">
            {visibleFilterTabs.map((tab) => {
              const active = filter === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setFilter(tab.id)}
                  className={`rounded-full border px-3 py-1 text-xs font-medium transition-colors cursor-pointer ${
                    active
                      ? 'border-[var(--ww-accent)] bg-[var(--ww-accent)] text-[var(--ww-accent-contrast)]'
                      : 'border-[var(--ww-border)] bg-[var(--ww-surface)] text-[var(--ww-text-muted)] hover:border-[var(--ww-accent)]/40 hover:text-[var(--ww-text)]'
                  }`}
                >
                  {tab.label}
                </button>
              );
            })}
          </div>

          <div className="relative w-full sm:w-64">
            <Search className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-[var(--ww-text-muted)]" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Filter maps…"
              aria-label="Filter maps"
              className="w-full rounded-xl border border-[var(--ww-border)] bg-[var(--ww-surface)] py-1.5 pr-8 pl-8 text-xs text-[var(--ww-text)] placeholder:text-[var(--ww-text-muted)] focus:border-[var(--ww-accent)] focus:outline-none"
            />
            {query && (
              <button
                type="button"
                onClick={() => setQuery('')}
                aria-label="Clear filter"
                className="absolute top-1/2 right-2 -translate-y-1/2 rounded p-0.5 text-[var(--ww-text-muted)] hover:text-[var(--ww-text)] cursor-pointer"
              >
                <X className="h-3 w-3" />
              </button>
            )}
          </div>
        </div>
      )}

      {/* Responsive Card Grid */}
      {filteredEntries.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-[var(--ww-border)] bg-[var(--ww-surface)]/60 px-6 py-10 text-center">
          <p className="text-sm text-[var(--ww-text-muted)]">
            No maps match your current search or filter.
          </p>
          <Button
            variant="ghost"
            size="sm"
            className="mt-2"
            onClick={() => {
              setFilter('all');
              setQuery('');
            }}
          >
            Clear filters
          </Button>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
          {filteredEntries.map((entry) => {
            const { map, typeBadge, parentTitle, depth, counts, scaleLabel, recipe } = entry;
            const TypeIcon = BADGE_ICON[typeBadge.kind];
            const thumbUrl = thumbUrls[map.id];
            const quickCounts = formatQuickCounts(counts);
            const isConfirmingDelete = confirmDeleteId === map.id;
            const isDeleting = deletingId === map.id;

            return (
              <article
                key={map.id}
                className={`group flex flex-col overflow-hidden rounded-2xl border bg-[var(--ww-surface)] transition-colors ${
                  depth > 0
                    ? 'border-[var(--ww-accent)]/25'
                    : 'border-[var(--ww-border)]'
                } hover:border-[var(--ww-accent)]/50`}
              >
                {/* Thumbnail Preview */}
                <button
                  type="button"
                  onClick={() => onOpenMap(map.id)}
                  className="relative aspect-[16/10] w-full overflow-hidden border-b border-[var(--ww-border)] bg-[var(--ww-bg)] text-left cursor-pointer focus:outline-none"
                  aria-label={`Open ${map.title}`}
                >
                  {thumbUrl ? (
                    <img
                      src={thumbUrl}
                      alt={map.title}
                      className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-[1.03]"
                    />
                  ) : (
                    <div className="flex h-full w-full flex-col items-center justify-center gap-1.5 text-[var(--ww-text-muted)]">
                      <TypeIcon className="h-8 w-8 opacity-45" />
                      <span className="text-[11px] font-medium opacity-70">
                        {typeBadge.kind === 'blank' ? 'Blank Canvas' : 'No Preview'}
                      </span>
                    </div>
                  )}

                  <span className="absolute top-2.5 left-2.5 inline-flex items-center gap-1 rounded-full border border-[var(--ww-border)]/80 bg-[var(--ww-surface)]/90 px-2 py-0.5 text-[10px] font-semibold text-[var(--ww-text)] shadow-sm backdrop-blur-sm">
                    <TypeIcon className="h-3 w-3 text-[var(--ww-accent)]" />
                    {typeBadge.label}
                  </span>
                </button>

                {/* Card Body */}
                <div className="flex flex-1 flex-col gap-2 p-3.5">
                  <div className="min-w-0">
                    {parentTitle && (
                      <div className="mb-1 flex items-center gap-1 text-[11px] font-medium text-[var(--ww-accent)]">
                        <CornerDownRight className="h-3 w-3 shrink-0" />
                        <span className="truncate">Child of {parentTitle}</span>
                      </div>
                    )}
                    <button
                      type="button"
                      onClick={() => onOpenMap(map.id)}
                      className="block w-full truncate text-left font-literary text-base font-semibold text-[var(--ww-text)] hover:text-[var(--ww-accent)] cursor-pointer"
                    >
                      {map.title}
                    </button>
                  </div>

                  <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] text-[var(--ww-text-muted)]">
                    <span className="font-medium text-[var(--ww-text)]/80">{scaleLabel}</span>
                    {quickCounts.map((label) => (
                      <React.Fragment key={label}>
                        <span aria-hidden="true" className="opacity-40">
                          ·
                        </span>
                        <span>{label}</span>
                      </React.Fragment>
                    ))}
                  </div>

                  {/* Card Actions or Inline Delete Confirmation */}
                  <div className="mt-auto border-t border-[var(--ww-border)] pt-2.5">
                    {isConfirmingDelete ? (
                      <div className="space-y-2">
                        <p className="text-[11px] leading-snug text-[var(--ww-danger)]">
                          Delete “{map.title}”? This removes the map and its unreferenced base image.
                        </p>
                        <div className="flex items-center justify-end gap-1.5">
                          <Button
                            size="sm"
                            variant="ghost"
                            disabled={isDeleting}
                            onClick={() => setConfirmDeleteId(null)}
                          >
                            Cancel
                          </Button>
                          <Button
                            size="sm"
                            variant="danger"
                            disabled={isDeleting}
                            onClick={() => void handleConfirmDelete(map.id)}
                          >
                            {isDeleting ? 'Deleting…' : 'Delete Map'}
                          </Button>
                        </div>
                      </div>
                    ) : (
                      <div className="flex items-center justify-between gap-1.5">
                        <div className="flex flex-wrap items-center gap-1">
                          {recipe && (
                            <Button
                              size="sm"
                              variant="secondary"
                              onClick={() => onEditInStudio(map, recipe)}
                              title="Edit in Procedural Studio"
                            >
                              <Mountain className="h-3 w-3 text-[var(--ww-accent)]" />
                              <span>Studio</span>
                            </Button>
                          )}
                          <Button
                            size="sm"
                            variant="ghost"
                            onClick={() => onOpenSettings(map)}
                            title="Map Settings (rename, reparent, scale, base image)"
                            aria-label={`Settings for ${map.title}`}
                          >
                            <Settings2 className="h-3.5 w-3.5" />
                            <span>Settings</span>
                          </Button>
                        </div>

                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(map.id)}
                          title={`Delete ${map.title}`}
                          aria-label={`Delete ${map.title}`}
                          className="rounded-lg p-1.5 text-[var(--ww-text-muted)] transition-colors hover:bg-[var(--ww-danger)]/10 hover:text-[var(--ww-danger)] cursor-pointer"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    )}
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
