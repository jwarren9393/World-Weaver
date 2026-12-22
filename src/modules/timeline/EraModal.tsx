import React, { useEffect, useState } from 'react';
import { Trash2, X } from 'lucide-react';
import { Button } from '../../shared';
import { useWorld } from '../worlds';
import { ERA_COLORS, type CreateEraInput, type EraRecord } from './types';

export interface EraModalProps {
  open: boolean;
  worldId: string;
  branchId: string;
  editing?: EraRecord | null;
  onClose: () => void;
  onSave: (input: CreateEraInput, existingId?: string) => Promise<void>;
  onDelete?: (eraId: string) => Promise<void>;
}

export function EraModal({
  open,
  worldId,
  branchId,
  editing,
  onClose,
  onSave,
  onDelete,
}: EraModalProps): React.JSX.Element | null {
  const { activeSettingPack } = useWorld();
  const [name, setName] = useState('');
  const [startOrder, setStartOrder] = useState(0);
  const [endOrderStr, setEndOrderStr] = useState('');
  const [color, setColor] = useState<string>(ERA_COLORS[0]);
  const [summary, setSummary] = useState('');
  const [saving, setSaving] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);

  useEffect(() => {
    if (!open) return;
    setConfirmDelete(false);
    if (editing) {
      setName(editing.name);
      setStartOrder(editing.startOrder);
      setEndOrderStr(editing.endOrder !== null ? String(editing.endOrder) : '');
      setColor(editing.color);
      setSummary(editing.summary);
    } else {
      setName('');
      setStartOrder(0);
      setEndOrderStr('');
      setColor(ERA_COLORS[0]);
      setSummary('');
    }
  }, [open, editing]);

  if (!open) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    setSaving(true);
    try {
      const endTrimmed = endOrderStr.trim();
      const endOrder = endTrimmed ? Math.round(Number(endTrimmed)) : null;
      await onSave(
        {
          worldId,
          branchId,
          name: name.trim(),
          startOrder: Math.round(startOrder),
          endOrder: endOrder !== null && Number.isFinite(endOrder) ? endOrder : null,
          color,
          summary: summary.trim(),
        },
        editing?.id,
      );
      onClose();
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-label={editing ? 'Edit Era' : 'New Era'}
    >
      <button
        type="button"
        aria-label="Close era dialog"
        onClick={onClose}
        className="fixed inset-0 bg-black/45 backdrop-blur-[1px]"
      />
      <div className="relative z-10 w-full max-w-md overflow-hidden rounded-2xl border border-[var(--ww-border)] bg-[var(--ww-surface)] shadow-2xl">
        <header className="flex items-center justify-between border-b border-[var(--ww-border)] px-5 py-3.5">
          <h2 className="font-literary text-lg font-semibold text-[var(--ww-text)]">
            {editing ? 'Edit Era' : 'New Era'}
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="rounded-lg p-1.5 text-[var(--ww-text-muted)] hover:bg-[var(--ww-surface-elevated)] cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </header>

        <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4 p-5 text-sm">
          <div>
            <label className="mb-1 block text-xs font-medium text-[var(--ww-text-muted)]">
              Era Name
            </label>
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder={activeSettingPack.examples.eraName}
              required
              className="w-full rounded-xl border border-[var(--ww-border)] bg-[var(--ww-surface-elevated)] px-3 py-2 text-xs text-[var(--ww-text)]"
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="mb-1 block text-xs font-medium text-[var(--ww-text-muted)]">
                Start Order
              </label>
              <input
                type="number"
                value={startOrder}
                onChange={(e) => setStartOrder(Number(e.target.value) || 0)}
                className="w-full rounded-xl border border-[var(--ww-border)] bg-[var(--ww-surface-elevated)] px-3 py-2 text-xs text-[var(--ww-text)]"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-[var(--ww-text-muted)]">
                End Order (optional)
              </label>
              <input
                type="number"
                value={endOrderStr}
                onChange={(e) => setEndOrderStr(e.target.value)}
                placeholder="Ongoing"
                className="w-full rounded-xl border border-[var(--ww-border)] bg-[var(--ww-surface-elevated)] px-3 py-2 text-xs text-[var(--ww-text)]"
              />
            </div>
          </div>

          <div>
            <label className="mb-1.5 block text-xs font-medium text-[var(--ww-text-muted)]">
              Color
            </label>
            <div className="flex items-center gap-2">
              {ERA_COLORS.map((hex) => (
                <button
                  key={hex}
                  type="button"
                  aria-label={`Era color ${hex}`}
                  onClick={() => setColor(hex)}
                  style={{ backgroundColor: hex }}
                  className={`h-6 w-6 rounded-full border cursor-pointer ${
                    color === hex
                      ? 'scale-110 border-[var(--ww-text)] ring-2 ring-[var(--ww-accent)]/40'
                      : 'border-white/50'
                  }`}
                />
              ))}
            </div>
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium text-[var(--ww-text-muted)]">
              Summary
            </label>
            <textarea
              rows={2}
              value={summary}
              onChange={(e) => setSummary(e.target.value)}
              placeholder="What defines this epoch?"
              className="w-full rounded-xl border border-[var(--ww-border)] bg-[var(--ww-surface-elevated)] p-2.5 text-xs text-[var(--ww-text)]"
            />
          </div>

          <footer className="flex items-center justify-between border-t border-[var(--ww-border)] pt-3">
            {editing && onDelete ? (
              confirmDelete ? (
                <div className="flex items-center gap-1.5">
                  <Button
                    type="button"
                    size="sm"
                    variant="danger"
                    aria-label={`Confirm delete era ${editing.name}`}
                    onClick={() => {
                      void onDelete(editing.id).then(() => onClose());
                    }}
                  >
                    Confirm Delete
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    aria-label="Cancel delete era"
                    onClick={() => setConfirmDelete(false)}
                  >
                    Cancel
                  </Button>
                </div>
              ) : (
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  aria-label={`Delete era ${editing.name}`}
                  onClick={() => setConfirmDelete(true)}
                >
                  <Trash2 className="h-3.5 w-3.5 text-[var(--ww-danger)]" />
                </Button>
              )
            ) : (
              <span />
            )}
            <div className="flex gap-2">
              <Button type="button" variant="secondary" onClick={onClose}>
                Cancel
              </Button>
              <Button type="submit" disabled={saving}>
                {saving ? 'Saving…' : editing ? 'Save Era' : 'Create Era'}
              </Button>
            </div>
          </footer>
        </form>
      </div>
    </div>
  );
}
