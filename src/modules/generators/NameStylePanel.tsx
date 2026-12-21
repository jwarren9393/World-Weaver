import React, { useEffect, useMemo, useState } from 'react';
import { Dices, RefreshCw, RotateCcw, Save, Sparkles } from 'lucide-react';
import type { SettingPackId } from '../worlds';
import {
  buildCustomNameProfileRecord,
  deleteCustomNameProfile,
  loadCustomNameProfile,
  saveCustomNameProfile,
  type CustomNameProfileRecord,
} from './customCultureStore';
import { parseNameSamples } from './markov';
import {
  entityTypeToNameCategory,
  generateProfileNameBatch,
} from './names';
import {
  getDefaultProfileIdForPack,
  sortProfilesBySettingPack,
  type NameProfileId,
} from './nameProfiles';
import { createRandomSeed } from './prng';

export interface NameStylePanelProps {
  entityId: string;
  entityName: string;
  entityType: string;
  settingPackId: SettingPackId;
  onProfileChanged?: (profile: CustomNameProfileRecord | null) => void;
}

export function NameStylePanel({
  entityId,
  entityName,
  entityType,
  settingPackId,
  onProfileChanged,
}: NameStylePanelProps): React.JSX.Element {
  const sortedProfiles = useMemo(
    () => sortProfilesBySettingPack(settingPackId),
    [settingPackId],
  );
  const defaultProfileId = getDefaultProfileIdForPack(settingPackId);

  const [expanded, setExpanded] = useState(false);
  const [selectedBaseProfile, setSelectedBaseProfile] = useState<NameProfileId>(defaultProfileId);
  const [samplesText, setSamplesText] = useState('');
  const [savedRecord, setSavedRecord] = useState<CustomNameProfileRecord | null>(null);
  const [previewNames, setPreviewNames] = useState<string[]>([]);
  const [previewSeed, setPreviewSeed] = useState(() => createRandomSeed());
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const parsedCount = useMemo(() => parseNameSamples(samplesText).length, [samplesText]);

  useEffect(() => {
    let cancelled = false;
    setStatusMsg(null);
    void (async () => {
      const existing = await loadCustomNameProfile(entityId);
      if (cancelled) return;
      setSavedRecord(existing);
      if (existing) {
        setSelectedBaseProfile(existing.baseProfileId ?? defaultProfileId);
        setSamplesText(existing.rawSamples.join('\n'));
      } else {
        setSelectedBaseProfile(defaultProfileId);
        setSamplesText('');
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [entityId, defaultProfileId]);

  useEffect(() => {
    if (!expanded) return;
    let cancelled = false;
    void (async () => {
      const batch = await generateProfileNameBatch({
        profileId: savedRecord?.model ? null : selectedBaseProfile,
        customModel: savedRecord?.model ?? null,
        packId: settingPackId,
        category: entityTypeToNameCategory(entityType),
        count: 5,
        seed: previewSeed,
      });
      if (!cancelled) setPreviewNames(batch);
    })();
    return () => {
      cancelled = true;
    };
  }, [expanded, savedRecord, selectedBaseProfile, settingPackId, entityType, previewSeed]);

  const handleTrainAndSave = async () => {
    setBusy(true);
    setStatusMsg(null);
    try {
      const samples = parseNameSamples(samplesText);
      if (samples.length > 0 && samples.length < 3) {
        setStatusMsg('Paste at least 3 example names (8–50 works best) to train a custom style.');
        return;
      }
      const record = buildCustomNameProfileRecord({
        entityId,
        entityName,
        baseProfileId: selectedBaseProfile,
        samples,
      });
      await saveCustomNameProfile(record);
      setSavedRecord(record);
      setPreviewSeed(createRandomSeed());
      onProfileChanged?.(record);

      const batch = await generateProfileNameBatch({
        profileId: record.model ? null : selectedBaseProfile,
        customModel: record.model,
        packId: settingPackId,
        category: entityTypeToNameCategory(entityType),
        count: 5,
        seed: createRandomSeed(),
      });
      setPreviewNames(batch);

      setStatusMsg(
        record.model
          ? `Trained ${record.model.order === 2 ? 'order-2' : 'order-1'} Markov style from ${record.rawSamples.length} names and saved.`
          : 'Saved default linguistic profile.',
      );
    } finally {
      setBusy(false);
    }
  };

  const handleReset = async () => {
    setBusy(true);
    setStatusMsg(null);
    try {
      await deleteCustomNameProfile(entityId);
      setSavedRecord(null);
      setSelectedBaseProfile(defaultProfileId);
      setSamplesText('');
      setPreviewSeed(createRandomSeed());
      onProfileChanged?.(null);
      setStatusMsg('Reset to world default naming style.');
    } finally {
      setBusy(false);
    }
  };

  const activeLabel = savedRecord?.model
    ? `Custom Markov (${savedRecord.rawSamples.length} samples)`
    : savedRecord?.baseProfileId
      ? sortedProfiles.find((p) => p.id === savedRecord.baseProfileId)?.label ?? savedRecord.baseProfileId
      : 'World default';

  return (
    <section className="space-y-3 rounded-2xl border border-[var(--ww-border)] bg-[var(--ww-surface)] p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Dices className="h-4 w-4 text-[var(--ww-accent)]" />
          <div>
            <h3 className="font-literary text-base font-semibold text-[var(--ww-text)]">
              Name Style / Culture
            </h3>
            <p className="text-xs text-[var(--ww-text-muted)]">
              Active: <strong className="font-medium text-[var(--ww-text)]">{activeLabel}</strong>
              {' · '}Linked characters &amp; places inherit this style automatically.
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => setExpanded((prev) => !prev)}
          className="rounded-xl border border-[var(--ww-border)] bg-[var(--ww-surface-elevated)] px-3 py-1.5 text-xs font-medium text-[var(--ww-text)] hover:border-[var(--ww-accent)] cursor-pointer"
        >
          {expanded ? 'Hide' : 'Configure'}
        </button>
      </div>

      {expanded && (
        <div className="space-y-4 border-t border-[var(--ww-border)] pt-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-medium text-[var(--ww-text-muted)]">
                Built-In Linguistic Profile
              </label>
              <select
                value={selectedBaseProfile}
                onChange={(e) => setSelectedBaseProfile(e.target.value as NameProfileId)}
                className="w-full rounded-xl border border-[var(--ww-border)] bg-[var(--ww-surface-elevated)] px-3 py-2 text-xs text-[var(--ww-text)] focus:border-[var(--ww-accent)] focus:outline-none"
              >
                {(['fantasy', 'modern', 'scifi'] as const).map((group) => (
                  <optgroup
                    key={group}
                    label={
                      group === 'fantasy'
                        ? 'Fantasy / Historical'
                        : group === 'modern'
                          ? 'Modern / Urban'
                          : 'Sci-Fi / Space'
                    }
                  >
                    {sortedProfiles
                      .filter((p) => p.corpusGroup === group)
                      .map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.label}
                        </option>
                      ))}
                  </optgroup>
                ))}
              </select>
              <p className="mt-1 text-[11px] text-[var(--ww-text-muted)]">
                {sortedProfiles.find((p) => p.id === selectedBaseProfile)?.description}
              </p>
            </div>

            <div>
              <div className="mb-1 flex items-center justify-between gap-2">
                <label className="text-xs font-medium text-[var(--ww-text-muted)]">
                  Custom Example Names (optional)
                </label>
                <span className="text-[11px] text-[var(--ww-text-muted)]">
                  {parsedCount} parsed {parsedCount >= 8 && parsedCount <= 50 ? '· ideal' : parsedCount > 0 && parsedCount < 8 ? '· tiny corpus' : ''}
                </span>
              </div>
              <textarea
                rows={4}
                value={samplesText}
                onChange={(e) => setSamplesText(e.target.value)}
                placeholder={'Paste 8–50 names (one per line or comma-separated)\ne.g. Vaelen, Kaelira, Serin, Torath, Maren, Oryn…'}
                className="w-full rounded-xl border border-[var(--ww-border)] bg-[var(--ww-surface-elevated)] p-2.5 text-xs text-[var(--ww-text)] focus:border-[var(--ww-accent)] focus:outline-none"
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleTrainAndSave()}
                className="inline-flex items-center gap-1.5 rounded-xl bg-[var(--ww-accent)] px-3.5 py-1.5 text-xs font-medium text-[var(--ww-accent-contrast)] hover:opacity-90 disabled:opacity-50 cursor-pointer"
              >
                {parsedCount >= 3 ? (
                  <>
                    <Sparkles className="h-3.5 w-3.5" /> Train Style
                  </>
                ) : (
                  <>
                    <Save className="h-3.5 w-3.5" /> Save Profile
                  </>
                )}
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => setPreviewSeed(createRandomSeed())}
                className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--ww-border)] bg-[var(--ww-surface-elevated)] px-3 py-1.5 text-xs font-medium text-[var(--ww-text)] hover:border-[var(--ww-accent)] cursor-pointer"
              >
                <RefreshCw className="h-3.5 w-3.5" /> Reroll Preview
              </button>
            </div>

            {savedRecord && (
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleReset()}
                className="inline-flex items-center gap-1 rounded-xl px-2.5 py-1.5 text-xs font-medium text-[var(--ww-text-muted)] hover:bg-[var(--ww-surface-elevated)] hover:text-[var(--ww-text)] cursor-pointer"
              >
                <RotateCcw className="h-3.5 w-3.5" /> Reset to Default
              </button>
            )}
          </div>

          {statusMsg && (
            <p className="rounded-xl border border-[var(--ww-accent)]/35 bg-[var(--ww-accent)]/8 px-3 py-2 text-xs text-[var(--ww-text)]">
              {statusMsg}
            </p>
          )}

          {previewNames.length > 0 && (
            <div className="space-y-1.5">
              <div className="text-[11px] font-semibold uppercase tracking-wider text-[var(--ww-text-muted)]">
                Sample Preview (5 rolls)
              </div>
              <div className="flex flex-wrap gap-1.5">
                {previewNames.map((n) => (
                  <span
                    key={n}
                    className="rounded-lg border border-[var(--ww-border)] bg-[var(--ww-bg)] px-2.5 py-1 font-literary text-xs font-medium text-[var(--ww-text)]"
                  >
                    {n}
                  </span>
                ))}
              </div>
            </div>
          )}
        </div>
      )}
    </section>
  );
}
