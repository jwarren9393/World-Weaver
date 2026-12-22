import React, { useEffect, useMemo, useState } from 'react';
import { Feather, X } from 'lucide-react';
import { Button } from '../../shared';
import { listMapPins, type MapPinRecord, type MapRecord } from '../atlas';
import type { EntityRecord } from '../entities';
import type { EraRecord } from '../timeline';
import { useWorld } from '../worlds';
import { SCENE_MOOD_LABELS, SCENE_MOODS, type SceneMood } from './types';

export interface DropInDraft {
  title: string;
  anchorMapId: string | null;
  anchorPinId: string | null;
  anchorDateOrder: number | null;
  personaEntityId: string | null;
  castEntityIds: string[];
  sceneMood: SceneMood;
  openingPremise: string;
}

export interface DropInModalProps {
  open: boolean;
  branchId: string;
  branchName: string;
  maps: readonly MapRecord[];
  eras: readonly EraRecord[];
  entities: readonly EntityRecord[];
  initialMapId?: string | null;
  initialPinId?: string | null;
  initialEntityId?: string | null;
  initialDateOrder?: number | null;
  onClose: () => void;
  onCreate: (draft: DropInDraft) => Promise<void>;
}

export function DropInModal({
  open,
  branchId,
  branchName,
  maps,
  eras,
  entities,
  initialMapId = null,
  initialPinId = null,
  initialEntityId = null,
  initialDateOrder = null,
  onClose,
  onCreate,
}: DropInModalProps): React.JSX.Element | null {
  const { activeSettingPack } = useWorld();
  const [title, setTitle] = useState('');
  const [mapId, setMapId] = useState<string>('');
  const [pins, setPins] = useState<MapPinRecord[]>([]);
  const [pinId, setPinId] = useState<string>('');
  const [dateStr, setDateStr] = useState<string>('');
  const [personaId, setPersonaId] = useState<string>('');
  const [castIds, setCastIds] = useState<string[]>([]);
  const [sceneMood, setSceneMood] = useState<SceneMood>('balanced');
  const [openingPremise, setOpeningPremise] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const personaChoices = useMemo(
    () =>
      entities.filter(
        (e) => e.isPlayerPersona || e.entityType === 'persona' || e.entityType === 'character',
      ),
    [entities],
  );

  const castChoices = useMemo(
    () => entities.filter((e) => e.entityType === 'character' || e.entityType === 'faction'),
    [entities],
  );

  useEffect(() => {
    if (!open) return;
    setTitle('');
    setMapId(initialMapId ?? '');
    setPinId(initialPinId ?? '');
    setDateStr(initialDateOrder !== null ? String(initialDateOrder) : '');
    const defaultPersona = entities.find((e) => e.isPlayerPersona);
    const defaultPersonaId = defaultPersona ? (defaultPersona.overridesEntityId ?? defaultPersona.id) : '';
    setPersonaId(defaultPersonaId);
    if (initialEntityId) {
      const target = entities.find(
        (e) => e.id === initialEntityId || e.overridesEntityId === initialEntityId,
      );
      if (target) {
        const canonicalId = target.overridesEntityId ?? target.id;
        if (target.entityType === 'character' || target.entityType === 'faction') {
          setCastIds(canonicalId === defaultPersonaId ? [] : [canonicalId]);
        } else {
          setCastIds([]);
        }
        setTitle((prev) => prev || `Scene at ${target.name}`);
      } else {
        setCastIds([]);
      }
    } else {
      setCastIds([]);
    }
    setSceneMood('balanced');
    setOpeningPremise('');
  }, [open, initialMapId, initialPinId, initialEntityId, initialDateOrder, entities]);

  useEffect(() => {
    if (!open || !mapId) {
      setPins([]);
      return;
    }
    let cancelled = false;
    void listMapPins(mapId, branchId).then((loaded) => {
      if (cancelled) return;
      setPins(loaded);
      if (initialPinId) {
        const matched = loaded.find(
          (p) => p.id === initialPinId || p.overridesPinId === initialPinId,
        );
        if (matched) {
          setPinId(matched.id);
          setTitle((prev) => prev || (matched.label ? `Scene at ${matched.label}` : 'Drop-In Scene'));
          return;
        }
      }
      if (initialEntityId) {
        const matchedByEntity = loaded.find((p) => p.entityId === initialEntityId);
        if (matchedByEntity) {
          setPinId(matchedByEntity.id);
          setTitle(
            (prev) =>
              prev || (matchedByEntity.label ? `Scene at ${matchedByEntity.label}` : 'Drop-In Scene'),
          );
        }
      }
    });
    return () => {
      cancelled = true;
    };
  }, [open, mapId, branchId, initialPinId, initialEntityId]);

  if (!open) return null;

  const toggleCast = (id: string) => {
    setCastIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    try {
      const parsedDate =
        dateStr.trim() !== '' && Number.isFinite(Number(dateStr))
          ? Math.round(Number(dateStr))
          : null;
      const chosenPin = pins.find((p) => p.id === pinId);
      const fallbackTitle = chosenPin?.label
        ? `Scene at ${chosenPin.label}`
        : 'Untitled Scene';

      await onCreate({
        title: title.trim() || fallbackTitle,
        anchorMapId: mapId || null,
        anchorPinId: pinId || null,
        anchorDateOrder: parsedDate,
        personaEntityId: personaId || null,
        castEntityIds: castIds,
        sceneMood,
        openingPremise: openingPremise.trim(),
      });
      onClose();
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-label="New Drop-In Play Session"
    >
      <button
        type="button"
        aria-label="Close modal"
        onClick={onClose}
        className="fixed inset-0 bg-black/45 backdrop-blur-[1px]"
      />
      <div className="relative z-10 flex max-h-[90dvh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-[var(--ww-border)] bg-[var(--ww-surface)] shadow-2xl">
        <header className="flex items-center justify-between border-b border-[var(--ww-border)] px-6 py-4">
          <div className="flex items-center gap-2.5">
            <Feather className="h-5 w-5 text-[var(--ww-accent)]" />
            <div>
              <h2 className="font-literary text-lg font-semibold text-[var(--ww-text)]">
                Drop-In Scene Slicer
              </h2>
              <p className="text-xs text-[var(--ww-text-muted)]">
                Slice your world by Branch ({branchName}), Place, and Time.
              </p>
            </div>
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

        <form
          onSubmit={(e) => void handleSubmit(e)}
          className="flex-1 space-y-4 overflow-y-auto p-6 text-sm"
        >
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-medium text-[var(--ww-text-muted)]">
                Scene Title
              </label>
              <input
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder={activeSettingPack.examples.sessionTitle}
                className="w-full rounded-xl border border-[var(--ww-border)] bg-[var(--ww-bg)] px-3 py-2 text-sm text-[var(--ww-text)] focus:border-[var(--ww-accent)] focus:outline-none"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-[var(--ww-text-muted)]">
                Scene Mood
              </label>
              <select
                value={sceneMood}
                onChange={(e) => setSceneMood(e.target.value as SceneMood)}
                className="w-full rounded-xl border border-[var(--ww-border)] bg-[var(--ww-bg)] px-3 py-2 text-sm text-[var(--ww-text)] focus:border-[var(--ww-accent)] focus:outline-none"
              >
                {SCENE_MOODS.map((m) => (
                  <option key={m} value={m}>
                    {SCENE_MOOD_LABELS[m]}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Space: Map + Pin */}
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-medium text-[var(--ww-text-muted)]">
                Anchor Map (Optional)
              </label>
              <select
                value={mapId}
                onChange={(e) => {
                  setMapId(e.target.value);
                  setPinId('');
                }}
                className="w-full rounded-xl border border-[var(--ww-border)] bg-[var(--ww-bg)] px-3 py-2 text-sm text-[var(--ww-text)] focus:border-[var(--ww-accent)] focus:outline-none"
              >
                <option value="">No map anchor</option>
                {maps.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.title}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-[var(--ww-text-muted)]">
                Anchor Pin (Optional)
              </label>
              <select
                value={pinId}
                disabled={!mapId}
                onChange={(e) => setPinId(e.target.value)}
                className="w-full rounded-xl border border-[var(--ww-border)] bg-[var(--ww-bg)] px-3 py-2 text-sm text-[var(--ww-text)] disabled:opacity-50 focus:border-[var(--ww-accent)] focus:outline-none"
              >
                <option value="">Any location on map</option>
                {pins.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.label || `Pin (${p.icon})`}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Time: Date Order + Era Quick-Select */}
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-medium text-[var(--ww-text-muted)]">
                Timeline Date Order (blocks future lore)
              </label>
              <input
                type="number"
                value={dateStr}
                onChange={(e) => setDateStr(e.target.value)}
                placeholder="Leave blank for latest"
                className="w-full rounded-xl border border-[var(--ww-border)] bg-[var(--ww-bg)] px-3 py-2 text-sm text-[var(--ww-text)] focus:border-[var(--ww-accent)] focus:outline-none"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-[var(--ww-text-muted)]">
                Jump to Era Start
              </label>
              <select
                value=""
                onChange={(e) => {
                  const era = eras.find((er) => er.id === e.target.value);
                  if (era) setDateStr(String(era.startOrder));
                }}
                className="w-full rounded-xl border border-[var(--ww-border)] bg-[var(--ww-bg)] px-3 py-2 text-sm text-[var(--ww-text)] focus:border-[var(--ww-accent)] focus:outline-none"
              >
                <option value="">Pick an era…</option>
                {eras.map((er) => (
                  <option key={er.id} value={er.id}>
                    {er.name} (#{er.startOrder})
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Persona */}
          <div>
            <label className="mb-1 block text-xs font-medium text-[var(--ww-text-muted)]">
              Your Persona (Optional)
            </label>
            <select
              value={personaId}
              onChange={(e) => {
                const nextPersonaId = e.target.value;
                setPersonaId(nextPersonaId);
                if (nextPersonaId) {
                  setCastIds((prev) => prev.filter((id) => id !== nextPersonaId));
                }
              }}
              className="w-full rounded-xl border border-[var(--ww-border)] bg-[var(--ww-bg)] px-3 py-2 text-sm text-[var(--ww-text)] focus:border-[var(--ww-accent)] focus:outline-none"
            >
              <option value="">Narrator / Unbound POV</option>
              {personaChoices.map((ent) => (
                <option key={ent.id} value={ent.overridesEntityId ?? ent.id}>
                  {ent.name} ({ent.entityType})
                </option>
              ))}
            </select>
          </div>

          {/* Cast (Solo or Group) */}
          <div>
            <label className="mb-1.5 block text-xs font-medium text-[var(--ww-text-muted)]">
              Active Cast (select 1 for solo or several for group play)
            </label>
            {castChoices.length === 0 ? (
              <p className="text-xs text-[var(--ww-text-muted)]">
                No characters or factions in this branch yet. You can still play with Narrator/Director.
              </p>
            ) : (
              <div className="flex max-h-36 flex-wrap gap-1.5 overflow-y-auto rounded-xl border border-[var(--ww-border)] bg-[var(--ww-bg)] p-2.5">
                {castChoices
                  .filter((c) => (c.overridesEntityId ?? c.id) !== personaId)
                  .map((c) => {
                    const canonicalId = c.overridesEntityId ?? c.id;
                    const selected = castIds.includes(canonicalId);
                    return (
                      <button
                        key={c.id}
                        type="button"
                        onClick={() => toggleCast(canonicalId)}
                        className={`rounded-lg border px-2.5 py-1 text-xs transition-colors cursor-pointer ${
                          selected
                            ? 'border-[var(--ww-accent)] bg-[var(--ww-accent)]/15 font-medium text-[var(--ww-accent)]'
                            : 'border-[var(--ww-border)] bg-[var(--ww-surface)] text-[var(--ww-text-muted)] hover:text-[var(--ww-text)]'
                        }`}
                      >
                        {c.name}
                      </button>
                    );
                  })}
              </div>
            )}
          </div>

          {/* Opening Premise */}
          <div>
            <label className="mb-1 block text-xs font-medium text-[var(--ww-text-muted)]">
              Opening Premise (Optional)
            </label>
            <textarea
              rows={2}
              value={openingPremise}
              onChange={(e) => setOpeningPremise(e.target.value)}
              placeholder="What brings the cast together right now?"
              className="w-full rounded-xl border border-[var(--ww-border)] bg-[var(--ww-bg)] p-3 text-sm text-[var(--ww-text)] focus:border-[var(--ww-accent)] focus:outline-none"
            />
          </div>

          <div className="flex items-center justify-end gap-2 border-t border-[var(--ww-border)] pt-4">
            <Button type="button" variant="ghost" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" disabled={submitting}>
              <Feather className="h-4 w-4" />
              {submitting ? 'Slicing World…' : 'Begin Session'}
            </Button>
          </div>
        </form>
      </div>
    </div>
  );
}
