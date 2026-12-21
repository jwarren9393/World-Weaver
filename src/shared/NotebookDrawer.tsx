import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowUpRight,
  Check,
  Copy,
  Dices,
  NotebookPen,
  Plus,
  RefreshCw,
  RotateCcw,
  Sparkles,
  X,
} from 'lucide-react';
import { dbClient } from '../core/db';
import {
  createRandomSeed,
  generateNameBatch,
  generatePersistedSpark,
  generateProfileNameBatch,
  getDefaultProfileIdForPack,
  listCustomNameProfiles,
  NAME_CATEGORIES,
  NAME_CATEGORY_LABELS,
  ORACLE_PAIR_KIND_LABELS,
  resetOracleDecksByPrefix,
  rollPersistedOraclePair,
  sortProfilesBySettingPack,
  SPARK_CATEGORIES,
  SPARK_CATEGORY_LABELS,
  type CustomNameProfileRecord,
  type NameCategory,
  type NameProfileId,
  type OraclePairKind,
  type SparkCategory,
  type SparkResult,
} from '../modules/generators';
import { getSettingPack, type SettingPackId } from '../modules/worlds';
import { Button } from './Button';

const NOTEBOOK_KV_KEY = 'notebook_draft';
const NOTEBOOK_FALLBACK_KEY = 'ww_notebook_draft_fallback';

type DrawerTab = 'scratchpad' | 'names';

export interface PromoteToWikiOptions {
  title?: string;
  entityType?: 'character' | 'location' | 'faction' | 'item' | 'concept';
}

export interface NotebookDrawerProps {
  open: boolean;
  onClose: () => void;
  settingPackId?: SettingPackId;
  worldId?: string | null;
  branchId?: string | null;
  onPromoteToWiki?: (content: string, options?: PromoteToWikiOptions) => Promise<void>;
  onSendNameToWiki?: (name: string, category: NameCategory) => Promise<void>;
}

export function NotebookDrawer({
  open,
  onClose,
  settingPackId = 'neutral',
  worldId = null,
  branchId = null,
  onPromoteToWiki,
  onSendNameToWiki,
}: NotebookDrawerProps): React.JSX.Element | null {
  const activePack = getSettingPack(settingPackId);

  const [tab, setTab] = useState<DrawerTab>('scratchpad');
  const [text, setText] = useState<string>(() => {
    try {
      return localStorage.getItem(NOTEBOOK_FALLBACK_KEY) ?? '';
    } catch {
      return '';
    }
  });
  const [saveLabel, setSaveLabel] = useState<'Saved' | 'Saving…'>('Saved');
  const [sparkCategory, setSparkCategory] = useState<SparkCategory | 'any'>('any');
  const [bindToCanon, setBindToCanon] = useState<boolean>(true);
  const [oracleNotice, setOracleNotice] = useState<string | null>(null);
  const [lastSpark, setLastSpark] = useState<SparkResult | null>(null);

  // Name Roller state
  const [nameCategory, setNameCategory] = useState<NameCategory>('person');
  const [selectedProfileKey, setSelectedProfileKey] = useState<string>(() =>
    getDefaultProfileIdForPack(settingPackId),
  );
  const [customProfiles, setCustomProfiles] = useState<CustomNameProfileRecord[]>([]);
  const [nameSeed, setNameSeed] = useState<string>(() => createRandomSeed());
  const [rolledNames, setRolledNames] = useState<string[]>(() =>
    generateNameBatch(settingPackId, 'person', 5),
  );
  const [copiedName, setCopiedName] = useState<string | null>(null);
  const sortedProfiles = React.useMemo(
    () => sortProfilesBySettingPack(settingPackId),
    [settingPackId],
  );

  const loadedFromDbRef = useRef(false);
  const timerRef = useRef<number | null>(null);
  const latestTextRef = useRef(text);
  latestTextRef.current = text;

  const flushDraft = () => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
      void dbClient
        .setKv(NOTEBOOK_KV_KEY, latestTextRef.current)
        .catch(() => {
          // localStorage fallback already persisted
        })
        .finally(() => {
          setSaveLabel('Saved');
        });
    }
  };

  useEffect(() => {
    return () => {
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
        timerRef.current = null;
        void dbClient.setKv(NOTEBOOK_KV_KEY, latestTextRef.current).catch(() => {});
      }
    };
  }, []);

  useEffect(() => {
    if (!open || loadedFromDbRef.current) return;
    let cancelled = false;
    void (async () => {
      try {
        const stored = await dbClient.getKv(NOTEBOOK_KV_KEY);
        if (!cancelled && stored !== null) {
          setText(stored);
          try {
            localStorage.setItem(NOTEBOOK_FALLBACK_KEY, stored);
          } catch {
            // ignore
          }
        }
        loadedFromDbRef.current = true;
      } catch {
        // Fallback already loaded
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [open]);

  // Keep default selected profile aligned when Setting Pack changes (unless a custom culture is selected)
  useEffect(() => {
    if (!selectedProfileKey.startsWith('custom:')) {
      setSelectedProfileKey(getDefaultProfileIdForPack(settingPackId));
    }
  }, [settingPackId]);

  // Load any saved custom cultures when the drawer opens
  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    void listCustomNameProfiles()
      .then((list) => {
        if (!cancelled) setCustomProfiles(list);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [open]);

  // Refresh rolled names when pack, profile, category, or seed changes
  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    const isCustom = selectedProfileKey.startsWith('custom:');
    const customRecord = isCustom
      ? customProfiles.find((c) => `custom:${c.entityId}` === selectedProfileKey) ?? null
      : null;

    void generateProfileNameBatch({
      customModel: customRecord?.model ?? null,
      profileId: customRecord?.model
        ? null
        : customRecord?.baseProfileId
          ? customRecord.baseProfileId
          : (selectedProfileKey as NameProfileId),
      packId: settingPackId,
      category: nameCategory,
      count: 5,
      seed: nameSeed,
    })
      .then((batch) => {
        if (!cancelled) setRolledNames(batch);
      })
      .catch(() => {
        if (!cancelled) {
          setRolledNames(generateNameBatch(settingPackId, nameCategory, 5, nameSeed));
        }
      });

    return () => {
      cancelled = true;
    };
  }, [open, settingPackId, selectedProfileKey, customProfiles, nameCategory, nameSeed]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        flushDraft();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  const handleChange = (next: string) => {
    setText(next);
    setSaveLabel('Saving…');
    try {
      localStorage.setItem(NOTEBOOK_FALLBACK_KEY, next);
    } catch {
      // ignore
    }

    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
    }
    timerRef.current = window.setTimeout(() => {
      timerRef.current = null;
      void (async () => {
        try {
          await dbClient.setKv(NOTEBOOK_KV_KEY, next);
        } catch {
          // localStorage fallback already persisted
        } finally {
          setSaveLabel('Saved');
        }
      })();
    }, 350);
  };

  const handleRollSpark = async () => {
    const spark = await generatePersistedSpark({
      packId: settingPackId,
      category: sparkCategory === 'any' ? undefined : sparkCategory,
      worldId,
      branchId,
      bindToCanon: bindToCanon && Boolean(worldId && branchId),
    });
    setLastSpark(spark);
    const label = SPARK_CATEGORY_LABELS[spark.category];
    const line = `[${label}] ${spark.body}`;
    const trimmed = text.trimEnd();
    const next = trimmed ? `${trimmed}\n\n${line}` : line;
    handleChange(next);
    const parts: string[] = [];
    if (spark.boundToCanon && spark.injectedEntities && spark.injectedEntities.length > 0) {
      parts.push(`Linked ${spark.injectedEntities.length} canon`);
    }
    if (spark.reshuffled) {
      parts.push('Deck reshuffled');
    } else if (typeof spark.remainingInDeck === 'number') {
      parts.push(`${spark.remainingInDeck} left in deck`);
    }
    if (parts.length > 0) {
      setOracleNotice(parts.join(' · '));
      window.setTimeout(() => setOracleNotice(null), 3000);
    }
  };

  const handleRollOraclePair = async (kind: OraclePairKind) => {
    const pair = await rollPersistedOraclePair(worldId, {
      packId: settingPackId,
      kind,
    });
    const line = `[${ORACLE_PAIR_KIND_LABELS[pair.kind]}] ${pair.pairText}`;
    const trimmed = text.trimEnd();
    const next = trimmed ? `${trimmed}\n\n${line}` : line;
    handleChange(next);
    setOracleNotice(
      pair.reshuffled
        ? `${ORACLE_PAIR_KIND_LABELS[pair.kind]} reshuffled · ${pair.remaining} left`
        : `${pair.remaining} pairs left in deck`,
    );
    window.setTimeout(() => setOracleNotice(null), 3000);
  };

  const handleResetOracleDecks = async () => {
    await resetOracleDecksByPrefix(worldId, `${settingPackId}:`);
    setOracleNotice(`${activePack.shortLabel} oracle decks reset`);
    window.setTimeout(() => setOracleNotice(null), 2500);
  };

  const handleCopyName = (name: string) => {
    if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
      void navigator.clipboard.writeText(name).catch(() => {});
    }
    setCopiedName(name);
    window.setTimeout(() => {
      setCopiedName((prev) => (prev === name ? null : prev));
    }, 1500);
  };

  const handleAppendNameToNote = (name: string) => {
    const trimmed = text.trimEnd();
    const next = trimmed ? `${trimmed}\n- ${name}` : `- ${name}`;
    handleChange(next);
    setTab('scratchpad');
  };

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end"
      role="dialog"
      aria-modal="true"
      aria-label="Scratchpad Notebook"
    >
      <button
        type="button"
        aria-label="Close notebook"
        onClick={() => {
          flushDraft();
          onClose();
        }}
        className="fixed inset-0 bg-black/35 backdrop-blur-[1px]"
      />
      <aside className="relative z-10 flex h-full w-full max-w-md flex-col border-l border-[var(--ww-border)] bg-[var(--ww-surface)] shadow-2xl">
        <header className="flex items-center justify-between border-b border-[var(--ww-border)] px-5 py-3.5">
          <div className="flex items-center gap-2.5">
            <NotebookPen className="h-4 w-4 text-[var(--ww-accent)]" />
            <div>
              <h2 className="font-literary text-base font-semibold text-[var(--ww-text)]">
                Notebook
              </h2>
              <p className="text-xs text-[var(--ww-text-muted)]">
                {activePack.shortLabel} pack · {tab === 'scratchpad' ? saveLabel : 'Offline Roller'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => {
              flushDraft();
              onClose();
            }}
            aria-label="Close notebook"
            className="rounded-lg p-1.5 text-[var(--ww-text-muted)] hover:bg-[var(--ww-surface-elevated)] hover:text-[var(--ww-text)] cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </header>

        {/* Compact Mode Switcher */}
        <div className="flex items-center gap-1 border-b border-[var(--ww-border)] bg-[var(--ww-bg)]/50 px-4 py-2">
          <button
            type="button"
            onClick={() => setTab('scratchpad')}
            className={`flex-1 rounded-lg px-3 py-1.5 text-xs font-medium transition-colors cursor-pointer ${
              tab === 'scratchpad'
                ? 'bg-[var(--ww-accent)] text-[var(--ww-accent-contrast)]'
                : 'text-[var(--ww-text-muted)] hover:text-[var(--ww-text)]'
            }`}
          >
            Scratchpad &amp; Sparks
          </button>
          <button
            type="button"
            onClick={() => setTab('names')}
            className={`flex-1 rounded-lg px-3 py-1.5 text-xs font-medium transition-colors cursor-pointer ${
              tab === 'names'
                ? 'bg-[var(--ww-accent)] text-[var(--ww-accent-contrast)]'
                : 'text-[var(--ww-text-muted)] hover:text-[var(--ww-text)]'
            }`}
          >
            Name Roller
          </button>
        </div>

        {tab === 'scratchpad' ? (
          <div className="flex flex-1 flex-col gap-3 p-4">
            {/* Offline Spark Oracle Bar */}
            <div className="space-y-2 rounded-xl border border-[var(--ww-border)] bg-[var(--ww-bg)]/60 p-2">
              <div className="flex flex-wrap items-center gap-2">
                <select
                  aria-label="Spark category"
                  value={sparkCategory}
                  onChange={(e) => setSparkCategory(e.target.value as SparkCategory | 'any')}
                  className="flex-1 rounded-lg border border-[var(--ww-border)] bg-[var(--ww-surface-elevated)] px-2.5 py-1.5 text-xs text-[var(--ww-text)] focus:border-[var(--ww-accent)] focus:outline-none"
                >
                  <option value="any">Any Spark ({activePack.shortLabel})</option>
                  {SPARK_CATEGORIES.map((cat) => (
                    <option key={cat} value={cat}>
                      {SPARK_CATEGORY_LABELS[cat]}
                    </option>
                  ))}
                </select>
                <Button
                  type="button"
                  size="sm"
                  variant="secondary"
                  onClick={() => void handleRollSpark()}
                  title="Roll an offline shuffle-bag Spark prompt into the scratchpad"
                >
                  <Dices className="h-3.5 w-3.5 text-[var(--ww-accent)]" /> Roll Spark
                </Button>
                <button
                  type="button"
                  onClick={() => void handleResetOracleDecks()}
                  title="Reset shuffle-bag oracle decks for this setting pack"
                  aria-label="Reset deck"
                  className="rounded-lg border border-[var(--ww-border)] bg-[var(--ww-surface-elevated)] p-1.5 text-[var(--ww-text-muted)] hover:border-[var(--ww-accent)] hover:text-[var(--ww-text)] cursor-pointer"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                </button>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 px-0.5">
                <label className="flex items-center gap-1.5 text-[11px] text-[var(--ww-text-muted)] cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={bindToCanon}
                    disabled={!worldId || !branchId}
                    onChange={(e) => setBindToCanon(e.target.checked)}
                    className="h-3.5 w-3.5 rounded accent-[var(--ww-accent)]"
                  />
                  Bind to World Canon
                </label>

                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => void handleRollOraclePair('actionTheme')}
                    className="inline-flex items-center gap-1 rounded-md border border-[var(--ww-border)] bg-[var(--ww-surface-elevated)] px-2 py-0.5 text-[11px] font-medium text-[var(--ww-text)] hover:border-[var(--ww-accent)] cursor-pointer"
                    title="Roll an Action / Theme oracle pair"
                  >
                    <Sparkles className="h-3 w-3 text-[var(--ww-accent)]" /> Action/Theme
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleRollOraclePair('descriptorFocus')}
                    className="inline-flex items-center gap-1 rounded-md border border-[var(--ww-border)] bg-[var(--ww-surface-elevated)] px-2 py-0.5 text-[11px] font-medium text-[var(--ww-text)] hover:border-[var(--ww-accent)] cursor-pointer"
                    title="Roll a Descriptor / Focus oracle pair"
                  >
                    Desc/Focus
                  </button>
                </div>
              </div>

              {oracleNotice && (
                <p className="px-0.5 text-[11px] text-[var(--ww-accent)]">{oracleNotice}</p>
              )}
            </div>

            {lastSpark && onPromoteToWiki && (
              <div className="flex items-center justify-between gap-2 rounded-xl border border-[var(--ww-accent)]/35 bg-[var(--ww-accent)]/8 px-3 py-2 text-xs">
                <span className="truncate text-[var(--ww-text)]">
                  Latest: <strong className="font-medium">{lastSpark.title}</strong>
                </span>
                <button
                  type="button"
                  onClick={() => {
                    flushDraft();
                    void onPromoteToWiki(lastSpark.body, {
                      title: lastSpark.title,
                      entityType: lastSpark.entityType,
                    });
                  }}
                  className="shrink-0 font-medium text-[var(--ww-accent)] hover:underline cursor-pointer"
                >
                  Promote Spark →
                </button>
              </div>
            )}

            <textarea
              value={text}
              onChange={(e) => handleChange(e.target.value)}
              placeholder="Jot down stray ideas, character names, scene fragments, or roll an offline Spark above. Click Promote to Wiki below to turn any note into a Wiki entry."
              className="ww-reading-prose flex-1 resize-none rounded-xl border border-[var(--ww-border)] bg-[var(--ww-surface-elevated)] p-4 text-[var(--ww-text)] placeholder:text-[var(--ww-text-muted)]/60 focus:border-[var(--ww-accent)] focus:outline-none"
            />
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-xs text-[var(--ww-text-muted)]">
                <kbd className="rounded border border-[var(--ww-border)] px-1.5 py-0.5 text-[11px]">Ctrl</kbd> +{' '}
                <kbd className="rounded border border-[var(--ww-border)] px-1.5 py-0.5 text-[11px]">/</kbd> to toggle
              </p>
              {onPromoteToWiki && (
                <Button
                  type="button"
                  size="sm"
                  variant="secondary"
                  disabled={!text.trim()}
                  onClick={() => {
                    flushDraft();
                    void onPromoteToWiki(text);
                  }}
                >
                  <ArrowUpRight className="h-3.5 w-3.5" /> Promote to Wiki
                </Button>
              )}
            </div>
          </div>
        ) : (
          <div className="flex flex-1 flex-col gap-3 overflow-y-auto p-4">
            {/* Linguistic Profile / Custom Culture selector */}
            <div className="space-y-1">
              <label className="block text-[11px] font-medium text-[var(--ww-text-muted)]">
                Linguistic Profile / Culture
              </label>
              <select
                aria-label="Linguistic profile or culture"
                value={selectedProfileKey}
                onChange={(e) => setSelectedProfileKey(e.target.value)}
                className="w-full rounded-xl border border-[var(--ww-border)] bg-[var(--ww-surface-elevated)] px-3 py-1.5 text-xs text-[var(--ww-text)] focus:border-[var(--ww-accent)] focus:outline-none"
              >
                {customProfiles.length > 0 && (
                  <optgroup label="Custom Trained Cultures">
                    {customProfiles.map((cp) => (
                      <option key={cp.entityId} value={`custom:${cp.entityId}`}>
                        {cp.entityName}
                        {cp.model ? ` (${cp.rawSamples.length} samples)` : ''}
                      </option>
                    ))}
                  </optgroup>
                )}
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
            </div>

            {/* Category pills */}
            <div className="flex flex-wrap gap-1">
              {NAME_CATEGORIES.map((cat) => (
                <button
                  key={cat}
                  type="button"
                  onClick={() => setNameCategory(cat)}
                  className={`rounded-lg px-2.5 py-1.5 text-xs font-medium transition-colors cursor-pointer ${
                    nameCategory === cat
                      ? 'bg-[var(--ww-accent)] text-[var(--ww-accent-contrast)]'
                      : 'bg-[var(--ww-surface-elevated)] text-[var(--ww-text-muted)] hover:text-[var(--ww-text)]'
                  }`}
                >
                  {NAME_CATEGORY_LABELS[cat]}
                </button>
              ))}
            </div>

            {/* Compact Seed + Reroll bar */}
            <div className="flex items-center gap-2">
              <input
                type="text"
                value={nameSeed}
                onChange={(e) => setNameSeed(e.target.value)}
                aria-label="Name generator seed"
                placeholder="Seed…"
                className="min-w-0 flex-1 rounded-xl border border-[var(--ww-border)] bg-[var(--ww-surface-elevated)] px-3 py-1.5 font-mono text-xs text-[var(--ww-text)] focus:border-[var(--ww-accent)] focus:outline-none"
              />
              <Button
                type="button"
                size="sm"
                variant="primary"
                onClick={() => setNameSeed(createRandomSeed())}
              >
                <RefreshCw className="h-3.5 w-3.5" /> Roll 5
              </Button>
            </div>

            {/* Batch of 5 rolled names */}
            <div className="space-y-2">
              {rolledNames.map((name) => {
                const isCopied = copiedName === name;
                return (
                  <div
                    key={name}
                    className="flex items-center justify-between gap-2 rounded-xl border border-[var(--ww-border)] bg-[var(--ww-surface-elevated)] px-3.5 py-2.5"
                  >
                    <span className="truncate font-literary text-sm font-semibold text-[var(--ww-text)]">
                      {name}
                    </span>
                    <div className="flex shrink-0 items-center gap-1">
                      <button
                        type="button"
                        onClick={() => handleCopyName(name)}
                        title="Copy name"
                        className="rounded-lg p-1.5 text-[var(--ww-text-muted)] hover:bg-[var(--ww-surface)] hover:text-[var(--ww-text)] cursor-pointer"
                      >
                        {isCopied ? (
                          <Check className="h-3.5 w-3.5 text-[var(--ww-accent)]" />
                        ) : (
                          <Copy className="h-3.5 w-3.5" />
                        )}
                      </button>
                      <button
                        type="button"
                        onClick={() => handleAppendNameToNote(name)}
                        title="Add to Scratchpad"
                        className="rounded-lg p-1.5 text-[var(--ww-text-muted)] hover:bg-[var(--ww-surface)] hover:text-[var(--ww-text)] cursor-pointer"
                      >
                        <Plus className="h-3.5 w-3.5" />
                      </button>
                      {onSendNameToWiki && (
                        <button
                          type="button"
                          onClick={() => void onSendNameToWiki(name, nameCategory)}
                          title="Create Wiki entry with this name"
                          className="rounded-lg px-2 py-1 text-[11px] font-medium text-[var(--ww-accent)] hover:bg-[var(--ww-accent)]/10 cursor-pointer"
                        >
                          Wiki →
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>

            <p className="mt-auto text-xs text-[var(--ww-text-muted)]">
              100% offline · matched to your world&apos;s{' '}
              <strong className="font-medium text-[var(--ww-text)]">{activePack.label}</strong>{' '}
              setting pack.
            </p>
          </div>
        )}
      </aside>
    </div>
  );
}
