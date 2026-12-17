import React from 'react';
import { BookOpen } from 'lucide-react';
import { Badge, Card } from '../../shared';

export function WikiPage(): React.JSX.Element {
  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <Card elevated className="space-y-4">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl border border-[var(--ww-border)] bg-[var(--ww-bg)] text-[var(--ww-accent)]">
              <BookOpen className="h-5 w-5" />
            </div>
            <div>
              <h2 className="font-literary text-xl font-semibold">The Wiki</h2>
              <p className="text-sm text-[var(--ww-text-muted)]">
                Characters, locations, factions, competing perspectives, and AI Wands
              </p>
            </div>
          </div>
          <Badge tone="accent">Coming in Phase 1</Badge>
        </div>
        <p className="ww-reading-prose text-[var(--ww-text-muted)]">
          Create and link every piece of your world with instant [[wikilinks]], record conflicting regional beliefs alongside objective truth, import/export SillyTavern &amp; Anima cards, and brainstorm with the Universal AI Wand.
        </p>
      </Card>
    </div>
  );
}
