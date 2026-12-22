import React, { useEffect, useMemo, useState } from 'react';
import { Image as ImageIcon, Library, Mountain, Sparkles, Trash2, Upload, X } from 'lucide-react';
import { mediaStore } from '../../core/media';
import {
  countMediaAssetReferences,
  countMediaAssetsByOpfsPath,
  deleteMediaAssetRecord,
  getMediaAsset,
  listMediaAssetsForWorld,
  upsertMediaAssetRecord,
  type MediaAssetRecord,
} from '../entities';
import { Button } from '../../shared';
import { wouldCreateMapCycle } from './geometry';
import {
  DEFAULT_MAP_HEIGHT,
  DEFAULT_MAP_WIDTH,
  SCALE_UNITS,
  type CreateMapInput,
  type MapRecord,
  type UpdateMapInput,
} from './types';

export interface MapModalProps {
  open: boolean;
  worldId: string;
  maps: readonly MapRecord[];
  editingMap: MapRecord | null;
  defaultParentMapId?: string | null;
  onClose: () => void;
  onCreate: (input: CreateMapInput) => Promise<void>;
  onUpdate: (mapId: string, patch: UpdateMapInput) => Promise<void>;
  onDelete: (mapId: string) => Promise<void>;
  onOpenGenerateFromScratch?: (options: {
    title: string;
    width: number;
    height: number;
    parentMapId?: string | null;
    scaleValue?: number;
    scaleUnits?: string;
  }) => void;
  onOpenProceduralTerrain?: (options: {
    title: string;
    width: number;
    height: number;
    parentMapId?: string | null;
    scaleValue?: number;
    scaleUnits?: string;
  }) => void;
}

type BaseImageMode = 'procedural' | 'upload' | 'library' | 'blank' | 'generate';

const BLANK_PRESETS = [
  { label: 'Landscape (1600×1000)', width: 1600, height: 1000 },
  { label: 'Square (2000×2000)', width: 2000, height: 2000 },
  { label: 'Portrait (1200×1600)', width: 1200, height: 1600 },
] as const;

export function MapModal({
  open,
  worldId,
  maps,
  editingMap,
  defaultParentMapId = null,
  onClose,
  onCreate,
  onUpdate,
  onDelete,
  onOpenGenerateFromScratch,
  onOpenProceduralTerrain,
}: MapModalProps): React.JSX.Element | null {
  const [title, setTitle] = useState('');
  const [parentMapId, setParentMapId] = useState<string>('');
  const [scaleValue, setScaleValue] = useState('100');
  const [scaleUnits, setScaleUnits] = useState('mi');
  const [mode, setMode] = useState<BaseImageMode>('upload');
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [libraryAssets, setLibraryAssets] = useState<MediaAssetRecord[]>([]);
  const [libraryThumbs, setLibraryThumbs] = useState<Record<string, string>>({});
  const [selectedLibraryId, setSelectedLibraryId] = useState<string | null>(null);
  const [blankSize, setBlankSize] = useState<{ width: number; height: number }>({
    width: DEFAULT_MAP_WIDTH,
    height: DEFAULT_MAP_HEIGHT,
  });
  const [saving, setSaving] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deletingAssetId, setDeletingAssetId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setError(null);
    setConfirmDelete(false);
    setSelectedFile(null);

    if (editingMap) {
      setTitle(editingMap.title);
      setParentMapId(editingMap.parentMapId ?? '');
      setScaleValue(String(editingMap.scaleValue));
      setScaleUnits(editingMap.scaleUnits);
      setSelectedLibraryId(editingMap.baseMediaId);
      setBlankSize({ width: editingMap.width, height: editingMap.height });
      setMode(editingMap.baseMediaId ? 'library' : 'blank');
    } else {
      setTitle('');
      setParentMapId(defaultParentMapId ?? '');
      setScaleValue('100');
      setScaleUnits('mi');
      setSelectedLibraryId(null);
      setBlankSize({ width: DEFAULT_MAP_WIDTH, height: DEFAULT_MAP_HEIGHT });
      setMode('upload');
    }
  }, [open, editingMap, defaultParentMapId]);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    const createdUrls: string[] = [];

    void listMediaAssetsForWorld(worldId).then(async (assets) => {
      if (cancelled) return;
      const mapAssets = assets.filter((a) => a.kind === 'map');
      setLibraryAssets(mapAssets);

      const urlMap: Record<string, string> = {};
      for (const asset of mapAssets) {
        const thumbOrSelf = asset.thumbMediaId
          ? assets.find((a) => a.id === asset.thumbMediaId)?.opfsPath ?? asset.opfsPath
          : asset.opfsPath;
        const url = await mediaStore.getObjectUrl(thumbOrSelf);
        if (cancelled) {
          if (url) URL.revokeObjectURL(url);
          return;
        }
        if (url) {
          createdUrls.push(url);
          urlMap[asset.id] = url;
        }
      }
      if (!cancelled) {
        setLibraryThumbs(urlMap);
      }
    });

    return () => {
      cancelled = true;
      for (const url of createdUrls) {
        URL.revokeObjectURL(url);
      }
    };
  }, [open, worldId]);

  const validParents = useMemo(() => {
    if (!editingMap) return maps;
    return maps.filter((m) => !wouldCreateMapCycle(maps, editingMap.id, m.id));
  }, [maps, editingMap]);

  if (!open) return null;

  const handleDeleteLibraryAsset = async (
    e: React.MouseEvent<HTMLButtonElement>,
    asset: MediaAssetRecord,
  ) => {
    e.stopPropagation();
    setError(null);
    setDeletingAssetId(asset.id);
    try {
      const refs = await countMediaAssetReferences(asset.id);
      if (refs.entityRefs > 0 || refs.mapRefs > 0) {
        const parts: string[] = [];
        if (refs.entityRefs > 0) {
          parts.push(`${refs.entityRefs} Wiki ${refs.entityRefs === 1 ? 'entry' : 'entries'}`);
        }
        if (refs.mapRefs > 0) {
          parts.push(`${refs.mapRefs} ${refs.mapRefs === 1 ? 'map' : 'maps'}`);
        }
        setError(
          `Cannot delete this library image while it is still used by ${parts.join(' and ')}. Replace or delete that map first.`,
        );
        return;
      }

      await deleteMediaAssetRecord(asset.id);
      if ((await countMediaAssetsByOpfsPath(asset.opfsPath)) === 0) {
        await mediaStore.delete(asset.opfsPath);
      }
      if (asset.thumbMediaId) {
        const thumb = await getMediaAsset(asset.thumbMediaId);
        if (thumb) {
          const thumbRefs = await countMediaAssetReferences(thumb.id);
          if (thumbRefs.total === 0) {
            await deleteMediaAssetRecord(thumb.id);
            if ((await countMediaAssetsByOpfsPath(thumb.opfsPath)) === 0) {
              await mediaStore.delete(thumb.opfsPath);
            }
          }
        }
      }

      setLibraryAssets((prev) => prev.filter((item) => item.id !== asset.id));
      setLibraryThumbs((prev) => {
        const url = prev[asset.id];
        if (url) URL.revokeObjectURL(url);
        const next = { ...prev };
        delete next[asset.id];
        return next;
      });
      setSelectedLibraryId((prev) => (prev === asset.id ? null : prev));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to delete library image.');
    } finally {
      setDeletingAssetId(null);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedTitle = title.trim();
    if (!trimmedTitle) {
      setError('Please enter a map title.');
      return;
    }

    const parsedScale = Number(scaleValue);
    if (!Number.isFinite(parsedScale) || parsedScale <= 0) {
      setError('Map scale width must be a positive number.');
      return;
    }

    setSaving(true);
    setError(null);

    try {
      let baseMediaId: string | null = editingMap?.baseMediaId ?? null;
      let width = editingMap?.width ?? DEFAULT_MAP_WIDTH;
      let height = editingMap?.height ?? DEFAULT_MAP_HEIGHT;

      if (mode === 'upload') {
        if (selectedFile) {
          const stored = await mediaStore.put(selectedFile, {
            kind: 'map',
            generateThumbnail: true,
          });
          if (stored.thumbnail) {
            await upsertMediaAssetRecord({
              id: stored.thumbnail.id,
              worldId,
              kind: 'thumb',
              mimeType: stored.thumbnail.mimeType,
              byteSize: stored.thumbnail.byteSize,
              width: stored.thumbnail.width,
              height: stored.thumbnail.height,
              opfsPath: stored.thumbnail.opfsPath,
              thumbMediaId: null,
              promptUsed: '',
            });
          }
          await upsertMediaAssetRecord({
            id: stored.asset.id,
            worldId,
            kind: 'map',
            mimeType: stored.asset.mimeType,
            byteSize: stored.asset.byteSize,
            width: stored.asset.width,
            height: stored.asset.height,
            opfsPath: stored.asset.opfsPath,
            thumbMediaId: stored.thumbnail?.id ?? null,
            promptUsed: '',
          });
          baseMediaId = stored.asset.id;
          width = stored.asset.width ?? DEFAULT_MAP_WIDTH;
          height = stored.asset.height ?? DEFAULT_MAP_HEIGHT;
        } else if (!editingMap) {
          // Allow creating a blank map if user didn't pick a file yet
          baseMediaId = null;
          width = DEFAULT_MAP_WIDTH;
          height = DEFAULT_MAP_HEIGHT;
        }
      } else if (mode === 'library') {
        const chosen = libraryAssets.find((a) => a.id === selectedLibraryId) ?? null;
        if (chosen) {
          baseMediaId = chosen.id;
          width = chosen.width ?? DEFAULT_MAP_WIDTH;
          height = chosen.height ?? DEFAULT_MAP_HEIGHT;
        } else if (!editingMap) {
          setError('Please select a map image from your library or switch to Upload / Blank.');
          setSaving(false);
          return;
        }
      } else if (mode === 'procedural') {
        if (onOpenProceduralTerrain) {
          const parsedScale = Number(scaleValue);
          onClose();
          onOpenProceduralTerrain({
            title: trimmedTitle,
            width: blankSize.width,
            height: blankSize.height,
            parentMapId: parentMapId || null,
            ...(Number.isFinite(parsedScale) && parsedScale > 0 ? { scaleValue: parsedScale } : {}),
            scaleUnits,
          });
          setSaving(false);
          return;
        }
        baseMediaId = null;
        width = blankSize.width;
        height = blankSize.height;
      } else if (mode === 'generate') {
        if (onOpenGenerateFromScratch) {
          const parsedScale = Number(scaleValue);
          onClose();
          onOpenGenerateFromScratch({
            title: trimmedTitle,
            width: blankSize.width,
            height: blankSize.height,
            parentMapId: parentMapId || null,
            ...(Number.isFinite(parsedScale) && parsedScale > 0 ? { scaleValue: parsedScale } : {}),
            scaleUnits,
          });
          setSaving(false);
          return;
        }
        baseMediaId = null;
        width = blankSize.width;
        height = blankSize.height;
      } else {
        baseMediaId = null;
        width = blankSize.width;
        height = blankSize.height;
      }

      if (editingMap) {
        await onUpdate(editingMap.id, {
          title: trimmedTitle,
          parentMapId: parentMapId || null,
          baseMediaId,
          width,
          height,
          scaleValue: parsedScale,
          scaleUnits,
        });
      } else {
        await onCreate({
          worldId,
          title: trimmedTitle,
          parentMapId: parentMapId || null,
          baseMediaId,
          width,
          height,
          scaleValue: parsedScale,
          scaleUnits,
        });
      }
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save map.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-label={editingMap ? 'Edit Map' : 'Create Map'}
    >
      <button
        type="button"
        aria-label="Close modal"
        onClick={onClose}
        className="fixed inset-0 bg-black/40 backdrop-blur-[1px]"
      />

      <form
        onSubmit={(e) => void handleSubmit(e)}
        className="relative z-10 flex max-h-[90dvh] w-full max-w-lg flex-col overflow-hidden rounded-2xl border border-[var(--ww-border)] bg-[var(--ww-surface)] shadow-2xl"
      >
        <div className="flex items-center justify-between border-b border-[var(--ww-border)] px-5 py-3.5">
          <h2 className="font-literary text-lg font-semibold">
            {editingMap ? 'Edit Map' : 'New Map'}
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="rounded-lg p-1 text-[var(--ww-text-muted)] hover:bg-[var(--ww-surface-elevated)] cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="space-y-4 overflow-y-auto p-5 text-sm">
          <div>
            <label className="mb-1 block text-xs font-medium text-[var(--ww-text-muted)]">
              Map Title
            </label>
            <input
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="e.g. Shattered Coast, Ironhold Keep"
              className="w-full rounded-xl border border-[var(--ww-border)] bg-[var(--ww-bg)] px-3 py-2 text-sm text-[var(--ww-text)] focus:border-[var(--ww-accent)] focus:outline-none"
              autoFocus
            />
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-medium text-[var(--ww-text-muted)]">
                Parent Map (optional)
              </label>
              <select
                value={parentMapId}
                onChange={(e) => setParentMapId(e.target.value)}
                className="w-full rounded-xl border border-[var(--ww-border)] bg-[var(--ww-bg)] px-3 py-2 text-sm text-[var(--ww-text)] focus:border-[var(--ww-accent)] focus:outline-none"
              >
                <option value="">Top-level World Map</option>
                {validParents.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.title}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-[var(--ww-text-muted)]">
                Full Map Width (for Ruler)
              </label>
              <div className="flex gap-1.5">
                <input
                  type="number"
                  min="0.1"
                  step="any"
                  value={scaleValue}
                  onChange={(e) => setScaleValue(e.target.value)}
                  className="w-full rounded-xl border border-[var(--ww-border)] bg-[var(--ww-bg)] px-3 py-2 text-sm text-[var(--ww-text)] focus:border-[var(--ww-accent)] focus:outline-none"
                />
                <select
                  value={scaleUnits}
                  onChange={(e) => setScaleUnits(e.target.value)}
                  className="rounded-xl border border-[var(--ww-border)] bg-[var(--ww-bg)] px-2.5 py-2 text-sm text-[var(--ww-text)] focus:border-[var(--ww-accent)] focus:outline-none"
                >
                  {SCALE_UNITS.map((u) => (
                    <option key={u} value={u}>
                      {u}
                    </option>
                  ))}
                </select>
              </div>
            </div>
          </div>

          {/* Base Map Image Mode */}
          <div className="space-y-2.5">
            <label className="block text-xs font-medium text-[var(--ww-text-muted)]">
              Base Cartography
            </label>
            <div
              className="grid grid-cols-2 gap-1.5 rounded-xl border border-[var(--ww-border)] bg-[var(--ww-bg)] p-1 sm:grid-cols-5"
            >
              {onOpenProceduralTerrain && (
                <button
                  type="button"
                  onClick={() => setMode('procedural')}
                  className={`flex items-center justify-center gap-1.5 rounded-lg px-2 py-1.5 text-xs font-medium transition-colors cursor-pointer ${
                    mode === 'procedural'
                      ? 'bg-[var(--ww-surface-elevated)] text-[var(--ww-accent)] shadow-sm'
                      : 'text-[var(--ww-text-muted)] hover:text-[var(--ww-text)]'
                  }`}
                >
                  <Mountain className="h-3.5 w-3.5" /> Studio
                </button>
              )}
              <button
                type="button"
                onClick={() => setMode('upload')}
                className={`flex items-center justify-center gap-1.5 rounded-lg px-2 py-1.5 text-xs font-medium transition-colors cursor-pointer ${
                  mode === 'upload'
                    ? 'bg-[var(--ww-surface-elevated)] text-[var(--ww-accent)] shadow-sm'
                    : 'text-[var(--ww-text-muted)] hover:text-[var(--ww-text)]'
                }`}
              >
                <Upload className="h-3.5 w-3.5" /> Upload
              </button>
              <button
                type="button"
                onClick={() => setMode('library')}
                className={`flex items-center justify-center gap-1.5 rounded-lg px-2 py-1.5 text-xs font-medium transition-colors cursor-pointer ${
                  mode === 'library'
                    ? 'bg-[var(--ww-surface-elevated)] text-[var(--ww-accent)] shadow-sm'
                    : 'text-[var(--ww-text-muted)] hover:text-[var(--ww-text)]'
                }`}
              >
                <Library className="h-3.5 w-3.5" /> Library
              </button>
              <button
                type="button"
                onClick={() => setMode('blank')}
                className={`flex items-center justify-center gap-1.5 rounded-lg px-2 py-1.5 text-xs font-medium transition-colors cursor-pointer ${
                  mode === 'blank'
                    ? 'bg-[var(--ww-surface-elevated)] text-[var(--ww-accent)] shadow-sm'
                    : 'text-[var(--ww-text-muted)] hover:text-[var(--ww-text)]'
                }`}
              >
                <ImageIcon className="h-3.5 w-3.5" /> Blank
              </button>
              {onOpenGenerateFromScratch && (
                <button
                  type="button"
                  onClick={() => setMode('generate')}
                  className={`flex items-center justify-center gap-1.5 rounded-lg px-2 py-1.5 text-xs font-medium transition-colors cursor-pointer ${
                    mode === 'generate'
                      ? 'bg-[var(--ww-surface-elevated)] text-[var(--ww-accent)] shadow-sm'
                      : 'text-[var(--ww-text-muted)] hover:text-[var(--ww-text)]'
                  }`}
                >
                  <Sparkles className="h-3.5 w-3.5" /> AI Map
                </button>
              )}
            </div>

            {mode === 'procedural' && (
              <div className="space-y-3 rounded-xl border border-[var(--ww-border)] bg-[var(--ww-bg)] p-3.5 text-xs">
                <p className="text-[var(--ww-text-muted)]">
                  Generate a high-resolution Terrain landmass or Modern City Grid 100% offline with zero AI or API keys. Auto-selects the best generator for your world’s Setting Pack.
                </p>
                <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-3">
                  {BLANK_PRESETS.map((preset) => {
                    const active =
                      blankSize.width === preset.width && blankSize.height === preset.height;
                    return (
                      <button
                        key={preset.label}
                        type="button"
                        onClick={() => setBlankSize({ width: preset.width, height: preset.height })}
                        className={`rounded-xl border px-2.5 py-1.5 text-[11px] font-medium transition-colors cursor-pointer ${
                          active
                            ? 'border-[var(--ww-accent)] bg-[var(--ww-accent)]/10 text-[var(--ww-accent)]'
                            : 'border-[var(--ww-border)] bg-[var(--ww-surface)] text-[var(--ww-text-muted)] hover:text-[var(--ww-text)]'
                        }`}
                      >
                        {preset.label}
                      </button>
                    );
                  })}
                </div>
                {onOpenProceduralTerrain && (
                  <Button
                    type="button"
                    size="sm"
                    variant="primary"
                    onClick={() => {
                      const nextTitle = title.trim() || 'Procedural Map';
                      onClose();
                      onOpenProceduralTerrain({
                        title: nextTitle,
                        width: blankSize.width,
                        height: blankSize.height,
                      });
                    }}
                  >
                    <Mountain className="h-3.5 w-3.5" /> Open Procedural Studio
                  </Button>
                )}
              </div>
            )}

            {mode === 'upload' && (
              <div className="rounded-xl border border-dashed border-[var(--ww-border)] bg-[var(--ww-bg)] p-4 text-center">
                <input
                  type="file"
                  accept="image/*"
                  onChange={(e) => setSelectedFile(e.target.files?.[0] ?? null)}
                  className="block w-full text-xs text-[var(--ww-text-muted)] file:mr-3 file:rounded-lg file:border-0 file:bg-[var(--ww-accent)]/12 file:px-3 file:py-1.5 file:text-xs file:font-medium file:text-[var(--ww-accent)] hover:file:bg-[var(--ww-accent)]/20"
                />
                <p className="mt-2 text-[11px] text-[var(--ww-text-muted)]">
                  {selectedFile
                    ? `Selected: ${selectedFile.name}`
                    : 'PNG, JPG, WebP, or SVG. Stored locally in OPFS.'}
                </p>
              </div>
            )}

            {mode === 'library' && (
              <div className="max-h-44 overflow-y-auto rounded-xl border border-[var(--ww-border)] bg-[var(--ww-bg)] p-2">
                {libraryAssets.length === 0 ? (
                  <p className="p-3 text-center text-xs text-[var(--ww-text-muted)]">
                    No map images in this world's library yet.
                  </p>
                ) : (
                  <div className="grid grid-cols-3 gap-2">
                    {libraryAssets.map((asset) => {
                      const active = selectedLibraryId === asset.id;
                      const thumbUrl = libraryThumbs[asset.id];
                      const isDeleting = deletingAssetId === asset.id;
                      return (
                        <div
                          key={asset.id}
                          className={`group relative overflow-hidden rounded-lg border text-left transition-all ${
                            active
                              ? 'border-[var(--ww-accent)] ring-2 ring-[var(--ww-accent)]/40'
                              : 'border-[var(--ww-border)] hover:border-[var(--ww-accent)]/50'
                          }`}
                        >
                          <button
                            type="button"
                            onClick={() => setSelectedLibraryId(asset.id)}
                            className="block w-full text-left cursor-pointer"
                          >
                            {thumbUrl ? (
                              <img
                                src={thumbUrl}
                                alt="Map asset"
                                className="h-20 w-full object-cover"
                              />
                            ) : (
                              <div className="flex h-20 items-center justify-center bg-[var(--ww-surface)] text-[10px] text-[var(--ww-text-muted)]">
                                Map
                              </div>
                            )}
                            <div className="truncate px-1.5 py-1 text-[10px] text-[var(--ww-text-muted)]">
                              {asset.width ?? '?'}×{asset.height ?? '?'}
                            </div>
                          </button>
                          <button
                            type="button"
                            disabled={isDeleting}
                            onClick={(e) => void handleDeleteLibraryAsset(e, asset)}
                            title="Delete image from library"
                            aria-label="Delete image from library"
                            className="absolute top-1 right-1 rounded-md border border-[var(--ww-border)]/80 bg-[var(--ww-surface)]/90 p-1 text-[var(--ww-text-muted)] opacity-90 shadow-sm transition-colors hover:border-[var(--ww-danger)]/50 hover:bg-[var(--ww-danger)]/15 hover:text-[var(--ww-danger)] disabled:opacity-40 cursor-pointer"
                          >
                            <Trash2 className="h-3 w-3" />
                          </button>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            )}

            {mode === 'blank' && (
              <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-3">
                {BLANK_PRESETS.map((preset) => {
                  const active =
                    blankSize.width === preset.width && blankSize.height === preset.height;
                  return (
                    <button
                      key={preset.label}
                      type="button"
                      onClick={() => setBlankSize({ width: preset.width, height: preset.height })}
                      className={`rounded-xl border px-2.5 py-2 text-xs font-medium transition-colors cursor-pointer ${
                        active
                          ? 'border-[var(--ww-accent)] bg-[var(--ww-accent)]/10 text-[var(--ww-accent)]'
                          : 'border-[var(--ww-border)] bg-[var(--ww-bg)] text-[var(--ww-text-muted)] hover:text-[var(--ww-text)]'
                      }`}
                    >
                      {preset.label}
                    </button>
                  );
                })}
              </div>
            )}

            {mode === 'generate' && (
              <div className="space-y-3 rounded-xl border border-[var(--ww-border)] bg-[var(--ww-bg)] p-3.5 text-xs">
                <p className="text-[var(--ww-text-muted)]">
                  Generate a clean, unlabeled top-down base map from a text description using your configured Image Provider (NanoGPT or OpenRouter).
                </p>
                <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-3">
                  {BLANK_PRESETS.map((preset) => {
                    const active =
                      blankSize.width === preset.width && blankSize.height === preset.height;
                    return (
                      <button
                        key={preset.label}
                        type="button"
                        onClick={() => setBlankSize({ width: preset.width, height: preset.height })}
                        className={`rounded-xl border px-2.5 py-1.5 text-[11px] font-medium transition-colors cursor-pointer ${
                          active
                            ? 'border-[var(--ww-accent)] bg-[var(--ww-accent)]/10 text-[var(--ww-accent)]'
                            : 'border-[var(--ww-border)] bg-[var(--ww-surface)] text-[var(--ww-text-muted)] hover:text-[var(--ww-text)]'
                        }`}
                      >
                        {preset.label}
                      </button>
                    );
                  })}
                </div>
                {onOpenGenerateFromScratch && (
                  <Button
                    type="button"
                    size="sm"
                    variant="primary"
                    onClick={() => {
                      const nextTitle = title.trim() || 'Generated Base Map';
                      onClose();
                      onOpenGenerateFromScratch({
                        title: nextTitle,
                        width: blankSize.width,
                        height: blankSize.height,
                      });
                    }}
                  >
                    <Sparkles className="h-3.5 w-3.5" /> Open Map Generator
                  </Button>
                )}
              </div>
            )}
          </div>

          {error && (
            <p className="rounded-lg border border-[var(--ww-danger)]/40 bg-[var(--ww-danger)]/10 px-3 py-2 text-xs text-[var(--ww-danger)]">
              {error}
            </p>
          )}
        </div>

        <div className="flex items-center justify-between gap-2 border-t border-[var(--ww-border)] px-5 py-3.5">
          {editingMap ? (
            confirmDelete ? (
              <div className="flex flex-wrap items-center gap-2">
                <Button
                  type="button"
                  size="sm"
                  variant="danger"
                  disabled={saving}
                  onClick={() => {
                    void onDelete(editingMap.id).then(onClose);
                  }}
                >
                  Confirm Delete Map
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  onClick={() => setConfirmDelete(false)}
                >
                  Cancel
                </Button>
                <span className="text-[11px] text-[var(--ww-text-muted)]">
                  Removes this map and its unreferenced base image.
                </span>
              </div>
            ) : (
              <Button
                type="button"
                size="sm"
                variant="ghost"
                onClick={() => setConfirmDelete(true)}
              >
                <Trash2 className="h-3.5 w-3.5 text-[var(--ww-danger)]" /> Delete Map
              </Button>
            )
          ) : (
            <div />
          )}

          <div className="flex items-center gap-2">
            <Button type="button" variant="ghost" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" disabled={saving}>
              {saving
                ? 'Saving…'
                : mode === 'procedural'
                  ? 'Open Terrain Studio'
                  : mode === 'generate'
                    ? 'Open Generator'
                    : editingMap
                      ? 'Save Changes'
                      : 'Create Map'}
            </Button>
          </div>
        </div>
      </form>
    </div>
  );
}
