import React, { useEffect, useRef, useState } from 'react';
import { Sparkles, Wand2, X } from 'lucide-react';
import { nanoGptClient } from '../../core/ai';
import { Button, type ProposalItem } from '../../shared';
import type { WandEntitySnapshot, WandMode } from './types';
import { generateWandProposals } from './wandService';

export interface EntityTypeOption {
  value: string;
  label: string;
  fieldKeys: string[];
}

export interface WandModalProps {
  open: boolean;
  worldName: string;
  worldSpine: string;
  genreTone: string;
  branchName?: string;
  branchSummary?: string;
  entityTypes: EntityTypeOption[];
  entities: WandEntitySnapshot[];
  activeEntity: WandEntitySnapshot | null;
  initialMode?: WandMode;
  onClose: () => void;
  onProposalsReady: (items: ProposalItem[]) => void;
}

export function WandModal({
  open,
  worldName,
  worldSpine,
  genreTone,
  branchName,
  branchSummary,
  entityTypes,
  entities,
  activeEntity,
  initialMode = 'create',
  onClose,
  onProposalsReady,
}: WandModalProps): React.JSX.Element | null {
  const [mode, setMode] = useState<WandMode>(initialMode);
  const [targetType, setTargetType] = useState<string>('character');
  const [sourceId, setSourceId] = useState<string>('');
  const [instruction, setInstruction] = useState('');
  const [streamingText, setStreamingText] = useState('');
  const [running, setRunning] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const wasOpenRef = useRef(false);

  useEffect(() => {
    const wasOpen = wasOpenRef.current;
    wasOpenRef.current = open;
    if (!open || wasOpen) return;
    setError(null);
    setStreamingText('');
    setInstruction('');
    const resolvedMode =
      initialMode === 'edit' && !activeEntity ? 'create' : initialMode;
    setMode(resolvedMode);
    if (activeEntity) {
      setSourceId(activeEntity.id);
      setTargetType(activeEntity.entityType);
    } else if (entities[0]) {
      setSourceId(entities[0].id);
    }
  }, [open, initialMode, activeEntity, entities]);

  if (!open) return null;

  const sourceEntity =
    mode === 'edit'
      ? activeEntity
      : mode === 'base_on'
        ? (entities.find((e) => e.id === sourceId) ?? null)
        : null;

  const selectedTypeObj =
    entityTypes.find((t) => t.value === (mode === 'edit' && sourceEntity ? sourceEntity.entityType : targetType)) ??
    entityTypes[0];

  const handleRun = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!instruction.trim()) {
      setError('Tell the Wand what you want to create or change.');
      return;
    }
    if ((mode === 'edit' || mode === 'base_on') && !sourceEntity) {
      setError('Please choose an existing entry first.');
      return;
    }

    setRunning(true);
    setError(null);
    setStreamingText('');

    try {
      const proposals = await generateWandProposals(
        {
          mode,
          worldName,
          worldSpine,
          genreTone,
          branchName,
          branchSummary,
          targetEntityType: selectedTypeObj?.value ?? 'character',
          targetFieldKeys: selectedTypeObj?.fieldKeys ?? [],
          instruction,
          sourceEntity,
        },
        (acc) => setStreamingText(acc),
      );
      onProposalsReady(proposals);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Wand generation failed.');
    } finally {
      setRunning(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Universal AI Wand"
    >
      <button
        type="button"
        aria-label="Close AI Wand"
        onClick={() => {
          nanoGptClient.cancelActiveStream();
          onClose();
        }}
        className="fixed inset-0 bg-black/45 backdrop-blur-[1px]"
      />
      <div className="relative z-10 flex max-h-[90dvh] w-full max-w-xl flex-col overflow-hidden rounded-2xl border border-[var(--ww-border)] bg-[var(--ww-surface)] shadow-2xl">
        <header className="flex items-center justify-between border-b border-[var(--ww-border)] px-6 py-4">
          <div className="flex items-center gap-2.5">
            <Wand2 className="h-5 w-5 text-[var(--ww-accent)]" />
            <div>
              <h2 className="font-literary text-lg font-semibold">Universal AI Wand</h2>
              <p className="text-xs text-[var(--ww-text-muted)]">
                Drafts go to a reviewable Proposal Sheet before saving
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => {
              nanoGptClient.cancelActiveStream();
              onClose();
            }}
            aria-label="Close"
            className="rounded-lg p-1.5 text-[var(--ww-text-muted)] hover:bg-[var(--ww-surface-elevated)] cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </header>

        <form onSubmit={(e) => void handleRun(e)} className="flex-1 space-y-4 overflow-y-auto p-6">
          {error && (
            <div className="rounded-xl border border-[var(--ww-danger)]/40 bg-[var(--ww-danger)]/10 px-4 py-2.5 text-sm text-[var(--ww-danger)]">
              {error}
            </div>
          )}

          {/* Mode tabs */}
          <div className="grid grid-cols-3 gap-2 rounded-xl border border-[var(--ww-border)] bg-[var(--ww-bg)] p-1">
            {(
              [
                { id: 'create', label: 'Create New' },
                { id: 'edit', label: 'Edit Current', disabled: !activeEntity },
                { id: 'base_on', label: 'Base On…', disabled: entities.length === 0 },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                disabled={'disabled' in tab ? tab.disabled : false}
                onClick={() => setMode(tab.id)}
                className={`rounded-lg px-3 py-1.5 text-xs font-medium transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed ${
                  mode === tab.id
                    ? 'bg-[var(--ww-accent)] text-[var(--ww-accent-contrast)]'
                    : 'text-[var(--ww-text-muted)] hover:text-[var(--ww-text)]'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          {mode !== 'edit' && (
            <div>
              <label className="mb-1 block text-xs font-medium text-[var(--ww-text-muted)]">
                Entry Type to Create
              </label>
              <select
                value={targetType}
                onChange={(e) => setTargetType(e.target.value)}
                className="w-full rounded-xl border border-[var(--ww-border)] bg-[var(--ww-surface-elevated)] px-3 py-2 text-sm text-[var(--ww-text)]"
              >
                {entityTypes.map((t) => (
                  <option key={t.value} value={t.value}>
                    {t.label}
                  </option>
                ))}
              </select>
            </div>
          )}

          {mode === 'base_on' && (
            <div>
              <label className="mb-1 block text-xs font-medium text-[var(--ww-text-muted)]">
                Inspire / Base On Entry
              </label>
              <select
                value={sourceId}
                onChange={(e) => setSourceId(e.target.value)}
                className="w-full rounded-xl border border-[var(--ww-border)] bg-[var(--ww-surface-elevated)] px-3 py-2 text-sm text-[var(--ww-text)]"
              >
                {entities.map((ent) => (
                  <option key={ent.id} value={ent.id}>
                    {ent.name} ({ent.entityType})
                  </option>
                ))}
              </select>
            </div>
          )}

          {mode === 'edit' && activeEntity && (
            <div className="rounded-xl border border-[var(--ww-border)] bg-[var(--ww-bg)]/60 px-3.5 py-2.5 text-xs text-[var(--ww-text-muted)]">
              Editing: <span className="font-semibold text-[var(--ww-text)]">{activeEntity.name}</span> ({activeEntity.entityType})
            </div>
          )}

          <div>
            <label className="mb-1.5 block text-xs font-medium text-[var(--ww-text-muted)]">
              What should the Wand weave?
            </label>
            <textarea
              rows={3}
              value={instruction}
              onChange={(e) => setInstruction(e.target.value)}
              placeholder={
                mode === 'edit'
                  ? 'e.g. Deepen their backstory with a secret tie to the Sunken Guild, and sharpen their voice.'
                  : mode === 'base_on'
                    ? 'e.g. Create a rival faction that broke away from them a century ago.'
                    : 'e.g. A weathered lighthouse keeper who trades bottled fog for forgotten memories.'
              }
              className="w-full rounded-xl border border-[var(--ww-border)] bg-[var(--ww-surface-elevated)] p-3 text-sm text-[var(--ww-text)] focus:border-[var(--ww-accent)] focus:outline-none"
            />
          </div>

          {running && streamingText && (
            <div className="max-h-36 overflow-y-auto rounded-xl border border-[var(--ww-border)] bg-[var(--ww-bg)] p-3 font-mono text-xs text-[var(--ww-text-muted)]">
              {streamingText}
            </div>
          )}

          <footer className="flex items-center justify-end gap-2 border-t border-[var(--ww-border)] pt-4">
            <Button
              type="button"
              variant="secondary"
              onClick={() => {
                nanoGptClient.cancelActiveStream();
                onClose();
              }}
            >
              Cancel
            </Button>
            <Button type="submit" disabled={running}>
              <Sparkles className="h-4 w-4" /> {running ? 'Weaving…' : 'Draft Proposal'}
            </Button>
          </footer>
        </form>
      </div>
    </div>
  );
}
