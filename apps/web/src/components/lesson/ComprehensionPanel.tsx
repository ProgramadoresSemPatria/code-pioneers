'use client';

import { usePathname, useRouter } from 'next/navigation';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  comprehensionAcceptedSchema,
  comprehensionViewSchema,
  lessonViewSchema,
  type ComprehensionView,
  type LessonView,
} from '@cp/shared/dto/enrollment';
import { Alert } from '@/components/ui/Alert';
import { Button } from '@/components/ui/Button';
import { api, ApiErrorWeb } from '@/lib/api';
import { useIntegrityCapture } from '@/lib/integrity/capture';
import { PollTimeoutError, pollUntil } from '@/lib/poll';
import { loginUrl } from '@/lib/useApiResource';

const MIN = 30;
const MAX = 3000;
const DAILY_LIMIT_MSG = 'Você chegou ao limite de explicações de hoje. Tente de novo amanhã.';
const CHECK_PENDING_MSG = 'Sua explicação anterior ainda está sendo avaliada.';

type Phase = 'idle' | 'sending' | 'polling' | 'done' | 'failed' | 'timeout';

type Props = {
  lessonId: string;
  prompt: string;
  initial: LessonView['comprehension'];
  /** id do título visível da seção; rotula o campo. */
  labelledBy: string;
};

function initialPhase(initial: Props['initial']): Phase {
  if (!initial) return 'idle';
  if (initial.status === 'DONE') return 'done';
  if (initial.status === 'FAILED_AI') return 'failed';
  return 'polling';
}

export function ComprehensionPanel({ lessonId, prompt, initial, labelledBy }: Props) {
  const router = useRouter();
  const pathname = usePathname();
  const { bind } = useIntegrityCapture({ enabled: true });
  const [text, setText] = useState('');
  const [phase, setPhase] = useState<Phase>(() => initialPhase(initial));
  const [result, setResult] = useState<ComprehensionView | null>(initial);
  const [problem, setProblem] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const checkId = useRef<string | null>(initial?.checkId ?? null);
  const controller = useRef<AbortController | null>(null);
  const busy = useRef(false);
  const unmounted = useRef(false);
  const statusRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const prevPhase = useRef<Phase | null>(null);
  const focusField = useRef(false);

  const toLogin = useCallback(() => router.replace(loginUrl(pathname)), [router, pathname]);

  const poll = useCallback(async () => {
    const id = checkId.current;
    if (!id || unmounted.current) return;
    controller.current?.abort();
    const ctrl = new AbortController();
    controller.current = ctrl;
    setProblem(null);
    setPhase('polling');
    try {
      const view = await pollUntil(
        () => api(`/comprehension/${encodeURIComponent(id)}`, { schema: comprehensionViewSchema }),
        (v) => v.status !== 'PENDING',
        { signal: ctrl.signal },
      );
      setResult(view);
      setPhase(view.status === 'DONE' ? 'done' : 'failed');
    } catch (err) {
      if (ctrl.signal.aborted) return;
      if (err instanceof ApiErrorWeb && err.status === 401) return toLogin();
      if (!(err instanceof PollTimeoutError)) setProblem('Não foi possível consultar a avaliação.');
      setPhase('timeout');
    }
  }, [toLogin]);

  useEffect(() => {
    unmounted.current = false;
    if (initial?.status === 'PENDING') void poll();
    return () => {
      unmounted.current = true;
      controller.current?.abort();
    };
    // Só na montagem: `initial` é o estado da aula ao abrir.
  }, []);

  async function pendingCheckId(): Promise<string | null> {
    try {
      const lesson = await api(`/lessons/${encodeURIComponent(lessonId)}`, { schema: lessonViewSchema });
      return lesson.comprehension?.checkId ?? null;
    } catch {
      return null;
    }
  }

  async function submit() {
    if (busy.current || text.length < MIN) return;
    busy.current = true;
    setPhase('sending');
    setProblem(null);
    setNotice(null);
    try {
      const accepted = await api(`/lessons/${encodeURIComponent(lessonId)}/comprehension`, {
        method: 'POST',
        body: JSON.stringify({ responseText: text }),
        schema: comprehensionAcceptedSchema,
      });
      busy.current = false;
      if (unmounted.current) return;
      checkId.current = accepted.checkId;
      await poll();
    } catch (err) {
      busy.current = false;
      if (unmounted.current) return;
      if (err instanceof ApiErrorWeb && err.status === 401) return toLogin();
      if (err instanceof ApiErrorWeb && err.status === 409 && err.code === 'CHECK_PENDING') {
        // Já há um check em avaliação: o 409 não traz o id, então busca na aula e retoma o polling.
        const id = await pendingCheckId();
        if (unmounted.current) return;
        if (id) {
          checkId.current = id;
          setNotice(CHECK_PENDING_MSG);
          await poll();
          return;
        }
      }
      setProblem(
        err instanceof ApiErrorWeb && err.code === 'LESSON_NOT_COMPLETED'
          ? 'Conclua a aula antes de enviar.'
          : err instanceof ApiErrorWeb && err.status === 429 && err.code === 'DAILY_LIMIT'
            ? DAILY_LIMIT_MSG
            : err instanceof ApiErrorWeb && err.status === 429
              ? 'Muitos envios seguidos. Aguarde um minuto e tente de novo.'
              : 'Não foi possível enviar. Tente de novo.',
      );
      setPhase('idle');
    }
  }

  // O botão focado some ao enviar/reverificar: leva o foco à região de status.
  // Em "Enviar nova explicação" o campo reaparece e recebe o foco. Não age na montagem.
  useEffect(() => {
    const prev = prevPhase.current;
    prevPhase.current = phase;
    if (prev === null || prev === phase) return;
    if (phase === 'polling') statusRef.current?.focus();
    if (phase === 'idle' && focusField.current) {
      focusField.current = false;
      textareaRef.current?.focus();
    }
  }, [phase]);

  const editing = phase === 'idle' || phase === 'sending' || phase === 'failed' || phase === 'timeout';
  const locked = phase === 'sending' || phase === 'polling';
  const tooShort = text.length < MIN;
  const needsRewrite = phase === 'failed' && tooShort;

  return (
    <div className="mt-3">
      <p id="explique-dica" className="text-[15px] leading-relaxed text-muted">
        {prompt}
      </p>

      {phase !== 'done' ? (
        <div className="mt-5">
          <textarea
            {...bind}
            ref={textareaRef}
            aria-labelledby={labelledBy}
            aria-describedby={`explique-dica explique-captura explique-contador${needsRewrite ? ' explique-reescreva' : ''}`}
            className="cp-input min-h-[140px] resize-y leading-relaxed"
            rows={5}
            maxLength={MAX}
            value={text}
            readOnly={locked}
            onChange={(e) => setText(e.target.value)}
          />
          <p id="explique-captura" className="mt-1.5 max-w-[60ch] text-[13px] leading-relaxed text-muted">
            Para proteger o seu certificado, registramos quando você cola texto, digita muito rápido ou sai da
            aba. Desses sinais guardamos só números (tamanho e tempo), nunca o conteúdo. Sua resposta é salva
            para a correção.
          </p>
          <p id="explique-contador" className="mt-1.5 text-xs tabular-nums text-muted">
            {text.length}/{MAX}
            {tooShort ? ` (mínimo ${MIN})` : ''}
          </p>
        </div>
      ) : null}

      <div
        ref={statusRef}
        id="explique-status"
        tabIndex={-1}
        aria-live="polite"
        className="mt-4 outline-none"
      >
        {phase === 'polling' && notice ? (
          <p className="mb-1 text-[15px] font-medium text-text">{notice}</p>
        ) : null}
        {phase === 'polling' ? <p className="text-[15px] text-muted">Avaliando sua explicação…</p> : null}
        {phase === 'failed' ? (
          <p className="text-[15px] font-medium text-text">Avaliação pendente</p>
        ) : null}
        {needsRewrite ? (
          <p id="explique-reescreva" className="mt-1 text-[14px] text-muted">
            Reescreva sua explicação para tentar de novo.
          </p>
        ) : null}
        {phase === 'timeout' ? (
          <p className="text-[15px] font-medium text-text">A avaliação está demorando.</p>
        ) : null}
        {phase === 'done' && result ? (
          <div>
            <p className="font-display text-3xl font-bold tracking-[-0.01em]">Nível {result.aiLevel}</p>
            {result.aiFeedback ? (
              <p className="mt-2 max-w-[60ch] whitespace-pre-line text-[15px] leading-relaxed text-muted">
                {result.aiFeedback}
              </p>
            ) : null}
          </div>
        ) : null}
      </div>

      {problem ? (
        <div className="mt-4 max-w-[480px]">
          <Alert tone="danger">{problem}</Alert>
        </div>
      ) : null}

      <div className="mt-5 flex flex-wrap gap-3">
        {editing && phase !== 'failed' && phase !== 'timeout' ? (
          <Button onClick={() => void submit()} loading={phase === 'sending'} disabled={tooShort}>
            Enviar explicação
          </Button>
        ) : null}
        {phase === 'failed' ? (
          <Button onClick={() => void submit()} disabled={tooShort}>
            Tentar de novo
          </Button>
        ) : null}
        {phase === 'timeout' ? (
          <Button onClick={() => void poll()}>Verificar de novo</Button>
        ) : null}
        {phase === 'done' ? (
          <Button
            variant="ghost"
            onClick={() => {
              setText('');
              focusField.current = true;
              setPhase('idle');
            }}
          >
            Enviar nova explicação
          </Button>
        ) : null}
      </div>
    </div>
  );
}
