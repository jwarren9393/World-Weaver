import React, { useEffect, useState } from 'react';
import { Trash2, X } from 'lucide-react';
import type { MapRecord } from '../atlas';
import type { EntityRecord } from '../entities';
import { Button } from '../../shared';
import {
  DEFAULT_EVENT_TRACKS,
  type CreateEventInput,
  type EraRecord,
  type EventRecord,
} from './types';

export interface EventModalProps {
  open: boolean;
  worldId: string;
  branchId: string;
  eras: readonly EraRecord[];
  maps: readonly MapRecord[];
  entities: readonly EntityRecord[];
  editing?: EventRecord | null;
  defaultMapId?: string | null;
  defaultEntityId?: string | null;
  onClose: () => void;
  onSave: (input: CreateEventInput, existingId?: string) => Promise<void>;
  onDelete?: (eventId: string) => Promise<void>;
}

function canonicalEntityId(ent: EntityRecord): string {
  return ent.overridesEntityId ?? ent.id;
}

export function EventModal({
  open,
  worldId,
  branchId,
  eras,
  maps,
  entities,
  editing,
  defaultMapId,
  defaultEntityId,
  onClose,
  onSave,
  onDelete,
}: EventModalProps): React.JSX.Element | null {
  const [title, setTitle] = useState('');
  const [dateLabel, setDateLabel] = useState('');
  const [sortOrder, setSortOrder] = useState(0);
  const [endSortOrderStr, setEndSortOrderStr] = useState('');
  const [eraId, setEraId] = useState('');
  const [track, setTrack] = useState('main');
  const [mapId, setMapId] = useState('');
  const [summary, setSummary] = useState('');
  const [body, setBody] = useState('');
  const [participantIds, setParticipantIds] = useState<string[]>([]);
  const [saving, setSaving] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);

  useEffect(() => {
    if (!open) return;
    setConfirmDelete(false);
    if (editing) {
      setTitle(editing.title);
      setDateLabel(editing.dateLabel);
      setSortOrder(editing.sortOrder);
      setEndSortOrderStr(editing.endSortOrder !== null ? String(editing.endSortOrder) : '');
      setEraId(editing.eraId ?? '');
      setTrack(editing.track || 'main');
      setMapId(editing.mapId ?? '');
      setSummary(editing.summary);
      setBody(editing.body);
      setParticipantIds(editing.participantEntityIds);
    } else {
      setTitle('');
      setDateLabel('');
      setSortOrder(0);
      setEndSortOrderStr('');
      setEraId(eras[0] ? (eras[0].overridesEraId ?? eras[0].id) : '');
      setTrack('main');
      setMapId(defaultMapId ?? '');
      setSummary('');
      setBody('');
      setParticipantIds(defaultEntityId ? [defaultEntityId] : []);
    }
  }, [open, editing, eras, defaultMapId, defaultEntityId]);

  if (!open) return null;

  const toggleParticipant = (cid: string) => {
    setParticipantIds((prev) =>
      prev.includes(cid) ? prev.filter((id) => id !== cid) : [...prev, cid],
    );
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) return;
    setSaving(true);
    try {
      const endTrimmed = endSortOrderStr.trim();
      const endSortOrder = endTrimmed ? Math.round(Number(endTrimmed)) : null;
      await onSave(
        {
          worldId,
          branchId,
          eraId: eraId || null,
          track: track.trim() || 'main',
          title: title.trim(),
          dateLabel: dateLabel.trim(),
          sortOrder: Math.round(sortOrder),
          endSortOrder:
            endSortOrder !== null && Number.isFinite(endSortOrder) ? endSortOrder : null,
          mapId: mapId || null,
          summary: summary.trim(),
          body,
          participantEntityIds: participantIds,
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
      aria-label={editing ? 'Edit Event' : 'New Event'}
    >
      <button
        type="button"
        aria-label="Close event dialog"
        onClick={onClose}
        className="fixed inset-0 bg-black/45 backdrop-blur-[1px]"
      />
      <div className="relative z-10 flex max-h-[90dvh] w-full max-w-xl flex-col overflow-hidden rounded-2xl border border-[var(--ww-border)] bg-[var(--ww-surface)] shadow-2xl">
        <header className="flex items-center justify-between border-b border-[var(--ww-border)] px-5 py-3.5">
          <h2 className="font-literary text-lg font-semibold text-[var(--ww-text)]">
            {editing ? 'Edit Event' : 'New Chronicle Event'}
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

        <form onSubmit={(e) => void handleSubmit(e)} className="flex-1 space-y-4 overflow-y-auto p-5 text-sm">
          <div>
            <label className="mb-1 block text-xs font-medium text-[var(--ww-text-muted)]">
              Event Title
            </label>
            <input
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="e.g. Signing of the Silver Accord"
              required
              className="w-full rounded-xl border border-[var(--ww-border)] bg-[var(--ww-surface-elevated)] px-3 py-2 text-xs text-[var(--ww-text)]"
            />
          </div>

          <div className="grid gap-3 sm:grid-cols-3">
            <div>
              <label className="mb-1 block text-xs font-medium text-[var(--ww-text-muted)]">
                In-World Date
              </label>
              <input
                type="text"
                value={dateLabel}
                onChange={(e) => setDateLabel(e.target.value)}
                placeholder="e.g. 14th Bloom, 312"
                className="w-full rounded-xl border border-[var(--ww-border)] bg-[var(--ww-surface-elevated)] px-3 py-1.5 text-xs text-[var(--ww-text)]"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-[var(--ww-text-muted)]">
                Sort Order
              </label>
              <input
                type="number"
                value={sortOrder}
                onChange={(e) => setSortOrder(Number(e.target.value) || 0)}
                className="w-full rounded-xl border border-[var(--ww-border)] bg-[var(--ww-surface-elevated)] px-3 py-1.5 text-xs text-[var(--ww-text)]"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-[var(--ww-text-muted)]">
                End Order (optional)
              </label>
              <input
                type="number"
                value={endSortOrderStr}
                onChange={(e) => setEndSortOrderStr(e.target.value)}
                placeholder="Single moment"
                className="w-full rounded-xl border border-[var(--ww-border)] bg-[var(--ww-surface-elevated)] px-3 py-1.5 text-xs text-[var(--ww-text)]"
              />
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-3">
            <div>
              <label className="mb-1 block text-xs font-medium text-[var(--ww-text-muted)]">
                Era
              </label>
              <select
                value={eraId}
                onChange={(e) => setEraId(e.target.value)}
                className="w-full rounded-xl border border-[var(--ww-border)] bg-[var(--ww-surface-elevated)] px-2.5 py-1.5 text-xs text-[var(--ww-text)]"
              >
                <option value="">No Era</option>
                {eras.map((era) => {
                  const canonicalEraId = era.overridesEraId ?? era.id;
                  return (
                    <option key={era.id} value={canonicalEraId}>
                      {era.name}
                    </option>
                  );
                })}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-[var(--ww-text-muted)]">
                Track / Lane
              </label>
              <input
                type="text"
                list="ww-event-tracks"
                value={track}
                onChange={(e) => setTrack(e.target.value)}
                className="w-full rounded-xl border border-[var(--ww-border)] bg-[var(--ww-surface-elevated)] px-2.5 py-1.5 text-xs text-[var(--ww-text)]"
              />
              <datalist id="ww-event-tracks">
                {DEFAULT_EVENT_TRACKS.map((t) => (
                  <option key={t} value={t} />
                ))}
              </datalist>
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-[var(--ww-text-muted)]">
                Map Location
              </label>
              <select
                value={mapId}
                onChange={(e) => setMapId(e.target.value)}
                className="w-full rounded-xl border border-[var(--ww-border)] bg-[var(--ww-surface-elevated)] px-2.5 py-1.5 text-xs text-[var(--ww-text)]"
              >
                <option value="">Unmapped</option>
                {maps.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.title}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium text-[var(--ww-text-muted)]">
              Summary
            </label>
            <input
              type="text"
              value={summary}
              onChange={(e) => setSummary(e.target.value)}
              placeholder="One-line overview for timeline cards…"
              className="w-full rounded-xl border border-[var(--ww-border)] bg-[var(--ww-surface-elevated)] px-3 py-1.5 text-xs text-[var(--ww-text)]"
            />
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium text-[var(--ww-text-muted)]">
              Chronicle Details
            </label>
            <textarea
              rows={3}
              value={body}
              onChange={(e) => setBody(e.target.value)}
              placeholder="What happened, who was involved, and what changed?"
              className="w-full rounded-xl border border-[var(--ww-border)] bg-[var(--ww-surface-elevated)] p-2.5 text-xs text-[var(--ww-text)]"
            />
          </div>

          {entities.length > 0 && (
            <div>
              <label className="mb-1.5 block text-xs font-medium text-[var(--ww-text-muted)]">
                Participants
              </label>
              <div className="flex max-h-28 flex-wrap gap-1.5 overflow-y-auto rounded-xl border border-[var(--ww-border)] bg-[var(--ww-bg)]/60 p-2.5">
                {entities.map((ent) => {
                  const cid = canonicalEntityId(ent);
                  const active = participantIds.includes(cid);
                  return (
                    <button
                      key={cid}
                      type="button"
                      onClick={() => toggleParticipant(cid)}
                      className={`rounded-lg border px-2 py-1 text-[11px] font-medium transition-colors cursor-pointer ${
                        active
                          ? 'border-[var(--ww-accent)] bg-[var(--ww-accent)] text-[var(--ww-accent-contrast)]'
                          : 'border-[var(--ww-border)] bg-[var(--ww-surface)] text-[var(--ww-text-muted)] hover:text-[var(--ww-text)]'
                      }`}
                    >
                      {ent.name}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          <footer className="flex items-center justify-between border-t border-[var(--ww-border)] pt-3">
            {editing && onDelete ? (
              confirmDelete ? (
                <div className="flex items-center gap-1.5">
                  <Button
                    type="button"
                    size="sm"
                    variant="danger"
                    aria-label={`Confirm delete event ${editing.title}`}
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
                    aria-label="Cancel delete event"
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
                  aria-label={`Delete event ${editing.title}`}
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
                {saving ? 'Saving…' : editing ? 'Save Event' : 'Add Event'}
              </Button>
            </div>
          </footer>
        </form>
      </div>
    </div>
  );
}
