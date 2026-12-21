import React, { useEffect, useMemo, useState } from 'react';
import { Dices, GitFork, X } from 'lucide-react';
import { Button } from '../../shared';
import {
  createRandomSeed,
  type DramaLevel,
  type LineageMode,
} from '../generators';
import type { RelationEntitySummary } from './types';

export interface GenerateLineageOptions {
  mode: LineageMode;
  generations: number;
  size: number;
  dramaLevel: DramaLevel;
  anchorEntityId: string;
  seed: string;
}

export interface GenerateLineageModalProps {
  open: boolean;
  defaultMode: LineageMode;
  entities: readonly RelationEntitySummary[];
  onClose: () => void;
  onGenerate: (options: GenerateLineageOptions) => void;
}

export function GenerateLineageModal({
  open,
  defaultMode,
  entities,
  onClose,
  onGenerate,
}: GenerateLineageModalProps): React.JSX.Element | null {
  const [mode, setMode] = useState<LineageMode>(defaultMode);
  const [generations, setGenerations] = useState<number>(3);
  const [size, setSize] = useState<number>(8);
  const [dramaLevel, setDramaLevel] = useState<DramaLevel>('realistic');
  const [anchorEntityId, setAnchorEntityId] = useState<string>('');
  const [seed, setSeed] = useState(() => createRandomSeed());

  useEffect(() => {
    if (open) {
      setMode(defaultMode);
      setAnchorEntityId('');
    }
  }, [open, defaultMode]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  const anchorCandidates = useMemo(() => {
    if (mode === 'org') {
      return entities.filter((e) => e.entityType === 'faction');
    }
    return entities.filter(
      (e) => e.entityType === 'character' || e.entityType === 'persona',
    );
  }, [entities, mode]);

  if (!open) return null;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    onGenerate({
      mode,
      generations,
      size,
      dramaLevel,
      anchorEntityId,
      seed: seed.trim() || createRandomSeed(),
    });
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Generate Tree"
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
            <GitFork className="h-5 w-5 text-[var(--ww-accent)]" />
            <div>
              <h2 className="font-literary text-lg font-semibold text-[var(--ww-text)]">
                Generate Tree
              </h2>
              <p className="text-xs text-[var(--ww-text-muted)]">
                Draft an offline bloodline or org hierarchy. Review every member before saving.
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

        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={() => {
              setMode('family');
              setAnchorEntityId('');
            }}
            className={`rounded-xl border px-3 py-2 text-xs font-medium transition-colors cursor-pointer ${
              mode === 'family'
                ? 'border-[var(--ww-accent)] bg-[var(--ww-accent)]/15 text-[var(--ww-text)]'
                : 'border-[var(--ww-border)] bg-[var(--ww-bg)] text-[var(--ww-text-muted)] hover:text-[var(--ww-text)]'
            }`}
          >
            Bloodline / Family
          </button>
          <button
            type="button"
            onClick={() => {
              setMode('org');
              setAnchorEntityId('');
            }}
            className={`rounded-xl border px-3 py-2 text-xs font-medium transition-colors cursor-pointer ${
              mode === 'org'
                ? 'border-[var(--ww-accent)] bg-[var(--ww-accent)]/15 text-[var(--ww-text)]'
                : 'border-[var(--ww-border)] bg-[var(--ww-bg)] text-[var(--ww-text-muted)] hover:text-[var(--ww-text)]'
            }`}
          >
            Org Hierarchy
          </button>
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="mb-1 block text-xs font-medium text-[var(--ww-text-muted)]">
              {mode === 'family' ? 'Generations' : 'Tiers'}
            </label>
            <select
              value={generations}
              onChange={(e) => setGenerations(Number(e.target.value))}
              className="w-full rounded-lg border border-[var(--ww-border)] bg-[var(--ww-bg)] px-3 py-1.5 text-sm text-[var(--ww-text)]"
            >
              <option value={2}>2</option>
              <option value={3}>3</option>
              <option value={4}>4</option>
            </select>
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-[var(--ww-text-muted)]">
              Size (Members)
            </label>
            <input
              type="number"
              min={4}
              max={16}
              value={size}
              onChange={(e) =>
                setSize(Math.max(4, Math.min(16, Number(e.target.value) || 8)))
              }
              className="w-full rounded-lg border border-[var(--ww-border)] bg-[var(--ww-bg)] px-3 py-1.5 text-sm text-[var(--ww-text)]"
            />
          </div>
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="mb-1 block text-xs font-medium text-[var(--ww-text-muted)]">
              Drama Level
            </label>
            <select
              value={dramaLevel}
              onChange={(e) => setDramaLevel(e.target.value as DramaLevel)}
              className="w-full rounded-lg border border-[var(--ww-border)] bg-[var(--ww-bg)] px-3 py-1.5 text-sm text-[var(--ww-text)]"
            >
              <option value="harmonious">Harmonious</option>
              <option value="realistic">Realistic</option>
              <option value="cutthroat">Cutthroat</option>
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

        <div>
          <label className="mb-1 block text-xs font-medium text-[var(--ww-text-muted)]">
            {mode === 'family' ? 'Anchor Founder (Optional)' : 'Anchor Faction (Optional)'}
          </label>
          <select
            value={anchorEntityId}
            onChange={(e) => setAnchorEntityId(e.target.value)}
            className="w-full rounded-lg border border-[var(--ww-border)] bg-[var(--ww-bg)] px-3 py-1.5 text-sm text-[var(--ww-text)]"
          >
            <option value="">Draft a new {mode === 'family' ? 'founder' : 'faction'}</option>
            {anchorCandidates.map((ent) => (
              <option key={ent.id} value={ent.overridesEntityId ?? ent.id}>
                {ent.name}
              </option>
            ))}
          </select>
        </div>

        <div className="flex items-center justify-end gap-2 pt-1">
          <Button type="button" variant="ghost" size="sm" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" size="sm">
            <GitFork className="h-3.5 w-3.5" /> Generate
          </Button>
        </div>
      </form>
    </div>
  );
}
