import React from 'react';
import { Feather } from 'lucide-react';
import { Badge, Card } from '../../shared';

export function PlayPage(): React.JSX.Element {
  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <Card elevated className="space-y-4">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl border border-[var(--ww-border)] bg-[var(--ww-bg)] text-[var(--ww-accent)]">
              <Feather className="h-5 w-5" />
            </div>
            <div>
              <h2 className="font-literary text-xl font-semibold">Live Play</h2>
              <p className="text-sm text-[var(--ww-text-muted)]">
                Drop-in narrative roleplay powered by Living Memory v2
              </p>
            </div>
          </div>
          <Badge tone="accent">Coming in Phase 4</Badge>
        </div>
        <p className="ww-reading-prose text-[var(--ww-text-muted)]">
          Pick any map pin and timeline moment to drop straight into a clean, focused story session. Living Memory tracks evolving facts, and anything that changes can be sent back to your world through reviewable Canon Proposals.
        </p>
      </Card>
    </div>
  );
}
