import React, { useEffect, useRef, useState } from 'react';
import { ArrowUpRight, NotebookPen, X } from 'lucide-react';
import { dbClient } from '../core/db';
import { Button } from './Button';

const NOTEBOOK_KV_KEY = 'notebook_draft';
const NOTEBOOK_FALLBACK_KEY = 'ww_notebook_draft_fallback';

export interface NotebookDrawerProps {
  open: boolean;
  onClose: () => void;
  onPromoteToWiki?: (content: string) => Promise<void>;
}

export function NotebookDrawer({
  open,
  onClose,
  onPromoteToWiki,
}: NotebookDrawerProps): React.JSX.Element | null {
  const [text, setText] = useState<string>(() => {
    try {
      return localStorage.getItem(NOTEBOOK_FALLBACK_KEY) ?? '';
    } catch {
      return '';
    }
  });
  const [saveLabel, setSaveLabel] = useState<'Saved' | 'Saving…'>('Saved');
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
        <header className="flex items-center justify-between border-b border-[var(--ww-border)] px-5 py-4">
          <div className="flex items-center gap-2.5">
            <NotebookPen className="h-4 w-4 text-[var(--ww-accent)]" />
            <div>
              <h2 className="font-literary text-base font-semibold text-[var(--ww-text)]">
                Notebook
              </h2>
              <p className="text-xs text-[var(--ww-text-muted)]">
                Quick scratchpad · {saveLabel}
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

        <div className="flex flex-1 flex-col p-4">
          <textarea
            value={text}
            onChange={(e) => handleChange(e.target.value)}
            placeholder="Jot down stray ideas, character names, scene fragments, or map notes. Click Promote to Wiki below to turn any note into a Wiki entry."
            className="ww-reading-prose flex-1 resize-none rounded-xl border border-[var(--ww-border)] bg-[var(--ww-surface-elevated)] p-4 text-[var(--ww-text)] placeholder:text-[var(--ww-text-muted)]/60 focus:border-[var(--ww-accent)] focus:outline-none"
          />
          <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2">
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
      </aside>
    </div>
  );
}
