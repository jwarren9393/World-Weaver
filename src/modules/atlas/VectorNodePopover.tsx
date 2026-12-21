import React, { useEffect, useState } from 'react';
import {
  BookOpen,
  Feather,
  Plus,
  Trash2,
  X,
} from 'lucide-react';
import type { EntityRecord } from '../entities';
import { Button } from '../../shared';
import type { VectorNode, VectorRegion } from './vectorData';

export interface VectorNodePopoverProps {
  node?: VectorNode | null;
  region?: VectorRegion | null;
  regionName?: string | null;
  entities: readonly EntityRecord[];
  onClose: () => void;
  onRename: (nextName: string) => Promise<void>;
  onLinkEntity: (entityId: string | null) => Promise<void>;
  onPromoteToWiki: () => Promise<void>;
  onOpenEntity: (entityId: string) => void;
  onDropIn: () => void;
  onDelete: () => Promise<void>;
}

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
    }
  }
  return 'Map Place';
}

export function VectorNodePopover({
  node,
  region,
  regionName,
  entities,
  onClose,
  onRename,
  onLinkEntity,
  onPromoteToWiki,
  onOpenEntity,
  onDropIn,
  onDelete,
}: VectorNodePopoverProps): React.JSX.Element | null {
  const item = node ?? region;
  const [nameDraft, setNameDraft] = useState(item?.name ?? '');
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
  }, [item?.id, item?.name]);

  if (!item) return null;

  const handleRenameSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = nameDraft.trim();
    if (!trimmed || trimmed === item.name) return;
    setSaving(true);
    try {
      await onRename(trimmed);
    } finally {
      setSaving(false);
    }
  };

  const handlePromote = async () => {
    setPromoting(true);
    try {
      await onPromoteToWiki();
    } finally {
      setPromoting(false);
    }
  };

  return (
    <div className="absolute top-3 left-3 right-3 z-20 flex max-h-[calc(100%-5rem)] flex-col overflow-hidden rounded-2xl border border-[var(--ww-border)] bg-[var(--ww-surface)]/95 shadow-xl backdrop-blur-sm sm:left-auto sm:w-72">
      <div className="flex items-center justify-between border-b border-[var(--ww-border)] px-3.5 py-2.5">
        <div className="min-w-0">
          <span className="block truncate font-literary text-sm font-semibold text-[var(--ww-text)]">
            {item.name}
          </span>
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
          >
            <Plus className="h-3.5 w-3.5" />
            {promoting ? 'Creating…' : 'Promote to Wiki'}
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
              onBlur={() => {
                const trimmed = nameDraft.trim();
                if (trimmed && trimmed !== item.name) {
                  void onRename(trimmed);
                }
              }}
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

        <div className="flex items-center justify-between border-t border-[var(--ww-border)] pt-2">
          <span className="text-[10px] text-[var(--ww-text-muted)]">
            LOD Tier {item.tier}
          </span>
          <Button
            type="button"
            size="sm"
            variant="ghost"
            onClick={() => void onDelete()}
            title="Hide / Delete this generated place"
          >
            <Trash2 className="h-3.5 w-3.5 text-[var(--ww-danger)]" />
            <span className="text-[var(--ww-danger)]">Remove</span>
          </Button>
        </div>
      </div>
    </div>
  );
}
