import React, { useEffect, useState } from 'react';
import { BookOpen, Feather, Trash2, X } from 'lucide-react';
import type { EntityRecord } from '../entities';
import { Badge, Button } from '../../shared';
import {
  formatEntitySummary,
  ZOOM_TIER_LABELS,
  ZOOM_TIERS,
  type StrokeOverlayMeta,
  type ZoomTier,
} from './atlasMetadata';
import type { MapStrokeRecord } from './types';
import { REGION_COLOR_PALETTE } from './vectorData';

export interface RegionCardPopoverProps {
  stroke: MapStrokeRecord;
  meta: StrokeOverlayMeta | undefined;
  entities: readonly EntityRecord[];
  onClose: () => void;
  onSaveLabel: (strokeId: string, label: string) => Promise<void>;
  onUpdateMeta: (strokeId: string, patch: StrokeOverlayMeta) => Promise<void>;
  onUpdateColor?: (strokeId: string, color: string) => Promise<void>;
  onDelete: (strokeId: string) => Promise<void>;
  onOpenEntity: (entityId: string) => void;
  onDropIn: (stroke: MapStrokeRecord, entity: EntityRecord | null) => void;
}

export function RegionCardPopover({
  stroke,
  meta,
  entities,
  onClose,
  onSaveLabel,
  onUpdateMeta,
  onUpdateColor,
  onDelete,
  onOpenEntity,
  onDropIn,
}: RegionCardPopoverProps): React.JSX.Element {
  const [label, setLabel] = useState(stroke.label);
  const resolvedEntity = meta?.entityId
    ? entities.find((ent) => ent.id === meta.entityId || ent.overridesEntityId === meta.entityId) ?? null
    : null;
  const canonicalEntityId = resolvedEntity
    ? (resolvedEntity.overridesEntityId ?? resolvedEntity.id)
    : '';
  const [selectedEntityId, setSelectedEntityId] = useState(canonicalEntityId);
  const [zoomTier, setZoomTier] = useState<ZoomTier>(meta?.zoomTier ?? 'always');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    setLabel(stroke.label);
    setSelectedEntityId(canonicalEntityId);
    setZoomTier(meta?.zoomTier ?? 'always');
  }, [stroke.id, stroke.label, canonicalEntityId, meta?.zoomTier]);

  const summary = formatEntitySummary(resolvedEntity);

  // Put Factions and Locations first for quick region linking
  const sortedEntities = [...entities].sort((a, b) => {
    const rank = (t: string) => (t === 'location' ? 0 : t === 'faction' ? 1 : 2);
    const diff = rank(a.entityType) - rank(b.entityType);
    return diff !== 0 ? diff : a.name.localeCompare(b.name);
  });

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const nextLabel = label.trim();
      if (nextLabel !== stroke.label) {
        await onSaveLabel(stroke.id, nextLabel);
      }
      await onUpdateMeta(stroke.id, {
        entityId: selectedEntityId || null,
        zoomTier,
      });
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="absolute top-3 left-3 right-3 z-20 flex max-h-[calc(100%-5.5rem)] flex-col overflow-hidden rounded-2xl border border-[var(--ww-border)] bg-[var(--ww-surface)]/95 shadow-xl backdrop-blur-sm sm:left-auto sm:w-80">
      <div className="flex items-center justify-between gap-2 border-b border-[var(--ww-border)] px-3.5 py-2.5">
        <div className="flex min-w-0 items-center gap-2">
          <span
            className="h-3 w-3 shrink-0 rounded-sm border border-black/15"
            style={{ backgroundColor: stroke.color }}
          />
          <div className="min-w-0">
            <span className="block truncate font-literary text-sm font-semibold">
              {resolvedEntity ? resolvedEntity.name : stroke.label || 'Region'}
            </span>
            <span className="block text-[10px] text-[var(--ww-text-muted)]">
              Legacy Region Polygon
            </span>
          </div>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close region card"
          className="rounded-lg p-1 text-[var(--ww-text-muted)] hover:bg-[var(--ww-surface-elevated)] cursor-pointer"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      </div>

      {/* Linked Wiki Index Card Preview */}
      {resolvedEntity && (
        <div className="space-y-2 border-b border-[var(--ww-border)] bg-[var(--ww-bg)]/60 px-3.5 py-2.5">
          <div className="flex flex-wrap items-center gap-1.5">
            <Badge tone="accent">{resolvedEntity.entityType}</Badge>
            <Badge tone={resolvedEntity.status === 'canon' ? 'success' : 'neutral'}>
              {resolvedEntity.status}
            </Badge>
          </div>
          {summary ? (
            <p className="text-xs leading-relaxed text-[var(--ww-text-muted)]">{summary}</p>
          ) : (
            <p className="text-xs italic text-[var(--ww-text-muted)]">
              No summary yet — open in Wiki to add one.
            </p>
          )}
          <div className="flex flex-wrap gap-1.5 pt-0.5">
            <Button
              type="button"
              size="sm"
              variant="primary"
              onClick={() => onDropIn(stroke, resolvedEntity)}
            >
              <Feather className="h-3.5 w-3.5" /> Drop In
            </Button>
            <Button
              type="button"
              size="sm"
              variant="secondary"
              onClick={() =>
                onOpenEntity(resolvedEntity.overridesEntityId ?? resolvedEntity.id)
              }
            >
              <BookOpen className="h-3.5 w-3.5" /> Open in Wiki
            </Button>
          </div>
        </div>
      )}

      <form onSubmit={(e) => void handleSave(e)} className="space-y-3 overflow-y-auto p-3.5 text-xs">
        <div>
          <label className="mb-1 block font-medium text-[var(--ww-text-muted)]">Region Label</label>
          <input
            type="text"
            value={label}
            onChange={(e) => setLabel(e.target.value)}
            placeholder="e.g. Kingdom of Valen"
            className="w-full rounded-lg border border-[var(--ww-border)] bg-[var(--ww-bg)] px-2.5 py-1.5 text-xs text-[var(--ww-text)] focus:border-[var(--ww-accent)] focus:outline-none"
          />
        </div>

        {onUpdateColor && (
          <div>
            <label className="mb-1 block font-medium text-[var(--ww-text-muted)]">
              Border &amp; Tint Color
            </label>
            <div className="flex flex-wrap items-center gap-1.5">
              {REGION_COLOR_PALETTE.map((hex) => {
                const isActive = stroke.color.toLowerCase() === hex.toLowerCase();
                return (
                  <button
                    key={hex}
                    type="button"
                    aria-label={`Region color ${hex}`}
                    onClick={() => void onUpdateColor(stroke.id, hex)}
                    style={{ backgroundColor: hex }}
                    className={`h-5 w-5 rounded-full border transition-transform cursor-pointer ${
                      isActive
                        ? 'scale-110 border-[var(--ww-text)] ring-2 ring-[var(--ww-accent)]/40'
                        : 'border-black/15 hover:scale-105'
                    }`}
                  />
                );
              })}
            </div>
          </div>
        )}

        <div>
          <label className="mb-1 block font-medium text-[var(--ww-text-muted)]">
            Linked Wiki Entry
          </label>
          <select
            value={selectedEntityId}
            onChange={(e) => setSelectedEntityId(e.target.value)}
            className="w-full rounded-lg border border-[var(--ww-border)] bg-[var(--ww-bg)] px-2.5 py-1.5 text-xs text-[var(--ww-text)] focus:border-[var(--ww-accent)] focus:outline-none"
          >
            <option value="">None</option>
            {sortedEntities.map((ent) => {
              const cid = ent.overridesEntityId ?? ent.id;
              return (
                <option key={ent.id} value={cid}>
                  {ent.name} ({ent.entityType})
                </option>
              );
            })}
          </select>
        </div>

        <div>
          <label className="mb-1 block font-medium text-[var(--ww-text-muted)]">Zoom Tier</label>
          <div className="grid grid-cols-4 gap-1">
            {ZOOM_TIERS.map((tier) => (
              <button
                key={tier}
                type="button"
                onClick={() => setZoomTier(tier)}
                className={`rounded-lg border px-1.5 py-1 text-[11px] font-medium transition-colors cursor-pointer ${
                  zoomTier === tier
                    ? 'border-[var(--ww-accent)] bg-[var(--ww-accent)]/15 text-[var(--ww-accent)]'
                    : 'border-[var(--ww-border)] bg-[var(--ww-bg)] text-[var(--ww-text-muted)] hover:text-[var(--ww-text)]'
                }`}
              >
                {ZOOM_TIER_LABELS[tier]}
              </button>
            ))}
          </div>
        </div>

        <div className="flex items-center justify-between pt-1">
          <Button
            type="button"
            size="sm"
            variant="ghost"
            onClick={() => void onDelete(stroke.id)}
            title="Delete Region"
          >
            <Trash2 className="h-3.5 w-3.5 text-[var(--ww-danger)]" />
          </Button>
          <Button type="submit" size="sm" variant="primary" disabled={saving}>
            {saving ? 'Saving…' : 'Save Region'}
          </Button>
        </div>
      </form>
    </div>
  );
}
