import React, { useEffect, useState } from 'react';
import { Check, CheckCheck, Pencil, Sparkles, X, XCircle } from 'lucide-react';
import { Badge } from './Badge';
import { Button } from './Button';

export type ProposalStatus = 'pending' | 'accepted' | 'edited' | 'rejected';

export interface ProposalEntityPayload {
  name: string;
  entityType: string;
  status: string;
  summary: string;
  body: string;
  fields: Record<string, string>;
  tags: string[];
  aliases: string[];
}

export interface ProposalItem {
  id: string;
  proposalKind: 'create_entity' | 'edit_entity';
  title: string;
  summary: string;
  targetEntityId?: string;
  entityPayload: ProposalEntityPayload;
  status: ProposalStatus;
}

export interface ProposalSheetProps {
  open: boolean;
  title?: string;
  subtitle?: string;
  items: ProposalItem[];
  onClose: () => void;
  onApply: (resolvedItems: ProposalItem[]) => Promise<void>;
}

const STATUS_TONE: Record<ProposalStatus, 'neutral' | 'success' | 'accent' | 'danger'> = {
  pending: 'neutral',
  accepted: 'success',
  edited: 'accent',
  rejected: 'danger',
};

export function ProposalSheet({
  open,
  title = 'Review AI Proposals',
  subtitle = 'Nothing is saved to your world until you accept it.',
  items,
  onClose,
  onApply,
}: ProposalSheetProps): React.JSX.Element | null {
  const [draftItems, setDraftItems] = useState<ProposalItem[]>(items);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [applying, setApplying] = useState(false);

  useEffect(() => {
    if (open) {
      setDraftItems(items);
      setEditingId(null);
    }
  }, [open, items]);

  if (!open) return null;

  const setItemStatus = (id: string, status: ProposalStatus) => {
    setDraftItems((prev) => prev.map((item) => (item.id === id ? { ...item, status } : item)));
  };

  const updatePayload = (id: string, patch: Partial<ProposalEntityPayload>) => {
    setDraftItems((prev) =>
      prev.map((item) =>
        item.id === id
          ? {
              ...item,
              status: 'edited',
              entityPayload: { ...item.entityPayload, ...patch },
            }
          : item,
      ),
    );
  };

  const acceptAllPending = () => {
    setDraftItems((prev) =>
      prev.map((item) => (item.status === 'pending' ? { ...item, status: 'accepted' } : item)),
    );
  };

  const acceptedCount = draftItems.filter(
    (i) => i.status === 'accepted' || i.status === 'edited',
  ).length;

  const handleApply = async () => {
    setApplying(true);
    try {
      await onApply(draftItems);
      onClose();
    } finally {
      setApplying(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-label={title}
    >
      <button
        type="button"
        aria-label="Close proposal sheet"
        onClick={onClose}
        className="fixed inset-0 bg-black/45 backdrop-blur-[1px]"
      />
      <div className="relative z-10 flex max-h-[90dvh] w-full max-w-3xl flex-col overflow-hidden rounded-2xl border border-[var(--ww-border)] bg-[var(--ww-surface)] shadow-2xl">
        <header className="flex items-center justify-between border-b border-[var(--ww-border)] px-6 py-4">
          <div className="flex items-center gap-2.5">
            <Sparkles className="h-5 w-5 text-[var(--ww-accent)]" />
            <div>
              <h2 className="font-literary text-lg font-semibold text-[var(--ww-text)]">{title}</h2>
              <p className="text-xs text-[var(--ww-text-muted)]">{subtitle}</p>
            </div>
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

        <div className="flex-1 space-y-4 overflow-y-auto p-6">
          {draftItems.map((item) => {
            const isEditing = editingId === item.id;
            const p = item.entityPayload;
            return (
              <div
                key={item.id}
                className="rounded-xl border border-[var(--ww-border)] bg-[var(--ww-surface-elevated)] p-4 space-y-3"
              >
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-literary text-base font-semibold text-[var(--ww-text)]">
                        {p.name || item.title}
                      </span>
                      <Badge tone="neutral">{p.entityType}</Badge>
                      <Badge tone={STATUS_TONE[item.status]}>{item.status}</Badge>
                    </div>
                    <p className="mt-0.5 text-xs text-[var(--ww-text-muted)]">{item.summary}</p>
                  </div>

                  <div className="flex items-center gap-1.5">
                    <Button
                      type="button"
                      size="sm"
                      variant={item.status === 'accepted' ? 'primary' : 'secondary'}
                      onClick={() => setItemStatus(item.id, 'accepted')}
                      title="Accept proposal"
                    >
                      <Check className="h-3.5 w-3.5" /> Accept
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant={isEditing ? 'primary' : 'secondary'}
                      onClick={() => setEditingId(isEditing ? null : item.id)}
                      title="Edit before accepting"
                    >
                      <Pencil className="h-3.5 w-3.5" /> {isEditing ? 'Done' : 'Edit'}
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant={item.status === 'rejected' ? 'danger' : 'ghost'}
                      onClick={() => setItemStatus(item.id, 'rejected')}
                      title="Reject proposal"
                    >
                      <XCircle className="h-3.5 w-3.5" /> Reject
                    </Button>
                  </div>
                </div>

                {isEditing ? (
                  <div className="space-y-3 border-t border-[var(--ww-border)] pt-3">
                    <div className="grid gap-3 sm:grid-cols-2">
                      <div>
                        <label className="mb-1 block text-xs text-[var(--ww-text-muted)]">Name</label>
                        <input
                          type="text"
                          value={p.name}
                          onChange={(e) => updatePayload(item.id, { name: e.target.value })}
                          className="w-full rounded-lg border border-[var(--ww-border)] bg-[var(--ww-bg)] px-3 py-1.5 text-sm text-[var(--ww-text)]"
                        />
                      </div>
                      <div>
                        <label className="mb-1 block text-xs text-[var(--ww-text-muted)]">
                          Summary (Index Card)
                        </label>
                        <input
                          type="text"
                          value={p.summary}
                          onChange={(e) => updatePayload(item.id, { summary: e.target.value })}
                          className="w-full rounded-lg border border-[var(--ww-border)] bg-[var(--ww-bg)] px-3 py-1.5 text-sm text-[var(--ww-text)]"
                        />
                      </div>
                    </div>

                    <div>
                      <label className="mb-1 block text-xs text-[var(--ww-text-muted)]">Body</label>
                      <textarea
                        rows={4}
                        value={p.body}
                        onChange={(e) => updatePayload(item.id, { body: e.target.value })}
                        className="ww-reading-prose w-full rounded-lg border border-[var(--ww-border)] bg-[var(--ww-bg)] p-3 text-sm text-[var(--ww-text)]"
                      />
                    </div>

                    {Object.keys(p.fields).length > 0 && (
                      <div className="grid gap-2 sm:grid-cols-2">
                        {Object.entries(p.fields).map(([key, val]) => (
                          <div key={key}>
                            <label className="mb-1 block text-xs capitalize text-[var(--ww-text-muted)]">
                              {key.replace(/_/g, ' ')}
                            </label>
                            <textarea
                              rows={2}
                              value={val}
                              onChange={(e) =>
                                updatePayload(item.id, {
                                  fields: { ...p.fields, [key]: e.target.value },
                                })
                              }
                              className="w-full rounded-lg border border-[var(--ww-border)] bg-[var(--ww-bg)] p-2 text-xs text-[var(--ww-text)]"
                            />
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                ) : (
                  <div className="space-y-2 border-t border-[var(--ww-border)]/60 pt-2.5 text-sm">
                    {p.summary && (
                      <p className="font-medium text-[var(--ww-text)]">{p.summary}</p>
                    )}
                    {p.body && (
                      <p className="ww-reading-prose whitespace-pre-wrap text-xs text-[var(--ww-text-muted)]">
                        {p.body}
                      </p>
                    )}
                    {Object.entries(p.fields).some(([, v]) => v.trim()) && (
                      <div className="grid gap-1.5 pt-1 sm:grid-cols-2">
                        {Object.entries(p.fields)
                          .filter(([, v]) => v.trim())
                          .map(([k, v]) => (
                            <div key={k} className="rounded-lg bg-[var(--ww-bg)]/70 px-2.5 py-1.5 text-xs">
                              <span className="font-medium capitalize text-[var(--ww-text-muted)]">
                                {k.replace(/_/g, ' ')}:{' '}
                              </span>
                              <span className="text-[var(--ww-text)]">{v}</span>
                            </div>
                          ))}
                      </div>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>

        <footer className="flex flex-wrap items-center justify-between gap-3 border-t border-[var(--ww-border)] px-6 py-4">
          <Button type="button" size="sm" variant="secondary" onClick={acceptAllPending}>
            <CheckCheck className="h-4 w-4" /> Accept All Pending
          </Button>
          <div className="flex items-center gap-2">
            <Button type="button" variant="ghost" onClick={onClose}>
              Cancel
            </Button>
            <Button
              type="button"
              disabled={applying || acceptedCount === 0}
              onClick={() => void handleApply()}
            >
              {applying
                ? 'Applying…'
                : `Apply ${acceptedCount} ${acceptedCount === 1 ? 'Change' : 'Changes'}`}
            </Button>
          </div>
        </footer>
      </div>
    </div>
  );
}
