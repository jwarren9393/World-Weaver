import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { GitFork, Pencil, Plus, Trash2 } from 'lucide-react';
import { Badge, Button } from '../../shared';
import { scoreToSentiment } from './graph';
import { RelationshipModal, type RelationshipDraft } from './RelationshipModal';
import {
  createRelationship,
  deleteRelationship,
  listRelationships,
  updateRelationship,
} from './repository';
import type {
  CreateRelationshipInput,
  RelationEntitySummary,
  RelationshipRecord,
} from './types';

export interface EntityRelationsPanelProps {
  worldId: string;
  branchId: string;
  subjectEntityId: string;
  availableEntities: readonly RelationEntitySummary[];
  onNavigateEntity?: (entityId: string) => void;
}

export function EntityRelationsPanel({
  worldId,
  branchId,
  subjectEntityId,
  availableEntities,
  onNavigateEntity,
}: EntityRelationsPanelProps): React.JSX.Element {
  const [items, setItems] = useState<RelationshipRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<RelationshipRecord | null>(null);
  const [draft, setDraft] = useState<RelationshipDraft | null>(null);

  const reqIdRef = useRef(0);
  const load = useCallback(async () => {
    const reqId = ++reqIdRef.current;
    setLoading(true);
    try {
      const list = await listRelationships(worldId, branchId, { entityId: subjectEntityId });
      if (reqId !== reqIdRef.current) return;
      setItems(list);
    } finally {
      if (reqId === reqIdRef.current) setLoading(false);
    }
  }, [worldId, branchId, subjectEntityId]);

  useEffect(() => {
    void load();
  }, [load]);

  const entityMap = useMemo(() => {
    const map = new Map<string, RelationEntitySummary>();
    for (const ent of availableEntities) {
      map.set(ent.overridesEntityId ?? ent.id, ent);
      map.set(ent.id, ent);
    }
    return map;
  }, [availableEntities]);

  const handleSave = async (input: CreateRelationshipInput, existingId?: string) => {
    if (existingId) {
      await updateRelationship(existingId, input, branchId);
    } else {
      await createRelationship(input);
    }
    await load();
  };

  const handleDelete = async (id: string) => {
    await deleteRelationship(id, branchId);
    await load();
  };

  const otherChoices = availableEntities.filter(
    (e) => (e.overridesEntityId ?? e.id) !== subjectEntityId,
  );

  const visibleItems = useMemo(
    () =>
      items.filter(
        (rel) => entityMap.has(rel.sourceEntityId) && entityMap.has(rel.targetEntityId),
      ),
    [items, entityMap],
  );

  return (
    <section className="space-y-3 rounded-2xl border border-[var(--ww-border)] bg-[var(--ww-surface)] p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <GitFork className="h-4 w-4 text-[var(--ww-accent)]" />
          <h3 className="font-literary text-base font-semibold text-[var(--ww-text)]">
            Relationships ({visibleItems.length})
          </h3>
        </div>
        <Button
          type="button"
          size="sm"
          variant="secondary"
          disabled={otherChoices.length === 0}
          onClick={() => {
            const firstOther = otherChoices[0];
            setEditing(null);
            setDraft(
              firstOther
                ? {
                    sourceEntityId: subjectEntityId,
                    targetEntityId: firstOther.overridesEntityId ?? firstOther.id,
                    category: 'personal',
                    label: '',
                    sourceToTargetScore: 0,
                    targetToSourceScore: 0,
                    bloodlineFlag: null,
                    validFromOrder: null,
                    validToOrder: null,
                    notes: '',
                  }
                : null,
            );
            setModalOpen(true);
          }}
        >
          <Plus className="h-3.5 w-3.5" /> Add Link
        </Button>
      </div>

      {loading ? (
        <p className="text-xs text-[var(--ww-text-muted)]">Loading relationships…</p>
      ) : visibleItems.length === 0 ? (
        <p className="text-xs text-[var(--ww-text-muted)]">
          No recorded relationships yet. Add a family, diplomacy, or personal tie.
        </p>
      ) : (
        <div className="space-y-2">
          {visibleItems.map((rel) => {
            const isSource = rel.sourceEntityId === subjectEntityId;
            const otherId = isSource ? rel.targetEntityId : rel.sourceEntityId;
            const other = entityMap.get(otherId);
            const outgoing = isSource ? rel.sourceToTargetScore : rel.targetToSourceScore;
            const incoming = isSource ? rel.targetToSourceScore : rel.sourceToTargetScore;
            const outSent = scoreToSentiment(outgoing);
            const inSent = scoreToSentiment(incoming);

            return (
              <div
                key={rel.id}
                className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[var(--ww-border)] bg-[var(--ww-surface-elevated)] px-3.5 py-2.5 text-xs"
              >
                <div className="min-w-0 space-y-1">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => onNavigateEntity?.(other?.id ?? otherId)}
                      className="font-literary text-sm font-semibold text-[var(--ww-accent)] hover:underline cursor-pointer"
                    >
                      {other?.name ?? 'Unknown Entry'}
                    </button>
                    <Badge tone="neutral">{rel.category}</Badge>
                    {rel.bloodlineFlag && <Badge tone="accent">{rel.bloodlineFlag}</Badge>}
                    {rel.label && <span className="text-[var(--ww-text-muted)]">· {rel.label}</span>}
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                    <Badge tone={outSent.tone}>
                      Toward them: {outgoing > 0 ? `+${outgoing}` : outgoing}
                    </Badge>
                    <Badge tone={inSent.tone}>
                      From them: {incoming > 0 ? `+${incoming}` : incoming}
                    </Badge>
                    {rel.notes && (
                      <span className="truncate text-[var(--ww-text-muted)]">{rel.notes}</span>
                    )}
                  </div>
                </div>

                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => {
                      setEditing(rel);
                      setDraft(null);
                      setModalOpen(true);
                    }}
                    title="Edit relationship"
                    className="rounded p-1 text-[var(--ww-text-muted)] hover:text-[var(--ww-text)] cursor-pointer"
                  >
                    <Pencil className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleDelete(rel.id)}
                    title="Delete relationship"
                    className="rounded p-1 text-[var(--ww-text-muted)] hover:text-[var(--ww-danger)] cursor-pointer"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      <RelationshipModal
        open={modalOpen}
        worldId={worldId}
        branchId={branchId}
        entities={availableEntities}
        editing={editing}
        initialDraft={draft}
        onClose={() => setModalOpen(false)}
        onSave={handleSave}
      />
    </section>
  );
}
