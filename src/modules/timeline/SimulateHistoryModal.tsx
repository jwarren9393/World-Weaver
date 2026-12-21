import React, { useEffect, useState } from 'react';
import { Dices, History, X } from 'lucide-react';
import { Button } from '../../shared';
import {
  createRandomSeed,
  type SimIntensity,
} from '../generators';

export interface SimulateHistoryOptions {
  startOrder: number;
  stepYears: number;
  intensity: SimIntensity;
  seed: string;
  seedStarterCastIfEmpty: boolean;
  includeCompetingTruths: boolean;
}

export interface SimulateHistoryModalProps {
  open: boolean;
  defaultStartOrder: number;
  entityCount: number;
  onClose: () => void;
  onRoll: (options: SimulateHistoryOptions) => void;
}

const STEP_CHOICES = [10, 25, 50, 100, 200] as const;

export function SimulateHistoryModal({
  open,
  defaultStartOrder,
  entityCount,
  onClose,
  onRoll,
}: SimulateHistoryModalProps): React.JSX.Element | null {
  const [startOrder, setStartOrder] = useState(defaultStartOrder);
  const [stepYears, setStepYears] = useState<number>(50);
  const [intensity, setIntensity] = useState<SimIntensity>('standard');
  const [seed, setSeed] = useState(() => createRandomSeed());
  const [seedStarterCast, setSeedStarterCast] = useState(entityCount < 2);
  const [includeTruths, setIncludeTruths] = useState(false);

  useEffect(() => {
    if (open) {
      setStartOrder(defaultStartOrder);
      setSeedStarterCast(entityCount < 2);
    }
  }, [open, defaultStartOrder, entityCount]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    onRoll({
      startOrder: Number.isFinite(startOrder) ? Math.round(startOrder) : 0,
      stepYears,
      intensity,
      seed: seed.trim() || createRandomSeed(),
      seedStarterCastIfEmpty: seedStarterCast,
      includeCompetingTruths: includeTruths,
    });
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Simulate History"
    >
      <button
        type="button"
        aria-label="Close modal"
        onClick={onClose}
        className="fixed inset-0 bg-black/45 backdrop-blur-[1px]"
      />
      <form
        onSubmit={handleSubmit}
        className="relative z-10 w-full max-w-md space-y-4 rounded-2xl border border-[var(--ww-border)] bg-[var(--ww-surface)] p-5 shadow-2xl"
      >
        <div className="flex items-start justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <History className="h-5 w-5 text-[var(--ww-accent)]" />
            <div>
              <h2 className="font-literary text-lg font-semibold text-[var(--ww-text)]">
                Advance Time
              </h2>
              <p className="text-xs text-[var(--ww-text-muted)]">
                100% offline causal history simulator. Review every event before saving.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="rounded-lg p-1 text-[var(--ww-text-muted)] hover:bg-[var(--ww-surface-elevated)] hover:text-[var(--ww-text)] cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="mb-1 block text-xs font-medium text-[var(--ww-text-muted)]">
              Start Year / Order
            </label>
            <input
              type="number"
              value={startOrder}
              onChange={(e) => setStartOrder(Number(e.target.value))}
              className="w-full rounded-lg border border-[var(--ww-border)] bg-[var(--ww-bg)] px-3 py-1.5 text-sm text-[var(--ww-text)]"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-[var(--ww-text-muted)]">
              Duration (Years)
            </label>
            <select
              value={stepYears}
              onChange={(e) => setStepYears(Number(e.target.value))}
              className="w-full rounded-lg border border-[var(--ww-border)] bg-[var(--ww-bg)] px-3 py-1.5 text-sm text-[var(--ww-text)]"
            >
              {STEP_CHOICES.map((y) => (
                <option key={y} value={y}>
                  +{y} years
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="mb-1 block text-xs font-medium text-[var(--ww-text-muted)]">
              Intensity
            </label>
            <select
              value={intensity}
              onChange={(e) => setIntensity(e.target.value as SimIntensity)}
              className="w-full rounded-lg border border-[var(--ww-border)] bg-[var(--ww-bg)] px-3 py-1.5 text-sm text-[var(--ww-text)]"
            >
              <option value="calm">Calm</option>
              <option value="standard">Standard</option>
              <option value="volatile">Volatile</option>
            </select>
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-[var(--ww-text-muted)]">
              Seed
            </label>
            <div className="flex gap-1.5">
              <input
                type="text"
                value={seed}
                onChange={(e) => setSeed(e.target.value)}
                className="min-w-0 flex-1 rounded-lg border border-[var(--ww-border)] bg-[var(--ww-bg)] px-2.5 py-1.5 font-mono text-xs text-[var(--ww-text)]"
              />
              <Button
                type="button"
                size="sm"
                variant="secondary"
                onClick={() => setSeed(createRandomSeed())}
                title="Reroll seed"
              >
                <Dices className="h-3.5 w-3.5" />
              </Button>
            </div>
          </div>
        </div>

        <div className="space-y-2 rounded-xl border border-[var(--ww-border)] bg-[var(--ww-bg)]/60 p-3 text-xs">
          <label className="flex cursor-pointer items-center gap-2 text-[var(--ww-text)]">
            <input
              type="checkbox"
              checked={seedStarterCast}
              onChange={(e) => setSeedStarterCast(e.target.checked)}
              className="accent-[var(--ww-accent)]"
            />
            <span>Seed starter cast if empty</span>
          </label>
          <label className="flex cursor-pointer items-center gap-2 text-[var(--ww-text)]">
            <input
              type="checkbox"
              checked={includeTruths}
              onChange={(e) => setIncludeTruths(e.target.checked)}
              className="accent-[var(--ww-accent)]"
            />
            <span>Include Competing Truth perspectives</span>
          </label>
        </div>

        <div className="flex items-center justify-end gap-2 pt-1">
          <Button type="button" variant="ghost" size="sm" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" size="sm">
            <History className="h-3.5 w-3.5" /> Roll History
          </Button>
        </div>
      </form>
    </div>
  );
}
