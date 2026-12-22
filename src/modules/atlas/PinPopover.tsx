import React, { useEffect, useState } from 'react';
import { BookOpen, CornerDownRight, Feather, ScrollText, Trash2, X } from 'lucide-react';
import type { EntityRecord } from '../entities';
import { Button } from '../../shared';
import { PinIcon } from './PinIcon';
import { ZOOM_TIER_LABELS, ZOOM_TIERS, type ZoomTier } from './atlasMetadata';
import {
  PIN_ICONS,
  type MapLayerRecord,
  type MapPinRecord,
  type MapRecord,
  type UpdateMapPinInput,
} from './types';

export interface PinPopoverProps {
  pin: MapPinRecord;
  zoomTier?: ZoomTier;
  layers: readonly MapLayerRecord[];
  entities: readonly EntityRecord[];
  maps: readonly MapRecord[];
  onClose: () => void;
  onSave: (pinId: string, patch: UpdateMapPinInput, zoomTier: ZoomTier) => Promise<void>;
  onDelete: (pinId: string) => Promise<void>;
  onOpenEntity: (entityId: string) => void;
  onOpenChildMap: (mapId: string) => void;
  onOpenChronicle?: (pin: MapPinRecord) => void;
  onDropIn?: (pin: MapPinRecord) => void;
}

export function PinPopover({
  pin,
  zoomTier: initialZoomTier = 'always',
  layers,
  entities,
  maps,
  onClose,
  onSave,
  onDelete,
  onOpenEntity,
  onOpenChildMap,
  onOpenChronicle,
  onDropIn,
}: PinPopoverProps): React.JSX.Element {
  const [label, setLabel] = useState(pin.label);
  const [icon, setIcon] = useState(pin.icon);
  const [layerId, setLayerId] = useState(pin.layerId);
  const [zoomTier, setZoomTier] = useState<ZoomTier>(initialZoomTier);
  const resolvedLinkedEntity = pin.entityId
    ? entities.find((ent) => ent.id === pin.entityId || ent.overridesEntityId === pin.entityId) ?? null
    : null;
  const canonicalPinEntityId = resolvedLinkedEntity
    ? (resolvedLinkedEntity.overridesEntityId ?? resolvedLinkedEntity.id)
    : '';
  const [entityId, setEntityId] = useState(canonicalPinEntityId);
  const [linkedChildMapId, setLinkedChildMapId] = useState(pin.linkedChildMapId ?? '');
  const [validFromStr, setValidFromStr] = useState(
    pin.validFromOrder !== null ? String(pin.validFromOrder) : '',
  );
  const [validToStr, setValidToStr] = useState(
    pin.validToOrder !== null ? String(pin.validToOrder) : '',
  );
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    setLabel(pin.label);
    setIcon(pin.icon);
    setLayerId(pin.layerId);
    setZoomTier(initialZoomTier);
    setEntityId(canonicalPinEntityId);
    setLinkedChildMapId(pin.linkedChildMapId ?? '');
    setValidFromStr(pin.validFromOrder !== null ? String(pin.validFromOrder) : '');
    setValidToStr(pin.validToOrder !== null ? String(pin.validToOrder) : '');
  }, [pin, canonicalPinEntityId, initialZoomTier]);

  const pinLayers = layers.filter((l) => l.kind === 'pins');
  const layerChoices = pinLayers.length > 0 ? pinLayers : layers;
  const childMapChoices = maps.filter((m) => m.id !== pin.mapId);

  const parseOptionalOrder = (raw: string): number | null => {
    const trimmed = raw.trim();
    if (!trimmed) return null;
    const num = Number(trimmed);
    return Number.isFinite(num) ? Math.round(num) : null;
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      await onSave(
        pin.id,
        {
          label: label.trim(),
          icon,
          layerId,
          entityId: entityId || null,
          linkedChildMapId: linkedChildMapId || null,
          validFromOrder: parseOptionalOrder(validFromStr),
          validToOrder: parseOptionalOrder(validToStr),
        },
        zoomTier,
      );
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="absolute top-3 left-3 right-3 z-20 flex max-h-[calc(100%-5rem)] flex-col overflow-hidden rounded-2xl border border-[var(--ww-border)] bg-[var(--ww-surface)]/95 shadow-xl backdrop-blur-sm sm:left-auto sm:w-72">
      <div className="flex items-center justify-between border-b border-[var(--ww-border)] px-3.5 py-2.5">
        <div className="min-w-0">
          <span className="block font-literary text-sm font-semibold">Map Pin</span>
          <span className="block text-[10px] text-[var(--ww-text-muted)]">
            Custom overlay &amp; child-map link
          </span>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close pin details"
          className="rounded-lg p-1 text-[var(--ww-text-muted)] hover:bg-[var(--ww-surface-elevated)] cursor-pointer"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      </div>

      {/* Quick navigation links */}
      {(pin.linkedChildMapId || pin.entityId || onOpenChronicle || onDropIn) && (
        <div className="flex flex-wrap gap-1.5 border-b border-[var(--ww-border)] bg-[var(--ww-bg)]/60 px-3.5 py-2">
          {onDropIn && (
            <Button
              type="button"
              size="sm"
              variant="primary"
              onClick={() => onDropIn(pin)}
            >
              <Feather className="h-3.5 w-3.5" /> Drop In
            </Button>
          )}
          {pin.linkedChildMapId && (
            <Button
              type="button"
              size="sm"
              variant="primary"
              onClick={() => {
                if (pin.linkedChildMapId) onOpenChildMap(pin.linkedChildMapId);
              }}
            >
              <CornerDownRight className="h-3.5 w-3.5" /> Open Child Map
            </Button>
          )}
          {resolvedLinkedEntity && (
            <Button
              type="button"
              size="sm"
              variant="secondary"
              onClick={() => {
                onOpenEntity(resolvedLinkedEntity.overridesEntityId ?? resolvedLinkedEntity.id);
              }}
            >
              <BookOpen className="h-3.5 w-3.5" /> Open in Wiki
            </Button>
          )}
          {onOpenChronicle && (
            <Button
              type="button"
              size="sm"
              variant="secondary"
              onClick={() => onOpenChronicle(pin)}
            >
              <ScrollText className="h-3.5 w-3.5" /> Chronicle
            </Button>
          )}
        </div>
      )}

      <form onSubmit={(e) => void handleSave(e)} className="space-y-3 overflow-y-auto p-3.5 text-xs">
        <div>
          <label className="mb-1 block font-medium text-[var(--ww-text-muted)]">Label</label>
          <input
            type="text"
            value={label}
            onChange={(e) => setLabel(e.target.value)}
            placeholder="e.g. Port Valen"
            className="w-full rounded-lg border border-[var(--ww-border)] bg-[var(--ww-bg)] px-2.5 py-1.5 text-xs text-[var(--ww-text)] focus:border-[var(--ww-accent)] focus:outline-none"
          />
        </div>

        <div>
          <label className="mb-1 block font-medium text-[var(--ww-text-muted)]">Icon</label>
          <div className="grid grid-cols-6 gap-1">
            {PIN_ICONS.map((iconName) => (
              <button
                key={iconName}
                type="button"
                title={iconName}
                onClick={() => setIcon(iconName)}
                className={`flex h-8 items-center justify-center rounded-lg border transition-colors cursor-pointer ${
                  icon === iconName
                    ? 'border-[var(--ww-accent)] bg-[var(--ww-accent)]/15 text-[var(--ww-accent)]'
                    : 'border-[var(--ww-border)] bg-[var(--ww-bg)] text-[var(--ww-text-muted)] hover:text-[var(--ww-text)]'
                }`}
              >
                <PinIcon name={iconName} className="h-3.5 w-3.5" />
              </button>
            ))}
          </div>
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

        <div>
          <label className="mb-1 block font-medium text-[var(--ww-text-muted)]">Layer</label>
          <select
            value={layerId}
            onChange={(e) => setLayerId(e.target.value)}
            className="w-full rounded-lg border border-[var(--ww-border)] bg-[var(--ww-bg)] px-2.5 py-1.5 text-xs text-[var(--ww-text)] focus:border-[var(--ww-accent)] focus:outline-none"
          >
            {layerChoices.map((l) => (
              <option key={l.id} value={l.id}>
                {l.name}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label className="mb-1 block font-medium text-[var(--ww-text-muted)]">
            Linked Wiki Entry
          </label>
          <select
            value={entityId}
            onChange={(e) => setEntityId(e.target.value)}
            className="w-full rounded-lg border border-[var(--ww-border)] bg-[var(--ww-bg)] px-2.5 py-1.5 text-xs text-[var(--ww-text)] focus:border-[var(--ww-accent)] focus:outline-none"
          >
            <option value="">None</option>
            {entities.map((ent) => {
              const canonicalId = ent.overridesEntityId ?? ent.id;
              return (
                <option key={ent.id} value={canonicalId}>
                  {ent.name} ({ent.entityType})
                </option>
              );
            })}
          </select>
        </div>

        <div>
          <label className="mb-1 block font-medium text-[var(--ww-text-muted)]">
            Linked Child Map
          </label>
          <select
            value={linkedChildMapId}
            onChange={(e) => setLinkedChildMapId(e.target.value)}
            className="w-full rounded-lg border border-[var(--ww-border)] bg-[var(--ww-bg)] px-2.5 py-1.5 text-xs text-[var(--ww-text)] focus:border-[var(--ww-accent)] focus:outline-none"
          >
            <option value="">None</option>
            {childMapChoices.map((m) => (
              <option key={m.id} value={m.id}>
                {m.title}
              </option>
            ))}
          </select>
        </div>

        <div className="grid grid-cols-2 gap-2">
          <div>
            <label className="mb-1 block font-medium text-[var(--ww-text-muted)]">
              Valid From
            </label>
            <input
              type="number"
              value={validFromStr}
              onChange={(e) => setValidFromStr(e.target.value)}
              placeholder="Any"
              className="w-full rounded-lg border border-[var(--ww-border)] bg-[var(--ww-bg)] px-2 py-1 text-xs text-[var(--ww-text)] focus:border-[var(--ww-accent)] focus:outline-none"
            />
          </div>
          <div>
            <label className="mb-1 block font-medium text-[var(--ww-text-muted)]">
              Valid To
            </label>
            <input
              type="number"
              value={validToStr}
              onChange={(e) => setValidToStr(e.target.value)}
              placeholder="Any"
              className="w-full rounded-lg border border-[var(--ww-border)] bg-[var(--ww-bg)] px-2 py-1 text-xs text-[var(--ww-text)] focus:border-[var(--ww-accent)] focus:outline-none"
            />
          </div>
        </div>

        <div className="flex items-center justify-between pt-1">
          <Button
            type="button"
            size="sm"
            variant="ghost"
            onClick={() => void onDelete(pin.id)}
            title="Delete Pin"
          >
            <Trash2 className="h-3.5 w-3.5 text-[var(--ww-danger)]" />
          </Button>
          <Button type="submit" size="sm" variant="primary" disabled={saving}>
            {saving ? 'Saving…' : 'Save Pin'}
          </Button>
        </div>
      </form>
    </div>
  );
}
