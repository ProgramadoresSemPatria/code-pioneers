'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import {
  enrollmentOverviewSchema,
  type EnrollmentOverview,
} from '@cp/shared/dto/enrollment';
import { Alert } from '@/components/ui/Alert';
import { Brand } from '@/components/ui/Brand';
import { ArrowIcon, buttonClass } from '@/components/ui/Button';
import { Reveal } from '@/components/ui/Reveal';
import { api, ApiErrorWeb } from '@/lib/api';

const LOGIN = '/login?next=' + encodeURIComponent('/painel');

type Lesson = EnrollmentOverview['modules'][number]['lessons'][number];

function minutes(sec: number): string {
  return `${Math.max(1, Math.round(sec / 60))} min`;
}

function LockIcon() {
  return (
    <svg aria-hidden="true" width="14" height="14" viewBox="0 0 16 16" fill="none" className="shrink-0">
      <rect x="3" y="7" width="10" height="7" rx="1.5" stroke="currentColor" strokeWidth="1.5" />
      <path d="M5.5 7V5a2.5 2.5 0 0 1 5 0v2" stroke="currentColor" strokeWidth="1.5" />
    </svg>
  );
}

function CheckIcon() {
  return (
    <svg aria-hidden="true" width="16" height="16" viewBox="0 0 16 16" fill="none" className="shrink-0 text-ok">
      <path d="m3.5 8.5 3 3 6-7" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function lessonNote(l: Lesson): string | null {
  const c = l.comprehension;
  if (!c) return null;
  if (c.status === 'DONE' && c.aiLevel) return `Nível ${c.aiLevel}`;
  if (c.status === 'PENDING') return 'Avaliação pendente';
  return null;
}

function LessonRow({ lesson, unlocked }: { lesson: Lesson; unlocked: boolean }) {
  const note = lessonNote(lesson);
  const body = (
    <>
      <span className="flex w-4 justify-center">
        {lesson.completed ? <CheckIcon /> : <span aria-hidden="true" className="size-2 rounded-full bg-line-strong" />}
      </span>
      <span className="min-w-0 flex-1">
        <span className="block text-[15px] leading-snug">{lesson.title}</span>
        <span className="mt-0.5 block text-[13px] text-faint">
          {lesson.type === 'VIDEO' ? 'Vídeo' : 'Leitura'} · {minutes(lesson.durationSec)}
          {lesson.completed ? <span className="sr-only"> · concluída</span> : null}
        </span>
      </span>
      {note ? <span className="text-[13px] font-medium text-accent">{note}</span> : null}
    </>
  );
  const row = 'flex min-h-[52px] items-center gap-3 py-2.5';
  return (
    <li className="border-t border-line first:border-t-0">
      {unlocked ? (
        <Link href={`/aulas/${lesson.id}`} className={`${row} -mx-3 rounded-md px-3 transition-colors hover:bg-white/[0.04]`}>
          {body}
        </Link>
      ) : (
        <div className={`${row} text-faint`}>{body}</div>
      )}
    </li>
  );
}

export function PainelView() {
  const router = useRouter();
  const [data, setData] = useState<EnrollmentOverview | null>(null);
  const [loadError, setLoadError] = useState(false);

  useEffect(() => {
    let alive = true;
    api('/enrollments/me', { schema: enrollmentOverviewSchema })
      .then((o) => alive && setData(o))
      .catch((err) => {
        if (!alive) return;
        if (err instanceof ApiErrorWeb && err.status === 401) router.replace(LOGIN);
        else setLoadError(true);
      });
    return () => {
      alive = false;
    };
  }, [router]);

  const modules = data ? [...data.modules].sort((a, b) => a.position - b.position) : [];
  const total = modules.reduce((n, m) => n + m.lessons.length, 0);
  const done = modules.reduce((n, m) => n + m.lessons.filter((l) => l.completed).length, 0);

  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-[960px] flex-col px-6 pb-20 pt-8 sm:pt-12">
      <Reveal i={0} as="header">
        <Brand />
      </Reveal>

      <div aria-live="polite" className="mt-8">
        {loadError ? (
          <Alert tone="danger">Não foi possível carregar o painel. Recarregue a página.</Alert>
        ) : !data ? (
          <p role="status" className="text-[15px] text-muted">Carregando…</p>
        ) : null}
      </div>

      {data && !data.enrollment ? (
        <Reveal i={1} className="mt-6">
          <h1 className="font-display text-[clamp(28px,5vw,44px)] font-bold leading-[1.05] tracking-[-0.02em]">
            Você ainda não escolheu uma trilha
          </h1>
          <p className="mt-4 max-w-[48ch] text-[15px] leading-relaxed text-muted">
            Escolha uma para ver aqui seus módulos, aulas e o progresso até a prova.
          </p>
          <Link href="/trilhas" className={buttonClass('primary', 'mt-8')}>
            <span className="cp-btn-label">Escolher uma trilha</span>
            <ArrowIcon />
          </Link>
        </Reveal>
      ) : null}

      {data?.enrollment ? (
        <>
          <Reveal i={1} as="div" className="mt-4">
            <p className="text-[13px] font-medium uppercase tracking-[0.08em] text-faint">Sua trilha</p>
            <h1 className="mt-2 font-display text-[clamp(32px,6vw,52px)] font-bold leading-[1.05] tracking-[-0.02em]">
              {data.enrollment.trail.name}
            </h1>
          </Reveal>

          <Reveal i={2} className="mt-8 max-w-[480px]">
            <p className="text-[15px] font-medium">
              {done} de {total} aulas concluídas
            </p>
            <div
              role="progressbar"
              aria-label="Progresso nas aulas"
              aria-valuemin={0}
              aria-valuenow={done}
              aria-valuemax={total}
              className="mt-3 h-1.5 overflow-hidden rounded-full bg-line"
            >
              <div
                className="h-full origin-left rounded-full bg-accent transition-transform duration-300 motion-reduce:transition-none"
                style={{ transform: `scaleX(${total ? done / total : 0})` }}
              />
            </div>
          </Reveal>

          <div className="mt-12 flex flex-col gap-10">
            {modules.map((m, n) => (
              <Reveal key={m.id} i={3 + n} className="border-t border-line-strong pt-5">
                <section aria-labelledby={`mod-${m.id}`} className="grid gap-x-10 md:grid-cols-[240px_1fr]">
                  <div>
                    <h2 id={`mod-${m.id}`} className="font-display text-xl font-semibold leading-tight tracking-[-0.01em]">
                      {m.title}
                    </h2>
                    {!m.unlocked ? (
                      <p className="mt-2 flex items-center gap-1.5 text-[13px] text-faint">
                        <LockIcon />
                        <span>Travado</span>
                      </p>
                    ) : null}
                  </div>
                  <ul className="mt-3 list-none p-0 md:mt-0">
                    {m.lessons.map((l) => (
                      <LessonRow key={l.id} lesson={l} unlocked={m.unlocked} />
                    ))}
                  </ul>
                </section>
              </Reveal>
            ))}
          </div>

          <Reveal i={4 + modules.length} as="section" className="mt-12 border-t border-line-strong pt-6">
            <h2 className="font-display text-xl font-semibold tracking-[-0.01em]">Prova final</h2>
            {data.canStartExam ? (
              <Link href="/avaliacao/prova" className={buttonClass('primary', 'mt-5')}>
                <span className="cp-btn-label">Iniciar prova</span>
                <ArrowIcon />
              </Link>
            ) : (
              <>
                <button type="button" disabled aria-describedby="prova-motivo" className={buttonClass('primary', 'mt-5')}>
                  <span className="cp-btn-label">Iniciar prova</span>
                </button>
                <p id="prova-motivo" className="mt-3 text-[14px] text-muted">
                  Conclua todas as aulas para liberar a prova.
                </p>
              </>
            )}
          </Reveal>
        </>
      ) : null}
    </main>
  );
}
