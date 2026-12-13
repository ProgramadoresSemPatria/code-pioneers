export type LogoVariant = 'default' | 'light' | 'mono' | 'app';

const COLORS: Record<LogoVariant, { flag: string; stroke: string; bg?: string }> = {
  default: { flag: 'var(--color-accent)', stroke: 'var(--color-text)' },
  light: { flag: '#6d5ce8', stroke: '#0a0a0c' },
  mono: { flag: 'currentColor', stroke: 'currentColor' },
  app: { flag: 'var(--color-text)', stroke: 'var(--color-accent-ink)', bg: 'var(--color-accent)' },
};

type Props = {
  variant?: LogoVariant;
  size?: number;
  /** Com title o símbolo vira imagem nomeada; sem ele é decorativo. */
  title?: string;
  className?: string;
};

/** Símbolo da marca: o pico (^) com a bandeira do certificado no topo. Ver docs/brand.md. */
export function Logo({ variant = 'default', size = 28, title, className }: Props) {
  const c = COLORS[variant];
  const a11y = title
    ? ({ role: 'img', 'aria-label': title } as const)
    : ({ 'aria-hidden': true } as const);
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 64 64"
      width={size}
      height={size}
      className={className}
      focusable="false"
      {...a11y}
    >
      {c.bg && <rect width="64" height="64" rx="15" fill={c.bg} />}
      <path d="M32 7 L49 13 L32 19 Z" fill={c.flag} />
      <path d="M32 25 V7" stroke={c.stroke} strokeWidth="4.5" strokeLinecap="round" />
      <path
        d="M9 53 L32 25 L55 53"
        fill="none"
        stroke={c.stroke}
        strokeWidth="7"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}
