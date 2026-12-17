import React, { useEffect, useState } from 'react';
import { Check, History, Trash2, X } from 'lucide-react';
import { mediaStore } from '../../core/media';
import { Badge, Button } from '../../shared';
import { deleteMediaAssetRecord, getMediaAsset, listMediaAssetsForWorld } from './repository';
import type { MediaAssetRecord } from './types';

export interface ArtHistoryModalProps {
  open: boolean;
  worldId: string;
  currentAvatarMediaId: string | null;
  onClose: () => void;
  onSelectPortrait: (mediaId: string) => Promise<void>;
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
}: ArtHistoryModalProps): React.JSX.Element | null {
  const [assets, setAssets] = useState<HydratedAsset[]>([]);
  const [loading, setLoading] = useState(true);

  const loadAssets = async () => {
    setLoading(true);
    try {
      const records = await listMediaAssetsForWorld(worldId);
      const hydrated: HydratedAsset[] = [];
      for (const rec of records) {
        let previewPath = rec.opfsPath;
        if (rec.thumbMediaId) {
          const thumb = await getMediaAsset(rec.thumbMediaId);
          if (thumb) previewPath = thumb.opfsPath;
        }
        const previewUrl = await mediaStore.getObjectUrl(previewPath);
        hydrated.push({ record: rec, previewUrl });
      }
      setAssets(hydrated);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (!open) return;
    void loadAssets();
    return () => {
      setAssets((prev) => {
        for (const item of prev) {
          if (item.previewUrl) URL.revokeObjectURL(item.previewUrl);
        }
        return [];
      });
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, worldId]);

  if (!open) return null;

  const handleDelete = async (rec: MediaAssetRecord) => {
    await deleteMediaAssetRecord(rec.id);
    await mediaStore.delete(rec.opfsPath);
    if (rec.thumbMediaId) {
      const thumb = await getMediaAsset(rec.thumbMediaId);
      if (thumb) {
        await deleteMediaAssetRecord(thumb.id);
        await mediaStore.delete(thumb.opfsPath);
      }
    }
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
