import React, { useEffect, useState } from 'react';
import {
  BookOpen,
  Feather,
  Hexagon,
  Plus,
  Route,
  Trash2,
  X,
} from 'lucide-react';
import type { EntityRecord } from '../entities';
import { Button } from '../../shared';
import {
  getDefaultRegionColor,
  REGION_COLOR_PALETTE,
  type ConnectedRoadInfo,
  type VectorNode,
  type VectorNodeKind,
  type VectorRegion,
  type VectorTier,
} from './vectorData';

export interface VectorNodePopoverProps {
  node?: VectorNode | null;
  region?: VectorRegion | null;
  regionName?: string | null;
  regions?: readonly VectorRegion[];
  connectedRoads?: readonly ConnectedRoadInfo[];
  connectingRoadActive?: boolean;
  entities: readonly EntityRecord[];
  onClose: () => void;
  onRename: (nextName: string) => Promise<void>;
  onUpdateSummary: (nextSummary: string) => Promise<void>;
  onUpdateNodeMeta?: (
    patch: Partial<Pick<VectorNode, 'kind' | 'tier' | 'regionId'>>,
  ) => Promise<void>;
  onUpdateRegionMeta?: (
    patch: Partial<Pick<VectorRegion, 'color' | 'tier'>>,
  ) => Promise<void>;
  editingShape?: boolean;
  onToggleEditShape?: () => void;
  onStartConnectRoad?: () => void;
  onCancelConnectRoad?: () => void;
  onRemoveRoad?: (roadId: string) => Promise<void>;
  onLinkEntity: (entityId: string | null) => Promise<void>;
  onPromoteToWiki: (overrides?: { name?: string; summary?: string }) => Promise<void>;
  onOpenEntity: (entityId: string) => void;
  onDropIn: () => void;
  onDelete: () => Promise<void>;
}

const NODE_KIND_OPTIONS: ReadonlyArray<{ value: VectorNodeKind; label: string }> = [
  { value: 'capital', label: 'Capital' },
  { value: 'city', label: 'City' },
  { value: 'town', label: 'Town' },
  { value: 'village', label: 'Village' },
  { value: 'port', label: 'Port' },
  { value: 'peak', label: 'Peak' },
  { value: 'ruin', label: 'Ruins' },
  { value: 'station', label: 'Transit Station' },
  { value: 'hospital', label: 'Hospital' },
  { value: 'dock', label: 'Docks / Wharf' },
  { value: 'plaza', label: 'Plaza' },
  { value: 'civic', label: 'Civic Hub' },
  { value: 'landmark', label: 'Landmark' },
];

function formatKindTitle(
  node: VectorNode | null | undefined,
  region: VectorRegion | null | undefined,
): string {
  if (node) {
    switch (node.kind) {
      case 'capital':
        return 'Capital City';
      case 'city':
        return 'City';
      case 'port':
        return 'Port Town';
      case 'town':
        return 'Town';
      case 'village':
        return 'Village';
      case 'peak':
        return 'Mountain Peak';
      case 'ruin':
        return 'Ancient Ruins';
      case 'station':
        return 'Transit Station';
      case 'hospital':
        return 'Hospital';
      case 'dock':
        return 'Docks / Wharf';
      case 'plaza':
        return 'Plaza / Square';
      case 'civic':
        return 'Civic Hub';
      case 'landmark':
        return 'Landmark';
    }
  }
  if (region) {
    switch (region.kind) {
      case 'realm':
        return 'Realm';
      case 'province':
        return 'Province';
      case 'sea':
        return 'Sea / Ocean';
      case 'range':
        return 'Mountain Range';
      case 'woods':
        return 'Woodland';
      case 'valley':
        return 'Valley';
      case 'district':
        return 'City District';
    }
  }
  return 'Map Place';
}

export function VectorNodePopover({
  node,
  region,
  regionName,
  regions = [],
  connectedRoads = [],
  connectingRoadActive = false,
  entities,
  onClose,
  onRename,
  onUpdateSummary,
  onUpdateNodeMeta,
  onUpdateRegionMeta,
  editingShape = false,
  onToggleEditShape,
  onStartConnectRoad,
  onCancelConnectRoad,
  onRemoveRoad,
  onLinkEntity,
  onPromoteToWiki,
  onOpenEntity,
  onDropIn,
  onDelete,
}: VectorNodePopoverProps): React.JSX.Element | null {
  const item = node ?? region;
  const [nameDraft, setNameDraft] = useState(item?.name ?? '');
  const [summaryDraft, setSummaryDraft] = useState(item?.summary ?? '');
  const [saving, setSaving] = useState(false);
  const [promoting, setPromoting] = useState(false);

  const resolvedLinkedEntity = item?.entityId
    ? entities.find(
        (ent) => ent.id === item.entityId || ent.overridesEntityId === item.entityId,
      ) ?? null
    : null;
  const canonicalEntityId = resolvedLinkedEntity
    ? (resolvedLinkedEntity.overridesEntityId ?? resolvedLinkedEntity.id)
    : '';

  useEffect(() => {
    setNameDraft(item?.name ?? '');
    setSummaryDraft(item?.summary ?? '');
  }, [item?.id, item?.name, item?.summary]);

  if (!item) return null;

  const commitNameIfChanged = async () => {
    const trimmed = nameDraft.trim();
    if (!trimmed || trimmed === item.name) return;
    setSaving(true);
    try {
      await onRename(trimmed);
    } finally {
      setSaving(false);
    }
  };

  const commitSummaryIfChanged = async () => {
    const trimmed = summaryDraft.trim();
    if (trimmed === (item.summary ?? '').trim()) return;
    await onUpdateSummary(trimmed);
  };

  const handleRenameSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    await commitNameIfChanged();
  };

  const handlePromote = async () => {
    setPromoting(true);
    try {
      await commitNameIfChanged();
      await commitSummaryIfChanged();
      const trimmedName = nameDraft.trim();
      await onPromoteToWiki({
        ...(trimmedName ? { name: trimmedName } : {}),
        summary: summaryDraft.trim(),
      });
    } finally {
      setPromoting(false);
    }
  };

  return (
    <div className="absolute top-3 left-3 right-3 z-20 flex max-h-[calc(100%-5rem)] flex-col overflow-hidden rounded-2xl border border-[var(--ww-border)] bg-[var(--ww-surface)]/95 shadow-xl backdrop-blur-sm sm:left-auto sm:w-76">
      <div className="flex items-center justify-between border-b border-[var(--ww-border)] px-3.5 py-2.5">
        <div className="min-w-0">
          <div className="flex items-center gap-1.5">
            <span className="block truncate font-literary text-sm font-semibold text-[var(--ww-text)]">
              {item.name}
            </span>
            {resolvedLinkedEntity && (
              <span className="shrink-0 rounded-full bg-[var(--ww-success)]/15 px-1.5 py-0.5 text-[9px] font-semibold uppercase tracking-wide text-[var(--ww-success)]">
                Wiki Linked
              </span>
            )}
          </div>
          <span className="block text-[10px] text-[var(--ww-text-muted)]">
            {formatKindTitle(node, region)}
            {regionName ? ` · ${regionName}` : ''}
          </span>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close place details"
          className="rounded-lg p-1 text-[var(--ww-text-muted)] hover:bg-[var(--ww-surface-elevated)] cursor-pointer"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      </div>

      {/* Quick Actions */}
      <div className="flex flex-wrap gap-1.5 border-b border-[var(--ww-border)] bg-[var(--ww-bg)]/60 px-3.5 py-2">
        <Button type="button" size="sm" variant="primary" onClick={onDropIn}>
          <Feather className="h-3.5 w-3.5" /> Drop In
        </Button>

        {resolvedLinkedEntity ? (
          <Button
            type="button"
            size="sm"
            variant="secondary"
            onClick={() => onOpenEntity(canonicalEntityId)}
          >
            <BookOpen className="h-3.5 w-3.5" /> Open in Wiki
          </Button>
        ) : (
          <Button
            type="button"
            size="sm"
            variant="secondary"
            disabled={promoting}
            onClick={() => void handlePromote()}
            title="Creates a Wiki entry linked to this vector marker (no duplicate pin added)"
          >
            <Plus className="h-3.5 w-3.5" />
            {promoting ? 'Creating…' : 'Promote to Wiki'}
          </Button>
        )}

        {node && onStartConnectRoad && (
          <Button
            type="button"
            size="sm"
            variant={connectingRoadActive ? 'primary' : 'secondary'}
            onClick={() =>
              connectingRoadActive ? onCancelConnectRoad?.() : onStartConnectRoad()
            }
            title="Connect a dashed road from this place to another"
          >
            <Route className="h-3.5 w-3.5" />
            {connectingRoadActive ? 'Cancel Road' : 'Connect Road'}
          </Button>
        )}

        {region && region.polygon && region.polygon.length >= 3 && onToggleEditShape && (
          <Button
            type="button"
            size="sm"
            variant={editingShape ? 'primary' : 'secondary'}
            onClick={onToggleEditShape}
            title="Drag corner handles on the map to reshape this region"
          >
            <Hexagon className="h-3.5 w-3.5" />
            {editingShape ? 'Done Shaping' : 'Edit Shape'}
          </Button>
        )}
      </div>

      <div className="space-y-3 overflow-y-auto p-3.5 text-xs">
        {/* Inline Rename */}
        <form onSubmit={(e) => void handleRenameSubmit(e)} className="space-y-1">
          <label className="block font-medium text-[var(--ww-text-muted)]">
            Name
          </label>
          <div className="flex gap-1.5">
            <input
              type="text"
              value={nameDraft}
              onChange={(e) => setNameDraft(e.target.value)}
              onBlur={() => void commitNameIfChanged()}
              placeholder="Place name"
              className="min-w-0 flex-1 rounded-lg border border-[var(--ww-border)] bg-[var(--ww-bg)] px-2.5 py-1.5 text-xs text-[var(--ww-text)] focus:border-[var(--ww-accent)] focus:outline-none"
            />
            <Button
              type="submit"
              size="sm"
              variant="secondary"
              disabled={saving || !nameDraft.trim() || nameDraft.trim() === item.name}
            >
              Save
            </Button>
          </div>
        </form>

        {/* Inline Summary / Notes */}
        <div className="space-y-1">
          <label className="block font-medium text-[var(--ww-text-muted)]">
            Summary / Notes
          </label>
          <textarea
            rows={2}
            value={summaryDraft}
            onChange={(e) => setSummaryDraft(e.target.value)}
            onBlur={() => void commitSummaryIfChanged()}
            placeholder="Quick lore note (pre-fills Promote to Wiki)…"
            className="w-full resize-none rounded-lg border border-[var(--ww-border)] bg-[var(--ww-bg)] px-2.5 py-1.5 text-xs text-[var(--ww-text)] focus:border-[var(--ww-accent)] focus:outline-none"
          />
        </div>

        {/* Node Kind, LOD Tier & Region */}
        {node && onUpdateNodeMeta && (
          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="mb-1 block font-medium text-[var(--ww-text-muted)]">
                Kind
              </label>
              <select
                value={node.kind}
                onChange={(e) =>
                  void onUpdateNodeMeta({ kind: e.target.value as VectorNodeKind })
                }
                className="w-full rounded-lg border border-[var(--ww-border)] bg-[var(--ww-bg)] px-2 py-1.5 text-xs text-[var(--ww-text)] focus:border-[var(--ww-accent)] focus:outline-none"
              >
                {NODE_KIND_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block font-medium text-[var(--ww-text-muted)]">
                LOD Tier
              </label>
              <select
                value={node.tier}
                onChange={(e) =>
                  void onUpdateNodeMeta({
                    tier: Number(e.target.value) as VectorTier,
                  })
                }
                className="w-full rounded-lg border border-[var(--ww-border)] bg-[var(--ww-bg)] px-2 py-1.5 text-xs text-[var(--ww-text)] focus:border-[var(--ww-accent)] focus:outline-none"
              >
                <option value={1}>Tier 1 (Always / Overview)</option>
                <option value={2}>Tier 2 (Mid Zoom)</option>
                <option value={3}>Tier 3 (Close Zoom)</option>
              </select>
            </div>
            {regions.length > 0 && (
              <div className="col-span-2">
                <label className="mb-1 block font-medium text-[var(--ww-text-muted)]">
                  Region
                </label>
                <select
                  value={node.regionId ?? ''}
                  onChange={(e) =>
                    void onUpdateNodeMeta({ regionId: e.target.value || null })
                  }
                  className="w-full rounded-lg border border-[var(--ww-border)] bg-[var(--ww-bg)] px-2.5 py-1.5 text-xs text-[var(--ww-text)] focus:border-[var(--ww-accent)] focus:outline-none"
                >
                  <option value="">None</option>
                  {regions.map((reg) => (
                    <option key={reg.id} value={reg.id}>
                      {reg.name}
                    </option>
                  ))}
                </select>
              </div>
            )}
          </div>
        )}

        {/* Region Color & LOD Tier */}
        {region && onUpdateRegionMeta && (
          <div className="space-y-2.5">
            <div>
              <label className="mb-1 block font-medium text-[var(--ww-text-muted)]">
                Border &amp; Tint Color
              </label>
              <div className="flex flex-wrap items-center gap-1.5">
                {REGION_COLOR_PALETTE.map((hex) => {
                  const activeColor = region.color ?? getDefaultRegionColor(region.id);
                  const isActive = activeColor.toLowerCase() === hex.toLowerCase();
                  return (
                    <button
                      key={hex}
                      type="button"
                      aria-label={`Region color ${hex}`}
                      onClick={() => void onUpdateRegionMeta({ color: hex })}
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
            <div>
              <label className="mb-1 block font-medium text-[var(--ww-text-muted)]">
                LOD Tier
              </label>
              <select
                value={region.tier}
                onChange={(e) =>
                  void onUpdateRegionMeta({
                    tier: Number(e.target.value) as VectorTier,
                  })
                }
                className="w-full rounded-lg border border-[var(--ww-border)] bg-[var(--ww-bg)] px-2 py-1.5 text-xs text-[var(--ww-text)] focus:border-[var(--ww-accent)] focus:outline-none"
              >
                <option value={1}>Tier 1 (Always / Overview)</option>
                <option value={2}>Tier 2 (Mid Zoom)</option>
                <option value={3}>Tier 3 (Close Zoom)</option>
              </select>
            </div>
          </div>
        )}

        {/* Link Existing Wiki Entry */}
        <div>
          <label className="mb-1 block font-medium text-[var(--ww-text-muted)]">
            Linked Wiki Entry
          </label>
          <select
            value={canonicalEntityId}
            onChange={(e) => void onLinkEntity(e.target.value || null)}
            className="w-full rounded-lg border border-[var(--ww-border)] bg-[var(--ww-bg)] px-2.5 py-1.5 text-xs text-[var(--ww-text)] focus:border-[var(--ww-accent)] focus:outline-none"
          >
            <option value="">None</option>
            {entities.map((ent) => {
              const id = ent.overridesEntityId ?? ent.id;
              return (
                <option key={ent.id} value={id}>
                  {ent.name} ({ent.entityType})
                </option>
              );
            })}
          </select>
        </div>

        {/* Connected Roads List */}
        {node && connectedRoads.length > 0 && (
          <div className="space-y-1 border-t border-[var(--ww-border)] pt-2">
            <span className="block text-[10px] font-medium uppercase tracking-wide text-[var(--ww-text-muted)]">
              Connected Roads ({connectedRoads.length})
            </span>
            <div className="space-y-1">
              {connectedRoads.map(({ feature, otherNode }) => (
                <div
                  key={feature.id}
                  className="flex items-center justify-between gap-1.5 rounded-lg border border-[var(--ww-border)] bg-[var(--ww-bg)]/70 px-2 py-1"
                >
                  <span className="min-w-0 truncate text-[11px] text-[var(--ww-text)]">
                    {otherNode ? `To ${otherNode.name}` : feature.name}
                  </span>
                  {onRemoveRoad && (
                    <button
                      type="button"
                      onClick={() => void onRemoveRoad(feature.id)}
                      title={`Remove ${feature.name}`}
                      className="shrink-0 rounded p-0.5 text-[var(--ww-text-muted)] hover:text-[var(--ww-danger)] cursor-pointer"
                    >
                      <X className="h-3 w-3" />
                    </button>
                  )}
                </div>
              ))}
            </div>
          </div>
        )}

        <div className="space-y-1.5 border-t border-[var(--ww-border)] pt-2">
          <p className="text-[10px] leading-snug text-[var(--ww-text-muted)]">
            {region
              ? 'Vector region — editable boundary inside this map. Use Pins for custom overlays or child-map links.'
              : 'Vector place — part of the editable road & region network. Use Pins for custom overlays or child-map links.'}
          </p>
          <div className="flex items-center justify-between">
            <span className="text-[10px] text-[var(--ww-text-muted)]">
              LOD Tier {item.tier} · Del to remove
            </span>
            <Button
              type="button"
              size="sm"
              variant="ghost"
              onClick={() => void onDelete()}
              title={region ? 'Delete this region (Delete / Undoable)' : 'Delete this place (Delete / Undoable)'}
            >
              <Trash2 className="h-3.5 w-3.5 text-[var(--ww-danger)]" />
              <span className="text-[var(--ww-danger)]">
                {region ? 'Delete Region' : 'Remove'}
              </span>
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
}
