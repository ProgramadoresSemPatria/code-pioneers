import type { ReactNode } from 'react';

type Props = { tone: 'danger' | 'ok'; children: ReactNode };

export function Alert({ tone, children }: Props) {
  const danger = tone === 'danger';
  return (
    <div
      role="alert"
      data-tone={tone}
      className={[
        'cp-alert flex items-start gap-2.5 border-l-2 px-3.5 py-2.5 text-sm leading-relaxed text-text',
        danger ? 'border-danger bg-danger/[.06]' : 'border-ok bg-ok/[.06]',
      ].join(' ')}
    >
      <span aria-hidden="true" className={danger ? 'font-bold text-danger' : 'font-bold text-ok'}>
        {danger ? '!' : '✓'}
      </span>
      <div className="[&_a]:font-semibold [&_a]:text-accent [&_a]:underline-offset-2 [&_a:hover]:underline">
        {children}
      </div>
    </div>
  );
}
