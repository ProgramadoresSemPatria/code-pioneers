'use client';

import Link from 'next/link';
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  examSubmitResultSchema,
  type ExamStartResponse,
  type ExamSubmitResult,
} from '@cp/shared/dto/assessment';
import { Alert } from '@/components/ui/Alert';
import { Button } from '@/components/ui/Button';
import { api, ApiErrorWeb } from '@/lib/api';
import { createQuestionTimer } from '@/lib/assessment/question-timer';
import { useIntegrityCapture } from '@/lib/integrity/capture';
import { useAuthRedirect } from './useAuthRedirect';

const LETTERS = ['A', 'B', 'C', 'D'] as const;

type Step = { kind: 'question'; index: number } | { kind: 'review' };

function submitProblem(err: unknown): string {
  if (err instanceof ApiErrorWeb && err.code === 'ALREADY_SUBMITTED') {
    return 'Esta prova já foi enviada. Volte ao painel para ver o resultado.';
  }
  if (err instanceof ApiErrorWeb && err.status === 429) {
    return 'Muitos envios seguidos. Aguarde um minuto e tente de novo.';
  }
  return 'Não foi possível enviar a prova. Suas respostas continuam aqui; tente de novo.';
}

export function ExamRunner({
  exam,
  onSubmitted,
}: {
  exam: ExamStartResponse;
  onSubmitted: (result: ExamSubmitResult) => void;
}) {
  const { questions } = exam;
  const toLogin = useAuthRedirect();
  const { bind } = useIntegrityCapture({ assessmentId: exam.assessmentId, enabled: true });
  const timer = useRef(createQuestionTimer());
  const [step, setStep] = useState<Step>({ kind: 'question', index: 0 });
  const [answers, setAnswers] = useState<Record<string, number>>({});
  const [confirming, setConfirming] = useState(false);
  const [sending, setSending] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const busy = useRef(false);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const confirmRef = useRef<HTMLDivElement>(null);
  const mounted = useRef(false);

  const stepKey = step.kind === 'question' ? `q${step.index}` : 'review';
  const total = questions.length;
  const unanswered = useMemo(() => questions.filter((q) => answers[q.questionId] === undefined).length, [questions, answers]);

  // O tempo corre só enquanto a questão está na tela (revisão e envio não contam).
  useEffect(() => {
    if (step.kind === 'question') timer.current.enter(questions[step.index]!.questionId);
    else timer.current.leave();
    // Move o foco ao título da nova etapa (não na montagem, para não roubar o foco da página).
    if (mounted.current) headingRef.current?.focus();
    mounted.current = true;
  }, [stepKey]);

  useEffect(() => {
    if (confirming) confirmRef.current?.focus();
  }, [confirming]);

  async function send() {
    if (busy.current || unanswered > 0) return; // trava síncrona: o duplo clique não passa daqui
    busy.current = true;
    setSending(true);
    setProblem(null);
    timer.current.leave();
    try {
      const result = await api(`/assessments/${encodeURIComponent(exam.assessmentId)}/submit`, {
        method: 'POST',
        body: JSON.stringify({
          answers: questions.map((q) => ({
            questionId: q.questionId,
            optionIndex: answers[q.questionId]!,
            timeSpentMs: timer.current.total(q.questionId),
          })),
        }),
        schema: examSubmitResultSchema,
      });
      onSubmitted(result);
      return; // a tela troca para o resultado; o botão segue travado
    } catch (err) {
      if (toLogin(err)) return;
      setProblem(submitProblem(err));
      setConfirming(false);
    }
    busy.current = false;
    setSending(false);
  }

  if (step.kind === 'review') {
    return (
      <section aria-labelledby="revisao-titulo" className="mt-10 max-w-[68ch]" {...bind}>
        <h2 id="revisao-titulo" ref={headingRef} tabIndex={-1} className="font-display text-2xl font-semibold tracking-[-0.01em] outline-none">
          Revise antes de enviar
        </h2>
        <p className="mt-3 text-[15px] leading-relaxed text-muted">
          Escolha uma questão para mudar a resposta. Depois do envio, a prova não pode ser refeita.
        </p>

        <ol className="mt-6 border-t border-line">
          {questions.map((q, i) => {
            const picked = answers[q.questionId];
            return (
              <li key={q.questionId} className="border-b border-line">
                <button
                  type="button"
                  disabled={sending}
                  onClick={() => {
                    setConfirming(false);
                    setStep({ kind: 'question', index: i });
                  }}
                  className="-mx-3 flex min-h-[52px] w-[calc(100%+1.5rem)] items-center justify-between gap-4 rounded-md px-3 py-2.5 text-left transition-colors hover:bg-white/[0.04] disabled:cursor-not-allowed"
                >
                  <span className="text-[15px] font-medium">Questão {i + 1}</span>
                  <span className={picked === undefined ? 'text-[14px] font-medium text-danger' : 'text-[14px] text-muted'}>
                    {picked === undefined ? 'Sem resposta' : `Alternativa ${LETTERS[picked]}`}
                  </span>
                </button>
              </li>
            );
          })}
        </ol>

        {unanswered > 0 ? (
          <p id="revisao-pendentes" className="mt-5 text-[14px] font-medium text-danger">
            {unanswered} {unanswered === 1 ? 'questão sem resposta' : 'questões sem resposta'}. Responda todas para enviar.
          </p>
        ) : null}

        {problem ? (
          <div className="mt-5 max-w-[560px]">
            <Alert tone="danger">
              {problem}{' '}
              {problem.startsWith('Esta prova já') ? <Link href="/painel">Ir para o painel</Link> : null}
            </Alert>
          </div>
        ) : null}

        {!confirming ? (
          <div className="mt-6 flex flex-wrap gap-3">
            <Button onClick={() => setConfirming(true)} disabled={unanswered > 0} aria-describedby={unanswered > 0 ? 'revisao-pendentes' : undefined}>
              Enviar prova
            </Button>
          </div>
        ) : (
          <div
            ref={confirmRef}
            tabIndex={-1}
            role="group"
            aria-labelledby="confirma-titulo"
            className="mt-6 max-w-[520px] border-l-2 border-accent bg-white/[0.03] px-4 py-4 outline-none"
          >
            <p id="confirma-titulo" className="text-[15px] font-semibold">
              Enviar a prova agora?
            </p>
            <p className="mt-1.5 text-[14px] leading-relaxed text-muted">
              As {total} respostas serão enviadas e você não poderá alterá-las.
            </p>
            <div className="mt-4 flex flex-wrap gap-3">
              <Button onClick={() => void send()} loading={sending}>
                Confirmar envio
              </Button>
              <Button variant="ghost" onClick={() => setConfirming(false)} disabled={sending}>
                Voltar
              </Button>
            </div>
          </div>
        )}
      </section>
    );
  }

  const q = questions[step.index]!;
  const picked = answers[q.questionId];
  const last = step.index === total - 1;

  return (
    <section aria-labelledby="questao-titulo" className="mt-10 max-w-[68ch]" {...bind}>
      <h2 id="questao-titulo" ref={headingRef} tabIndex={-1} className="text-[13px] font-medium uppercase tracking-[0.08em] text-faint outline-none">
        Questão {step.index + 1} de {total}
      </h2>
      <div
        role="progressbar"
        aria-label="Progresso da prova"
        aria-valuemin={1}
        aria-valuenow={step.index + 1}
        aria-valuemax={total}
        className="mt-3 flex gap-1"
      >
        {questions.map((item, i) => (
          <span
            key={item.questionId}
            className={[
              'h-1 flex-1 rounded-full',
              i === step.index ? 'bg-accent' : answers[item.questionId] !== undefined ? 'bg-accent/45' : 'bg-line-strong',
            ].join(' ')}
          />
        ))}
      </div>

      <fieldset className="mt-6 min-w-0">
        <legend className="whitespace-pre-wrap text-[19px] font-semibold leading-snug">{q.statement}</legend>
        <div className="mt-5 border-t border-line">
          {q.options.map((opt, i) => (
            <label
              key={i}
              className="flex min-h-[56px] cursor-pointer items-start gap-3.5 border-b border-line px-3 py-3.5 transition-colors hover:bg-white/[0.04] has-[:checked]:bg-white/[0.06] has-[:focus-visible]:outline has-[:focus-visible]:outline-2 has-[:focus-visible]:-outline-offset-2 has-[:focus-visible]:outline-accent"
            >
              <input
                type="radio"
                name={`q-${q.questionId}`}
                value={i}
                checked={picked === i}
                onChange={() => setAnswers((a) => ({ ...a, [q.questionId]: i }))}
                className="mt-0.5 size-5 shrink-0 accent-[var(--color-accent)]"
              />
              <span className="min-w-0 break-words text-[16px] leading-snug">
                <span aria-hidden="true" className="mr-2 font-semibold tabular-nums text-faint">{LETTERS[i]}</span>
                {opt}
              </span>
            </label>
          ))}
        </div>
      </fieldset>

      <div className="mt-6 flex flex-wrap gap-3">
        {step.index > 0 ? (
          <Button variant="ghost" onClick={() => setStep({ kind: 'question', index: step.index - 1 })}>
            Anterior
          </Button>
        ) : null}
        <Button
          onClick={() => setStep(last ? { kind: 'review' } : { kind: 'question', index: step.index + 1 })}
        >
          {last ? 'Revisar respostas' : 'Próxima'}
        </Button>
      </div>
    </section>
  );
}
