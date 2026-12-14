import Link from 'next/link';
import type { ReactNode } from 'react';
import { Alert } from '@/components/ui/Alert';
import { Brand } from '@/components/ui/Brand';
import { buttonClass } from '@/components/ui/Button';
import { Reveal } from '@/components/ui/Reveal';
import { ApiErrorWeb } from '@/lib/api';

const STEPS = [
  { href: '/avaliacao/prova', label: 'Prova', key: 'prova' },
  { href: '/avaliacao/pratico', label: 'Desafio prático', key: 'pratico' },
  { href: '/avaliacao/entrevista', label: 'Entrevista', key: 'entrevista' },
] as const;

export type StepKey = (typeof STEPS)[number]['key'];

/** Casca das 3 telas de avaliação: marca, etapas, título e a região de carregamento/erro. */
export function AssessmentShell({
  current,
  eyebrow,
  title,
  children,
}: {
  current: StepKey;
  eyebrow: string;
  title: string;
  children: ReactNode;
}) {
  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-[960px] flex-col px-6 pb-24 pt-8 sm:pt-12">
      <Reveal i={0} as="header" className="flex items-center justify-between gap-4">
        <Brand href="/painel" />
        <Link href="/painel" className="inline-flex min-h-11 items-center text-[14px] font-medium text-muted underline-offset-2 hover:text-text hover:underline">
          Painel
        </Link>
      </Reveal>

      <Reveal i={1} as="div" className="mt-4">
        <nav aria-label="Etapas da avaliação">
          <ol className="flex flex-wrap gap-x-5 gap-y-1 text-[13px] font-medium">
            {STEPS.map((s, i) => (
              <li key={s.key}>
                <Link
                  href={s.href}
                  aria-current={s.key === current ? 'step' : undefined}
                  className={[
                    'inline-flex min-h-11 items-center gap-2 underline-offset-4 hover:underline',
                    s.key === current ? 'text-text' : 'text-muted',
                  ].join(' ')}
                >
                  <span aria-hidden="true" className="tabular-nums text-faint">{i + 1}</span>
                  {s.label}
                </Link>
              </li>
            ))}
          </ol>
        </nav>
        <p className="mt-4 text-[13px] font-medium uppercase tracking-[0.08em] text-faint">{eyebrow}</p>
        <h1 className="mt-2 max-w-[24ch] font-display text-[clamp(30px,5.5vw,48px)] font-bold leading-[1.05] tracking-[-0.02em]">
          {title}
        </h1>
      </Reveal>

      {children}
    </main>
  );
}

export function Loading() {
  return (
    <p role="status" className="mt-8 text-[15px] text-muted">
      Carregando…
    </p>
  );
}

/** Falha ao carregar o painel (`/enrollments/me`). */
export function LoadProblem({ error }: { error: Error }) {
  const status = error instanceof ApiErrorWeb ? error.status : 0;
  return (
    <div className="mt-8 max-w-[560px]">
      <Alert tone="danger">
        {status === 404 ? (
          <>
            Você ainda não tem uma trilha ativa. <Link href="/trilhas">Escolher uma trilha</Link>
          </>
        ) : (
          <>Não foi possível carregar esta etapa. Recarregue a página.</>
        )}
      </Alert>
    </div>
  );
}

export function NoEnrollment() {
  return (
    <div className="mt-8 max-w-[560px]">
      <Alert tone="danger">
        Você ainda não escolheu uma trilha. <Link href="/trilhas">Escolher uma trilha</Link>
      </Alert>
    </div>
  );
}

export function LinkButton({ href, children, primary = false }: { href: string; children: ReactNode; primary?: boolean }) {
  return (
    <Link href={href} className={buttonClass(primary ? 'primary' : 'ghost', 'mt-6 self-start')}>
      <span className="cp-btn-label">{children}</span>
    </Link>
  );
}
