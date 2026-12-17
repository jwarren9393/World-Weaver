import React from 'react';

export interface CardProps extends React.HTMLAttributes<HTMLDivElement> {
  elevated?: boolean;
}

export function Card({
  elevated = false,
  className = '',
  children,
  ...props
}: CardProps): React.JSX.Element {
  const bg = elevated ? 'bg-[var(--ww-surface-elevated)]' : 'bg-[var(--ww-surface)]';
  return (
    <div
      className={`rounded-xl border border-[var(--ww-border)] ${bg} p-5 shadow-xs ${className}`}
      {...props}
    >
      {children}
    </div>
  );
}
