import React, { useEffect, useState } from 'react';
import { ChevronDown, ChevronRight, Globe, Plus, Trash2, X } from 'lucide-react';
import { Button } from '../../shared';
import { getWorldSettingPack } from './repository';
import {
  DEFAULT_SETTING_PACK_ID,
  getSettingPack,
  SETTING_PACK_LIST,
  type SettingPackId,
} from './settingPacks';
import {
  DEFAULT_CALENDAR_CONFIG,
  type CalendarConfig,
  type CreateWorldInput,
  type WorldRecord,
} from './types';

const SKIN_OPTIONS: ReadonlyArray<{ id: string; label: string }> = [
  { id: 'parchment', label: 'Parchment' },
  { id: 'slate', label: 'Slate' },
  { id: 'ink', label: 'Ink' },
  { id: 'crimson', label: 'Crimson' },
  { id: 'forest', label: 'Forest' },
];

export interface WorldModalProps {
  open: boolean;
  world: WorldRecord | null;
  onClose: () => void;
  onSave: (input: CreateWorldInput, existingId?: string) => Promise<void>;
  onDelete?: (worldId: string) => Promise<void>;
}

export function WorldModal({
  open,
  world,
  onClose,
  onSave,
  onDelete,
}: WorldModalProps): React.JSX.Element | null {
  const [name, setName] = useState('');
  const [settingPack, setSettingPack] = useState<SettingPackId>(DEFAULT_SETTING_PACK_ID);
  const [defaultSkin, setDefaultSkin] = useState<string>('slate');
  const [skinManuallyChosen, setSkinManuallyChosen] = useState(false);
  const [tagline, setTagline] = useState('');
  const [genreTone, setGenreTone] = useState('');
  const [worldSpine, setWorldSpine] = useState('');
  const [artStylePrompt, setArtStylePrompt] = useState('');
  const [epochLabel, setEpochLabel] = useState(DEFAULT_CALENDAR_CONFIG.epochLabel);
  const [daysPerWeek, setDaysPerWeek] = useState(String(DEFAULT_CALENDAR_CONFIG.daysPerWeek));
  const [months, setMonths] = useState<Array<{ name: string; days: number }>>(
    DEFAULT_CALENDAR_CONFIG.months,
  );
  const [saving, setSaving] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [showOptional, setShowOptional] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setError(null);
    setConfirmDelete(false);
    setShowOptional(Boolean(world));
    setSkinManuallyChosen(Boolean(world));
    let cancelled = false;
    if (world) {
      setName(world.name);
      setDefaultSkin(world.defaultSkin || 'parchment');
      setTagline(world.tagline);
      setGenreTone(world.genreTone);
      setWorldSpine(world.worldSpine);
      setArtStylePrompt(world.artStylePrompt);
      setEpochLabel(world.calendar.epochLabel);
      setDaysPerWeek(String(world.calendar.daysPerWeek));
      setMonths(world.calendar.months.map((m) => ({ ...m })));
      void getWorldSettingPack(world.id).then((packId) => {
        if (!cancelled) setSettingPack(packId);
      });
    } else {
      setName('');
      const initialPack = getSettingPack(DEFAULT_SETTING_PACK_ID);
      setSettingPack(initialPack.id);
      setDefaultSkin(initialPack.recommendedSkin);
      setTagline('');
      setGenreTone('');
      setWorldSpine('');
      setArtStylePrompt('');
      setEpochLabel(DEFAULT_CALENDAR_CONFIG.epochLabel);
      setDaysPerWeek(String(DEFAULT_CALENDAR_CONFIG.daysPerWeek));
      setMonths(DEFAULT_CALENDAR_CONFIG.months.map((m) => ({ ...m })));
    }
    return () => {
      cancelled = true;
    };
  }, [open, world]);

  if (!open) return null;

  const currentPack = getSettingPack(settingPack);

  const handleSelectSettingPack = (nextPackId: SettingPackId) => {
    setSettingPack(nextPackId);
    if (!world && !skinManuallyChosen) {
      setDefaultSkin(getSettingPack(nextPackId).recommendedSkin);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) {
      setError('Please enter a world name.');
      return;
    }

    const parsedWeek = Math.max(1, Math.min(30, Number.parseInt(daysPerWeek, 10) || 7));
    const cleanMonths = months
      .filter((m) => m.name.trim())
      .map((m) => ({ name: m.name.trim(), days: Math.max(1, Math.min(365, Math.round(m.days) || 30)) }));

    const calendar: CalendarConfig = {
      epochLabel: epochLabel.trim() || 'Age of Stars',
      daysPerWeek: parsedWeek,
      months: cleanMonths.length > 0 ? cleanMonths : [...DEFAULT_CALENDAR_CONFIG.months],
    };

    setSaving(true);
    setError(null);
    try {
      await onSave(
        {
          name: name.trim(),
          tagline,
          genreTone,
          worldSpine,
          artStylePrompt,
          calendar,
          defaultSkin,
          settingPack,
        },
        world?.id,
      );
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save world.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-label={world ? 'Edit World' : 'Create New World'}
    >
      <button
        type="button"
        aria-label="Close world modal"
        onClick={onClose}
        className="fixed inset-0 bg-black/40 backdrop-blur-[1px]"
      />
      <div className="relative z-10 flex max-h-[90dvh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-[var(--ww-border)] bg-[var(--ww-surface)] shadow-2xl">
        <header className="flex items-center justify-between border-b border-[var(--ww-border)] px-6 py-4">
          <div className="flex items-center gap-2.5">
            <Globe className="h-5 w-5 text-[var(--ww-accent)]" />
            <h2 className="font-literary text-lg font-semibold">
              {world ? `World Settings — ${world.name}` : 'Create a New World'}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="rounded-lg p-1.5 text-[var(--ww-text-muted)] hover:bg-[var(--ww-surface-elevated)] hover:text-[var(--ww-text)] cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </header>

        <form onSubmit={(e) => void handleSubmit(e)} className="flex-1 space-y-5 overflow-y-auto p-6">
          {error && (
            <div className="rounded-xl border border-[var(--ww-danger)]/40 bg-[var(--ww-danger)]/10 px-4 py-2.5 text-sm text-[var(--ww-danger)]">
              {error}
            </div>
          )}

          <div>
            <label className="mb-1.5 block text-xs font-medium text-[var(--ww-text-muted)]">
              World Name *
            </label>
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder={currentPack.examples.worldName}
              autoFocus
              className="w-full rounded-xl border border-[var(--ww-border)] bg-[var(--ww-surface-elevated)] px-3.5 py-2 text-sm text-[var(--ww-text)] focus:border-[var(--ww-accent)] focus:outline-none"
              required
            />
          </div>

          <div className="space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label className="block text-xs font-medium text-[var(--ww-text-muted)]">
                Setting Pack (Defaults &amp; Terminology)
              </label>
              <label className="flex items-center gap-1.5 text-[11px] text-[var(--ww-text-muted)]">
                <span>Default Skin</span>
                <select
                  aria-label="Default skin"
                  value={defaultSkin}
                  onChange={(e) => {
                    setDefaultSkin(e.target.value);
                    setSkinManuallyChosen(true);
                  }}
                  className="rounded-lg border border-[var(--ww-border)] bg-[var(--ww-surface-elevated)] px-2 py-0.5 text-[11px] text-[var(--ww-text)] focus:border-[var(--ww-accent)] focus:outline-none"
                >
                  {SKIN_OPTIONS.map((opt) => (
                    <option key={opt.id} value={opt.id}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4" role="radiogroup" aria-label="Setting Pack">
              {SETTING_PACK_LIST.map((pack) => {
                const selected = settingPack === pack.id;
                return (
                  <button
                    key={pack.id}
                    type="button"
                    role="radio"
                    aria-checked={selected}
                    onClick={() => handleSelectSettingPack(pack.id)}
                    title={pack.description}
                    className={`rounded-xl border px-3 py-2 text-left text-xs font-medium transition-colors cursor-pointer ${
                      selected
                        ? 'border-[var(--ww-accent)] bg-[var(--ww-accent)]/12 text-[var(--ww-text)] ring-1 ring-[var(--ww-accent)]/40'
                        : 'border-[var(--ww-border)] bg-[var(--ww-bg)]/60 text-[var(--ww-text-muted)] hover:border-[var(--ww-accent)]/50 hover:text-[var(--ww-text)]'
                    }`}
                  >
                    <div className="truncate font-semibold">{pack.shortLabel}</div>
                    <div className="truncate text-[10px] font-normal opacity-80">
                      {pack.id === 'neutral'
                        ? 'Balanced'
                        : pack.id === 'fantasy'
                          ? 'Medieval'
                          : pack.id === 'modern'
                            ? 'Urban'
                            : 'Space'}
                    </div>
                  </button>
                );
              })}
            </div>
            <p className="text-[11px] text-[var(--ww-text-muted)]">
              {currentPack.description} All stamps and map presets remain available.
            </p>
          </div>

          <button
            type="button"
            onClick={() => setShowOptional((prev) => !prev)}
            aria-expanded={showOptional}
            className="flex w-full items-center justify-between rounded-xl border border-[var(--ww-border)] bg-[var(--ww-bg)]/60 px-4 py-2.5 text-left text-xs font-medium text-[var(--ww-text-muted)] transition-colors hover:text-[var(--ww-text)] cursor-pointer"
          >
            <span>Optional Details &amp; Custom Calendar (Genre, Spine, Art Style, Months)</span>
            {showOptional ? <ChevronDown className="h-4 w-4 shrink-0" /> : <ChevronRight className="h-4 w-4 shrink-0" />}
          </button>

          {showOptional && (
            <div className="space-y-5">
              <div className="grid gap-4 sm:grid-cols-2">
                <div>
                  <label className="mb-1.5 block text-xs font-medium text-[var(--ww-text-muted)]">
                    Genre &amp; Tone (Optional)
                  </label>
                  <input
                    type="text"
                    value={genreTone}
                    onChange={(e) => setGenreTone(e.target.value)}
                    placeholder={currentPack.examples.genreTone}
                    className="w-full rounded-xl border border-[var(--ww-border)] bg-[var(--ww-surface-elevated)] px-3.5 py-2 text-sm text-[var(--ww-text)] focus:border-[var(--ww-accent)] focus:outline-none"
                  />
                </div>

                <div>
                  <label className="mb-1.5 block text-xs font-medium text-[var(--ww-text-muted)]">
                    Tagline (Optional)
                  </label>
                  <input
                    type="text"
                    value={tagline}
                    onChange={(e) => setTagline(e.target.value)}
                    placeholder="A one-line hook for this world"
                    className="w-full rounded-xl border border-[var(--ww-border)] bg-[var(--ww-surface-elevated)] px-3.5 py-2 text-sm text-[var(--ww-text)] focus:border-[var(--ww-accent)] focus:outline-none"
                  />
                </div>
              </div>

              <div>
                <label className="mb-1.5 block text-xs font-medium text-[var(--ww-text-muted)]">
                  World Spine (Optional — Always-On AI Context)
                </label>
                <textarea
                  rows={4}
                  value={worldSpine}
                  onChange={(e) => setWorldSpine(e.target.value)}
                  placeholder="Core truths, magic/tech rules, central conflicts, and tone. Every AI Wand and Play session sees this brief."
                  className="ww-reading-prose w-full rounded-xl border border-[var(--ww-border)] bg-[var(--ww-surface-elevated)] p-3.5 text-sm text-[var(--ww-text)] focus:border-[var(--ww-accent)] focus:outline-none"
                />
              </div>

              <div>
                <label className="mb-1.5 block text-xs font-medium text-[var(--ww-text-muted)]">
                  Art Style Prompt (Optional — Prepended to Image Generation)
                </label>
                <textarea
                  rows={2}
                  value={artStylePrompt}
                  onChange={(e) => setArtStylePrompt(e.target.value)}
                  placeholder={currentPack.examples.artStylePrompt}
                  className="w-full rounded-xl border border-[var(--ww-border)] bg-[var(--ww-surface-elevated)] p-3 text-sm text-[var(--ww-text)] focus:border-[var(--ww-accent)] focus:outline-none"
                />
              </div>

              {/* Custom Calendar Config */}
              <div className="space-y-3 rounded-xl border border-[var(--ww-border)] bg-[var(--ww-bg)]/60 p-4">
                <div className="flex items-center justify-between">
                  <h3 className="text-xs font-semibold uppercase tracking-wider text-[var(--ww-text-muted)]">
                    Custom Calendar (Optional)
                  </h3>
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    onClick={() => setMonths((prev) => [...prev, { name: `Month ${prev.length + 1}`, days: 30 }])}
                  >
                    <Plus className="h-3.5 w-3.5" /> Add Month
                  </Button>
                </div>

                <div className="grid gap-3 sm:grid-cols-2">
                  <div>
                    <label className="mb-1 block text-xs text-[var(--ww-text-muted)]">Epoch / Era Label</label>
                    <input
                      type="text"
                      value={epochLabel}
                      onChange={(e) => setEpochLabel(e.target.value)}
                      className="w-full rounded-lg border border-[var(--ww-border)] bg-[var(--ww-surface-elevated)] px-3 py-1.5 text-sm text-[var(--ww-text)] focus:border-[var(--ww-accent)] focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs text-[var(--ww-text-muted)]">Days per Week</label>
                    <input
                      type="number"
                      min={1}
                      max={30}
                      value={daysPerWeek}
                      onChange={(e) => setDaysPerWeek(e.target.value)}
                      className="w-full rounded-lg border border-[var(--ww-border)] bg-[var(--ww-surface-elevated)] px-3 py-1.5 text-sm text-[var(--ww-text)] focus:border-[var(--ww-accent)] focus:outline-none"
                    />
                  </div>
                </div>

                <div className="grid gap-2 sm:grid-cols-2">
                  {months.map((m, idx) => (
                    <div key={idx} className="flex items-center gap-2">
                      <input
                        type="text"
                        value={m.name}
                        onChange={(e) =>
                          setMonths((prev) =>
                            prev.map((item, i) => (i === idx ? { ...item, name: e.target.value } : item)),
                          )
                        }
                        placeholder="Month name"
                        className="min-w-0 flex-1 rounded-lg border border-[var(--ww-border)] bg-[var(--ww-surface-elevated)] px-2.5 py-1 text-xs text-[var(--ww-text)]"
                      />
                      <input
                        type="number"
                        min={1}
                        max={365}
                        value={m.days}
                        onChange={(e) =>
                          setMonths((prev) =>
                            prev.map((item, i) =>
                              i === idx ? { ...item, days: Number.parseInt(e.target.value, 10) || 30 } : item,
                            ),
                          )
                        }
                        className="w-16 rounded-lg border border-[var(--ww-border)] bg-[var(--ww-surface-elevated)] px-2 py-1 text-xs text-[var(--ww-text)]"
                      />
                      {months.length > 1 && (
                        <button
                          type="button"
                          onClick={() => setMonths((prev) => prev.filter((_, i) => i !== idx))}
                          aria-label="Remove month"
                          className="rounded p-1 text-[var(--ww-text-muted)] hover:text-[var(--ww-danger)] cursor-pointer"
                        >
                          <X className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}

          <footer className="flex flex-wrap items-center justify-between gap-3 border-t border-[var(--ww-border)] pt-4">
            <div>
              {world && onDelete && (
                confirmDelete ? (
                  <div className="flex items-center gap-2">
                    <Button
                      type="button"
                      size="sm"
                      variant="danger"
                      onClick={() => {
                        void onDelete(world.id).then(onClose);
                      }}
                    >
                      Confirm Delete
                    </Button>
                    <Button type="button" size="sm" variant="ghost" onClick={() => setConfirmDelete(false)}>
                      Cancel
                    </Button>
                  </div>
                ) : (
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    onClick={() => setConfirmDelete(true)}
                  >
                    <Trash2 className="h-3.5 w-3.5 text-[var(--ww-danger)]" /> Delete World
                  </Button>
                )
              )}
            </div>
            <div className="flex items-center gap-2">
              <Button type="button" variant="secondary" onClick={onClose}>
                Cancel
              </Button>
              <Button type="submit" disabled={saving}>
                {saving ? 'Saving…' : world ? 'Save World' : 'Create World'}
              </Button>
            </div>
          </footer>
        </form>
      </div>
    </div>
  );
}
