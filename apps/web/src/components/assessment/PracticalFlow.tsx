'use client';

import Link from 'next/link';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  assessmentAcceptedSchema,
  assessmentViewSchema,
  type AssessmentView,
} from '@cp/shared/dto/assessment';
import { challengeDtoSchema, enrollmentOverviewSchema, type EnrollmentOverview } from '@cp/shared/dto/enrollment';
import { Markdown } from '@/components/Markdown';
import { Alert } from '@/components/ui/Alert';
import { Button } from '@/components/ui/Button';
import { Reveal } from '@/components/ui/Reveal';
import { api, ApiErrorWeb } from '@/lib/api';
import { practicalProblem, sampleHref } from '@/lib/assessment/practical';
import { PollTimeoutError, pollUntil } from '@/lib/poll';
import { useApiResource } from '@/lib/useApiResource';
import { LinkButton } from './AssessmentShell';
import { PracticalForm } from './PracticalForm';
import { PracticalReview } from './PracticalReview';
import { useAuthRedirect } from './useAuthRedirect';

type Phase = 'form' | 'sending' | 'polling' | 'done' | 'failed' | 'timeout';
type Summary = EnrollmentOverview['assessments']['practical'];

function Challenge({ slug, collapsed }: { slug: string; collapsed: boolean }) {
  const { data, error } = useApiResource(`/trails/${encodeURIComponent(slug)}/challenge`, challengeDtoSchema);
  if (error) {
    return (
      <div className="mt-8 max-w-[560px]">
        <Alert tone="danger">Não foi possível carregar o enunciado. Recarregue a página.</Alert>
      </div>
    );
  }
  if (!data) return <p role="status" className="mt-8 text-[15px] text-muted">Carregando o enunciado…</p>;

  const body = (
    <>
      <Markdown source={data.desafio} />
      {data.amostras.length > 0 ? (
        <div className="mt-8">
          <h2 className="font-display text-xl font-semibold">Arquivos de apoio</h2>
          <ul className="mt-3 space-y-1">
            {data.amostras.map((a) => {
              const href = sampleHref(a.url);
              return href ? (
                <li key={a.url}>
                  <a
                    href={href}
                    download={a.name}
                    className="inline-flex min-h-11 items-center gap-2 font-medium text-accent underline underline-offset-2"
                  >
                    {a.name}
                    <span className="sr-only"> (baixar)</span>
                  </a>
                </li>
              ) : null;
            })}
          </ul>
        </div>
      ) : null}
      <details className="mt-8 max-w-[68ch]">
        <summary className="inline-flex min-h-11 cursor-pointer items-center font-medium text-accent underline-offset-2 hover:underline">
          Como a IA avalia (rubrica)
        </summary>
        <Markdown source={data.rubrica} />
      </details>
    </>
  );

  return collapsed ? (
    <details className="mt-10 max-w-[68ch] border-t border-line pt-4">
      <summary className="inline-flex min-h-11 cursor-pointer items-center font-medium text-accent underline-offset-2 hover:underline">
        Ver o enunciado do desafio
      </summary>
      <div className="mt-2">{body}</div>
    </details>
  ) : (
    <Reveal i={2} className="mt-8">
      {body}
    </Reveal>
  );
}

export function PracticalFlow({
  slug,
  summary,
  examDone,
}: {
  slug: string;
  summary: Summary;
  examDone: boolean;
}) {
  const toLogin = useAuthRedirect();
  const [phase, setPhase] = useState<Phase>(summary ? 'polling' : 'form');
  const [view, setView] = useState<AssessmentView | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [needsExam, setNeedsExam] = useState(false);
  const idRef = useRef<string | null>(summary?.id ?? null);
  const controller = useRef<AbortController | null>(null);
  const [retrying, setRetrying] = useState(false);
  const busy = useRef(false);
  /** O envio em andamento partiu de `failed`: se falhar, volta para `failed` (mantém o retry). */
  const resubmitting = useRef(false);
  const statusRef = useRef<HTMLDivElement>(null);
  const mountedRef = useRef(false);

  const poll = useCallback(async () => {
    const id = idRef.current;
    if (!id) return;
    controller.current?.abort();
    const ctrl = new AbortController();
    controller.current = ctrl;
    setProblem(null);
    setPhase('polling');
    try {
      const v = await pollUntil(
        () => api(`/assessments/${encodeURIComponent(id)}`, { schema: assessmentViewSchema }),
        (x) => x.status === 'COMPLETED' || x.status === 'FAILED_AI',
        { signal: ctrl.signal },
      );
      setView(v);
      setPhase(v.status === 'COMPLETED' ? 'done' : 'failed');
    } catch (err) {
      if (ctrl.signal.aborted) return;
      if (toLogin(err)) return;
      if (!(err instanceof PollTimeoutError)) setProblem('Não foi possível consultar a avaliação.');
      setPhase('timeout');
    }
  }, [toLogin]);

  useEffect(() => {
    if (summary) void poll();
    return () => controller.current?.abort();
    // Só na montagem: `summary` é o estado ao abrir a tela.
  }, []);

  // O botão focado some ao enviar: leva o foco à região de status (não na montagem).
  useEffect(() => {
    if (mountedRef.current && (phase === 'sending' || phase === 'polling')) statusRef.current?.focus();
    mountedRef.current = true;
  }, [phase]);

  /** O prático já existe (outra aba, envio anterior): pega o id no painel e retoma. */
  async function resume() {
    try {
      const o = await api('/enrollments/me', { schema: enrollmentOverviewSchema });
      const id = o.assessments.practical?.id;
      if (id) {
        idRef.current = id;
        await poll();
        return;
      }
    } catch (err) {
      if (toLogin(err)) return;
    }
    setProblem('Você já enviou o desafio. Recarregue a página para ver o resultado.');
    setPhase('form');
  }

  function fail(err: unknown) {
    if (toLogin(err)) return;
    const p = err instanceof ApiErrorWeb ? practicalProblem(err.status, err.code) : practicalProblem(0, '');
    if (p.kind === 'resume') return void resume();
    if (p.kind === 'exam-pending') {
      setNeedsExam(true);
      setProblem(null);
    } else {
      setProblem(p.text);
    }
    const fromFailed = resubmitting.current;
    resubmitting.current = false;
    setPhase((cur) => (cur === 'sending' && !fromFailed ? 'form' : 'failed'));
  }

  async function submit(repoUrl: string) {
    if (busy.current) return;
    busy.current = true;
    resubmitting.current = phase === 'failed';
    setPhase('sending');
    setProblem(null);
    setNeedsExam(false);
    try {
      const accepted = await api('/assessments/practical', {
        method: 'POST',
        body: JSON.stringify({ repoUrl }),
        schema: assessmentAcceptedSchema,
      });
      idRef.current = accepted.assessmentId;
      busy.current = false;
      resubmitting.current = false;
      await poll();
    } catch (err) {
      busy.current = false;
      fail(err);
    }
  }

  async function retry() {
    const id = idRef.current;
    if (busy.current || !id) return;
    busy.current = true;
    setRetrying(true);
    setProblem(null);
    try {
      const accepted = await api(`/assessments/${encodeURIComponent(id)}/retry`, {
        method: 'POST',
        schema: assessmentAcceptedSchema,
      });
      idRef.current = accepted.assessmentId;
      busy.current = false;
      setRetrying(false);
      await poll();
    } catch (err) {
      busy.current = false;
      setRetrying(false);
      if (toLogin(err)) return;
      const p = err instanceof ApiErrorWeb ? practicalProblem(err.status, err.code) : null;
      setProblem(p && p.kind === 'message' ? p.text : 'Não foi possível tentar de novo. Recarregue a página.');
    }
  }

  const showForm = (phase === 'form' || phase === 'sending' || phase === 'failed') && examDone && !needsExam;

  return (
    <>
      <Challenge slug={slug} collapsed={phase !== 'form' && phase !== 'sending'} />

      {!examDone && phase === 'form' ? (
        <div className="mt-8 max-w-[560px]">
          <Alert tone="danger">
            Conclua a prova antes de enviar o desafio. <Link href="/avaliacao/prova">Ir para a prova</Link>
          </Alert>
        </div>
      ) : null}
      {needsExam ? (
        <div className="mt-8 max-w-[560px]">
          <Alert tone="danger">
            Conclua a prova antes de enviar o desafio. <Link href="/avaliacao/prova">Ir para a prova</Link>
          </Alert>
        </div>
      ) : null}

      {phase === 'failed' && showForm ? (
        <p className="mt-8 max-w-[560px] text-[15px] text-muted">
          O repositório mudou, foi apagado ou ficou privado? Envie outra URL.
        </p>
      ) : null}
      {/* Um só ponto na árvore: o campo mantém a URL em failed → sending → failed. */}
      {showForm ? (
        <PracticalForm sending={phase === 'sending' || retrying} onSubmit={(url) => void submit(url)} />
      ) : null}

      <div ref={statusRef} tabIndex={-1} aria-live="polite" className="mt-6 outline-none">
        {phase === 'sending' || phase === 'polling' ? (
          <p className="text-[15px] text-muted">A IA está avaliando o seu repositório…</p>
        ) : null}
        {phase === 'timeout' ? (
          <p className="text-[15px] font-medium text-text">A avaliação está demorando.</p>
        ) : null}
        {phase === 'failed' ? (
          <p className="text-[15px] font-medium text-text">Não conseguimos corrigir o seu repositório agora.</p>
        ) : null}
      </div>

      {problem ? (
        <div className="mt-4 max-w-[560px]">
          <Alert tone="danger">{problem}</Alert>
        </div>
      ) : null}

      {phase === 'timeout' ? (
        <div className="mt-4">
          <Button onClick={() => void poll()}>Verificar de novo</Button>
        </div>
      ) : null}
      {phase === 'failed' ? (
        <div className="mt-4">
          <Button onClick={() => void retry()} loading={retrying}>
            Tentar de novo
          </Button>
        </div>
      ) : null}

      {phase === 'done' && view ? (
        <>
          <PracticalReview view={view} />
          <LinkButton href="/avaliacao/entrevista" primary>
            Continuar para a entrevista
          </LinkButton>
        </>
      ) : null}
    </>
  );
}
