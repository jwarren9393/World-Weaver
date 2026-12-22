import React, { useEffect, useRef, useState } from 'react';
import { Check, CheckCheck, Pencil, Sparkles, X, XCircle } from 'lucide-react';
import { Badge } from './Badge';
import { Button } from './Button';

export type ProposalStatus = 'pending' | 'accepted' | 'edited' | 'rejected';

export type ProposalKind =
  | 'create_entity'
  | 'edit_entity'
  | 'create_event'
  | 'create_relationship'
  | 'update_relationship'
  | 'create_perspective';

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

export interface ProposalEventPayload {
  title: string;
  dateLabel: string;
  sortOrder: number;
  track: string;
  summary: string;
  body: string;
  participantNames: string[];
}

export interface ProposalRelationshipPayload {
  sourceName: string;
  targetName: string;
  sourceEntityId?: string;
  targetEntityId?: string;
  category: 'diplomacy' | 'family' | 'org' | 'personal';
  label: string;
  sourceToTargetScore: number;
  targetToSourceScore: number;
  bloodlineFlag?: 'bio' | 'half' | 'adopted' | 'spouse' | null;
  validFromOrder?: number | null;
  validToOrder?: number | null;
  notes: string;
}

export interface ProposalPerspectivePayload {
  subjectName: string;
  subjectEntityId?: string;
  subjectEventId?: string;
  perspectiveKind: 'objective' | 'faction' | 'region' | 'character';
  holderName?: string;
  holderEntityId?: string;
  confidence: 'fact' | 'belief' | 'rumor' | 'propaganda' | 'secret';
  claimSummary: string;
  claimBody: string;
}

export interface ProposalItem {
  id: string;
  proposalKind: ProposalKind;
  title: string;
  summary: string;
  targetEntityId?: string;
  targetEventId?: string;
  targetRelationshipId?: string;
  entityPayload?: ProposalEntityPayload;
  eventPayload?: ProposalEventPayload;
  relationshipPayload?: ProposalRelationshipPayload;
  perspectivePayload?: ProposalPerspectivePayload;
  status: ProposalStatus;
}

export interface ProposalSheetProps {
  open: boolean;
  title?: string;
  subtitle?: string;
  items: ProposalItem[];
  allowRejectOnly?: boolean;
  onClose: () => void;
  onApply: (resolvedItems: ProposalItem[]) => Promise<void>;
}

const STATUS_TONE: Record<ProposalStatus, 'neutral' | 'success' | 'accent' | 'danger'> = {
  pending: 'neutral',
  accepted: 'success',
  edited: 'accent',
  rejected: 'danger',
};

const KIND_LABELS: Record<ProposalKind, string> = {
  create_entity: 'New Entry',
  edit_entity: 'Edit Entry',
  create_event: 'New Event',
  create_relationship: 'New Relation',
  update_relationship: 'Update Relation',
  create_perspective: 'New Perspective',
};

function clampScore(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.max(-100, Math.min(100, Math.round(value)));
}

export function ProposalSheet({
  open,
  title = 'Review AI Proposals',
  subtitle = 'Nothing is saved to your world until you accept it.',
  items,
  allowRejectOnly = false,
  onClose,
  onApply,
}: ProposalSheetProps): React.JSX.Element | null {
  const [draftItems, setDraftItems] = useState<ProposalItem[]>(items);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [applying, setApplying] = useState(false);
  const [applyError, setApplyError] = useState<string | null>(null);
  const applyingRef = useRef(false);

  useEffect(() => {
    if (open) {
      setDraftItems(items);
      setEditingId(null);
      setApplyError(null);
      applyingRef.current = false;
    }
  }, [open, items]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !applyingRef.current) {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  const setItemStatus = (id: string, status: ProposalStatus) => {
    setDraftItems((prev) => prev.map((item) => (item.id === id ? { ...item, status } : item)));
  };

  const updateEntityPayload = (id: string, patch: Partial<ProposalEntityPayload>) => {
    setDraftItems((prev) =>
      prev.map((item) =>
        item.id === id && item.entityPayload
          ? {
              ...item,
              status: 'edited',
              entityPayload: { ...item.entityPayload, ...patch },
            }
          : item,
      ),
    );
  };

  const updateEventPayload = (id: string, patch: Partial<ProposalEventPayload>) => {
    setDraftItems((prev) =>
      prev.map((item) =>
        item.id === id && item.eventPayload
          ? {
              ...item,
              status: 'edited',
              eventPayload: { ...item.eventPayload, ...patch },
            }
          : item,
      ),
    );
  };

  const updateRelationshipPayload = (
    id: string,
    patch: Partial<ProposalRelationshipPayload>,
  ) => {
    setDraftItems((prev) =>
      prev.map((item) =>
        item.id === id && item.relationshipPayload
          ? {
              ...item,
              status: 'edited',
              relationshipPayload: { ...item.relationshipPayload, ...patch },
            }
          : item,
      ),
    );
  };

  const updatePerspectivePayload = (
    id: string,
    patch: Partial<ProposalPerspectivePayload>,
  ) => {
    setDraftItems((prev) =>
      prev.map((item) =>
        item.id === id && item.perspectivePayload
          ? {
              ...item,
              status: 'edited',
              perspectivePayload: { ...item.perspectivePayload, ...patch },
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
  const rejectedCount = draftItems.filter((i) => i.status === 'rejected').length;
  const canSubmit = allowRejectOnly ? acceptedCount + rejectedCount > 0 : acceptedCount > 0;

  const handleApply = async () => {
    if (applyingRef.current || !canSubmit) return;
    applyingRef.current = true;
    setApplying(true);
    setApplyError(null);
    try {
      await onApply(draftItems);
      onClose();
    } catch (err) {
      setApplyError(err instanceof Error ? err.message : 'Failed to apply proposals.');
    } finally {
      applyingRef.current = false;
      setApplying(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-2 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label={title}
    >
      <button
        type="button"
        aria-label="Close proposal sheet"
        onClick={() => {
          if (!applyingRef.current) onClose();
        }}
        className="fixed inset-0 bg-black/45 backdrop-blur-[1px]"
      />
      <div className="relative z-10 flex max-h-[90dvh] w-full max-w-3xl flex-col overflow-hidden rounded-2xl border border-[var(--ww-border)] bg-[var(--ww-surface)] shadow-2xl">
        <header className="flex items-center justify-between border-b border-[var(--ww-border)] px-4 py-3 sm:px-6 sm:py-4">
          <div className="flex items-center gap-2.5">
            <Sparkles className="h-5 w-5 text-[var(--ww-accent)]" />
            <div>
              <h2 className="font-literary text-lg font-semibold text-[var(--ww-text)]">{title}</h2>
              <p className="text-xs text-[var(--ww-text-muted)]">{subtitle}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => {
              if (!applyingRef.current) onClose();
            }}
            aria-label="Close"
            className="rounded-lg p-1.5 text-[var(--ww-text-muted)] hover:bg-[var(--ww-surface-elevated)] hover:text-[var(--ww-text)] cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </header>

        <div className="flex-1 space-y-4 overflow-y-auto p-4 sm:p-6">
          {draftItems.map((item) => {
            const isEditing = editingId === item.id;
            const ep = item.entityPayload;
            const evp = item.eventPayload;
            const rp = item.relationshipPayload;
            const pp = item.perspectivePayload;

            const displayTitle =
              ep?.name ||
              evp?.title ||
              (rp ? `${rp.sourceName} → ${rp.targetName}` : '') ||
              (pp ? `${pp.subjectName}: ${pp.perspectiveKind}` : '') ||
              item.title;

            const typeBadge = ep ? ep.entityType : KIND_LABELS[item.proposalKind];

            return (
              <div
                key={item.id}
                className="rounded-xl border border-[var(--ww-border)] bg-[var(--ww-surface-elevated)] p-4 space-y-3"
              >
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-literary text-base font-semibold text-[var(--ww-text)]">
                        {displayTitle}
                      </span>
                      <Badge tone="neutral">{typeBadge}</Badge>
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

                {/* Entity Payload */}
                {ep &&
                  (isEditing ? (
                    <div className="space-y-3 border-t border-[var(--ww-border)] pt-3">
                      <div className="grid gap-3 sm:grid-cols-2">
                        <div>
                          <label className="mb-1 block text-xs text-[var(--ww-text-muted)]">
                            Name
                          </label>
                          <input
                            type="text"
                            value={ep.name}
                            onChange={(e) => updateEntityPayload(item.id, { name: e.target.value })}
                            className="w-full rounded-lg border border-[var(--ww-border)] bg-[var(--ww-bg)] px-3 py-1.5 text-sm text-[var(--ww-text)]"
                          />
                        </div>
                        <div>
                          <label className="mb-1 block text-xs text-[var(--ww-text-muted)]">
                            Summary (Index Card)
                          </label>
                          <input
                            type="text"
                            value={ep.summary}
                            onChange={(e) =>
                              updateEntityPayload(item.id, { summary: e.target.value })
                            }
                            className="w-full rounded-lg border border-[var(--ww-border)] bg-[var(--ww-bg)] px-3 py-1.5 text-sm text-[var(--ww-text)]"
                          />
                        </div>
                      </div>

                      <div>
                        <label className="mb-1 block text-xs text-[var(--ww-text-muted)]">Body</label>
                        <textarea
                          rows={4}
                          value={ep.body}
                          onChange={(e) => updateEntityPayload(item.id, { body: e.target.value })}
                          className="ww-reading-prose w-full rounded-lg border border-[var(--ww-border)] bg-[var(--ww-bg)] p-3 text-sm text-[var(--ww-text)]"
                        />
                      </div>

                      {Object.keys(ep.fields).length > 0 && (
                        <div className="grid gap-2 sm:grid-cols-2">
                          {Object.entries(ep.fields).map(([key, val]) => (
                            <div key={key}>
                              <label className="mb-1 block text-xs capitalize text-[var(--ww-text-muted)]">
                                {key.replace(/_/g, ' ')}
                              </label>
                              <textarea
                                rows={2}
                                value={val}
                                onChange={(e) =>
                                  updateEntityPayload(item.id, {
                                    fields: { ...ep.fields, [key]: e.target.value },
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
                      {ep.summary && <p className="font-medium text-[var(--ww-text)]">{ep.summary}</p>}
                      {ep.body && (
                        <p className="ww-reading-prose whitespace-pre-wrap text-xs text-[var(--ww-text-muted)]">
                          {ep.body}
                        </p>
                      )}
                      {Object.entries(ep.fields).some(([, v]) => v.trim()) && (
                        <div className="grid gap-1.5 pt-1 sm:grid-cols-2">
                          {Object.entries(ep.fields)
                            .filter(([, v]) => v.trim())
                            .map(([k, v]) => (
                              <div
                                key={k}
                                className="rounded-lg bg-[var(--ww-bg)]/70 px-2.5 py-1.5 text-xs"
                              >
                                <span className="font-medium capitalize text-[var(--ww-text-muted)]">
                                  {k.replace(/_/g, ' ')}:{' '}
                                </span>
                                <span className="text-[var(--ww-text)]">{v}</span>
                              </div>
                            ))}
                        </div>
                      )}
                    </div>
                  ))}

                {/* Event Payload */}
                {evp &&
                  (isEditing ? (
                    <div className="space-y-3 border-t border-[var(--ww-border)] pt-3">
                      <div className="grid gap-3 sm:grid-cols-3">
                        <div className="sm:col-span-2">
                          <label className="mb-1 block text-xs text-[var(--ww-text-muted)]">
                            Event Title
                          </label>
                          <input
                            type="text"
                            value={evp.title}
                            onChange={(e) => updateEventPayload(item.id, { title: e.target.value })}
                            className="w-full rounded-lg border border-[var(--ww-border)] bg-[var(--ww-bg)] px-3 py-1.5 text-sm text-[var(--ww-text)]"
                          />
                        </div>
                        <div>
                          <label className="mb-1 block text-xs text-[var(--ww-text-muted)]">
                            Track
                          </label>
                          <input
                            type="text"
                            value={evp.track}
                            onChange={(e) => updateEventPayload(item.id, { track: e.target.value })}
                            className="w-full rounded-lg border border-[var(--ww-border)] bg-[var(--ww-bg)] px-3 py-1.5 text-sm text-[var(--ww-text)]"
                          />
                        </div>
                      </div>
                      <div className="grid gap-3 sm:grid-cols-2">
                        <div>
                          <label className="mb-1 block text-xs text-[var(--ww-text-muted)]">
                            Date Label
                          </label>
                          <input
                            type="text"
                            value={evp.dateLabel}
                            onChange={(e) =>
                              updateEventPayload(item.id, { dateLabel: e.target.value })
                            }
                            className="w-full rounded-lg border border-[var(--ww-border)] bg-[var(--ww-bg)] px-3 py-1.5 text-sm text-[var(--ww-text)]"
                          />
                        </div>
                        <div>
                          <label className="mb-1 block text-xs text-[var(--ww-text-muted)]">
                            Date Order
                          </label>
                          <input
                            type="number"
                            value={evp.sortOrder}
                            onChange={(e) =>
                              updateEventPayload(item.id, {
                                sortOrder: Number.isFinite(Number(e.target.value))
                                  ? Math.round(Number(e.target.value))
                                  : evp.sortOrder,
                              })
                            }
                            className="w-full rounded-lg border border-[var(--ww-border)] bg-[var(--ww-bg)] px-3 py-1.5 text-sm text-[var(--ww-text)]"
                          />
                        </div>
                      </div>
                      <div>
                        <label className="mb-1 block text-xs text-[var(--ww-text-muted)]">
                          Summary
                        </label>
                        <input
                          type="text"
                          value={evp.summary}
                          onChange={(e) => updateEventPayload(item.id, { summary: e.target.value })}
                          className="w-full rounded-lg border border-[var(--ww-border)] bg-[var(--ww-bg)] px-3 py-1.5 text-sm text-[var(--ww-text)]"
                        />
                      </div>
                      <div>
                        <label className="mb-1 block text-xs text-[var(--ww-text-muted)]">
                          Details
                        </label>
                        <textarea
                          rows={3}
                          value={evp.body}
                          onChange={(e) => updateEventPayload(item.id, { body: e.target.value })}
                          className="ww-reading-prose w-full rounded-lg border border-[var(--ww-border)] bg-[var(--ww-bg)] p-3 text-sm text-[var(--ww-text)]"
                        />
                      </div>
                    </div>
                  ) : (
                    <div className="space-y-1.5 border-t border-[var(--ww-border)]/60 pt-2.5 text-xs">
                      <div className="flex flex-wrap items-center gap-2 text-[var(--ww-text-muted)]">
                        <span>Track: {evp.track}</span>
                        <span>·</span>
                        <span>
                          Date: {evp.dateLabel || evp.sortOrder} (#{evp.sortOrder})
                        </span>
                        {evp.participantNames.length > 0 && (
                          <>
                            <span>·</span>
                            <span>Cast: {evp.participantNames.join(', ')}</span>
                          </>
                        )}
                      </div>
                      {evp.summary && (
                        <p className="text-sm font-medium text-[var(--ww-text)]">{evp.summary}</p>
                      )}
                      {evp.body && (
                        <p className="ww-reading-prose whitespace-pre-wrap text-[var(--ww-text-muted)]">
                          {evp.body}
                        </p>
                      )}
                    </div>
                  ))}

                {/* Relationship Payload */}
                {rp &&
                  (isEditing ? (
                    <div className="space-y-3 border-t border-[var(--ww-border)] pt-3">
                      <div className="grid gap-3 sm:grid-cols-2">
                        <div>
                          <label className="mb-1 block text-xs text-[var(--ww-text-muted)]">
                            Category
                          </label>
                          <select
                            value={rp.category}
                            onChange={(e) =>
                              updateRelationshipPayload(item.id, {
                                category: e.target.value as ProposalRelationshipPayload['category'],
                              })
                            }
                            className="w-full rounded-lg border border-[var(--ww-border)] bg-[var(--ww-bg)] px-3 py-1.5 text-sm text-[var(--ww-text)]"
                          >
                            <option value="diplomacy">Diplomacy</option>
                            <option value="family">Family</option>
                            <option value="org">Organization</option>
                            <option value="personal">Personal</option>
                          </select>
                        </div>
                        <div>
                          <label className="mb-1 block text-xs text-[var(--ww-text-muted)]">
                            Label
                          </label>
                          <input
                            type="text"
                            value={rp.label}
                            onChange={(e) =>
                              updateRelationshipPayload(item.id, { label: e.target.value })
                            }
                            className="w-full rounded-lg border border-[var(--ww-border)] bg-[var(--ww-bg)] px-3 py-1.5 text-sm text-[var(--ww-text)]"
                          />
                        </div>
                      </div>
                      <div className="grid gap-3 sm:grid-cols-2">
                        <div>
                          <label className="mb-1 block text-xs text-[var(--ww-text-muted)]">
                            {rp.sourceName} → {rp.targetName} (-100..100)
                          </label>
                          <input
                            type="number"
                            min={-100}
                            max={100}
                            value={rp.sourceToTargetScore}
                            onChange={(e) =>
                              updateRelationshipPayload(item.id, {
                                sourceToTargetScore: clampScore(Number(e.target.value)),
                              })
                            }
                            className="w-full rounded-lg border border-[var(--ww-border)] bg-[var(--ww-bg)] px-3 py-1.5 text-sm text-[var(--ww-text)]"
                          />
                        </div>
                        <div>
                          <label className="mb-1 block text-xs text-[var(--ww-text-muted)]">
                            {rp.targetName} → {rp.sourceName} (-100..100)
                          </label>
                          <input
                            type="number"
                            min={-100}
                            max={100}
                            value={rp.targetToSourceScore}
                            onChange={(e) =>
                              updateRelationshipPayload(item.id, {
                                targetToSourceScore: clampScore(Number(e.target.value)),
                              })
                            }
                            className="w-full rounded-lg border border-[var(--ww-border)] bg-[var(--ww-bg)] px-3 py-1.5 text-sm text-[var(--ww-text)]"
                          />
                        </div>
                      </div>
                      <div>
                        <label className="mb-1 block text-xs text-[var(--ww-text-muted)]">
                          Notes
                        </label>
                        <textarea
                          rows={2}
                          value={rp.notes}
                          onChange={(e) =>
                            updateRelationshipPayload(item.id, { notes: e.target.value })
                          }
                          className="w-full rounded-lg border border-[var(--ww-border)] bg-[var(--ww-bg)] p-2.5 text-xs text-[var(--ww-text)]"
                        />
                      </div>
                    </div>
                  ) : (
                    <div className="space-y-1.5 border-t border-[var(--ww-border)]/60 pt-2.5 text-xs">
                      <div className="flex flex-wrap items-center gap-2">
                        <Badge tone="accent">{rp.category}</Badge>
                        {rp.bloodlineFlag && <Badge tone="neutral">{rp.bloodlineFlag}</Badge>}
                        {rp.label && <span className="font-medium text-[var(--ww-text)]">{rp.label}</span>}
                        <span className="text-[var(--ww-text-muted)]">
                          ({rp.sourceName} → {rp.targetName}: {rp.sourceToTargetScore} / reverse:{' '}
                          {rp.targetToSourceScore})
                        </span>
                      </div>
                      {rp.notes && (
                        <p className="whitespace-pre-wrap text-[var(--ww-text-muted)]">{rp.notes}</p>
                      )}
                    </div>
                  ))}

                {/* Perspective Payload */}
                {pp &&
                  (isEditing ? (
                    <div className="space-y-3 border-t border-[var(--ww-border)] pt-3">
                      <div className="grid gap-3 sm:grid-cols-2">
                        <div>
                          <label className="mb-1 block text-xs text-[var(--ww-text-muted)]">
                            Perspective Kind
                          </label>
                          <select
                            value={pp.perspectiveKind}
                            onChange={(e) =>
                              updatePerspectivePayload(item.id, {
                                perspectiveKind: e.target
                                  .value as ProposalPerspectivePayload['perspectiveKind'],
                              })
                            }
                            className="w-full rounded-lg border border-[var(--ww-border)] bg-[var(--ww-bg)] px-3 py-1.5 text-sm text-[var(--ww-text)]"
                          >
                            <option value="objective">Objective</option>
                            <option value="character">Character</option>
                            <option value="faction">Faction</option>
                            <option value="region">Region</option>
                          </select>
                        </div>
                        <div>
                          <label className="mb-1 block text-xs text-[var(--ww-text-muted)]">
                            Confidence
                          </label>
                          <select
                            value={pp.confidence}
                            onChange={(e) =>
                              updatePerspectivePayload(item.id, {
                                confidence: e.target
                                  .value as ProposalPerspectivePayload['confidence'],
                              })
                            }
                            className="w-full rounded-lg border border-[var(--ww-border)] bg-[var(--ww-bg)] px-3 py-1.5 text-sm text-[var(--ww-text)]"
                          >
                            <option value="fact">Fact</option>
                            <option value="belief">Belief</option>
                            <option value="rumor">Rumor</option>
                            <option value="propaganda">Propaganda</option>
                            <option value="secret">Secret</option>
                          </select>
                        </div>
                      </div>
                      <div>
                        <label className="mb-1 block text-xs text-[var(--ww-text-muted)]">
                          Claim Summary
                        </label>
                        <input
                          type="text"
                          value={pp.claimSummary}
                          onChange={(e) =>
                            updatePerspectivePayload(item.id, { claimSummary: e.target.value })
                          }
                          className="w-full rounded-lg border border-[var(--ww-border)] bg-[var(--ww-bg)] px-3 py-1.5 text-sm text-[var(--ww-text)]"
                        />
                      </div>
                      <div>
                        <label className="mb-1 block text-xs text-[var(--ww-text-muted)]">
                          Claim Details
                        </label>
                        <textarea
                          rows={2}
                          value={pp.claimBody}
                          onChange={(e) =>
                            updatePerspectivePayload(item.id, { claimBody: e.target.value })
                          }
                          className="w-full rounded-lg border border-[var(--ww-border)] bg-[var(--ww-bg)] p-2.5 text-xs text-[var(--ww-text)]"
                        />
                      </div>
                    </div>
                  ) : (
                    <div className="space-y-1.5 border-t border-[var(--ww-border)]/60 pt-2.5 text-xs">
                      <div className="flex flex-wrap items-center gap-2">
                        <Badge tone="accent">{pp.confidence}</Badge>
                        <span className="text-[var(--ww-text-muted)]">
                          {pp.perspectiveKind}
                          {pp.holderName ? ` (${pp.holderName})` : ''} on {pp.subjectName}
                        </span>
                      </div>
                      {pp.claimSummary && (
                        <p className="text-sm font-medium text-[var(--ww-text)]">
                          {pp.claimSummary}
                        </p>
                      )}
                      {pp.claimBody && (
                        <p className="whitespace-pre-wrap text-[var(--ww-text-muted)]">
                          {pp.claimBody}
                        </p>
                      )}
                    </div>
                  ))}
              </div>
            );
          })}
        </div>

        {applyError && (
          <div className="border-t border-[var(--ww-danger)]/30 bg-[var(--ww-danger)]/10 px-6 py-2.5 text-xs text-[var(--ww-danger)]">
            {applyError}
          </div>
        )}

        <footer className="flex flex-wrap items-center justify-between gap-3 border-t border-[var(--ww-border)] px-4 py-3 sm:px-6 sm:py-4">
          <Button type="button" size="sm" variant="secondary" onClick={acceptAllPending}>
            <CheckCheck className="h-4 w-4" /> Accept All Pending
          </Button>
          <div className="flex items-center gap-2">
            <Button
              type="button"
              variant="ghost"
              disabled={applying}
              onClick={() => {
                if (!applyingRef.current) onClose();
              }}
            >
              Cancel
            </Button>
            <Button
              type="button"
              disabled={applying || !canSubmit}
              onClick={() => void handleApply()}
            >
              {applying
                ? 'Applying…'
                : acceptedCount > 0
                  ? `Apply ${acceptedCount} ${acceptedCount === 1 ? 'Change' : 'Changes'}`
                  : 'Save Decisions'}
            </Button>
          </div>
        </footer>
      </div>
    </div>
  );
}
