import React from 'react';
import { ScrollText } from 'lucide-react';
import { Badge, Card } from '../../shared';

export function ChroniclePage(): React.JSX.Element {
  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <Card elevated className="space-y-4">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl border border-[var(--ww-border)] bg-[var(--ww-bg)] text-[var(--ww-accent)]">
              <ScrollText className="h-5 w-5" />
            </div>
            <div>
              <h2 className="font-literary text-xl font-semibold">The Chronicle</h2>
              <p className="text-sm text-[var(--ww-text-muted)]">
                Eras, parallel tracks, timeline branches, and diplomacy webs
              </p>
            </div>
          </div>
          <Badge tone="accent">Coming in Phase 3</Badge>
        </div>
        <p className="ww-reading-prose text-[var(--ww-text-muted)]">
          Track historical Eras and parallel event lanes, scrub dates to update your Atlas maps, fork alternate what-if timelines without touching Main Canon, and chart asymmetric faction diplomacy and family trees.
        </p>
      </Card>
    </div>
  );
}
