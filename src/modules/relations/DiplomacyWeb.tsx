import React, { useMemo, useState } from 'react';
import { GitFork, Pencil, Trash2 } from 'lucide-react';
import { Badge, Button } from '../../shared';
import { computeCircularLayout, scoreToSentiment } from './graph';
import type { RelationEntitySummary, RelationshipRecord } from './types';

export interface DiplomacyWebProps {
  entities: readonly RelationEntitySummary[];
  relationships: readonly RelationshipRecord[];
  onEdit: (rel: RelationshipRecord) => void;
  onDelete: (relId: string) => void;
  onNavigateEntity?: (entityId: string) => void;
  onGenerateTree?: () => void;
}

const SVG_WIDTH = 640;
const SVG_HEIGHT = 400;

function curvePath(
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  offset: number,
): string {
  const mx = (x1 + x2) / 2;
  const my = (y1 + y2) / 2;
  const dx = x2 - x1;
  const dy = y2 - y1;
  const len = Math.hypot(dx, dy) || 1;
  const nx = -dy / len;
  const ny = dx / len;
  return `M ${x1.toFixed(1)} ${y1.toFixed(1)} Q ${(mx + nx * offset).toFixed(1)} ${(my + ny * offset).toFixed(1)} ${x2.toFixed(1)} ${y2.toFixed(1)}`;
}

export function DiplomacyWeb({
  entities,
  relationships,
  onEdit,
  onDelete,
  onNavigateEntity,
  onGenerateTree,
}: DiplomacyWebProps): React.JSX.Element {
  const [focusedEntityId, setFocusedEntityId] = useState<string | null>(null);

  const entityMap = useMemo(() => {
    const map = new Map<string, RelationEntitySummary>();
    for (const ent of entities) {
      map.set(ent.overridesEntityId ?? ent.id, ent);
      map.set(ent.id, ent);
    }
    return map;
  }, [entities]);

  const validRelationships = useMemo(
    () =>
      relationships.filter(
        (rel) => entityMap.has(rel.sourceEntityId) && entityMap.has(rel.targetEntityId),
      ),
    [relationships, entityMap],
  );

  const nodeIds = useMemo(() => {
    const set = new Set<string>();
    for (const rel of validRelationships) {
      const srcEnt = entityMap.get(rel.sourceEntityId);
      const tgtEnt = entityMap.get(rel.targetEntityId);
      if (srcEnt) set.add(srcEnt.overridesEntityId ?? srcEnt.id);
      if (tgtEnt) set.add(tgtEnt.overridesEntityId ?? tgtEnt.id);
    }
    return Array.from(set);
  }, [validRelationships, entityMap]);

  const effectiveFocusedId =
    focusedEntityId && nodeIds.includes(focusedEntityId) ? focusedEntityId : null;

  const positions = useMemo(
    () => computeCircularLayout(nodeIds, SVG_WIDTH, SVG_HEIGHT, 64),
    [nodeIds],
  );

  const visibleRelationships = useMemo(() => {
    if (!effectiveFocusedId) return validRelationships;
    return validRelationships.filter((r) => {
      const s = entityMap.get(r.sourceEntityId);
      const t = entityMap.get(r.targetEntityId);
      const sId = s ? (s.overridesEntityId ?? s.id) : r.sourceEntityId;
      const tId = t ? (t.overridesEntityId ?? t.id) : r.targetEntityId;
      return sId === effectiveFocusedId || tId === effectiveFocusedId;
    });
  }, [validRelationships, effectiveFocusedId, entityMap]);

  if (validRelationships.length === 0) {
    return (
      <div className="space-y-3 rounded-2xl border border-dashed border-[var(--ww-border)] p-8 text-center text-sm text-[var(--ww-text-muted)]">
        <p>No relationships in this view yet. Add a link to map alliances, rivalries, and loyalties.</p>
        {onGenerateTree && (
          <Button size="sm" variant="secondary" onClick={onGenerateTree}>
            <GitFork className="h-3.5 w-3.5 text-[var(--ww-accent)]" /> Generate Tree
          </Button>
        )}
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {/* Interactive SVG Diplomacy Graph */}
      <div className="overflow-hidden rounded-2xl border border-[var(--ww-border)] bg-[var(--ww-surface)] p-3">
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--ww-text-muted)]">
          <span>Click a node to focus its connections.</span>
          <div className="flex items-center gap-2">
            {effectiveFocusedId && (
              <button
                type="button"
                onClick={() => setFocusedEntityId(null)}
                className="font-medium text-[var(--ww-accent)] hover:underline cursor-pointer"
              >
                Show all ({nodeIds.length})
              </button>
            )}
            {onGenerateTree && (
              <Button size="sm" variant="secondary" onClick={onGenerateTree}>
                <GitFork className="h-3.5 w-3.5 text-[var(--ww-accent)]" /> Generate Tree
              </Button>
            )}
          </div>
        </div>

        <svg
          viewBox={`0 0 ${SVG_WIDTH} ${SVG_HEIGHT}`}
          className="h-72 w-full select-none sm:h-80"
          role="img"
          aria-label="Diplomacy and relationship web"
        >
          {/* Directional edges */}
          {validRelationships.map((rel) => {
            const sEnt = entityMap.get(rel.sourceEntityId);
            const tEnt = entityMap.get(rel.targetEntityId);
            const sId = sEnt ? (sEnt.overridesEntityId ?? sEnt.id) : rel.sourceEntityId;
            const tId = tEnt ? (tEnt.overridesEntityId ?? tEnt.id) : rel.targetEntityId;
            const p1 = positions.get(sId);
            const p2 = positions.get(tId);
            if (!p1 || !p2) return null;

            const isHighlighted =
              !effectiveFocusedId ||
              sId === effectiveFocusedId ||
              tId === effectiveFocusedId;
            const opacity = isHighlighted ? 0.85 : 0.16;
            const s2t = scoreToSentiment(rel.sourceToTargetScore);
            const t2s = scoreToSentiment(rel.targetToSourceScore);

            return (
              <g key={rel.id} opacity={opacity}>
                <path
                  d={curvePath(p1.x, p1.y, p2.x, p2.y, 14)}
                  fill="none"
                  stroke={s2t.color}
                  strokeWidth={2}
                />
                <path
                  d={curvePath(p2.x, p2.y, p1.x, p1.y, 14)}
                  fill="none"
                  stroke={t2s.color}
                  strokeWidth={2}
                  strokeDasharray="4 3"
                />
              </g>
            );
          })}

          {/* Nodes */}
          {nodeIds.map((id) => {
            const pos = positions.get(id);
            if (!pos) return null;
            const ent = entityMap.get(id);
            const isSelected = effectiveFocusedId === id;
            const label = ent?.name ?? 'Unknown';
            const shortLabel = label.length > 16 ? `${label.slice(0, 15)}…` : label;

            return (
              <g
                key={id}
                transform={`translate(${pos.x.toFixed(1)}, ${pos.y.toFixed(1)})`}
                onClick={() => setFocusedEntityId((prev) => (prev === id ? null : id))}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    setFocusedEntityId((prev) => (prev === id ? null : id));
                  }
                }}
                role="button"
                tabIndex={0}
                aria-label={`Focus ${label}`}
                aria-pressed={isSelected}
                className="cursor-pointer focus:outline-none"
              >
                <circle
                  r={isSelected ? 22 : 18}
                  fill="var(--ww-surface-elevated)"
                  stroke={isSelected ? 'var(--ww-accent)' : 'var(--ww-border)'}
                  strokeWidth={isSelected ? 3 : 2}
                />
                <text
                  y={4}
                  textAnchor="middle"
                  fontSize="11"
                  fontWeight="600"
                  fill="var(--ww-text)"
                >
                  {label.slice(0, 2).toUpperCase()}
                </text>
                <text
                  y={32}
                  textAnchor="middle"
                  fontSize="11"
                  fill="var(--ww-text)"
                >
                  {shortLabel}
                </text>
              </g>
            );
          })}
        </svg>
      </div>

      {/* Relationship List */}
      <div className="space-y-2">
        {visibleRelationships.map((rel) => {
          const source = entityMap.get(rel.sourceEntityId);
          const target = entityMap.get(rel.targetEntityId);
          const s2t = scoreToSentiment(rel.sourceToTargetScore);
          const t2s = scoreToSentiment(rel.targetToSourceScore);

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
                  <span className="text-[var(--ww-text-muted)]">↔</span>
                  <button
                    type="button"
                    onClick={() => onNavigateEntity?.(rel.targetEntityId)}
                    className="font-literary text-sm font-semibold text-[var(--ww-text)] hover:text-[var(--ww-accent)] cursor-pointer"
                  >
                    {target?.name ?? 'Unknown'}
                  </button>
                  {rel.label && <Badge tone="accent">{rel.label}</Badge>}
                  <Badge tone="neutral">{rel.category}</Badge>
                </div>
                <div className="flex flex-wrap items-center gap-2 text-[11px]">
                  <Badge tone={s2t.tone}>
                    → {rel.sourceToTargetScore > 0 ? `+${rel.sourceToTargetScore}` : rel.sourceToTargetScore}
                  </Badge>
                  <Badge tone={t2s.tone}>
                    ← {rel.targetToSourceScore > 0 ? `+${rel.targetToSourceScore}` : rel.targetToSourceScore}
                  </Badge>
                  {rel.notes && (
                    <span className="truncate text-[var(--ww-text-muted)]">{rel.notes}</span>
                  )}
                </div>
              </div>

              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => onEdit(rel)}
                  title="Edit relationship"
                  className="rounded-lg p-1.5 text-[var(--ww-text-muted)] hover:bg-[var(--ww-surface-elevated)] hover:text-[var(--ww-text)] cursor-pointer"
                >
                  <Pencil className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => onDelete(rel.id)}
                  title="Delete relationship"
                  className="rounded-lg p-1.5 text-[var(--ww-text-muted)] hover:bg-[var(--ww-danger)]/10 hover:text-[var(--ww-danger)] cursor-pointer"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
