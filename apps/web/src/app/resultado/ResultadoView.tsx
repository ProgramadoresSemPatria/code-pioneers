'use client';

import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useCallback, useEffect, useRef, useState, type RefObject } from 'react';
import { enrollmentOverviewSchema } from '@cp/shared/dto/enrollment';
import {
  finalizeResultSchema,
  releaseViewSchema,
  type FinalizeResult,
  type ReleaseViewDto,
} from '@cp/shared/dto/result';
import { ReleaseBlock } from '@/components/result/ReleaseBlock';
import { StageBars } from '@/components/result/StageBars';
import { Alert } from '@/components/ui/Alert';
import { Brand } from '@/components/ui/Brand';
import { ArrowIcon, Button, buttonClass } from '@/components/ui/Button';
import { Reveal } from '@/components/ui/Reveal';
import { api, ApiErrorWeb } from '@/lib/api';
import { formatScore, levelLabel, resultErrorMessage, stageRows } from '@/lib/result';
import { loginUrl, useApiResource } from '@/lib/useApiResource';

const H1 = 'font-display text-[clamp(30px,5.5vw,48px)] font-bold leading-[1.05] tracking-[-0.02em]';

export function ResultadoView() {
  const router = useRouter();
  const pathname = usePathname();
  const { data: overview, error: loadError } = useApiResource('/enrollments/me', enrollmentOverviewSchema);

  const [shareEvidence, setShareEvidence] = useState(false);
  const [result, setResult] = useState<FinalizeResult | null>(null);
  // Link e código: só em memória (estado do React).
  const [release, setRelease] = useState<ReleaseViewDto | null>(null);
  const [issued, setIssued] = useState(false);
  const [busy, setBusy] = useState(false);
  const [errorCode, setErrorCode] = useState<string | null>(null);
  const inflight = useRef(false);
  // Foco só depois de uma ação do usuário; o finalize automático do carregamento não mexe nele.
  const focusResultAfter = useRef(false);
  const resultHeadingRef = useRef<HTMLHeadingElement>(null);
  const [focusRelease, setFocusRelease] = useState(false);

  const enrollment = overview?.enrollment ?? null;
  const status = enrollment?.status;
  const enrollmentId = enrollment?.id;

  const fail = useCallback(
    (err: unknown) => {
      if (err instanceof ApiErrorWeb && err.status === 401) router.replace(loginUrl(pathname));
      else setErrorCode(err instanceof ApiErrorWeb ? err.code : 'UNKNOWN');
    },
    [router, pathname],
  );

  const finalize = useCallback(
    async (share: boolean, byUser = false) => {
      if (inflight.current || !enrollmentId) return;
      inflight.current = true;
      setBusy(true);
      setErrorCode(null);
      try {
        const r = await api(`/enrollments/${enrollmentId}/finalize`, {
          method: 'POST',
          body: JSON.stringify({ shareEvidence: share }),
          schema: finalizeResultSchema,
        });
        focusResultAfter.current = byUser;
        setResult(r);
        if (r.release) setRelease(r.release);
      } catch (err) {
        fail(err);
      } finally {
        inflight.current = false;
        setBusy(false);
      }
    },
    [enrollmentId, fail],
  );

  useEffect(() => {
    if (result && focusResultAfter.current) {
      focusResultAfter.current = false;
      requestAnimationFrame(() => resultHeadingRef.current?.focus());
    }
  }, [result]);

  // Recarregou depois de aprovado: o finalize é idempotente e devolve a nota gravada (sem `release`).
  useEffect(() => {
    if (status === 'APPROVED' || status === 'CERTIFIED') void finalize(false);
  }, [status, finalize]);

  async function generateRelease() {
    if (inflight.current || !enrollmentId) return;
    inflight.current = true;
    setBusy(true);
    setErrorCode(null);
    try {
      const next = await api(`/enrollments/${enrollmentId}/release`, { method: 'POST', schema: releaseViewSchema });
      setFocusRelease(true);
      setRelease(next);
    } catch (err) {
      if (err instanceof ApiErrorWeb && err.code === 'ENROLLMENT_NOT_APPROVED') setIssued(true);
      else fail(err);
    } finally {
      inflight.current = false;
      setBusy(false);
    }
  }

  const certified = issued || status === 'CERTIFIED';
  const waiting = !overview && !loadError;
  const noEnrollment = overview && (!enrollment || status === 'IN_PROGRESS');
  const consent = status === 'ASSESSING' && !result;
  const canRetry = (status === 'APPROVED' || status === 'CERTIFIED') && !result && !!errorCode;
  const loadingResult = (status === 'APPROVED' || status === 'CERTIFIED') && !result && !errorCode;

  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-[720px] flex-col px-6 pb-20 pt-8 sm:pt-12">
      <Reveal i={0} as="header">
        <Brand />
      </Reveal>

      <div aria-live="polite" className="mt-8 flex flex-col gap-4">
        {loadError ? <Alert tone="danger">Não foi possível carregar seu resultado. Recarregue a página.</Alert> : null}
        {errorCode ? (
          <Alert tone="danger">
            {resultErrorMessage(errorCode)}
            {errorCode === 'ASSESSMENTS_PENDING' ? (
              <>
                {' '}
                <Link href="/painel">Ir para o painel</Link>
              </>
            ) : null}
          </Alert>
        ) : null}
        {canRetry ? (
          <div>
            <Button variant="ghost" loading={busy} onClick={() => void finalize(false)}>
              Tentar de novo
            </Button>
          </div>
        ) : null}
        {waiting || loadingResult ? (
          <p role="status" className="text-[15px] text-muted">
            Carregando…
          </p>
        ) : null}
      </div>

      {noEnrollment ? (
        <Reveal i={1} className="mt-6">
          <h1 className={H1}>Nenhuma avaliação em andamento</h1>
          <p className="mt-4 max-w-[48ch] text-[15px] leading-relaxed text-muted">
            Seu resultado aparece aqui quando você terminar a prova, o desafio e a entrevista. Se você acabou de ser
            reprovado, pode escolher uma trilha e começar de novo.
          </p>
          <div className="mt-8 flex flex-wrap gap-3">
            <Link href="/painel" className={buttonClass('primary')}>
              <span className="cp-btn-label">Ir para o painel</span>
              <ArrowIcon />
            </Link>
            <Link href="/trilhas" className={buttonClass('ghost')}>
              <span className="cp-btn-label">Ver trilhas</span>
            </Link>
          </div>
        </Reveal>
      ) : null}

      {consent ? (
        <Reveal i={1} className="mt-6">
          <h1 className={H1}>Pronto para ver seu resultado</h1>
          <p className="mt-4 max-w-[52ch] text-[15px] leading-relaxed text-muted">
            Ao continuar, sua nota final é calculada e a avaliação é encerrada. Isso não pode ser desfeito.
          </p>
          <label className="mt-8 flex min-h-11 cursor-pointer items-start gap-3 text-[15px] leading-snug">
            <input
              type="checkbox"
              checked={shareEvidence}
              onChange={(e) => setShareEvidence(e.target.checked)}
              className="mt-0.5 size-5 shrink-0 accent-[var(--color-accent)]"
            />
            <span>Autorizo mostrar trechos da entrevista na página de verificação</span>
          </label>
          <div className="mt-8">
            <Button loading={busy} onClick={() => void finalize(shareEvidence, true)}>
              Ver meu resultado
            </Button>
          </div>
        </Reveal>
      ) : null}

      {result?.result === 'passed' ? (
        <>
          <Reveal i={1} className="mt-6">
            <p className="text-[13px] font-medium uppercase tracking-[0.08em] text-faint">Resultado final</p>
            <h1 ref={resultHeadingRef} tabIndex={-1} className={`${H1} mt-2 outline-none`}>
              {levelLabel(result.level)}
            </h1>
            <p className="mt-4 text-[15px] text-muted">
              Nota total{' '}
              <strong className="font-display text-3xl font-bold text-text">{formatScore(result.total)}</strong>
              <span className="text-faint"> de 100</span>
            </p>
          </Reveal>

          <Reveal i={2} className="mt-10">
            <h2 className="mb-5 font-display text-xl font-semibold tracking-[-0.01em]">Nota por etapa</h2>
            <StageBars rows={stageRows(result.breakdown)} label="Nota por etapa" />
          </Reveal>

          <Reveal i={3} className="mt-12">
            {certified ? (
              <Alert tone="ok">Seu certificado já foi emitido.</Alert>
            ) : release ? (
              <ReleaseBlock release={release} focusOnMount={focusRelease} />
            ) : (
              <section aria-labelledby="liberacao" className="border-t border-line-strong pt-6">
                <h2 id="liberacao" className="font-display text-2xl font-semibold tracking-[-0.01em]">
                  Liberação do certificado
                </h2>
                <p className="mt-3 max-w-[52ch] text-[15px] leading-relaxed text-muted">
                  O link e o código só são mostrados uma vez. Gerar um novo par invalida o link e o código anteriores.
                </p>
                <div className="mt-6">
                  <Button loading={busy} onClick={() => void generateRelease()}>
                    Gerar novo link e código
                  </Button>
                </div>
              </section>
            )}
          </Reveal>
        </>
      ) : null}

      {result?.result === 'failed' ? <Failed result={result} headingRef={resultHeadingRef} /> : null}
    </main>
  );
}

function Failed({
  result,
  headingRef,
}: {
  result: FinalizeResult;
  headingRef: RefObject<HTMLHeadingElement | null>;
}) {
  const rows = stageRows(result.breakdown, result.failedStages);
  return (
    <>
      <Reveal i={1} className="mt-6">
        <p className="text-[13px] font-medium uppercase tracking-[0.08em] text-faint">Resultado final</p>
        <h1 ref={headingRef} tabIndex={-1} className={`${H1} mt-2 outline-none`}>
          Desta vez não foi
        </h1>
        <p className="mt-4 max-w-[52ch] text-[15px] leading-relaxed text-muted">
          Sua nota total foi {formatScore(result.total)} de 100.{' '}
          {rows.length > 0
            ? 'Estas etapas ficaram abaixo do mínimo:'
            : 'Nenhuma etapa ficou abaixo do mínimo, mas a nota total não chegou a 70.'}
        </p>
      </Reveal>
      {rows.length > 0 ? (
        <Reveal i={2} className="mt-8">
          <StageBars rows={rows} label="Etapas abaixo do mínimo" />
        </Reveal>
      ) : null}
      <Reveal i={3} className="mt-10">
        <Link href="/trilhas" className={buttonClass('primary')}>
          <span className="cp-btn-label">Começar de novo</span>
          <ArrowIcon />
        </Link>
      </Reveal>
    </>
  );
}
