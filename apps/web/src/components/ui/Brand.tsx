import Link from 'next/link';

export function Brand() {
  return (
    <Link
      href="/"
      className="inline-flex min-h-11 items-center gap-2.5 font-bold tracking-[-0.01em] text-text"
    >
      <span aria-hidden="true" className="block size-[22px] rotate-45 scale-[.8] rounded-md bg-accent" />
      Code Pioneers
    </Link>
  );
}
