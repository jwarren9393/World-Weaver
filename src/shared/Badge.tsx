import React from 'react';

export interface BadgeProps {
  tone?: 'neutral' | 'accent' | 'success' | 'warning' | 'danger';
  children: React.ReactNode;
  className?: string;
}

export function Badge({
  tone = 'neutral',
  children,
  className = '',
}: BadgeProps): React.JSX.Element {
  const toneStyle =
    tone === 'accent'
      ? 'border-[var(--ww-accent)]/40 bg-[var(--ww-accent)]/10 text-[var(--ww-accent)]'
      : tone === 'success'
        ? 'border-[var(--ww-success)]/40 bg-[var(--ww-success)]/10 text-[var(--ww-success)]'
        : tone === 'warning'
          ? 'border-[var(--ww-warning)]/40 bg-[var(--ww-warning)]/10 text-[var(--ww-warning)]'
          : tone === 'danger'
            ? 'border-[var(--ww-danger)]/40 bg-[var(--ww-danger)]/10 text-[var(--ww-danger)]'
            : 'border-[var(--ww-border)] bg-[var(--ww-surface-elevated)] text-[var(--ww-text-muted)]';

  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-medium ${toneStyle} ${className}`}
    >
      {children}
    </span>
  );
}
