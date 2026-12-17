import React, { useCallback, useEffect, useState } from 'react';
import { Eye, Plus, ShieldAlert, Trash2 } from 'lucide-react';
import { Badge, Button } from '../../shared';
import {
  createPerspective,
  deletePerspective,
  listPerspectivesForEntity,
} from './repository';
import {
  CONFIDENCE_LEVELS,
  PERSPECTIVE_KINDS,
  type ConfidenceLevel,
  type EntityPerspectiveRecord,
  type PerspectiveKind,
} from './types';

export interface HolderOption {
  id: string;
  name: string;
  entityType: string;
}

export interface PerspectivesPanelProps {
  worldId: string;
  branchId: string;
  subjectEntityId: string;
  availableHolders: HolderOption[];
  onNavigateEntity?: (entityId: string) => void;
}

const CONFIDENCE_TONE: Record<ConfidenceLevel, 'success' | 'accent' | 'warning' | 'danger' | 'neutral'> = {
  fact: 'success',
  belief: 'accent',
  rumor: 'warning',
  propaganda: 'danger',
  secret: 'neutral',
};

const KIND_LABELS: Record<PerspectiveKind, string> = {
  objective: 'Objective Truth',
  faction: 'Faction View',
  region: 'Regional Lore',
  character: 'Character Belief',
};

export function PerspectivesPanel({
  worldId,
  branchId,
  subjectEntityId,
  availableHolders,
  onNavigateEntity,
}: PerspectivesPanelProps): React.JSX.Element {
  const [items, setItems] = useState<EntityPerspectiveRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [adding, setAdding] = useState(false);

  const [kind, setKind] = useState<PerspectiveKind>('objective');
  const [holderId, setHolderId] = useState<string>('');
  const [confidence, setConfidence] = useState<ConfidenceLevel>('fact');
  const [claimSummary, setClaimSummary] = useState('');
  const [claimBody, setClaimBody] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const list = await listPerspectivesForEntity(worldId, branchId, subjectEntityId);
      setItems(list);
    } finally {
      setLoading(false);
    }
  }, [worldId, branchId, subjectEntityId]);

  useEffect(() => {
    void load();
  }, [load]);

  const holderMap = new Map(availableHolders.map((h) => [h.id, h]));

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!claimSummary.trim()) return;
    await createPerspective({
      worldId,
      branchId,
      subjectEntityId,
      perspectiveKind: kind,
      holderEntityId: kind === 'objective' ? null : holderId || null,
      claimSummary,
      claimBody,
      confidence,
    });
    setClaimSummary('');
    setClaimBody('');
    setAdding(false);
    await load();
  };

  const handleDelete = async (id: string) => {
    await deletePerspective(id, branchId);
    await load();
  };

  return (
    <section className="space-y-3 rounded-2xl border border-[var(--ww-border)] bg-[var(--ww-surface)] p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Eye className="h-4 w-4 text-[var(--ww-accent)]" />
          <h3 className="font-literary text-base font-semibold text-[var(--ww-text)]">
            Competing Truth &amp; Perspectives
          </h3>
        </div>
        <Button type="button" size="sm" variant="secondary" onClick={() => setAdding((v) => !v)}>
          <Plus className="h-3.5 w-3.5" /> {adding ? 'Cancel' : 'Add Perspective'}
        </Button>
      </div>

      <p className="text-xs text-[var(--ww-text-muted)]">
        Record what is objectively true alongside what factions, regions, or characters believe, whisper, or spread as propaganda.
      </p>

      {adding && (
        <form
          onSubmit={(e) => void handleAdd(e)}
          className="space-y-3 rounded-xl border border-[var(--ww-border)] bg-[var(--ww-surface-elevated)] p-4"
        >
          <div className="grid gap-3 sm:grid-cols-3">
            <div>
              <label className="mb-1 block text-xs text-[var(--ww-text-muted)]">Perspective</label>
              <select
                value={kind}
                onChange={(e) => setKind(e.target.value as PerspectiveKind)}
                className="w-full rounded-lg border border-[var(--ww-border)] bg-[var(--ww-bg)] px-2.5 py-1.5 text-sm text-[var(--ww-text)]"
              >
                {PERSPECTIVE_KINDS.map((k) => (
                  <option key={k} value={k}>
                    {KIND_LABELS[k]}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="mb-1 block text-xs text-[var(--ww-text-muted)]">Confidence</label>
              <select
                value={confidence}
                onChange={(e) => setConfidence(e.target.value as ConfidenceLevel)}
                className="w-full rounded-lg border border-[var(--ww-border)] bg-[var(--ww-bg)] px-2.5 py-1.5 text-sm text-[var(--ww-text)] capitalize"
              >
                {CONFIDENCE_LEVELS.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>

            {kind !== 'objective' && (
              <div>
                <label className="mb-1 block text-xs text-[var(--ww-text-muted)]">
                  Held By ({kind})
                </label>
                <select
                  value={holderId}
                  onChange={(e) => setHolderId(e.target.value)}
                  className="w-full rounded-lg border border-[var(--ww-border)] bg-[var(--ww-bg)] px-2.5 py-1.5 text-sm text-[var(--ww-text)]"
                >
                  <option value="">— Unlinked / General —</option>
                  {availableHolders
                    .filter((h) => h.id !== subjectEntityId)
                    .map((h) => (
                      <option key={h.id} value={h.id}>
                        {h.name} ({h.entityType})
                      </option>
                    ))}
                </select>
              </div>
            )}
          </div>

          <div>
            <label className="mb-1 block text-xs text-[var(--ww-text-muted)]">Claim Summary *</label>
            <input
              type="text"
              value={claimSummary}
              onChange={(e) => setClaimSummary(e.target.value)}
              placeholder="e.g. The Iron Synod claims the Crown was forged by saints, not stolen."
              className="w-full rounded-lg border border-[var(--ww-border)] bg-[var(--ww-bg)] px-3 py-1.5 text-sm text-[var(--ww-text)]"
              required
            />
          </div>

          <div>
            <label className="mb-1 block text-xs text-[var(--ww-text-muted)]">Details</label>
            <textarea
              rows={2}
              value={claimBody}
              onChange={(e) => setClaimBody(e.target.value)}
              placeholder="Optional nuance, evidence, or historical context…"
              className="w-full rounded-lg border border-[var(--ww-border)] bg-[var(--ww-bg)] p-2.5 text-sm text-[var(--ww-text)]"
            />
          </div>

          <div className="flex justify-end">
            <Button type="submit" size="sm">
              Save Claim
            </Button>
          </div>
        </form>
      )}

      {loading ? (
        <p className="text-xs text-[var(--ww-text-muted)]">Loading perspectives…</p>
      ) : items.length === 0 ? (
        <div className="flex items-center gap-2 rounded-xl border border-dashed border-[var(--ww-border)] px-4 py-3 text-xs text-[var(--ww-text-muted)]">
          <ShieldAlert className="h-4 w-4 shrink-0" />
          <span>No perspectives recorded yet. Add an objective fact or a competing rumor.</span>
        </div>
      ) : (
        <div className="space-y-2.5">
          {items.map((item) => {
            const holder = item.holderEntityId ? holderMap.get(item.holderEntityId) : undefined;
            return (
              <div
                key={item.id}
                className="rounded-xl border border-[var(--ww-border)] bg-[var(--ww-surface-elevated)] px-4 py-3"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <Badge tone="neutral">{KIND_LABELS[item.perspectiveKind]}</Badge>
                    <Badge tone={CONFIDENCE_TONE[item.confidence]}>{item.confidence}</Badge>
                    {holder && (
                      <button
                        type="button"
                        onClick={() => onNavigateEntity?.(holder.id)}
                        className="text-xs font-medium text-[var(--ww-accent)] hover:underline cursor-pointer"
                      >
                        by {holder.name}
                      </button>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => void handleDelete(item.id)}
                    aria-label="Delete perspective"
                    className="rounded p-1 text-[var(--ww-text-muted)] hover:text-[var(--ww-danger)] cursor-pointer"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
                <p className="mt-1.5 text-sm font-medium text-[var(--ww-text)]">
                  {item.claimSummary}
                </p>
                {item.claimBody && (
                  <p className="mt-1 whitespace-pre-wrap text-xs text-[var(--ww-text-muted)]">
                    {item.claimBody}
                  </p>
                )}
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}
