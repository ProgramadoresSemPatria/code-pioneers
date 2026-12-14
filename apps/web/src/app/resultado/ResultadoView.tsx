'use client';

import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useCallback, useEffect, useRef, useState, type RefObject } from 'react';
import { enrollmentOverviewSchema } from '@cp/shared/dto/enrollment';
import {
  finalizeResultSchema,
  releaseViewSchema,
  resultViewSchema,
  type ReleaseViewDto,
  type ResultView,
} from '@cp/shared/dto/result';
import { MAX_TOTAL, PASS_SCORE, type CertLevel, type ScoreBreakdown, type Stage } from '@cp/shared/score';
import { ReleaseBlock } from '@/components/result/ReleaseBlock';
import { StageBars } from '@/components/result/StageBars';
import { Alert } from '@/components/ui/Alert';
import { Brand } from '@/components/ui/Brand';
import { ArrowIcon, Button, buttonClass } from '@/components/ui/Button';
import { Reveal } from '@/components/ui/Reveal';
import { api, ApiErrorWeb } from '@/lib/api';
import { certificateLinks, formatScore, levelLabel, resultErrorMessage, stageRows } from '@/lib/result';
import { loginUrl, useApiResource } from '@/lib/useApiResource';

/** Forma de exibição comum ao POST /finalize e ao GET /enrollments/me/result. */
type Shown = {
  result: 'passed' | 'failed';
  total: number;
  level: CertLevel | null;
  breakdown: ScoreBreakdown;
  failedStages: Stage[];
};

const H1 = 'font-display text-[clamp(30px,5.5vw,48px)] font-bold leading-[1.05] tracking-[-0.02em]';

export function ResultadoView() {
  const router = useRouter();
  const pathname = usePathname();
  const { data: overview, error: loadError } = useApiResource('/enrollments/me', enrollmentOverviewSchema);

  const [shareEvidence, setShareEvidence] = useState(false);
  const [finalized, setFinalized] = useState<Shown | null>(null);
  // Resultado lido do servidor (recarga depois de encerrar a avaliação).
  const [loaded, setLoaded] = useState<ResultView | null>(null);
  const [noResult, setNoResult] = useState(false);
  // Link e código: só em memória (estado do React).
  const [release, setRelease] = useState<ReleaseViewDto | null>(null);
  const [issued, setIssued] = useState(false);
  const [busy, setBusy] = useState(false);
  const [errorCode, setErrorCode] = useState<string | null>(null);
  const inflight = useRef(false);
  const reading = useRef(false);
  // Foco só depois de uma ação do usuário; o finalize automático do carregamento não mexe nele.
  const focusResultAfter = useRef(false);
  const resultHeadingRef = useRef<HTMLHeadingElement>(null);
  const [focusRelease, setFocusRelease] = useState(false);

  const enrollment = overview?.enrollment ?? null;
  const status = enrollment?.status;
  const enrollmentId = enrollment?.id;
  // Sem avaliação em curso (null, APPROVED, CERTIFIED): o resultado vem do GET, nunca de um finalize.
  const readsResult = !!overview && (!enrollment || status === 'APPROVED' || status === 'CERTIFIED');
  const result: Shown | null = finalized ?? loaded;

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
        setFinalized(r);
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

  const loadResult = useCallback(async () => {
    if (reading.current) return;
    reading.current = true;
    setBusy(true);
    setErrorCode(null);
    try {
      setLoaded(await api('/enrollments/me/result', { schema: resultViewSchema }));
    } catch (err) {
      if (err instanceof ApiErrorWeb && err.code === 'NO_RESULT') setNoResult(true);
      else fail(err);
    } finally {
      reading.current = false;
      setBusy(false);
    }
  }, [fail]);

  useEffect(() => {
    if (readsResult) void loadResult();
  }, [readsResult, loadResult]);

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
      if (err instanceof ApiErrorWeb && err.code === 'ENROLLMENT_NOT_APPROVED') {
        // Já liberado: busca o código público do certificado.
        setIssued(true);
        void loadResult();
      } else fail(err);
    } finally {
      inflight.current = false;
      setBusy(false);
    }
  }

  const certified = issued || status === 'CERTIFIED' || loaded?.status === 'CERTIFIED';
  const links = loaded?.certificate ? certificateLinks(loaded.certificate.code) : null;
  const revoked = loaded?.certificate?.status === 'REVOKED';
  const waiting = !overview && !loadError;
  const noEnrollment = !!overview && !result && (status === 'IN_PROGRESS' || (!enrollment && noResult));
  const consent = status === 'ASSESSING' && !result;
  const canRetry = readsResult && !result && !noResult && !!errorCode;
  const loadingResult = readsResult && !result && !noResult && !errorCode;

  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-[720px] flex-col px-6 pb-20 pt-8 sm:pt-12">
      <Reveal i={0} as="header">
        <Brand href="/painel" />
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
            <Button variant="ghost" loading={busy} onClick={() => void loadResult()}>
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
              <span className="text-faint"> de {MAX_TOTAL}</span>
            </p>
          </Reveal>

          <Reveal i={2} className="mt-10">
            <h2 className="mb-5 font-display text-xl font-semibold tracking-[-0.01em]">Nota por etapa</h2>
            <StageBars rows={stageRows(result.breakdown)} label="Nota por etapa" />
          </Reveal>

          <Reveal i={3} className="mt-12">
            {revoked ? (
              <CertificateBlock links={links} revoked />
            ) : links ? (
              <CertificateBlock links={links} />
            ) : certified ? (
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
  result: Shown;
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
          Sua nota total foi {formatScore(result.total)} de {MAX_TOTAL}.{' '}
          {rows.length > 0
            ? 'Estas etapas ficaram abaixo do mínimo:'
            : `Nenhuma etapa ficou abaixo do mínimo, mas a nota total não chegou a ${PASS_SCORE}.`}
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

function CertificateBlock({
  links,
  revoked = false,
}: {
  links: ReturnType<typeof certificateLinks>;
  revoked?: boolean;
}) {
  return (
    <section aria-labelledby="certificado" className="border-t border-line-strong pt-6">
      <h2 id="certificado" className="font-display text-2xl font-semibold tracking-[-0.01em]">
        Seu certificado
      </h2>
      {revoked ? (
        <div className="mt-4 flex flex-col gap-4">
          <Alert tone="danger">Este certificado foi revogado.</Alert>
          {links ? (
            <div>
              <Link href={links.verifyHref} className={buttonClass('ghost')}>
                <span className="cp-btn-label">Ver detalhes</span>
              </Link>
            </div>
          ) : null}
        </div>
      ) : links ? (
        <>
          <p className="mt-3 text-[15px] text-muted">Código público</p>
          <p className="mt-1 font-mono text-xl font-semibold tracking-wide">{links.code}</p>
          <div className="mt-6 flex flex-wrap gap-3">
            <Link href={links.verifyHref} className={buttonClass('primary')}>
              <span className="cp-btn-label">Ver certificado</span>
              <ArrowIcon />
            </Link>
            <a href={links.pdfHref} className={buttonClass('ghost')}>
              <span className="cp-btn-label">Baixar PDF</span>
            </a>
          </div>
        </>
      ) : null}
    </section>
  );
}
