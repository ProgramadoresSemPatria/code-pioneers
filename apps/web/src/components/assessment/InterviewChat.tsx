'use client';

import Link from 'next/link';
import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { assessmentAcceptedSchema, assessmentViewSchema, type AssessmentView } from '@cp/shared/dto/assessment';
import { enrollmentOverviewSchema, type EnrollmentOverview } from '@cp/shared/dto/enrollment';
import { Alert } from '@/components/ui/Alert';
import { Button } from '@/components/ui/Button';
import { Reveal } from '@/components/ui/Reveal';
import { api, ApiErrorWeb } from '@/lib/api';
import { deriveInterview, isWaitingForAi } from '@/lib/assessment/interview-state';
import { useIntegrityCapture } from '@/lib/integrity/capture';
import { PollTimeoutError, pollUntil } from '@/lib/poll';
import { LinkButton } from './AssessmentShell';
import { useAuthRedirect } from './useAuthRedirect';

const MAX = 4000;
const CAPTURE_NOTICE =
  'Para proteger o seu certificado, registramos quando você cola texto, digita muito rápido ou sai da aba. Desses sinais guardamos só números (tamanho e tempo), nunca o conteúdo. Sua resposta é salva para a correção.';

type Summary = EnrollmentOverview['assessments']['interview'];
type Turn = NonNullable<AssessmentView['turns']>[number];

function startProblem(err: unknown): { text: string; needsPractical: boolean } {
  if (err instanceof ApiErrorWeb) {
    if (err.code === 'PRACTICAL_PENDING') return { text: 'Conclua o desafio prático antes da entrevista.', needsPractical: true };
    if (err.status === 501) return { text: 'A entrevista ainda não está disponível. Tente de novo mais tarde.', needsPractical: false };
    if (err.status === 429) return { text: 'Muitos pedidos seguidos. Aguarde um minuto e tente de novo.', needsPractical: false };
  }
  return { text: 'Não foi possível iniciar a entrevista. Tente de novo.', needsPractical: false };
}

export function InterviewChat({ summary, practicalDone }: { summary: Summary; practicalDone: boolean }) {
  const toLogin = useAuthRedirect();
  const [id, setId] = useState<string | null>(summary?.id ?? null);
  const [view, setView] = useState<AssessmentView | null>(null);
  const [text, setText] = useState('');
  const [starting, setStarting] = useState(false);
  const [sending, setSending] = useState(false);
  const [retrying, setRetrying] = useState(false);
  const [timedOut, setTimedOut] = useState(false);
  const [problem, setProblem] = useState<{ text: string; needsPractical: boolean } | null>(null);
  const controller = useRef<AbortController | null>(null);
  const busy = useRef(false);
  const fieldRef = useRef<HTMLTextAreaElement>(null);
  const wasLocked = useRef(false);

  const state = view ? deriveInterview(view) : null;
  const waiting = state ? isWaitingForAi(state.phase) : false;
  const locked = sending || waiting;
  const active = id !== null && state !== null && state.phase !== 'completed' && state.phase !== 'failed';
  const { bind } = useIntegrityCapture({ assessmentId: id ?? undefined, enabled: active });

  const poll = useCallback(
    async (assessmentId: string): Promise<AssessmentView | null> => {
      controller.current?.abort();
      const ctrl = new AbortController();
      controller.current = ctrl;
      setTimedOut(false);
      try {
        return await pollUntil(
          async () => {
            const v = await api(`/assessments/${encodeURIComponent(assessmentId)}`, { schema: assessmentViewSchema });
            if (!ctrl.signal.aborted) setView(v);
            return v;
          },
          (v) => !isWaitingForAi(deriveInterview(v).phase),
          { signal: ctrl.signal },
        );
      } catch (err) {
        if (ctrl.signal.aborted) return null;
        if (toLogin(err)) return null;
        setTimedOut(true);
        if (!(err instanceof PollTimeoutError)) {
          setProblem({ text: 'Não foi possível consultar a entrevista.', needsPractical: false });
        }
        return null;
      }
    },
    [toLogin],
  );

  useEffect(() => {
    if (summary) void poll(summary.id);
    return () => controller.current?.abort();
    // Só na montagem: `summary` é o estado ao abrir a tela.
  }, []);

  // Ao liberar o campo depois de esperar a IA, o foco volta para ele.
  useEffect(() => {
    if (wasLocked.current && !locked && active) fieldRef.current?.focus();
    wasLocked.current = locked;
  }, [locked, active]);

  async function start() {
    if (busy.current) return;
    busy.current = true;
    setStarting(true);
    setProblem(null);
    try {
      const accepted = await api('/assessments/interview/start', { method: 'POST', schema: assessmentAcceptedSchema });
      setId(accepted.assessmentId);
      setView({ id: accepted.assessmentId, type: 'INTERVIEW', status: 'AWAITING_AI', score: null, maxScore: 35, turns: [] });
      busy.current = false;
      setStarting(false);
      await poll(accepted.assessmentId);
      return;
    } catch (err) {
      if (toLogin(err)) return;
      // 503: a entrevista foi criada já em FAILED_AI (a fila caiu). Busca o id para oferecer o retry.
      if (err instanceof ApiErrorWeb && err.status === 503) {
        const found = await findInterviewId();
        if (found.redirected) return;
        const existing = found.id;
        if (existing) {
          setId(existing);
          busy.current = false;
          setStarting(false);
          await poll(existing);
          return;
        }
      }
      setProblem(startProblem(err));
    }
    busy.current = false;
    setStarting(false);
  }

  async function findInterviewId(): Promise<{ id: string | null; redirected: boolean }> {
    try {
      const o = await api('/enrollments/me', { schema: enrollmentOverviewSchema });
      return { id: o.assessments.interview?.id ?? null, redirected: false };
    } catch (err) {
      return { id: null, redirected: toLogin(err) };
    }
  }

  async function retry() {
    if (busy.current || !id) return;
    busy.current = true;
    setRetrying(true);
    setProblem(null);
    try {
      await api(`/assessments/${encodeURIComponent(id)}/retry`, { method: 'POST', schema: assessmentAcceptedSchema });
      setView((v) => (v ? { ...v, status: 'AWAITING_AI' } : v));
    } catch (err) {
      if (toLogin(err)) return;
      // 409 NOT_RETRYABLE: outra aba já retomou; o poll mostra o estado real.
      if (!(err instanceof ApiErrorWeb && err.code === 'NOT_RETRYABLE')) {
        setProblem({ text: 'Não foi possível tentar de novo agora. Tente em instantes.', needsPractical: false });
        busy.current = false;
        setRetrying(false);
        return;
      }
    }
    busy.current = false;
    setRetrying(false);
    await poll(id);
  }

  async function send(e: FormEvent) {
    e.preventDefault();
    const answer = text.trim();
    if (busy.current || locked || !id || !view || answer === '') return;
    busy.current = true;
    setSending(true);
    setProblem(null);
    try {
      await api(`/assessments/interview/${encodeURIComponent(id)}/turn`, {
        method: 'POST',
        body: JSON.stringify({ text: answer }),
      });
      const turns: Turn[] = [...(view.turns ?? []), { turnNo: (view.turns?.length ?? 0) + 1, speaker: 'CANDIDATE', text: answer }];
      setView({ ...view, status: 'AWAITING_AI', turns });
      setText('');
      busy.current = false;
      setSending(false);
      await poll(id);
      return;
    } catch (err) {
      if (toLogin(err)) return;
      if (err instanceof ApiErrorWeb && err.code === 'NOT_YOUR_TURN') {
        setProblem({ text: 'A IA ainda está respondendo. Aguarde a próxima pergunta.', needsPractical: false });
        busy.current = false;
        setSending(false);
        await poll(id);
        return;
      }
      // O turno pode ter sido salvo antes da falha (ex.: 503 ao enfileirar): consulta o estado real.
      const real = await poll(id);
      busy.current = false;
      setSending(false);
      const last = real?.turns?.[real.turns.length - 1];
      if (last && last.speaker === 'CANDIDATE' && last.text === answer) setText('');
      if (real && deriveInterview(real).phase === 'failed') return;
      setProblem({ text: 'Não foi possível enviar sua resposta. Tente de novo.', needsPractical: false });
      return;
    }
    busy.current = false;
    setSending(false);
  }

  if (!id) {
    return (
      <Reveal i={2} className="mt-8 max-w-[60ch]">
        <ul className="list-disc space-y-2 pl-5 text-[15px] leading-relaxed text-muted">
          <li>5 perguntas, uma por vez, sobre o código que você entregou no desafio prático.</li>
          <li>Responda com as suas palavras: a IA confere se a resposta bate com o seu código.</li>
          <li>Você precisa esperar a IA ler cada resposta antes da próxima pergunta.</li>
        </ul>
        <p className="mt-5 text-[13px] leading-relaxed text-muted">{CAPTURE_NOTICE}</p>

        {!practicalDone ? (
          <>
            <p className="mt-6 text-[15px] text-muted">A entrevista abre depois do desafio prático.</p>
            <LinkButton href="/avaliacao/pratico" primary>
              Ir para o desafio prático
            </LinkButton>
          </>
        ) : (
          <>
            {problem ? (
              <div className="mt-5 max-w-[520px]">
                <Alert tone="danger">
                  {problem.text}{' '}
                  {problem.needsPractical ? <Link href="/avaliacao/pratico">Ir para o desafio prático</Link> : null}
                </Alert>
              </div>
            ) : null}
            <div className="mt-6">
              <Button onClick={() => void start()} loading={starting}>
                Iniciar entrevista
              </Button>
            </div>
          </>
        )}
      </Reveal>
    );
  }

  if (!view || !state) {
    return (
      <div className="mt-8">
        {problem ? (
          <div className="max-w-[520px]">
            <Alert tone="danger">{problem.text}</Alert>
          </div>
        ) : (
          <p role="status" className="text-[15px] text-muted">Carregando a entrevista…</p>
        )}
        {timedOut ? (
          <div className="mt-4">
            <Button onClick={() => void poll(id)}>Tentar de novo</Button>
          </div>
        ) : null}
      </div>
    );
  }

  const turns = view.turns ?? [];
  const tooLong = text.length >= MAX;

  return (
    <div {...bind} className="mt-8 max-w-[68ch]">
      {state.questionNo > 0 ? (
        <p className="text-[13px] font-medium uppercase tracking-[0.08em] text-faint">
          Pergunta {state.questionNo} de {state.total}
        </p>
      ) : null}

      <div
        role="log"
        aria-live="polite"
        aria-relevant="additions"
        aria-label="Conversa da entrevista"
        className="mt-4 border-t border-line"
      >
        <ol>
          {turns.map((t) => (
            <li
              key={t.turnNo}
              className={[
                'border-b border-line py-4',
                t.speaker === 'CANDIDATE' ? 'border-l-2 border-l-accent/60 pl-4' : '',
              ].join(' ')}
            >
              <p className="text-[13px] font-semibold text-muted">{t.speaker === 'AI' ? 'IA' : 'Você'}</p>
              <p className="mt-1 whitespace-pre-wrap break-words text-[16px] leading-relaxed">{t.text}</p>
            </li>
          ))}
        </ol>
      </div>

      <div role="status" className="mt-4 min-h-6 text-[15px] text-muted">
        {locked && state.phase !== 'completed' ? (
          sending || state.phase === 'reading' ? 'A IA está lendo sua resposta…' : 'A IA está preparando a primeira pergunta…'
        ) : null}
        {timedOut && waiting ? ' A IA está demorando.' : null}
      </div>

      {timedOut && waiting ? (
        <div className="mt-3">
          <Button variant="ghost" onClick={() => void poll(id)}>
            Verificar de novo
          </Button>
        </div>
      ) : null}

      {problem ? (
        <div className="mt-4 max-w-[520px]">
          <Alert tone="danger">{problem.text}</Alert>
        </div>
      ) : null}

      {state.phase === 'failed' ? (
        <div className="mt-4 max-w-[560px]">
          <Alert tone="danger">
            Não conseguimos avaliar a sua resposta agora. O que você respondeu está salvo. Tente de novo ou{' '}
            <Link href="/painel">volte ao painel</Link>.
          </Alert>
          <div className="mt-4">
            <Button onClick={() => void retry()} loading={retrying}>
              Tentar de novo
            </Button>
          </div>
        </div>
      ) : null}

      {state.phase === 'completed' ? (
        <div className="mt-6">
          <p className="text-[15px] font-medium">Entrevista concluída.</p>
          <LinkButton href="/resultado" primary>
            Ver resultado
          </LinkButton>
        </div>
      ) : null}

      {active ? (
        <form onSubmit={(e) => void send(e)} className="mt-6">
          <label htmlFor="resposta" className="mb-2 block text-[13px] font-semibold text-muted">
            Sua resposta
          </label>
          <textarea
            id="resposta"
            ref={fieldRef}
            className="cp-input min-h-[140px] resize-y leading-relaxed disabled:cursor-not-allowed disabled:opacity-60"
            rows={5}
            maxLength={MAX}
            disabled={locked}
            value={text}
            onChange={(e) => setText(e.target.value)}
            aria-describedby="resposta-contador"
          />
          <p id="resposta-contador" className="mt-1.5 text-xs tabular-nums text-muted">
            {text.length}/{MAX}
            {tooLong ? ' (limite)' : ''}
          </p>
          <div className="mt-4">
            <Button type="submit" loading={sending} disabled={locked || text.trim() === ''}>
              Enviar resposta
            </Button>
          </div>
        </form>
      ) : null}
    </div>
  );
}
