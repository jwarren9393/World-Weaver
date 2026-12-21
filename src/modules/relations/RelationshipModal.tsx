import React, { useEffect, useState } from 'react';
import { Dices, Sparkles, X } from 'lucide-react';
import { Badge, Button } from '../../shared';
import { scoreToSentiment } from './graph';
import {
  BLOODLINE_FLAGS,
  RELATIONSHIP_CATEGORIES,
  type BloodlineFlag,
  type CreateRelationshipInput,
  type RelationEntitySummary,
  type RelationshipCategory,
  type RelationshipRecord,
} from './types';

export interface RelationshipDraft {
  sourceEntityId: string;
  targetEntityId: string;
  category: RelationshipCategory;
  label: string;
  sourceToTargetScore: number;
  targetToSourceScore: number;
  bloodlineFlag: BloodlineFlag | null;
  validFromOrder: number | null;
  validToOrder: number | null;
  notes: string;
  isAiDraft?: boolean;
  isOfflineDraft?: boolean;
}

export interface RelationshipModalProps {
  open: boolean;
  worldId: string;
  branchId: string;
  entities: readonly RelationEntitySummary[];
  editing?: RelationshipRecord | null;
  initialDraft?: RelationshipDraft | null;
  onClose: () => void;
  onSave: (input: CreateRelationshipInput, existingId?: string) => Promise<void>;
}

const CATEGORY_LABELS: Record<RelationshipCategory, string> = {
  diplomacy: 'Diplomacy',
  family: 'Family & Bloodline',
  org: 'Organization / Guild',
  personal: 'Personal',
};

const BLOODLINE_LABELS: Record<BloodlineFlag, string> = {
  bio: 'Biological',
  half: 'Half-blood',
  adopted: 'Adopted',
  spouse: 'Spouse / Marriage',
};

function canonicalId(e: RelationEntitySummary): string {
  return e.overridesEntityId ?? e.id;
}

export function RelationshipModal({
  open,
  worldId,
  branchId,
  entities,
  editing,
  initialDraft,
  onClose,
  onSave,
}: RelationshipModalProps): React.JSX.Element | null {
  const [sourceEntityId, setSourceEntityId] = useState('');
  const [targetEntityId, setTargetEntityId] = useState('');
  const [category, setCategory] = useState<RelationshipCategory>('diplomacy');
  const [label, setLabel] = useState('');
  const [sourceToTargetScore, setSourceToTargetScore] = useState(0);
  const [targetToSourceScore, setTargetToSourceScore] = useState(0);
  const [bloodlineFlag, setBloodlineFlag] = useState<BloodlineFlag | null>(null);
  const [validFromStr, setValidFromStr] = useState('');
  const [validToStr, setValidToStr] = useState('');
  const [notes, setNotes] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setError(null);
    if (editing) {
      setSourceEntityId(editing.sourceEntityId);
      setTargetEntityId(editing.targetEntityId);
      setCategory(editing.category);
      setLabel(editing.label);
      setSourceToTargetScore(editing.sourceToTargetScore);
      setTargetToSourceScore(editing.targetToSourceScore);
      setBloodlineFlag(editing.bloodlineFlag);
      setValidFromStr(editing.validFromOrder !== null ? String(editing.validFromOrder) : '');
      setValidToStr(editing.validToOrder !== null ? String(editing.validToOrder) : '');
      setNotes(editing.notes);
      return;
    }

    if (initialDraft) {
      setSourceEntityId(initialDraft.sourceEntityId);
      setTargetEntityId(initialDraft.targetEntityId);
      setCategory(initialDraft.category);
      setLabel(initialDraft.label);
      setSourceToTargetScore(initialDraft.sourceToTargetScore);
      setTargetToSourceScore(initialDraft.targetToSourceScore);
      setBloodlineFlag(initialDraft.bloodlineFlag);
      setValidFromStr(
        initialDraft.validFromOrder !== null ? String(initialDraft.validFromOrder) : '',
      );
      setValidToStr(initialDraft.validToOrder !== null ? String(initialDraft.validToOrder) : '');
      setNotes(initialDraft.notes);
      return;
    }

    const first = entities[0] ? canonicalId(entities[0]) : '';
    const second = entities[1] ? canonicalId(entities[1]) : '';
    setSourceEntityId(first);
    setTargetEntityId(second);
    setCategory('diplomacy');
    setLabel('');
    setSourceToTargetScore(0);
    setTargetToSourceScore(0);
    setBloodlineFlag(null);
    setValidFromStr('');
    setValidToStr('');
    setNotes('');
  }, [open, editing, initialDraft, entities]);

  if (!open) return null;

  const parseOrder = (raw: string): number | null => {
    const trimmed = raw.trim();
    if (!trimmed) return null;
    const n = Number(trimmed);
    return Number.isFinite(n) ? Math.round(n) : null;
  };

  const sourceEntity = entities.find((e) => canonicalId(e) === sourceEntityId);
  const targetEntity = entities.find((e) => canonicalId(e) === targetEntityId);
  const s2tSentiment = scoreToSentiment(sourceToTargetScore);
  const t2sSentiment = scoreToSentiment(targetToSourceScore);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!sourceEntityId || !targetEntityId) {
      setError('Select both entries to connect.');
      return;
    }
    if (sourceEntityId === targetEntityId) {
      setError('Choose two different entries.');
      return;
    }

    setSaving(true);
    setError(null);
    try {
      await onSave(
        {
          worldId,
          branchId,
          sourceEntityId,
          targetEntityId,
          category,
          label: label.trim(),
          sourceToTargetScore,
          targetToSourceScore,
          bloodlineFlag: category === 'family' ? bloodlineFlag : null,
          validFromOrder: parseOrder(validFromStr),
          validToOrder: parseOrder(validToStr),
          notes: notes.trim(),
        },
        editing?.id,
      );
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save relationship.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-label={editing ? 'Edit Relationship' : 'New Relationship'}
    >
      <button
        type="button"
        aria-label="Close relationship dialog"
        onClick={onClose}
        className="fixed inset-0 bg-black/45 backdrop-blur-[1px]"
      />
      <div className="relative z-10 flex max-h-[90dvh] w-full max-w-xl flex-col overflow-hidden rounded-2xl border border-[var(--ww-border)] bg-[var(--ww-surface)] shadow-2xl">
        <header className="flex items-center justify-between border-b border-[var(--ww-border)] px-5 py-3.5">
          <div>
            <h2 className="font-literary text-lg font-semibold text-[var(--ww-text)]">
              {editing ? 'Edit Relationship' : 'New Relationship'}
            </h2>
            <p className="text-xs text-[var(--ww-text-muted)]">
              Two-way standing, family bloodlines, and faction ties
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="rounded-lg p-1.5 text-[var(--ww-text-muted)] hover:bg-[var(--ww-surface-elevated)] cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </header>

        <form onSubmit={(e) => void handleSubmit(e)} className="flex-1 space-y-4 overflow-y-auto p-5 text-sm">
          {initialDraft?.isAiDraft && !editing && (
            <div className="flex items-center gap-2 rounded-xl border border-[var(--ww-accent)]/40 bg-[var(--ww-accent)]/10 px-3.5 py-2 text-xs text-[var(--ww-text)]">
              <Sparkles className="h-3.5 w-3.5 shrink-0 text-[var(--ww-accent)]" />
              <span>AI Draft — review and adjust before saving to this timeline.</span>
            </div>
          )}

          {initialDraft?.isOfflineDraft && !editing && (
            <div className="flex items-center gap-2 rounded-xl border border-[var(--ww-accent)]/40 bg-[var(--ww-accent)]/10 px-3.5 py-2 text-xs text-[var(--ww-text)]">
              <Dices className="h-3.5 w-3.5 shrink-0 text-[var(--ww-accent)]" />
              <span>Offline Tension Roll — tweak any field or score before saving to this timeline.</span>
            </div>
          )}

          {error && (
            <div className="rounded-xl border border-[var(--ww-danger)]/40 bg-[var(--ww-danger)]/10 px-3.5 py-2 text-xs text-[var(--ww-danger)]">
              {error}
            </div>
          )}

          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-medium text-[var(--ww-text-muted)]">
                First Entry (A)
              </label>
              <select
                value={sourceEntityId}
                onChange={(e) => setSourceEntityId(e.target.value)}
                className="w-full rounded-xl border border-[var(--ww-border)] bg-[var(--ww-surface-elevated)] px-3 py-2 text-xs text-[var(--ww-text)]"
              >
                {entities.map((ent) => (
                  <option key={canonicalId(ent)} value={canonicalId(ent)}>
                    {ent.name} ({ent.entityType})
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-[var(--ww-text-muted)]">
                Second Entry (B)
              </label>
              <select
                value={targetEntityId}
                onChange={(e) => setTargetEntityId(e.target.value)}
                className="w-full rounded-xl border border-[var(--ww-border)] bg-[var(--ww-surface-elevated)] px-3 py-2 text-xs text-[var(--ww-text)]"
              >
                {entities.map((ent) => (
                  <option key={canonicalId(ent)} value={canonicalId(ent)}>
                    {ent.name} ({ent.entityType})
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-medium text-[var(--ww-text-muted)]">
                Category
              </label>
              <select
                value={category}
                onChange={(e) => setCategory(e.target.value as RelationshipCategory)}
                className="w-full rounded-xl border border-[var(--ww-border)] bg-[var(--ww-surface-elevated)] px-3 py-2 text-xs text-[var(--ww-text)]"
              >
                {RELATIONSHIP_CATEGORIES.map((c) => (
                  <option key={c} value={c}>
                    {CATEGORY_LABELS[c]}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-[var(--ww-text-muted)]">
                Role / Label
              </label>
              <input
                type="text"
                value={label}
                onChange={(e) => setLabel(e.target.value)}
                placeholder={
                  category === 'family'
                    ? 'e.g. Parent / Child, Siblings'
                    : category === 'diplomacy'
                      ? 'e.g. Trade Pact, Cold War'
                      : 'e.g. Sworn Liege, Mentor'
                }
                className="w-full rounded-xl border border-[var(--ww-border)] bg-[var(--ww-surface-elevated)] px-3 py-2 text-xs text-[var(--ww-text)]"
              />
            </div>
          </div>

          {category === 'family' && (
            <div>
              <label className="mb-1 block text-xs font-medium text-[var(--ww-text-muted)]">
                Bloodline / Bond
              </label>
              <select
                value={bloodlineFlag ?? ''}
                onChange={(e) =>
                  setBloodlineFlag((e.target.value || null) as BloodlineFlag | null)
                }
                className="w-full rounded-xl border border-[var(--ww-border)] bg-[var(--ww-surface-elevated)] px-3 py-2 text-xs text-[var(--ww-text)]"
              >
                <option value="">Unspecified</option>
                {BLOODLINE_FLAGS.map((flag) => (
                  <option key={flag} value={flag}>
                    {BLOODLINE_LABELS[flag]}
                  </option>
                ))}
              </select>
            </div>
          )}

          {/* Asymmetric two-way scores */}
          <div className="space-y-3 rounded-xl border border-[var(--ww-border)] bg-[var(--ww-bg)]/60 p-3.5">
            <div>
              <div className="mb-1 flex items-center justify-between gap-2 text-xs">
                <span className="font-medium text-[var(--ww-text)]">
                  {sourceEntity?.name ?? 'A'} → {targetEntity?.name ?? 'B'}
                </span>
                <div className="flex items-center gap-1.5">
                  <Badge tone={s2tSentiment.tone}>{s2tSentiment.label}</Badge>
                  <span className="w-10 text-right font-mono font-semibold text-[var(--ww-text)]">
                    {sourceToTargetScore > 0 ? `+${sourceToTargetScore}` : sourceToTargetScore}
                  </span>
                </div>
              </div>
              <input
                type="range"
                min={-100}
                max={100}
                step={5}
                value={sourceToTargetScore}
                onChange={(e) => setSourceToTargetScore(Number(e.target.value))}
                className="w-full accent-[var(--ww-accent)]"
              />
            </div>

            <div>
              <div className="mb-1 flex items-center justify-between gap-2 text-xs">
                <span className="font-medium text-[var(--ww-text)]">
                  {targetEntity?.name ?? 'B'} → {sourceEntity?.name ?? 'A'}
                </span>
                <div className="flex items-center gap-1.5">
                  <Badge tone={t2sSentiment.tone}>{t2sSentiment.label}</Badge>
                  <span className="w-10 text-right font-mono font-semibold text-[var(--ww-text)]">
                    {targetToSourceScore > 0 ? `+${targetToSourceScore}` : targetToSourceScore}
                  </span>
                </div>
              </div>
              <input
                type="range"
                min={-100}
                max={100}
                step={5}
                value={targetToSourceScore}
                onChange={(e) => setTargetToSourceScore(Number(e.target.value))}
                className="w-full accent-[var(--ww-accent)]"
              />
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-medium text-[var(--ww-text-muted)]">
                Valid From (Date Order)
              </label>
              <input
                type="number"
                value={validFromStr}
                onChange={(e) => setValidFromStr(e.target.value)}
                placeholder="Always"
                className="w-full rounded-xl border border-[var(--ww-border)] bg-[var(--ww-surface-elevated)] px-3 py-1.5 text-xs text-[var(--ww-text)]"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-[var(--ww-text-muted)]">
                Valid To (Date Order)
              </label>
              <input
                type="number"
                value={validToStr}
                onChange={(e) => setValidToStr(e.target.value)}
                placeholder="Ongoing"
                className="w-full rounded-xl border border-[var(--ww-border)] bg-[var(--ww-surface-elevated)] px-3 py-1.5 text-xs text-[var(--ww-text)]"
              />
            </div>
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium text-[var(--ww-text-muted)]">
              Notes
            </label>
            <textarea
              rows={2}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="History, grievances, or secret terms…"
              className="w-full rounded-xl border border-[var(--ww-border)] bg-[var(--ww-surface-elevated)] p-2.5 text-xs text-[var(--ww-text)]"
            />
          </div>

          <footer className="flex justify-end gap-2 border-t border-[var(--ww-border)] pt-3">
            <Button type="button" variant="secondary" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" disabled={saving}>
              {saving ? 'Saving…' : editing ? 'Save Changes' : 'Create Relationship'}
            </Button>
          </footer>
        </form>
      </div>
    </div>
  );
}
