import React, { useEffect, useState } from 'react';
import { Archive, GitBranch, GitMerge, Plus, RotateCcw, Trash2, X } from 'lucide-react';
import { Badge, Button } from '../../shared';
import type { TimelineBranchRecord } from '../worlds';
import {
  archiveBranch,
  computeBranchDiff,
  deleteBranch,
  forkBranch,
  mergeBranch,
  restoreBranch,
} from './repository';
import type { BranchDiffSummary } from './types';

export interface BranchManagerModalProps {
  open: boolean;
  worldId: string;
  branches: readonly TimelineBranchRecord[];
  activeBranch: TimelineBranchRecord;
  defaultForkDateOrder?: number;
  onClose: () => void;
  onSelectBranch: (branchId: string) => Promise<void>;
  onBranchesChanged: () => Promise<void>;
}

const STATUS_TONE: Record<
  TimelineBranchRecord['status'],
  'success' | 'accent' | 'neutral' | 'warning'
> = {
  canon: 'success',
  active: 'accent',
  merged: 'neutral',
  archived: 'warning',
};

export function BranchManagerModal({
  open,
  worldId,
  branches,
  activeBranch,
  defaultForkDateOrder = 0,
  onClose,
  onSelectBranch,
  onBranchesChanged,
}: BranchManagerModalProps): React.JSX.Element | null {
  const [name, setName] = useState('');
  const [parentBranchId, setParentBranchId] = useState(activeBranch.id);
  const [forkDateOrder, setForkDateOrder] = useState(defaultForkDateOrder);
  const [summary, setSummary] = useState('');
  const [creating, setCreating] = useState(false);

  const [diffSummary, setDiffSummary] = useState<BranchDiffSummary | null>(null);
  const [diffBranchName, setDiffBranchName] = useState<string>('');
  const [confirmMergeId, setConfirmMergeId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setError(null);
    setName('');
    setSummary('');
    const forkable = branches.filter((b) => b.status === 'canon' || b.status === 'active');
    const safeParent =
      activeBranch.status === 'canon' || activeBranch.status === 'active'
        ? activeBranch.id
        : (forkable[0]?.id ?? activeBranch.id);
    setParentBranchId(safeParent);
    setForkDateOrder(defaultForkDateOrder);
    setDiffSummary(null);
    setConfirmMergeId(null);
    setConfirmDeleteId(null);
  }, [open, activeBranch.id, defaultForkDateOrder]);

  if (!open) return null;

  const branchNameById = new Map(branches.map((b) => [b.id, b.name]));

  const handleFork = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) {
      setError('Give your alternate timeline a name.');
      return;
    }
    setCreating(true);
    setError(null);
    try {
      const created = await forkBranch({
        worldId,
        parentBranchId,
        name: name.trim(),
        forkDateOrder,
        summary,
      });
      await onBranchesChanged();
      await onSelectBranch(created.id);
      setName('');
      setSummary('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not fork timeline.');
    } finally {
      setCreating(false);
    }
  };

  const handleInspectDiff = async (branch: TimelineBranchRecord) => {
    setBusyId(branch.id);
    setError(null);
    try {
      const diff = await computeBranchDiff(branch.id);
      setDiffSummary(diff);
      setDiffBranchName(branch.name);
      setConfirmMergeId(branch.id);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not inspect changes.');
    } finally {
      setBusyId(null);
    }
  };

  const handleConfirmMerge = async (branchId: string) => {
    setBusyId(branchId);
    setError(null);
    try {
      const diff = await mergeBranch(branchId);
      setConfirmMergeId(null);
      setDiffSummary(null);
      await onBranchesChanged();
      await onSelectBranch(diff.targetBranchId);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Merge failed.');
    } finally {
      setBusyId(null);
    }
  };

  const handleArchive = async (branchId: string) => {
    setBusyId(branchId);
    setError(null);
    try {
      await archiveBranch(branchId);
      await onBranchesChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not archive branch.');
    } finally {
      setBusyId(null);
    }
  };

  const handleRestore = async (branchId: string) => {
    setBusyId(branchId);
    setError(null);
    try {
      await restoreBranch(branchId);
      await onBranchesChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not restore branch.');
    } finally {
      setBusyId(null);
    }
  };

  const handleDelete = async (branchId: string) => {
    setBusyId(branchId);
    setError(null);
    try {
      await deleteBranch(branchId);
      setConfirmDeleteId(null);
      await onBranchesChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not discard branch.');
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Timeline Branches"
    >
      <button
        type="button"
        aria-label="Close branches dialog"
        onClick={onClose}
        className="fixed inset-0 bg-black/45 backdrop-blur-[1px]"
      />
      <div className="relative z-10 flex max-h-[90dvh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-[var(--ww-border)] bg-[var(--ww-surface)] shadow-2xl">
        <header className="flex items-center justify-between border-b border-[var(--ww-border)] px-5 py-3.5">
          <div className="flex items-center gap-2.5">
            <GitBranch className="h-5 w-5 text-[var(--ww-accent)]" />
            <div>
              <h2 className="font-literary text-lg font-semibold text-[var(--ww-text)]">
                Timeline Branches
              </h2>
              <p className="text-xs text-[var(--ww-text-muted)]">
                Explore &ldquo;What-If&rdquo; timelines safely — Main Canon stays untouched until you merge.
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

        <div className="flex-1 space-y-5 overflow-y-auto p-5 text-sm">
          {error && (
            <div className="rounded-xl border border-[var(--ww-danger)]/40 bg-[var(--ww-danger)]/10 px-3.5 py-2 text-xs text-[var(--ww-danger)]">
              {error}
            </div>
          )}

          {/* Fork new branch */}
          <form
            onSubmit={(e) => void handleFork(e)}
            className="space-y-3 rounded-xl border border-[var(--ww-border)] bg-[var(--ww-bg)]/60 p-4"
          >
            <h3 className="font-literary text-sm font-semibold text-[var(--ww-text)]">
              Fork a &ldquo;What-If&rdquo; Timeline
            </h3>
            <div className="grid gap-3 sm:grid-cols-3">
              <div className="sm:col-span-2">
                <label className="mb-1 block text-xs text-[var(--ww-text-muted)]">
                  Branch Name
                </label>
                <input
                  type="text"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="e.g. What if the Treaty Failed?"
                  className="w-full rounded-xl border border-[var(--ww-border)] bg-[var(--ww-surface)] px-3 py-1.5 text-xs text-[var(--ww-text)]"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs text-[var(--ww-text-muted)]">
                  Fork at Date Order
                </label>
                <input
                  type="number"
                  value={forkDateOrder}
                  onChange={(e) => setForkDateOrder(Number(e.target.value) || 0)}
                  className="w-full rounded-xl border border-[var(--ww-border)] bg-[var(--ww-surface)] px-3 py-1.5 text-xs text-[var(--ww-text)]"
                />
              </div>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-xs text-[var(--ww-text-muted)]">
                  Fork From
                </label>
                <select
                  value={parentBranchId}
                  onChange={(e) => setParentBranchId(e.target.value)}
                  className="w-full rounded-xl border border-[var(--ww-border)] bg-[var(--ww-surface)] px-3 py-1.5 text-xs text-[var(--ww-text)]"
                >
                  {branches
                    .filter((b) => b.status === 'canon' || b.status === 'active')
                    .map((b) => (
                      <option key={b.id} value={b.id}>
                        {b.name}
                      </option>
                    ))}
                </select>
              </div>
              <div>
                <label className="mb-1 block text-xs text-[var(--ww-text-muted)]">
                  Premise (optional)
                </label>
                <input
                  type="text"
                  value={summary}
                  onChange={(e) => setSummary(e.target.value)}
                  placeholder="What diverged here?"
                  className="w-full rounded-xl border border-[var(--ww-border)] bg-[var(--ww-surface)] px-3 py-1.5 text-xs text-[var(--ww-text)]"
                />
              </div>
            </div>

            <div className="flex justify-end">
              <Button type="submit" size="sm" disabled={creating}>
                <Plus className="h-3.5 w-3.5" /> {creating ? 'Forking…' : 'Fork Timeline'}
              </Button>
            </div>
          </form>

          {/* Diff preview for merge */}
          {diffSummary && confirmMergeId && (
            <div className="space-y-3 rounded-xl border border-[var(--ww-accent)]/50 bg-[var(--ww-accent)]/8 p-4 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <span className="font-literary text-sm font-semibold text-[var(--ww-text)]">
                    Merge &ldquo;{diffBranchName}&rdquo; →{' '}
                    {branchNameById.get(diffSummary.targetBranchId) ?? 'Parent'}
                  </span>
                  <p className="mt-0.5 text-[var(--ww-text-muted)]">
                    {diffSummary.counts.added} added · {diffSummary.counts.modified} modified ·{' '}
                    {diffSummary.counts.deleted} deleted
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={() => {
                      setConfirmMergeId(null);
                      setDiffSummary(null);
                    }}
                  >
                    Cancel
                  </Button>
                  <Button
                    size="sm"
                    disabled={busyId === confirmMergeId}
                    onClick={() => void handleConfirmMerge(confirmMergeId)}
                  >
                    <GitMerge className="h-3.5 w-3.5" /> Confirm Merge
                  </Button>
                </div>
              </div>

              {diffSummary.items.length > 0 ? (
                <div className="max-h-36 space-y-1 overflow-y-auto rounded-lg border border-[var(--ww-border)] bg-[var(--ww-surface)] p-2">
                  {diffSummary.items.map((item) => (
                    <div key={`${item.domain}-${item.id}`} className="flex items-center gap-2">
                      <Badge
                        tone={
                          item.kind === 'added'
                            ? 'success'
                            : item.kind === 'modified'
                              ? 'accent'
                              : 'danger'
                        }
                      >
                        {item.kind}
                      </Badge>
                      <span className="text-[11px] uppercase text-[var(--ww-text-muted)]">
                        {item.domain}
                      </span>
                      <span className="truncate font-medium text-[var(--ww-text)]">
                        {item.label}
                      </span>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="text-[var(--ww-text-muted)]">
                  No changes recorded on this branch yet. Merging will mark it as merged.
                </p>
              )}
            </div>
          )}

          {/* Branch list */}
          <div className="space-y-2">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-[var(--ww-text-muted)]">
              All Branches ({branches.length})
            </h3>
            {branches.map((branch) => {
              const isCurrent = branch.id === activeBranch.id;
              const isCanon = branch.status === 'canon';
              const isBusy = busyId === branch.id;

              return (
                <div
                  key={branch.id}
                  className={`flex flex-wrap items-center justify-between gap-3 rounded-xl border px-4 py-3 text-xs ${
                    isCurrent
                      ? 'border-[var(--ww-accent)] bg-[var(--ww-accent)]/8'
                      : 'border-[var(--ww-border)] bg-[var(--ww-surface-elevated)]'
                  }`}
                >
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-literary text-sm font-semibold text-[var(--ww-text)]">
                        {branch.name}
                      </span>
                      <Badge tone={STATUS_TONE[branch.status]}>{branch.status}</Badge>
                      {isCurrent && <Badge tone="accent">Viewing</Badge>}
                    </div>
                    <p className="text-[var(--ww-text-muted)]">
                      {isCanon
                        ? 'Primary canonical timeline (protected).'
                        : `Forked from ${branchNameById.get(branch.parentBranchId ?? '') ?? 'Main Canon'} at order ${branch.forkDateOrder}${branch.summary ? ` · ${branch.summary}` : ''}`}
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5">
                    {!isCurrent && (
                      <Button
                        size="sm"
                        variant="secondary"
                        onClick={() => void onSelectBranch(branch.id)}
                      >
                        Switch
                      </Button>
                    )}

                    {branch.status === 'active' && (
                      <>
                        <Button
                          size="sm"
                          variant="secondary"
                          disabled={isBusy}
                          onClick={() => void handleInspectDiff(branch)}
                          title="Review diff & merge into parent"
                        >
                          <GitMerge className="h-3.5 w-3.5" /> Merge
                        </Button>
                        <Button
                          size="sm"
                          variant="ghost"
                          disabled={isBusy}
                          onClick={() => void handleArchive(branch.id)}
                          title="Archive branch"
                        >
                          <Archive className="h-3.5 w-3.5" />
                        </Button>
                      </>
                    )}

                    {branch.status === 'archived' && (
                      <Button
                        size="sm"
                        variant="ghost"
                        disabled={isBusy}
                        onClick={() => void handleRestore(branch.id)}
                        title="Restore branch"
                      >
                        <RotateCcw className="h-3.5 w-3.5" />
                      </Button>
                    )}

                    {!isCanon &&
                      (confirmDeleteId === branch.id ? (
                        <div className="flex items-center gap-1">
                          <Button
                            size="sm"
                            variant="danger"
                            disabled={isBusy}
                            onClick={() => void handleDelete(branch.id)}
                          >
                            Discard
                          </Button>
                          <Button
                            size="sm"
                            variant="ghost"
                            onClick={() => setConfirmDeleteId(null)}
                          >
                            Keep
                          </Button>
                        </div>
                      ) : (
                        <Button
                          size="sm"
                          variant="ghost"
                          disabled={isBusy}
                          onClick={() => setConfirmDeleteId(branch.id)}
                          title="Discard branch"
                        >
                          <Trash2 className="h-3.5 w-3.5 text-[var(--ww-danger)]" />
                        </Button>
                      ))}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}
