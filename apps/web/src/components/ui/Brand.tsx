import Link from 'next/link';
import { Logo } from './Logo';

export function Brand({ href = '/' }: { href?: '/' | '/painel' }) {
  return (
    <Link
      href={href}
      className="inline-flex min-h-11 items-center gap-2.5 font-display text-[20px] font-semibold tracking-[-0.03em] text-text"
    >
      <Logo size={28} />
      Code Pioneers
    </Link>
  );
}
