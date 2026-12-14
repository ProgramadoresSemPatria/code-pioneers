import type { ButtonHTMLAttributes } from 'react';

type Props = ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: 'primary' | 'ghost';
  /** Enquanto carrega: desabilitado + aria-busy (evita duplo envio). */
  loading?: boolean;
};

export function buttonClass(variant: 'primary' | 'ghost' = 'primary', extra?: string): string {
  return ['cp-btn', variant === 'primary' ? 'cp-btn-primary' : 'cp-btn-ghost', extra]
    .filter(Boolean)
    .join(' ');
}

export function ArrowIcon() {
  return (
    <span className="cp-btn-arrow" aria-hidden="true">
      <svg width="16" height="16" viewBox="0 0 16 16" fill="none">
        <path
          d="M3 8h9.5M8.5 3.5 13 8l-4.5 4.5"
          stroke="currentColor"
          strokeWidth="1.75"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    </span>
  );
}

export function Button({
  variant = 'primary',
  loading = false,
  disabled,
  className,
  children,
  type = 'button',
  ...rest
}: Props) {
  return (
    <button
      {...rest}
      type={type}
      className={buttonClass(variant, className)}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
    >
      <span className="cp-btn-label">{children}</span>
      {variant === 'primary' ? <ArrowIcon /> : null}
    </button>
  );
}
