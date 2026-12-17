import React, { useMemo, useState } from 'react';
import { Plus } from 'lucide-react';
import { ENTITY_TYPE_LABELS } from './templates';
import type { EntityRecord } from './types';
import { parseWikiLinks } from './wikilinks';

export interface WikiTextRendererProps {
  text: string;
  entities: EntityRecord[];
  onSelectEntity: (entityId: string) => void;
  onCreateStub: (name: string) => Promise<void>;
  className?: string;
}

export function WikiTextRenderer({
  text,
  entities,
  onSelectEntity,
  onCreateStub,
  className = '',
}: WikiTextRendererProps): React.JSX.Element {
  const [hoveredTarget, setHoveredTarget] = useState<string | null>(null);
  const [creatingName, setCreatingName] = useState<string | null>(null);

  const entityLookup = useMemo(() => {
    const map = new Map<string, EntityRecord>();
    for (const ent of entities) {
      map.set(ent.name.trim().toLowerCase(), ent);
      for (const alias of ent.aliases) {
        const key = alias.trim().toLowerCase();
        if (key && !map.has(key)) map.set(key, ent);
      }
    }
    return map;
  }, [entities]);

  const segments = useMemo(() => parseWikiLinks(text), [text]);

  if (!text.trim()) {
    return <p className="text-sm italic text-[var(--ww-text-muted)]">No content yet.</p>;
  }

  return (
    <div className={`ww-reading-prose whitespace-pre-wrap ${className}`}>
      {segments.map((seg, idx) => {
        if (seg.type === 'text') {
          return <React.Fragment key={idx}>{seg.value}</React.Fragment>;
        }

        const matched = entityLookup.get(seg.target.toLowerCase());
        const key = `${idx}-${seg.target}`;

        if (matched) {
          return (
            <span
              key={key}
              className="relative inline-block"
              onMouseEnter={() => setHoveredTarget(key)}
              onMouseLeave={() => setHoveredTarget(null)}
            >
              <button
                type="button"
                onClick={() => onSelectEntity(matched.id)}
                className="inline rounded px-1 py-0.5 font-medium text-[var(--ww-accent)] underline decoration-[var(--ww-accent)]/40 underline-offset-2 hover:bg-[var(--ww-accent)]/10 cursor-pointer"
              >
                {seg.display}
              </button>
              {hoveredTarget === key && (
                <span
                  role="tooltip"
                  className="pointer-events-none absolute bottom-full left-0 z-30 mb-1.5 block w-64 rounded-xl border border-[var(--ww-border)] bg-[var(--ww-surface)] p-3 text-left shadow-xl"
                >
                  <span className="flex items-center justify-between gap-2 text-xs">
                    <span className="font-literary font-semibold text-[var(--ww-text)]">
                      {matched.name}
                    </span>
                    <span className="rounded bg-[var(--ww-surface-elevated)] px-1.5 py-0.5 text-[10px] uppercase tracking-wide text-[var(--ww-text-muted)]">
                      {ENTITY_TYPE_LABELS[matched.entityType]} · {matched.status}
                    </span>
                  </span>
                  <span className="mt-1 block text-xs leading-snug text-[var(--ww-text-muted)]">
                    {matched.summary || 'No summary yet.'}
                  </span>
                </span>
              )}
            </span>
          );
        }

        return (
          <button
            key={key}
            type="button"
            disabled={creatingName === seg.target}
            onClick={() => {
              setCreatingName(seg.target);
              void onCreateStub(seg.target).finally(() => setCreatingName(null));
            }}
            title={`Create stub entry "${seg.target}"`}
            className="inline-flex items-center gap-0.5 rounded border border-dashed border-[var(--ww-border)] px-1.5 py-0.5 text-xs font-medium text-[var(--ww-text-muted)] hover:border-[var(--ww-accent)] hover:text-[var(--ww-accent)] cursor-pointer"
          >
            <Plus className="h-3 w-3" />
            <span>{seg.display}</span>
          </button>
        );
      })}
    </div>
  );
}
