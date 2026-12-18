import React, { useEffect, useState } from 'react';
import { Map as MapIcon, MapPin, Plus, Search, X } from 'lucide-react';
import { Badge, Button } from '../../shared';
import { createStubEntity, searchEntitiesFts } from './repository';
import { ENTITY_TYPE_LABELS } from './templates';
import type { EntityRecord } from './types';

export interface SearchAtlasHit {
  kind: 'map' | 'pin';
  id: string;
  mapId: string;
  title: string;
  subtitle: string;
}

export interface SearchModalProps {
  open: boolean;
  worldId: string | null;
  branchId: string | null;
  onClose: () => void;
  onSelectEntity: (entityId: string) => void;
  onSearchAtlas?: (
    worldId: string,
    branchId: string,
    query: string,
  ) => Promise<SearchAtlasHit[]>;
  onSelectAtlasHit?: (hit: SearchAtlasHit) => void;
}

export function SearchModal({
  open,
  worldId,
  branchId,
  onClose,
  onSelectEntity,
  onSearchAtlas,
  onSelectAtlasHit,
}: SearchModalProps): React.JSX.Element | null {
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<EntityRecord[]>([]);
  const [atlasResults, setAtlasResults] = useState<SearchAtlasHit[]>([]);
  const [loading, setLoading] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [creatingStub, setCreatingStub] = useState(false);

  useEffect(() => {
    if (!open) {
      setQuery('');
      setAtlasResults([]);
      setSearchError(null);
      setCreatingStub(false);
      return;
    }
    if (!worldId || !branchId) {
      setResults([]);
      setAtlasResults([]);
      setSearchError(null);
      return;
    }

    let cancelled = false;
    setLoading(true);
    setSearchError(null);
    const timer = window.setTimeout(() => {
      const trimmed = query.trim();
      const atlasPromise =
        trimmed && onSearchAtlas
          ? onSearchAtlas(worldId, branchId, trimmed)
          : Promise.resolve<SearchAtlasHit[]>([]);

      void Promise.all([searchEntitiesFts(worldId, branchId, query), atlasPromise])
        .then(([rows, hits]) => {
          if (!cancelled) {
            setResults(rows);
            setAtlasResults(hits);
          }
        })
        .catch((err) => {
          if (!cancelled) {
            setResults([]);
            setAtlasResults([]);
            setSearchError(err instanceof Error ? err.message : 'Search failed.');
          }
        })
        .finally(() => {
          if (!cancelled) setLoading(false);
        });
    }, 120);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [open, worldId, branchId, query, onSearchAtlas]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  const handleCreateStub = async () => {
    if (!worldId || !branchId || !query.trim() || creatingStub) return;
    setCreatingStub(true);
    setSearchError(null);
    try {
      const created = await createStubEntity(worldId, branchId, query.trim());
      onSelectEntity(created.id);
      onClose();
    } catch (err) {
      setSearchError(err instanceof Error ? err.message : 'Failed to create stub.');
    } finally {
      setCreatingStub(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center p-4 pt-16 sm:pt-24"
      role="dialog"
      aria-modal="true"
      aria-label="Universal Search"
    >
      <button
        type="button"
        aria-label="Close search"
        onClick={onClose}
        className="fixed inset-0 bg-black/40 backdrop-blur-[1px]"
      />
      <div className="relative z-10 flex w-full max-w-xl flex-col overflow-hidden rounded-2xl border border-[var(--ww-border)] bg-[var(--ww-surface)] shadow-2xl">
        <div className="flex items-center gap-3 border-b border-[var(--ww-border)] px-4 py-3">
          <Search className="h-4 w-4 text-[var(--ww-accent)]" />
          <input
            type="text"
            autoFocus
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={
              worldId
                ? 'Search characters, places, maps, pins…'
                : 'Create or select a world first…'
            }
            className="flex-1 bg-transparent text-sm text-[var(--ww-text)] placeholder:text-[var(--ww-text-muted)] focus:outline-none"
          />
          <button
            type="button"
            onClick={onClose}
            aria-label="Close search"
            className="rounded-lg p-1 text-[var(--ww-text-muted)] hover:bg-[var(--ww-surface-elevated)] cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="max-h-[60dvh] overflow-y-auto p-2 sm:max-h-80">
          {!worldId || !branchId ? (
            <p className="p-4 text-center text-xs text-[var(--ww-text-muted)]">
              No active world selected. Open Wiki to create your first world.
            </p>
          ) : searchError ? (
            <p className="p-4 text-center text-xs text-[var(--ww-danger)]">{searchError}</p>
          ) : loading ? (
            <p className="p-4 text-center text-xs text-[var(--ww-text-muted)]">Searching…</p>
          ) : results.length === 0 && atlasResults.length === 0 ? (
            <div className="space-y-3 p-4 text-center">
              <p className="text-xs text-[var(--ww-text-muted)]">
                No entries matched "{query}".
              </p>
              {query.trim() && (
                <Button
                  type="button"
                  size="sm"
                  variant="secondary"
                  disabled={creatingStub}
                  onClick={() => void handleCreateStub()}
                >
                  <Plus className="h-3.5 w-3.5" /> Create Stub "{query.trim()}"
                </Button>
              )}
            </div>
          ) : (
            <div className="space-y-3">
              {atlasResults.length > 0 && (
                <div className="space-y-1">
                  <div className="px-3 pt-1 text-[10px] font-semibold uppercase tracking-wider text-[var(--ww-text-muted)]">
                    Atlas
                  </div>
                  {atlasResults.map((hit) => (
                    <button
                      key={`${hit.kind}-${hit.id}`}
                      type="button"
                      onClick={() => {
                        onSelectAtlasHit?.(hit);
                        onClose();
                      }}
                      className="flex w-full items-start justify-between gap-3 rounded-xl px-3 py-2 text-left transition-colors hover:bg-[var(--ww-surface-elevated)] cursor-pointer"
                    >
                      <div className="flex min-w-0 items-start gap-2.5">
                        {hit.kind === 'map' ? (
                          <MapIcon className="mt-0.5 h-4 w-4 shrink-0 text-[var(--ww-accent)]" />
                        ) : (
                          <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-[var(--ww-accent)]" />
                        )}
                        <div className="min-w-0">
                          <div className="flex items-center gap-2">
                            <span className="truncate font-literary text-sm font-semibold text-[var(--ww-text)]">
                              {hit.title}
                            </span>
                            <Badge tone="accent">{hit.kind === 'map' ? 'Map' : 'Pin'}</Badge>
                          </div>
                          <p className="mt-0.5 truncate text-xs text-[var(--ww-text-muted)]">
                            {hit.subtitle}
                          </p>
                        </div>
                      </div>
                    </button>
                  ))}
                </div>
              )}

              {results.length > 0 && (
                <div className="space-y-1">
                  {atlasResults.length > 0 && (
                    <div className="px-3 pt-1 text-[10px] font-semibold uppercase tracking-wider text-[var(--ww-text-muted)]">
                      Wiki
                    </div>
                  )}
                  {results.map((ent) => (
                    <button
                      key={ent.id}
                      type="button"
                      onClick={() => {
                        onSelectEntity(ent.id);
                        onClose();
                      }}
                      className="flex w-full items-start justify-between gap-3 rounded-xl px-3 py-2.5 text-left transition-colors hover:bg-[var(--ww-surface-elevated)] cursor-pointer"
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <span className="truncate font-literary text-sm font-semibold text-[var(--ww-text)]">
                            {ent.name}
                          </span>
                          <Badge tone="neutral">{ENTITY_TYPE_LABELS[ent.entityType]}</Badge>
                          <Badge tone={ent.status === 'canon' ? 'success' : 'neutral'}>
                            {ent.status}
                          </Badge>
                        </div>
                        {ent.summary && (
                          <p className="mt-0.5 truncate text-xs text-[var(--ww-text-muted)]">
                            {ent.summary}
                          </p>
                        )}
                      </div>
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
