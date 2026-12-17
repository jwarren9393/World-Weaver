import React from 'react';

export interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: 'primary' | 'secondary' | 'ghost' | 'danger';
  size?: 'sm' | 'md';
}

export function Button({
  variant = 'secondary',
  size = 'md',
  className = '',
  type = 'button',
  ...props
}: ButtonProps): React.JSX.Element {
  const base =
    'inline-flex items-center justify-center gap-2 rounded-lg font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--ww-accent)] disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer';

  const sizeClass = size === 'sm' ? 'px-3 py-1.5 text-xs' : 'px-4 py-2 text-sm';

  const variantClass =
    variant === 'primary'
      ? 'bg-[var(--ww-accent)] text-[var(--ww-accent-contrast)] hover:opacity-90'
      : variant === 'danger'
        ? 'bg-[var(--ww-danger)] text-white hover:opacity-90'
        : variant === 'ghost'
          ? 'bg-transparent text-[var(--ww-text)] hover:bg-[var(--ww-surface-elevated)]'
          : 'bg-[var(--ww-surface-elevated)] text-[var(--ww-text)] border border-[var(--ww-border)] hover:border-[var(--ww-accent)]';

  return <button type={type} className={`${base} ${sizeClass} ${variantClass} ${className}`} {...props} />;
}
