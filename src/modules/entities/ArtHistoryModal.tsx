import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Check, History, Trash2, X } from 'lucide-react';
import { mediaStore } from '../../core/media';
import { Badge, Button } from '../../shared';
import {
  countMediaAssetReferences,
  countMediaAssetsByOpfsPath,
  deleteMediaAssetRecord,
  getMediaAsset,
  listMediaAssetsForWorld,
} from './repository';
import type { MediaAssetRecord } from './types';

export interface ArtHistoryModalProps {
  open: boolean;
  worldId: string;
  currentAvatarMediaId: string | null;
  onClose: () => void;
  onSelectPortrait: (mediaId: string) => Promise<void>;
  onDeleted?: (mediaId: string) => void;
}

interface HydratedAsset {
  record: MediaAssetRecord;
  previewUrl: string | null;
}

export function ArtHistoryModal({
  open,
  worldId,
  currentAvatarMediaId,
  onClose,
  onSelectPortrait,
  onDeleted,
}: ArtHistoryModalProps): React.JSX.Element | null {
  const [assets, setAssets] = useState<HydratedAsset[]>([]);
  const [loading, setLoading] = useState(true);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const activeUrlsRef = useRef<string[]>([]);
  const mountedRef = useRef(true);

  const revokeActiveUrls = useCallback(() => {
    for (const url of activeUrlsRef.current) {
      URL.revokeObjectURL(url);
    }
    activeUrlsRef.current = [];
  }, []);

  const loadAssets = useCallback(
    async (isCancelled?: () => boolean) => {
      setLoading(true);
      try {
        const allRecords = await listMediaAssetsForWorld(worldId);
        const records = allRecords.filter((r) => r.kind !== 'map');
        const hydrated: HydratedAsset[] = [];
        const newUrls: string[] = [];
        for (const rec of records) {
          if (isCancelled?.()) {
            newUrls.forEach((u) => URL.revokeObjectURL(u));
            return;
          }
          let previewPath = rec.opfsPath;
          if (rec.thumbMediaId) {
            const thumb = await getMediaAsset(rec.thumbMediaId);
            if (thumb) previewPath = thumb.opfsPath;
          }
          const previewUrl = await mediaStore.getObjectUrl(previewPath);
          if (previewUrl) newUrls.push(previewUrl);
          hydrated.push({ record: rec, previewUrl });
        }
        if (isCancelled?.() || !mountedRef.current) {
          newUrls.forEach((u) => URL.revokeObjectURL(u));
          return;
        }
        revokeActiveUrls();
        activeUrlsRef.current = newUrls;
        setAssets(hydrated);
      } finally {
        if (!isCancelled?.() && mountedRef.current) {
          setLoading(false);
        }
      }
    },
    [worldId, revokeActiveUrls],
  );

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      revokeActiveUrls();
    };
  }, [revokeActiveUrls]);

  useEffect(() => {
    if (!open) return;
    setDeleteError(null);
    let cancelled = false;
    void loadAssets(() => cancelled);
    return () => {
      cancelled = true;
      revokeActiveUrls();
      setAssets([]);
    };
  }, [open, loadAssets, revokeActiveUrls]);

  if (!open) return null;

  const handleDelete = async (rec: MediaAssetRecord) => {
    setDeleteError(null);
    const refs = await countMediaAssetReferences(rec.id);
    if (refs.entityRefs > 0 || refs.mapRefs > 0) {
      const parts: string[] = [];
      if (refs.entityRefs > 0) parts.push(`${refs.entityRefs} Wiki ${refs.entityRefs === 1 ? 'entry' : 'entries'}`);
      if (refs.mapRefs > 0) parts.push(`${refs.mapRefs} ${refs.mapRefs === 1 ? 'map' : 'maps'}`);
      setDeleteError(
        `Cannot delete this image while it is still used by ${parts.join(' and ')}. Clear or replace the portrait first.`,
      );
      return;
    }

    await deleteMediaAssetRecord(rec.id);
    if ((await countMediaAssetsByOpfsPath(rec.opfsPath)) === 0) {
      await mediaStore.delete(rec.opfsPath);
    }
    if (rec.thumbMediaId) {
      const thumb = await getMediaAsset(rec.thumbMediaId);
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
    onDeleted?.(rec.id);
    await loadAssets();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Art History"
    >
      <button
        type="button"
        aria-label="Close art history"
        onClick={onClose}
        className="fixed inset-0 bg-black/45 backdrop-blur-[1px]"
      />
      <div className="relative z-10 flex max-h-[90dvh] w-full max-w-3xl flex-col overflow-hidden rounded-2xl border border-[var(--ww-border)] bg-[var(--ww-surface)] shadow-2xl">
        <header className="flex items-center justify-between border-b border-[var(--ww-border)] px-6 py-4">
          <div className="flex items-center gap-2.5">
            <History className="h-5 w-5 text-[var(--ww-accent)]" />
            <div>
              <h2 className="font-literary text-lg font-semibold">Art History</h2>
              <p className="text-xs text-[var(--ww-text-muted)]">
                Saved portraits and illustrations stored locally in OPFS
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="rounded-lg p-1.5 text-[var(--ww-text-muted)] hover:bg-[var(--ww-surface-elevated)] cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </header>

        <div className="flex-1 overflow-y-auto p-6">
          {deleteError && (
            <div className="mb-4 rounded-xl border border-[var(--ww-danger)]/30 bg-[var(--ww-danger)]/10 px-4 py-2.5 text-xs text-[var(--ww-danger)]">
              {deleteError}
            </div>
          )}
          {loading ? (
            <p className="text-sm text-[var(--ww-text-muted)]">Loading saved artwork…</p>
          ) : assets.length === 0 ? (
            <p className="text-sm text-[var(--ww-text-muted)]">
              No artwork saved in this world yet. Use Generate Art on any Wiki entry to create one.
            </p>
          ) : (
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {assets.map(({ record, previewUrl }) => {
                const isActive = record.id === currentAvatarMediaId;
                return (
                  <div
                    key={record.id}
                    className="flex flex-col overflow-hidden rounded-xl border border-[var(--ww-border)] bg-[var(--ww-surface-elevated)]"
                  >
                    <div className="aspect-square w-full bg-[var(--ww-bg)]">
                      {previewUrl ? (
                        <img
                          src={previewUrl}
                          alt={record.promptUsed || 'Generated artwork'}
                          className="h-full w-full object-cover"
                        />
                      ) : (
                        <div className="flex h-full items-center justify-center text-xs text-[var(--ww-text-muted)]">
                          Preview unavailable
                        </div>
                      )}
                    </div>
                    <div className="flex flex-1 flex-col justify-between gap-2 p-3">
                      <div className="space-y-1">
                        <div className="flex items-center justify-between gap-1">
                          <Badge tone="neutral">{record.kind}</Badge>
                          {isActive && <Badge tone="success">Active</Badge>}
                        </div>
                        {record.promptUsed && (
                          <p className="line-clamp-3 text-xs text-[var(--ww-text-muted)]">
                            {record.promptUsed}
                          </p>
                        )}
                      </div>
                      <div className="flex items-center justify-between gap-2 pt-1">
                        <Button
                          type="button"
                          size="sm"
                          variant={isActive ? 'secondary' : 'primary'}
                          onClick={() => {
                            void onSelectPortrait(record.id).then(onClose);
                          }}
                        >
                          <Check className="h-3.5 w-3.5" /> {isActive ? 'Selected' : 'Use Portrait'}
                        </Button>
                        <button
                          type="button"
                          onClick={() => void handleDelete(record)}
                          aria-label="Delete artwork"
                          className="rounded-lg p-1.5 text-[var(--ww-text-muted)] hover:text-[var(--ww-danger)] cursor-pointer"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
