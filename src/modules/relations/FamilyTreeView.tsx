import React, { useMemo } from 'react';
import { GitFork, Heart, Pencil, Trash2, Users } from 'lucide-react';
import { Badge, Button } from '../../shared';
import type { BloodlineFlag, RelationEntitySummary, RelationshipRecord } from './types';

export interface FamilyTreeViewProps {
  entities: readonly RelationEntitySummary[];
  relationships: readonly RelationshipRecord[];
  onEdit: (rel: RelationshipRecord) => void;
  onDelete: (relId: string) => void;
  onNavigateEntity?: (entityId: string) => void;
  onGenerateTree?: () => void;
}

const BLOODLINE_BADGE: Record<BloodlineFlag, { label: string; tone: 'success' | 'accent' | 'neutral' | 'warning' }> = {
  bio: { label: 'Biological', tone: 'success' },
  half: { label: 'Half-blood', tone: 'warning' },
  adopted: { label: 'Adopted', tone: 'accent' },
  spouse: { label: 'Spouse', tone: 'neutral' },
};

export function FamilyTreeView({
  entities,
  relationships,
  onEdit,
  onDelete,
  onNavigateEntity,
  onGenerateTree,
}: FamilyTreeViewProps): React.JSX.Element {
  const entityMap = useMemo(() => {
    const map = new Map<string, RelationEntitySummary>();
    for (const ent of entities) {
      map.set(ent.overridesEntityId ?? ent.id, ent);
      map.set(ent.id, ent);
    }
    return map;
  }, [entities]);

  const familyRels = useMemo(
    () =>
      relationships.filter(
        (r) =>
          r.category === 'family' &&
          entityMap.has(r.sourceEntityId) &&
          entityMap.has(r.targetEntityId),
      ),
    [relationships, entityMap],
  );

  const spouses = familyRels.filter((r) => r.bloodlineFlag === 'spouse');
  const bloodlines = familyRels.filter((r) => r.bloodlineFlag !== 'spouse');

  if (familyRels.length === 0) {
    return (
      <div className="space-y-3 rounded-2xl border border-dashed border-[var(--ww-border)] p-8 text-center text-sm text-[var(--ww-text-muted)]">
        <p>No family or bloodline links yet. Add a Family relationship or generate an offline bloodline tree.</p>
        {onGenerateTree && (
          <Button size="sm" variant="secondary" onClick={onGenerateTree}>
            <GitFork className="h-3.5 w-3.5 text-[var(--ww-accent)]" /> Generate Tree
          </Button>
        )}
      </div>
    );
  }

  const renderCard = (rel: RelationshipRecord) => {
    const source = entityMap.get(rel.sourceEntityId);
    const target = entityMap.get(rel.targetEntityId);
    const flagInfo = rel.bloodlineFlag ? BLOODLINE_BADGE[rel.bloodlineFlag] : null;

    return (
      <div
        key={rel.id}
        className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[var(--ww-border)] bg-[var(--ww-surface)] px-4 py-3 text-xs"
      >
        <div className="min-w-0 space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => onNavigateEntity?.(rel.sourceEntityId)}
              className="font-literary text-sm font-semibold text-[var(--ww-text)] hover:text-[var(--ww-accent)] cursor-pointer"
            >
              {source?.name ?? 'Unknown'}
            </button>
            <span className="text-[var(--ww-text-muted)]">→</span>
            <button
              type="button"
              onClick={() => onNavigateEntity?.(rel.targetEntityId)}
              className="font-literary text-sm font-semibold text-[var(--ww-text)] hover:text-[var(--ww-accent)] cursor-pointer"
            >
              {target?.name ?? 'Unknown'}
            </button>
            {flagInfo && <Badge tone={flagInfo.tone}>{flagInfo.label}</Badge>}
            {rel.label && <Badge tone="neutral">{rel.label}</Badge>}
          </div>
          {rel.notes && <p className="text-[var(--ww-text-muted)]">{rel.notes}</p>}
        </div>

        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => onEdit(rel)}
            title="Edit family link"
            className="rounded-lg p-1.5 text-[var(--ww-text-muted)] hover:bg-[var(--ww-surface-elevated)] hover:text-[var(--ww-text)] cursor-pointer"
          >
            <Pencil className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => onDelete(rel.id)}
            title="Delete family link"
            className="rounded-lg p-1.5 text-[var(--ww-text-muted)] hover:bg-[var(--ww-danger)]/10 hover:text-[var(--ww-danger)] cursor-pointer"
          >
            <Trash2 className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>
    );
  };

  return (
    <div className="space-y-5">
      {onGenerateTree && (
        <div className="flex justify-end">
          <Button size="sm" variant="secondary" onClick={onGenerateTree}>
            <GitFork className="h-3.5 w-3.5 text-[var(--ww-accent)]" /> Generate Tree
          </Button>
        </div>
      )}
      {spouses.length > 0 && (
        <section className="space-y-2">
          <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-[var(--ww-text-muted)]">
            <Heart className="h-3.5 w-3.5 text-[var(--ww-accent)]" />
            <span>Marriages &amp; Unions ({spouses.length})</span>
          </div>
          <div className="space-y-2">{spouses.map(renderCard)}</div>
        </section>
      )}

      {bloodlines.length > 0 && (
        <section className="space-y-2">
          <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-[var(--ww-text-muted)]">
            <Users className="h-3.5 w-3.5 text-[var(--ww-accent)]" />
            <span>Lineage &amp; Kinship ({bloodlines.length})</span>
          </div>
          <div className="space-y-2">{bloodlines.map(renderCard)}</div>
        </section>
      )}
    </div>
  );
}
