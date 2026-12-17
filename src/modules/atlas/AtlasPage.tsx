import React from 'react';
import { Compass } from 'lucide-react';
import { Badge, Card } from '../../shared';

export function AtlasPage(): React.JSX.Element {
  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <Card elevated className="space-y-4">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl border border-[var(--ww-border)] bg-[var(--ww-bg)] text-[var(--ww-accent)]">
              <Compass className="h-5 w-5" />
            </div>
            <div>
              <h2 className="font-literary text-xl font-semibold">The Atlas</h2>
              <p className="text-sm text-[var(--ww-text-muted)]">
                Interactive maps, nested regions, and stylus cartography
              </p>
            </div>
          </div>
          <Badge tone="accent">Coming in Phase 2</Badge>
        </div>
        <p className="ww-reading-prose text-[var(--ww-text-muted)]">
          This calm cartographic canvas will hold your world maps, nested regional charts, pins linked to Wiki entries, and pressure-sensitive stylus drawings for borders, trade routes, and travel distances.
        </p>
      </Card>
    </div>
  );
}
